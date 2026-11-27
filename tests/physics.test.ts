import { describe, it, expect } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { Cytometer, pulseFor, finalOutlet, type Cytometer as Machine } from '../src/engine';
import { makeRun, parseRun } from '../src/data/session';
import { encodeFcs } from '../src/data/files';
function complete(c: Machine) {
  c.command({ type: 'run' });
  c.advanceTicks(250);
  c.command({ type: 'finish' });
  c.advanceTicks(500);
}
describe('particle, optical measurement and physical drop', () => {
  it('repeats exactly one input, resolves two independent pulses and vetoes the shared drop', () => {
    const c = new Cytometer();
    complete(c);
    const a = c.particles[0];
    expect(a.droplet?.occupants).toEqual([1]);
    expect(finalOutlet(a)).toBe('T1');
    c.command({ type: 'repeat', key: 'concentration', value: 3, particle: a });
    complete(c);
    const [b, neighbor] = c.particles;
    expect(b.ideal).toEqual(a.ideal);
    expect(b.transit?.velocity).toBe(a.transit?.velocity);
    expect(pulseFor(b, 'FSC')).toEqual(pulseFor(a, 'FSC'));
    expect(b.droplet?.occupants).toEqual([1, 2]);
    expect(b.measurementId).toBe(1);
    expect(neighbor.measurementId).toBe(2);
    expect(b.droplet?.requests.map((r) => r.destination)).toEqual(['T1', 'T2']);
    expect(b.droplet?.charge).toBe(0);
    expect(finalOutlet(b)).toBe('waste');
    const archive = parseRun(JSON.stringify(makeRun(c.state, c.particles)));
    expect(archive.version).toBe(7);
    expect(archive.droplets?.find((d) => d.id === b.droplet?.id)?.occupants).toEqual([1, 2]);
  });
  it('records the gate request, breakoff charge and physical interception at separate stages', () => {
    const c = new Cytometer();
    c.command({ type: 'step' });
    const p = c.state.active[0];
    for (let i = 0; i < 4; i++) c.command({ type: 'step', id: p.id });
    expect(p.record?.destination).toBe('T1');
    expect(p.droplet).toBeUndefined();
    expect(p.addressedDrop?.charge).toBeNull();
    expect(p.addressedDrop?.arrival).toBeNull();
    c.command({ type: 'step', id: p.id });
    expect(p.droplet?.charge).toBe(-2);
    expect(p.droplet?.arrival).toBeNull();
    c.command({ type: 'step', id: p.id });
    expect(p.droplet?.arrival).toEqual({ at: p.arriveAt, outlet: 'T1', particleIds: [1] });
  });
  it('encodes one FCS event per trigger when several particles produce one pulse', () => {
    const c = new Cytometer();
    c.command({ type: 'inlet', key: 'concentration', value: 16 });
    c.command({ type: 'run' });
    for (let i = 0; i < 20 && c.particles.length < 2; i++) c.advanceTicks(1);
    c.command({ type: 'finish' });
    c.advanceTicks(500);
    const [a, b] = c.particles;
    expect(c.particles).toHaveLength(2);
    expect(a.contributors!.map((p) => p.id)).toEqual([a.id, b.id]);
    expect(b.measurementId).toBe(a.id);
    expect([a.disposition, b.disposition]).toEqual(['recorded', 'merged']);
    expect(c.state.counts).toMatchObject({
      input: 2,
      arrivals: 2,
      merged: 1,
      untriggered: 0,
      deadTime: 0,
      afterLimit: 0,
    });
    const archive = parseRun(JSON.stringify(makeRun(c.state, c.particles)));
    expect(archive.events).toHaveLength(1);
    expect(archive.otherParticles).toHaveLength(1);
    const fcs = new TextDecoder().decode(encodeFcs(archive));
    expect(fcs).toContain('$P9N|FSC-W');
    expect(fcs).toContain('$TOT|1|');
  });
  it('rejects a prolonged unresolved excursion and records isolated particles after recovery', () => {
    const c = new Cytometer();
    c.command({ type: 'inlet', key: 'concentration', value: 16 });
    c.command({ type: 'run' });
    c.advanceTicks(180);
    expect(c.state.counts.deadTime).toBeGreaterThan(30);
    expect(c.events).toHaveLength(0);
    c.command({ type: 'inlet', key: 'concentration', value: 0.25 });
    c.advanceTicks(300);
    c.command({ type: 'finish' });
    c.advanceTicks(500);
    const archive = makeRun(c.state, c.particles);
    expect(archive.events.length).toBeGreaterThan(1);
    expect(archive.events.every((e) => e.contributors?.length === 1)).toBe(true);
    expect(
      archive.otherParticles!.every(
        (e) =>
          e.disposition === 'detector-dead-time' && e.measurementId === null && e.record === null
      )
    ).toBe(true);
    expect(archive.events[0].blueAt).toBeGreaterThan(
      Math.max(...archive.otherParticles!.map((e) => e.blueAt))
    );
    expect(c.state.counts.input).toBe(archive.events.length + c.state.counts.deadTime);
    expect(c.state.counts.arrivals).toBe(c.state.counts.input);
  });
  it('records physical arrivals for dark scatter and distinguishes target-limit drain', () => {
    const dark = new Cytometer();
    dark.command({
      type: 'instrument',
      instrument: { ...dark.state.instrument, lasers: { violet: false, blue: false } },
    });
    dark.command({ type: 'threshold', value: 0 });
    complete(dark);
    const darkRun = makeRun(dark.state, dark.particles);
    expect(darkRun.events).toHaveLength(0);
    expect(dark.state.counts.input).toBeGreaterThan(0);
    expect(dark.state.counts.untriggered).toBe(dark.state.counts.input);
    expect(dark.state.counts.waste).toBe(dark.state.counts.input);
    expect(dark.state.counts.afterLimit).toBe(0);
    expect(
      dark.particles.every(
        (e) => e.disposition === 'below-threshold' && pulseFor(e, 'FSC').width === 0
      )
    ).toBe(true);
    const capped = new Cytometer();
    capped.command({ type: 'limit', value: 1 });
    capped.command({ type: 'run' });
    capped.advanceTicks(500);
    const cappedRun = makeRun(capped.state, capped.particles);
    expect(cappedRun.events).toHaveLength(1);
    expect(capped.state.counts.afterLimit).toBeGreaterThan(0);
    expect(capped.state.counts.afterLimit + 1).toBe(capped.state.counts.arrivals);
    expect(capped.state.counts.untriggered).toBe(0);
    expect(
      cappedRun.otherParticles!.every(
        (e) =>
          e.disposition === 'recording-closed' && pulseFor(e, 'FSC').width > 0 && e.record === null
      )
    ).toBe(true);
  });
  it('restores the selected particle’s decision revision and sorting state after later edits', () => {
    for (const sorting of [true, false]) {
      const c = new Cytometer();
      c.command({ type: 'sorting', value: sorting });
      c.command({ type: 'run' });
      c.advanceTicks(125);
      const chosen = c.particles[0],
        original = structuredClone(c.state.analysis);
      expect(chosen.record?.revision).toBe(original.revision);
      c.command({ type: 'sorting', value: !sorting });
      const later = structuredClone(c.state.analysis);
      later.routes = { T1: null, T2: null, T3: null, T4: null };
      c.command({ type: 'apply', analysis: later });
      c.advanceTicks(90);
      c.command({ type: 'finish' });
      c.advanceTicks(500);
      expect(c.events.some((e) => e.record!.revision > original.revision)).toBe(true);
      c.command({ type: 'repeat', key: 'concentration', value: 3, particle: chosen });
      expect(c.state.sorting).toBe(sorting);
      expect(c.state.analysis).toEqual(original);
      complete(c);
      expect(c.particles[0].record).toEqual(chosen.record);
    }
  });
  it('a below-threshold passenger has no vote but changes physical tube purity', () => {
    const c = new Cytometer();
    c.command({ type: 'inlet', key: 'concentration', value: 3 });
    c.command({ type: 'threshold', value: 52 });
    const g = structuredClone(c.state.analysis);
    g.gates = [
      {
        id: 'triggered',
        parentId: null,
        name: 'Triggered',
        geometry: { kind: 'range', x: 'FSC-H', min: 0, max: 255 },
      },
    ];
    g.routes = { T1: null, T2: 'triggered', T3: null, T4: null };
    c.command({ type: 'apply', analysis: g });
    complete(c);
    const target = c.particles.find(
      (e) =>
        e.droplet!.occupants.some((id) => c.particles[id - 1].measurementId === null) &&
        e.droplet!.outlet === 'T2'
    );
    expect(target).toBeDefined();
    expect(c.state.counts.tubes.T2).toBeGreaterThan(c.state.tubeCounts.T2);
    expect(c.state.counts.correct.T2).toBeLessThan(c.state.counts.tubes.T2);
  });
  it('beam alignment affects excitation and flow affects speed independently of particle identity', () => {
    const c = new Cytometer();
    complete(c);
    const a = c.particles[0];
    c.command({ type: 'repeat', key: 'alignment', value: 0.5, particle: a });
    complete(c);
    const b = c.particles[0];
    expect(a.ideal).toEqual(b.ideal);
    expect(pulseFor(b, 'FSC').height).toBeLessThan(pulseFor(a, 'FSC').height);
    c.command({ type: 'repeat', key: 'sampleFlow', value: 6, particle: b });
    complete(c);
    expect(c.particles[0].transit!.velocity).toBeGreaterThan(b.transit!.velocity);
  });
  it('preserves every physical outcome under single ticks, accelerated batches, and manual stepping', () => {
    const normal = new Cytometer(217),
      fast = new Cytometer(217),
      manual = new Cytometer(217);
    for (const c of [normal, fast, manual]) {
      c.command({ type: 'inlet', key: 'concentration', value: 3 });
      c.command({ type: 'limit', value: 160 });
    }
    normal.command({ type: 'run' });
    while (normal.state.status !== 'finished') normal.advanceTicks(1);
    fast.command({ type: 'speed', value: 128 });
    fast.command({ type: 'run' });
    while (fast.state.status !== 'finished') fast.advanceTicks(670);
    while (manual.state.status !== 'finished') manual.command({ type: 'step' });
    expect(fast.particles).toEqual(normal.particles);
    expect(manual.particles).toEqual(normal.particles);
    expect(normal.state.counts).toEqual(manual.state.counts);
  });
  it('pauses on particle 30 at its birth tick and drains if the record cap ends intake first', () => {
    const c = new Cytometer();
    c.command({ type: 'speed', value: 128 });
    c.command({ type: 'follow-birth', id: 30 });
    c.advanceTicks(4000);
    const target = c.particles.find((e) => e.id === 30);
    expect(target).toBeDefined();
    expect(c.state.status).toBe('paused');
    expect(c.state.time).toBe(target!.bornAt);
    expect(target!.measured).toBe(false);
    c.advanceTicks(100);
    expect(c.state.time).toBe(target!.bornAt);

    const capped = new Cytometer();
    capped.command({ type: 'limit', value: 1 });
    capped.command({ type: 'follow-birth', id: 30 });
    capped.advanceTicks(4000);
    expect(capped.state.status).toBe('finished');
    expect(capped.particles.length).toBeLessThan(30);
    expect(capped.state.detected).toBe(1);
    expect(capped.state.counts.arrivals).toBe(capped.particles.length);
  });
  it('reads the shipped 1.0 archive and reproduces its original pulse and 8-channel FCS byte for byte', () => {
    const r = parseRun(gunzipSync(readFileSync('evidence/mixed-10000.run.json.gz')).toString());
    expect(r.version).toBe(1);
    expect(pulseFor(r.events[45], 'FSC').area).toBe(r.events[45].raw['FSC-A']);
    expect(
      Buffer.compare(Buffer.from(encodeFcs(r)), readFileSync('evidence/mixed-10000.fcs'))
    ).toBe(0);
  });
});
