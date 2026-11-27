import { describe,it,expect } from 'vitest';
import { Cytometer, apertureImpact, pulseFor } from '../src/engine';
import { surfaceHeight,volumeBelow } from '../src/engine/collection';
import { makeRun,parseRun } from '../src/data/session';

function complete(c:Cytometer) {
  c.command({type:'run'});c.advanceTicks(250);c.command({type:'finish'});c.advanceTicks(500);
  return c.particles[0];
}
describe('collection cutaway',()=>{
  it('follows the same bead and charge through a depth miss and recovery',()=>{
    const c=new Cytometer();
    const a=complete(c);
    for(const [depth,outlet] of [[.3,'miss'],[0,'T1']] as const) {
      c.command({type:'repeat',particle:c.particles[0],key:'holderDepth',value:depth});
      const b=complete(c);
      expect(b.raw).toEqual(a.raw);
      expect(pulseFor(b,'FSC')).toEqual(pulseFor(a,'FSC'));
      expect(b.droplet).toMatchObject({id:9,charge:-2,outlet,impact:{dz:-depth || 0}});
      expect(b.record?.destination).toBe('T1');
      const f=parseRun(JSON.stringify(makeRun(c.state,c.particles)));
      expect(f.events[0].droplet?.impact?.outlet).toBe(outlet);
    }
  });
  it('credits bead-free test volumes independently of acquisition',()=>{
    const c=new Cytometer();c.command({type:'test-sort'});
    expect(c.state.testSort?.map(d=>d.outlet)).toEqual(['T1','T2','waste','T3','T4']);
    expect(c.events).toHaveLength(0);
    expect(c.state.counts.input).toBe(0);
    const d=c.state.testSort![0];
    for (const [depth,contact] of [[.12,'captured'],[.15,'rim strike'],[.30,'catch tray']] as const)
      expect(apertureImpact({...d,holderDepth:depth}).contact).toBe(contact);
    expect(apertureImpact({...d,fieldScale:.72}).outlet).toBe('miss');
    expect(apertureImpact({...d,charge:0,holderDepth:.30}).outlet).toBe('waste');
    complete(c);expect(parseRun(JSON.stringify(makeRun(c.state,c.particles))).snapshot.testSort).toHaveLength(5);
  });
  it('rejects a changed contact or redistributed tube volume in a saved run',()=>{
    const c=new Cytometer();
    complete(c);
    const sealed=makeRun(c.state,c.particles);
    const contact=structuredClone(sealed);
    contact.droplets![0].impact!.clearance+=.01;
    expect(()=>parseRun(JSON.stringify(contact))).toThrow();
    const ledger=structuredClone(sealed);
    ledger.snapshot.hydraulics!.outlets.T1-=.1;
    ledger.snapshot.hydraulics!.outlets.miss+=.1;
    expect(()=>parseRun(JSON.stringify(ledger))).toThrow();
  });
  it('inverts the frustum and straight barrel volumes',()=>{
    expect(surfaceHeight(0)).toBeCloseTo(.845,8);
    const scale=4*Math.PI*.046**3/(3*2.4);
    const taperVolume=Math.PI*.225*(.064**2+.064*.174+.174**2)/3/scale;
    expect(surfaceHeight(taperVolume)).toBeCloseTo(1.07,8);
    expect(surfaceHeight(taperVolume+Math.PI*.174**2*.21/scale)).toBeCloseTo(1.28,8);
    expect(volumeBelow(1.07)).toBeCloseTo(taperVolume,8);
  });
});
