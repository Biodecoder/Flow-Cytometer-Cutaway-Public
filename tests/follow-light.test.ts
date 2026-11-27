import { afterAll, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Cytometer, acquireControl, defaultInstrument, flowCell, jetFrame, lightThroughWindow, pulseFor,
  clockHz, binsPerTick, PULSE_BIN_DURATION, type Cartridge } from '../src/engine';
import { makeRun, parseRun } from '../src/data/session';
import anchors from '../public/models/paths.json';

const proof: Record<string, unknown> = {};
afterAll(() => { if (process.env.LIGHT_RECEIPT) writeFileSync(process.env.LIGHT_RECEIPT, JSON.stringify(proof, null, 2)); });

function acquisition(speed: number, cartridge: Cartridge = '530/24', restricted = false) {
  const lab = new Cytometer(579);
  lab.command({ type: 'transit-speed', value: speed });
  if (restricted) lab.command({ type: 'sheath-filter', condition: 'restricted' });
  if (cartridge !== lab.state.instrument.cartridge) lab.command({ type: 'instrument', instrument: { ...lab.state.instrument, cartridge } });
  lab.command({ type: 'run' });
  lab.advanceTicks(320);
  lab.command({ type: 'finish' });
  lab.advanceTicks(420);
  const file = parseRun(JSON.stringify(makeRun(lab.state, lab.particles)));
  return { lab, file, bead: file.events[0] };
}

it('measures a moving bead against independent sphere quadrature and independent threshold crossings', () => {
  const cases = [acquisition(1), acquisition(2), acquisition(1, '530/24', true)];
  const results = cases.map(({bead}) => {
    const t = { ...bead.transit!, lateral: 0, radial: 0 };
    const event = { ...bead, transit: t, aggregate: false, contributors: undefined };
    const sampled = pulseFor(event, 'FSC');
    const radius = flowCell.beadDiameter * t.diameter / 2;
    const sigma = flowCell.blue.axialSigma;
    // Direct integration over projected sphere slices; independent of the worker's moment approximation.
    const opticalPower = (z: number) => {
      let sum=0;
      for (let i=0;i<160;i++) {
        const offset = radius * ((i+.5)/80-1);
        sum += (radius**2-offset**2) * Math.exp(-.5*((z-offset)/sigma)**2);
      }
      return sum;
    };
    const target = opticalPower(0) * bead.triggerLevel! / bead.amplitudes.FSC;
    let inside = 0, outside = .10;
    for (let i=0;i<45;i++) {
      const middle = (inside+outside)/2;
      if (opticalPower(middle)>target) inside=middle; else outside=middle;
    }
    const prediction = (inside+outside)/(flowCell.referenceSpeed*t.velocity) * clockHz*binsPerTick*PULSE_BIN_DURATION;
    expect(Math.abs(sampled.width-prediction)).toBeLessThan(PULSE_BIN_DURATION);
    const crossings: number[] = [];
    const samples = sampled.samples, threshold = event.triggerLevel!;
    for (let i=1;i<samples.length;i++) if ((samples[i]>=threshold)!==(samples[i-1]>=threshold))
      crossings.push(i-1+(threshold-samples[i-1])/(samples[i]-samples[i-1]));
    expect(sampled.height).toBe(Math.max(...samples));
    expect(sampled.width).toBeCloseTo((crossings.at(-1)!-crossings[0])*PULSE_BIN_DURATION, 10);
    expect(sampled.area).toBeCloseTo(samples.slice(sampled.start,sampled.end+1).reduce((a,b)=>a+b,0)*PULSE_BIN_DURATION, 9);
    return { width: sampled.width, height: sampled.height, prediction, interval: bead.blueAt-bead.violetAt };
  });
  expect(Math.abs(results[1].width-results[0].width/2)).toBeLessThan(PULSE_BIN_DURATION);
  expect(Math.abs(results[1].interval-results[0].interval/2)).toBeLessThan(1/(clockHz*binsPerTick));
  expect(Math.abs(results[1].height/results[0].height-1)).toBeLessThan(.05);
  proof.transit=results;
});

