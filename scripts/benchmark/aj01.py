"""Pinned FlowCal AJ01 benchmark. Read only the indicated bead FCS files (packed 24-bit)."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, maximum_filter
from scipy.special import logsumexp

ROOT = Path(__file__).resolve().parents[2]
FILES = {
    "training": ("sample001.fcs", 33024, "f0794d5d0b0ff2936e4008baad42b00214904a0ba26b3d59d60b84162ff34c52"),
    "holdout": ("max/sample002.fcs", 33223, "7f5e970121e198cc3ea764352603d1170906699b383c5d7ee7be4663fe9067e8"),
}
REVISION = "0212f417a53b2fc76658d83b751b892f2d05f175"

def robust_cv(x):
    median = np.median(x)
    return float(148.26 * np.median(np.abs(x - median)) / median)

def describe_file(path, kind):
    filename, total, digest = FILES[kind]
    data = path.read_bytes()
    assert hashlib.sha256(data).hexdigest() == digest
    text = data[int(data[10:18]):int(data[18:26])+1].decode("latin1")
    parts = text.strip(text[0]).split(text[0])
    meta = dict(zip(parts[::2], parts[1::2]))
    n = int(meta["$PAR"])
    assert int(meta["$TOT"]) == total and meta["$BYTEORD"] == "4,3,2,1"
    assert all(meta[f"$P{i}B"] == "24" for i in range(1, n+1))
    packed = np.frombuffer(data, np.uint8, count=total*n*3, offset=int(meta["$BEGINDATA"])).astype(np.int32).reshape(total,n,3)
    raw = packed[:,:,0]*65536 + packed[:,:,1]*256 + packed[:,:,2]
    channels, limits = {}, {}
    for i in range(n):
        prefix = f"$P{i+1}"
        scale = int(meta[prefix+"R"])
        limits[meta[prefix+"N"]] = scale - 1
        raw_channel = raw[:,i] % scale
        decades, zero = map(float,meta[prefix+"E"].split(","))
        channels[meta[prefix+"N"]] = (zero or 1)*10**(raw_channel*decades/scale) if decades else raw_channel
    x,y = channels["FSC"],channels["SSC"]
    hist,xe,ye = np.histogram2d(x,y,bins=128)
    density = gaussian_filter(hist,1.8)
    ix = np.clip(np.searchsorted(xe,x,side="right")-1,0,127)
    iy = np.clip(np.searchsorted(ye,y,side="right")-1,0,127)
    keep = density[ix,iy] >= np.quantile(density[ix,iy],.15)
    signals = np.log10(np.column_stack([channels["FL1"][keep], channels["FL3"][keep]]))
    # Eight-component Gaussian mixture in the two recorded fluorescence channels.
    # Initialize at the eight strongest separated modes, including the endpoint at saturation.
    grid,edges_x,edges_y=np.histogram2d(signals[:,0],signals[:,1],bins=160,range=((0,4),(0,4)))
    smoothed=gaussian_filter(grid,1)
    maxima=np.argwhere((smoothed==maximum_filter(smoothed,7)) & (smoothed>1))
    modes=sorted(maxima,key=lambda p:smoothed[tuple(p)],reverse=True)[:8]
    assert len(modes)==8
    means=np.array([[(edges_x[i]+edges_x[i+1])/2,(edges_y[j]+edges_y[j+1])/2] for i,j in modes])
    covs=np.array([np.diag([.0025,.012]) for _ in modes])
    weights=np.ones(8)/8
    for _ in range(75):
        lp=[]
        for k in range(8):
            d=signals-means[k]
            lp.append(np.log(weights[k])-.5*(np.linalg.slogdet(covs[k])[1]+np.einsum("ni,ij,nj->n",d,np.linalg.inv(covs[k]),d)))
        lp=np.array(lp).T
        r=np.exp(lp-logsumexp(lp,axis=1,keepdims=True))
        count=r.sum(axis=0)
        means=np.einsum("nk,nj->kj",r,signals)/count[:,None]
        weights=count/len(signals)
        for k in range(8):
            d=signals-means[k]
            covs[k]=np.einsum("ni,nj,n->ij",d,d,r[:,k])/count[k]+np.eye(2)*.00013
    labels=np.argmax(r,axis=1)
    peaks=[]
    for k in range(8):
        vals=channels["FL1"][keep][labels==k]
        assert len(vals)>50
        peaks.append(dict(median=float(np.median(vals)), cv=robust_cv(vals), count=len(vals)))
    peaks.sort(key=lambda q:q["median"])
    anchor=peaks[3]["median"]
    for peak in peaks: peak["ratio"]=peak["median"]/anchor
    quant=lambda v:[float(x) for x in np.quantile(v,[.1,.5,.9])]
    def distribution(mask):
        summary = {}
        for channel in ["FSCA", "FSCW"]:
            v = channels[channel][mask]
            interior = v[(v > 0) & (v < limits[channel])]
            lo, median, hi = quant(interior)
            summary[channel] = dict(count=len(v), quantiles=quant(v), floorFraction=float(np.mean(v == 0)),
                ceilingFraction=float(np.mean(v == limits[channel])), ceiling=limits[channel],
                interiorCount=len(interior), interiorQuantiles=[lo, median, hi], interiorSpread=(hi-lo)/median)
        return summary
    return dict(file=filename,sha256=digest,events=total,retained=int(keep.sum()),gain=meta["$P4V"],date=meta["$DATE"],lot="AJ01",peaks=peaks,scatter={k:quant(channels[k][keep]) for k in ["FSCA","FSCW"]},
        scatterAudit=dict(instrument=meta.get("$CYT"), all=distribution(np.ones(total,dtype=bool)), gated=distribution(keep)), revision=REVISION)

if __name__ == "__main__":
    arg=argparse.ArgumentParser()
    arg.add_argument("mode",choices=["fit","score"])
    arg.add_argument("fcs",type=Path)
    arg.add_argument("simulated",type=Path,nargs="?")
    args=arg.parse_args()
    if args.mode=="fit":
        result=describe_file(args.fcs,"training")
        target=ROOT/"src/engine/aj01-fit.json"
    else:
        result=describe_file(args.fcs,"holdout")
        sim=json.loads(args.simulated.read_text())
        result['simulated']=sim
        checks=[]
        for i in range(1,7):
            ref=result['peaks'][i]
            pred=sim['peaks'][i]
            dx=abs(np.log10(pred['ratio']/ref['ratio']))
            dc=abs(pred['cv']-ref['cv'])
            allowed=max(2,ref['cv']*.25)
            checks.append(dict(rank=i+1,logError=float(dx),cvError=dc,cvLimit=allowed,passed=bool(dx<=.1 and dc<=allowed)))
        result['checks']=checks
        observed = result['scatterAudit']['gated']['FSCW']['interiorSpread']
        predicted = sim['scatterAudit']['FSCW']['interiorSpread']
        result['widthComparison'] = dict(status='Unqualified', targetRelativeError=0.25,
            measuredSpread=observed, simulatedSpread=predicted, descriptiveRelativeDifference=abs(predicted/observed-1),
            reason='The Cytek xP3+ files identify FSCW and its 10-bit range. They do not identify the width discriminator, time conversion or pulse samples needed to establish equivalence to interpolated absolute-threshold width.')
        result['passed']=all(c['passed'] for c in checks)
        target=ROOT/"src/engine/aj01-acceptance.json"
    target.write_text(json.dumps(result,indent=2)+'\n')
    print(target.name,result.get('passed','fit'),[(round(p['ratio'],3), round(p['cv'],2)) for p in result['peaks']])
