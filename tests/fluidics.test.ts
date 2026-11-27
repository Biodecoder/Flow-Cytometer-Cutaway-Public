import { afterAll, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import {
  Cytometer,
  epoch,
  flowAt,
  pulseFor,
  PULSE_BIN_DURATION,
  massResidual,
  sheathTimeConstant,
  type LabEvent,
} from '../src/engine';
import { makeRun, parseRun } from '../src/data/session';
import ports from '../src/engine/fluid-ports.json';
import paths from '../public/models/paths.json';

const proof: Record<string, unknown> = {};
afterAll(() => {
  if (process.env.FLOW_RECEIPT) writeFileSync(process.env.FLOW_RECEIPT, JSON.stringify(proof, null, 2));
});
function seal(lab: Cytometer) {
  lab.command({ type: 'finish' });
  lab.advanceTicks(500);
  return parseRun(JSON.stringify(makeRun(lab.state, lab.particles)));
}
function arrive(lab: Cytometer) {
  lab.command({ type: 'follow-birth', id: 1 });
  lab.advanceTicks(1200);
  const bead = lab.particles[0];
  for (let i = 0; i < 12 && !bead.arrived; i++) lab.command({ type: 'step', id: bead.id });
  expect(bead.arrived).toBe(true);
  return bead;
}
function summary(bead: LabEvent) {
  const t = bead.transit!;
  return {
    filter: t.hydraulic!.filter,
    sample: t.sampleFlow,
    sheath: t.sheathFlow,
    core: 2 * t.coreRadius,
    interval: bead.blueAt - bead.violetAt,
    width: pulseFor(bead, 'FSC').width,
    request: bead.record?.destination,
    landed: bead.droplet?.arrival?.outlet,
  };
}
it('matches a series resistance and a compliant pressure tap under a pressure step', () => {
  // Independent circuit calculation from the two resistances and stored volume per pressure.
  const Rf = 0.7,
    Rout = 0.8,
    C = 0.9375,
    expected = 9 / (Rf + Rout),
    tau = C / (1 / Rf + 1 / Rout);
  const e = epoch(0, 3, 9, 'restricted', 'acquire', { sample: 3, sheath: 9 });
  expect(sheathTimeConstant('restricted')).toBeCloseTo(tau, 12);
  expect(flowAt(e, 10).sheath).toBeCloseTo(expected, 6);
  expect((9 - flowAt(e, tau).sheath) / (9 - expected)).toBeCloseTo(1 - Math.exp(-1), 10);
  expect(paths.fluidPorts).toEqual(ports);
  proof.step = { steady: expected, timeConstant: tau, atOneTimeConstant: flowAt(e, tau).sheath };
});
it('primes a dry line on the clock, measures no beads, and isolates the sheath fault from sample rinsing', () => {
  const c = new Cytometer();
  c.command({ type: 'fresh' });
  c.command({ type: 'load', sample: 'beads' });
  c.command({ type: 'prime' });
  c.advanceTicks(15);
  expect(c.state.primed).toBe(false);
  expect(c.state.hydraulics!.filled).toBeGreaterThan(0);
  expect(c.state.hydraulics!.filled).toBeLessThan(8);
  expect(c.state.hydraulics!.sampleUsed).toBe(0);
  c.advanceTicks(400);
  expect(c.state.primed).toBe(true);
  c.command({ type: 'sheath-filter', condition: 'restricted' });
  c.command({ type: 'rinse' });
  c.advanceTicks(400);
  const h = c.state.hydraulics!;
  expect(h.epochs.at(-1)?.target.sheath).toBeCloseTo(6);
  expect(c.particles).toHaveLength(0);
  expect(h.outlets.waste).toBeGreaterThan(0);
  expect(Math.abs(massResidual(h))).toBeLessThan(1e-7);
});
it('recovers the clean core, beam transit and forward-scatter pulse with the same reference bead', () => {
  const c = new Cytometer();
  const clean = arrive(c);
  seal(c);
  c.command({ type: 'repeat', particle: clean, key: 'sheathFilter', value: 1 });
  const restricted = arrive(c);
  seal(c);
  c.command({ type: 'repeat', particle: restricted, key: 'sheathFilter', value: 0 });
  const recovered = arrive(c);
  const file = seal(c);
  const [a, b, d] = [clean, restricted, recovered].map(summary);
  expect(b.core / a.core).toBeCloseTo(Math.sqrt(12 / 9), 5);
  expect(Math.abs(b.interval / a.interval - 4 / 3)).toBeLessThan(0.02);
  expect(Math.abs(b.width - (4 * a.width) / 3)).toBeLessThan(PULSE_BIN_DURATION);
  expect(Math.abs(a.width - d.width)).toBeLessThan(PULSE_BIN_DURATION);
  expect(Math.abs(d.interval / a.interval - 1)).toBeLessThan(0.02);
  expect(clean.ideal).toEqual(recovered.ideal);
  expect(file.snapshot.hydraulics!.epochs.map((e) => e.service)).toContain('prime');
  expect(Math.abs(massResidual(file.snapshot.hydraulics!))).toBeLessThan(1e-7);
  proof.cases = { clean: a, restricted: b, recovered: d };
});
it('closes the parked inlet and preserves the committed flight of a charged drop', () => {
  const lab = new Cytometer();
  lab.command({ type: 'run' });
  const bead = () => lab.particles[0];
  for (let i = 0; i < 400 && bead()?.droplet?.charge == null; i++) lab.advanceTicks(1);
  const airborne = bead();
  expect(airborne.droplet?.charge).toBe(-2);
  expect(airborne.arrived).toBe(false);
  const { chargeAt, arriveAt } = airborne;
  lab.command({ type: 'sheath-filter', condition: 'restricted' });
  const file = seal(lab);
  expect(airborne.chargeAt).toBe(chargeAt);
  expect(airborne.arriveAt).toBe(arriveAt);
  expect(airborne.droplet?.arrival?.outlet).toBe('T1');
  expect(file.droplets?.find((d) => d.id === airborne.droplet!.id)?.charge).toBe(-2);
  lab.command({ type: 'park' });
  const h = lab.state.hydraulics!;
  expect(flowAt(h.epochs.at(-1)!, lab.state.time + 50)).toEqual({ sample: 0, sheath: 0 });
  expect(Math.abs(massResidual(h))).toBeLessThan(1e-7);
});
it('propagates a valve change between the lasers, keeps charged drops, and replays each crossing exactly', () => {
  function experiment(mode: 'manual' | 'single' | 'batch') {
    const c = new Cytometer();
    c.command({ type: 'run' });
    c.advanceTicks(67);
    const bead = c.particles[0];
    expect(bead.violetAt).toBeLessThan(c.state.time);
    expect(bead.blueAt).toBeGreaterThan(c.state.time);
    const firstBlue = bead.blueAt,
      changeAt = c.state.time;
    const t = bead.transit!,
      radialFraction = (t.lateral * t.lateral + t.radial * t.radial) / t.coreRadius ** 2;
    c.command({ type: 'sheath-filter', condition: 'restricted' });
    // Independent midpoint integration of the pressure response and bead path.
    const v = (sheath: number) =>
      ((sheath + 3) / 12) * (1 - (0.12 * 0.35 ** 2 * radialFraction * 3) / (sheath + 3));
    const target = 0.8 + 0.4,
      dt = 1 / 60000;
    let distance = (changeAt - bead.bornAt) * v(9),
      clock = changeAt;
    while (distance < target) {
      const predicted = 6 + 3 * Math.exp(-(clock - changeAt + dt / 2) / 0.35);
      distance += dt * v(predicted);
      clock += dt;
    }
    expect(Math.abs(clock - bead.blueAt)).toBeLessThan(1 / 300);
    expect(bead.blueAt).toBeGreaterThan(firstBlue);
    expect(bead.transit!.hydraulic!.violet.sheath).toBe(9);
    c.command({ type: 'finish' });
    for (let i = 0; i < 800 && c.state.status !== 'finished'; i++) {
      if (mode === 'manual') c.command({ type: 'step' });
      else c.advanceTicks(mode === 'single' ? 1 : 128);
    }
    const file = parseRun(JSON.stringify(makeRun(c.state, c.particles)));
    expect(file.version).toBe(7);
    expect(Math.abs(massResidual(file.snapshot.hydraulics!))).toBeLessThan(1e-7);
    for (const detector of ['FSC', 'V450', 'B530'] as const)
      expect(pulseFor(file.events[0], detector)).toEqual(pulseFor(bead, detector));
    const bad = structuredClone(file);
    bad.events[0].transit!.hydraulic!.blue.sheath++;
    expect(() => parseRun(JSON.stringify(bad))).toThrow();
    return {
      blue: bead.blueAt,
      reference: clock,
      oldPrediction: firstBlue,
      bead: summary(bead),
      charges: file.droplets?.map((d) => d.charge),
      counts: c.state.counts,
      raw: bead.raw,
    };
  }
  const a = experiment('single');
  expect(experiment('batch')).toEqual(a);
  expect(experiment('manual')).toEqual(a);
  proof.midflight = a;
});

it('holds the charge on a weak jet and restores the identical T1 measurement', () => {
  const lab = new Cytometer();
  const clean = arrive(lab);
  seal(lab);
  lab.command({type:'repeat', particle:clean, key:'drive', value:.4});
  const weak = arrive(lab);
  const archive = seal(lab);
  lab.command({type:'repeat', particle:weak, key:'drive', value:1});
  const restored = arrive(lab);
  for (const bead of [clean, weak, restored]) {
    expect(bead.raw).toEqual(clean.raw);
    expect(bead.record?.destination).toBe('T1');
    expect(bead.droplet!.volume).toBeCloseTo((3+9)*.2, 6);
  }
  expect([clean,weak,restored].map(e=>e.droplet!.outlet)).toEqual(['T1','waste','T1']);
  expect(weak.droplet!.breakY!).toBeLessThan(clean.droplet!.breakY!);
  expect(weak.droplet!.breakAt).toBeGreaterThan(clean.droplet!.breakAt);
  expect(weak.droplet!.charge).toBe(0);
  expect(archive.events[0].droplet!.reason).toBe('breakoff-hold');
});

it('keeps an airborne T1 drop committed when the breakoff monitor enters hold', () => {
  const lab=new Cytometer();
  lab.command({type:'run'});
  for(let i=0;i<400 && lab.particles[0]?.droplet?.charge==null;i++) lab.advanceTicks(1);
  const first=lab.particles[0].droplet!;
  const committed=[first.id, first.charge, first.breakY, first.landAt, first.volume];
  lab.command({type:'inlet',key:'drive',value:.4});
  lab.advanceTicks(360);
  const file=seal(lab);
  expect([first.id, first.charge, first.breakY, first.landAt, first.volume]).toEqual(committed);
  expect(first.outlet).toBe('T1');
  expect(file.droplets!.some(d=>d.reason==='breakoff-hold' && d.outlet==='waste')).toBe(true);
  expect(Math.abs(massResidual(lab.state.hydraulics!))).toBeLessThan(1e-7);
});

it('produces the same held drops when manually stepped or batched at 128x', () => {
  const rows = [1,128,0].map(batch => {
    const lab = new Cytometer();
    lab.command({type:'inlet',key:'drive',value:.4});
    lab.command({type:'limit',value:40});
    lab.command({type:'run'});
    while (lab.state.status!=='finished') {
      if(batch) lab.advanceTicks(batch);
      else lab.command({type:'step'});
    }
    return makeRun(lab.state,lab.particles).droplets;
  });
  expect(rows[1]).toEqual(rows[0]);
  expect(rows[2]).toEqual(rows[0]);
});