// Independent 0.025 nm quadrature with the documented linear edge roll-off.
function reference(spectrum: (nm: number) => number, filter: Cartridge) {
  const [center,width] = filter.split('/').map(Number);
  let sum=0;
  for (let i=0;i<6400;i++) {
    const nm=460+(i+.5)/40, edge=width/2-Math.abs(nm-center);
    const pass = edge>=1 ? 1 : edge<=-1 ? 0 : (edge+1)/2;
    const splitter = nm<=550 ? 1 : nm>=560 ? 0 : (560-nm)/10;
    sum+=spectrum(nm)*pass*splitter/40;
  }
  return sum;
}
it('matches two narrow spectra, dark controls and a separate single-positive bead acquisition', () => {
  const readings=[];
  for (const line of [519,525]) {
    const source = (nm:number)=>Math.exp(-.5*((nm-line)/2.8)**2);
    const predicted=reference(source,'515/16')/reference(source,'530/24');
    const observed=lightThroughWindow(source,'515/16')/lightThroughWindow(source,'530/24');
    expect(Math.abs(observed/predicted-1)).toBeLessThan(.05);
    readings.push({line,predicted,observed});
  }
  const green=(nm:number)=>Math.exp(-.5*((nm-530)/31)**2);
  const signal = (cartridge: Cartridge) => {
    const instrument={...defaultInstrument(),cartridge};
    const mean=(kind:string)=>acquireControl(kind,instrument).reduce((a,b)=>a+b.B530,0)/128;
    return mean('B530')-mean('unstained');
  };
  const predicted=reference(green,'515/16')/reference(green,'530/24');
  const observed=signal('515/16')/signal('530/24');
  expect(Math.abs(observed/predicted-1)).toBeLessThan(.05);
  const dark = acquireControl('unstained', defaultInstrument()).map(e=>e.B530);
  const rejected=lightThroughWindow(nm=>nm>=570 && nm<571 ? 1 : 0,'515/16');
  expect(rejected).toBeLessThan(Math.max(...dark)-Math.min(...dark));
  proof.filters={lines:readings,beads:{observed,predicted},darkBand:[Math.min(...dark),Math.max(...dark)]};
});

it('round-trips the optical cartridge, invalidates controls, and restores seeded waveforms', () => {
  const {lab,bead} = acquisition(1);
  const changed = acquisition(1,'515/16');
  const compare = (cell: typeof bead) => pulseFor(cell,'FSC').samples;
  expect(compare(changed.bead)).toEqual(compare(bead));
  expect(changed.bead.raw.B530).toBeLessThan(bead.raw.B530);
  expect(changed.file.snapshot.instrument.cartridge).toBe('515/16');
  expect(changed.file.snapshot.analysis.compensation.calibratedRevision).toBeNull();
  changed.lab.command({type:'repeat',key:'cartridge',value:0,particle:changed.bead});
  changed.lab.command({type:'run'}); changed.lab.advanceTicks(320);
  expect(pulseFor(changed.lab.events[0],'B530').samples).toEqual(pulseFor(bead,'B530').samples);
  expect(lab.state.instrument.cartridge).toBe('530/24');
  const fresh = new Cytometer();
  fresh.command({type:'instrument',instrument:{...fresh.state.instrument,cartridge:'515/16'}});
  fresh.command({type:'qc'});
  expect(fresh.state.qc.every(row=>row.pass)).toBe(true);
  for (const kind of ['unstained','V450','V525','B530','B585']) fresh.command({type:'control',kind});
  fresh.command({type:'calibrate'});
  expect(fresh.state.analysis.compensation.calibratedRevision).toBe(fresh.state.instrument.revision);
});

it('locates the same beams, splitter, filter and photocathode in the exported model', () => {
  expect(anchors.excitation['405'].at(-1)).toEqual(flowCell.violet.center);
  expect(anchors.excitation['488'].at(-1)).toEqual(flowCell.blue.center);
  expect(anchors.detection.B530.slice(-3)).toEqual([flowCell.splitter,flowCell.filter,flowCell.photocathode]);
});

it('uses each recorded jet speed and matches occupied, commanded and implicit empty drops', () => {
  const results=[];
  for (const speed of [1,2]) {
    const {file,bead} = acquisition(speed);
    const jet=file.snapshot.jet!, history=file.snapshot.jetHistory;
    const map=new Map(file.droplets!.map(d=>[d.id,d]));
    const t=bead.chargeAt+jet.period/4, frame=jetFrame(t,jet,map,history);
    const one=frame.drops.at(-1)!, two=frame.drops.at(-2)!;
    const expected=jet.axialSpeed*jet.period, distance=one.y-two.y;
    expect(Math.abs(distance/expected-1)).toBeLessThan(.05);
    expect(one.occupants).toContain(bead.id);
    expect(jetFrame(t+jet.period,jet,map,history).latestId).toBe(frame.latestId+1);
    results.push({speed,spacing:distance,expected,phase:frame.phase});
  }
  proof.jet=results;
});
