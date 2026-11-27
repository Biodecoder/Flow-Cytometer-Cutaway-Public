import { describe, it, expect } from 'vitest';
import {
  Cytometer,
  CHANNELS,
  pulseFor,
  defaultInstrument,
  eventPhase,
  measuredValues,
  acquireControl,
  validateAnalysis,
  gateMembership,
} from '../src/engine';

describe('seeded fixed-clock acquisition', () => {
  it('steps through each stage and counts only after arrival', () => {
    const manual = new Cytometer(42),
      batched = new Cytometer(42),
      single = new Cytometer(42);
    manual.command({ type: 'step' });
    const cell = manual.state.active[0];
    expect(cell.record).toBeNull();
    expect(manual.events).toHaveLength(0);
    for (const phase of [
      'Sheath focusing',
      'Violet measurement',
      'Blue measurement',
      'Sort decision',
      'Breakoff and deflection',
      'Arrival',
    ]) {
      manual.command({ type: 'step', id: cell.id });
      expect(eventPhase(cell, manual.state.time)).toBe(phase);
      if (phase === 'Blue measurement') {
        expect(cell.measured).toBe(false); // pulse window is still open at beam center
        expect(cell.record).toBeNull();
      }
      if (phase === 'Breakoff and deflection') expect(manual.state.tubeCounts.T1).toBe(0);
    }
    expect(manual.state.tubeCounts.T1).toBe(1);
    for (const lab of [batched, single]) lab.command({ type: 'run' });
    const ticks = Math.round(manual.state.time * 60);
    for (let i = 0; i < ticks; i++) single.advanceTicks(1);
    batched.advanceTicks(ticks);
    expect(manual.events).toEqual(single.events);
    expect(batched.events).toEqual(single.events);
    const p = pulseFor(cell, 'FSC');
    expect(cell.raw['FSC-H']).toBe(Math.max(...p.samples));
    expect(cell.raw['FSC-A']).toBe(p.samples.slice(p.start,p.end+1).reduce((a, b) => a + b, 0) / 8);
    const before = manual.state.time;
    manual.advanceTicks(100);
    expect(manual.state.time).toBe(before);
  });
  it('freezes past decisions when overlapping future gates are applied', () => {
    const lab = new Cytometer(102);
    lab.command({ type: 'run' });
    lab.advanceTicks(98);
    const first = lab.events[0],
      decision = structuredClone(first.record);
    const analysis = structuredClone(lab.state.analysis);
    analysis.gates = [0, 1].map((i) => ({
      id: 'g' + i,
      name: 'all' + i,
      parentId: null,
      geometry: { kind: 'range', x: 'FSC-A', min: 0, max: 1000 },
    }));
    analysis.routes = { T1: 'g0', T2: 'g1', T3: null, T4: null };
    lab.command({ type: 'apply', analysis });
    lab.advanceTicks(350);
    expect(first.record).toEqual(decision);
    expect(first.arrived).toBe(true);
    expect(lab.events.some((e) => e.record?.reason === 'overlapping-sort-gates')).toBe(true);
    expect(lab.state.conflicts).toBeGreaterThan(0);
  });
  it('performs fresh setup, QC, compensation, fault recovery and park', () => {
    const lab = new Cytometer();
    lab.command({ type: 'fresh' });
    lab.command({ type: 'run' });
    expect(lab.state.status).toBe('ready');
    lab.command({ type: 'load', sample: 'beads' });
    lab.command({ type: 'prime' });
    lab.advanceTicks(360);
    lab.command({ type: 'qc' });
    expect(lab.state.qc.length).toBe(4);
    expect(lab.state.qc.every((r) => r.pass)).toBe(true);
    for (const kind of ['unstained', ...CHANNELS]) lab.command({ type: 'control', kind });
    lab.command({ type: 'calibrate' });
    const comp = lab.state.analysis.compensation;
    expect(comp.calibratedRevision).toBe(1);
    expect(comp.spill[0]).toBeCloseTo(0.18, 1);
    expect(
      acquireControl('unstained', lab.state.instrument).some(
        (raw) => measuredValues({ raw }, comp).V450 < 0,
      ),
    ).toBe(true);
    lab.command({ type: 'load', sample: 'mixed' });
    lab.command({ type: 'run' });
    lab.advanceTicks(400);
    for (const [fault, fix] of [
      ['low sheath', 'refill'],
      ['full waste', 'empty'],
      ['obstructed line', 'rinse'],
    ] as const) {
      const n = lab.events.length,
        time = lab.state.time;
      lab.command({ type: 'fault', fault });
      lab.advanceTicks(100);
      expect(lab.state.time).toBe(time);
      lab.command({ type: fix });
      expect(lab.state.fault).toBeNull();
      expect(lab.events.length).toBe(n);
      lab.command({ type: 'run' });
      lab.advanceTicks(60);
    }
    lab.command({ type: 'finish' });
    lab.advanceTicks(200);
    expect(lab.state.pending).toBe(0);
    lab.command({ type: 'park' });
    expect(lab.state.status).toBe('standby');
  });
  it('honors optical setup, clipping, trigger rejection and the optics freeze', () => {
    const lab = new Cytometer(),
      inst = defaultInstrument();
    inst.lasers.violet = false;
    inst.gains.B530 = 16;
    lab.command({ type: 'instrument', instrument: inst });
    lab.command({ type: 'run' });
    lab.advanceTicks(150);
    const e = lab.events[0];
    expect(e.raw.V450).toBeLessThan(8);
    expect(pulseFor(e, 'B530').clipped).toBe(true);
    expect(e.record?.reason).toBe('invalid-calibration');
    lab.command({ type: 'threshold', value: 255 });
    expect(lab.state.threshold).toBe(8);
    lab.command({ type: 'prepared' });
    lab.command({ type: 'threshold', value: 255 });
    lab.command({ type: 'run' });
    lab.advanceTicks(400);
    expect(lab.events.length).toBe(0);
    expect(lab.state.missed).toBeGreaterThan(0);
  });
  it('links occupancy to coincidence, uses a broader doublet and leaves analyzer collection disabled', () => {
    const low = new Cytometer(87),
      high = new Cytometer(87);
    for (const [lab, rate] of [
      [low, 1],
      [high, 12],
    ] as const) {
      lab.command({ type: 'load', sample: 'doublets' });
      lab.command({ type: 'flow', value: rate });
      lab.command({ type: 'run' });
      lab.advanceTicks(2400);
    }
    expect(high.events.length).toBeGreaterThan(8 * low.events.length);
    expect(low.state.conflicts / low.state.detected).toBeLessThan(high.state.conflicts / high.state.detected);
    expect(high.particles.some(e => (e.droplet?.occupants.length ?? 0) > 1)).toBe(true);
    const e = high.events.find((e) => e.aggregate)!;
    const single = pulseFor({ ...e, contributors:undefined,aggregate: false }, 'FSC'),
      double = pulseFor({...e,contributors:undefined}, 'FSC');
    expect(double.width).toBeGreaterThan(single.width);
    expect(double.area / double.height).toBeGreaterThan(single.area / single.height);
    low.command({ type: 'sorting', value: false });
    low.advanceTicks(500);
    expect(low.events.at(-6)?.record?.reason).toBe('sorting-disabled');
  });
  it('retains exactly 10,000 recorded events and reconciles destinations', () => {
    const lab = new Cytometer(42);
    lab.command({ type: 'inlet', key:'concentration', value: 4 });
    lab.command({ type: 'limit', value: 10000 });
    lab.command({ type: 'run' });
    lab.advanceTicks(70000);
    expect(lab.state.status).toBe('finished');
    expect(lab.events).toHaveLength(10000);
    expect(lab.chunks.length).toBe(20);
    expect(lab.state.detected).toBe(
      lab.state.waste + Object.values(lab.state.tubeCounts).reduce((a, b) => a + b),
    );
    expect(lab.state.conflicts).toBeGreaterThan(0);
    expect(lab.events.every((e) => e.arrived && e.record)).toBe(true);
  },30000);
  it('rejects invalid ancestry and keeps polygon membership parent-relative', () => {
    const lab = new Cytometer();
    const a = structuredClone(lab.state.analysis),
      raw = acquireControl('V450', lab.state.instrument)[0];
    const g = a.gates.find((g) => g.id === 'singlets')!;
    g.parentId = 'p1';
    expect(validateAnalysis(a).join()).toContain('cyclic');
    const r = { ...raw, 'FSC-A': 0, 'FSC-H': 0 };
    expect(gateMembership(r, lab.state.analysis.gates)).toEqual([]);
  });
});
