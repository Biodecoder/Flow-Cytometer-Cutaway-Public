import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import paths from '../public/models/paths.json';
const results: Record<string, unknown> = {};
afterAll(() => {
  if (process.env.PHYSICS_RECEIPT) writeFileSync(process.env.PHYSICS_RECEIPT, JSON.stringify(results, null, 2));
});
import { Cytometer, CHANNELS, acquireControl, defaultInstrument, flightPoint, intercept, pulseFor, sorterGeometry } from '../src/engine';
import { makeRun, parseRun } from '../src/data/session';
import { encodeFcs } from '../src/data/files';
import { fluorescenceSample } from '../src/engine/optics';

function stop(lab: Cytometer) {
  lab.command({ type: 'finish' });
  lab.advanceTicks(600);
  expect(lab.state.status).toBe('finished');
}
function firstBead(lab: Cytometer) {
  lab.command({ type: 'step' });
  const bead = lab.particles[0];
  for (let stage = 1; stage <= 6; stage++) lab.command({ type: 'step', id: bead.id });
  return bead;
}

it('charges the neighboring empty drop one period late, then restores the same measurement and recovery', () => {
  const lab = new Cytometer();
  const a = firstBead(lab);
  expect(a.droplet?.outlet).toBe('T1');
  stop(lab);
  lab.command({ type: 'repeat', key: 'delayPeriods', value: 1, particle: a });
  const b = firstBead(lab);
  expect(b.droplet).toMatchObject({ occupants: [1], charge: 0, outlet: 'waste', landed: true });
  expect(b.addressedDrop).toMatchObject({ id: b.droplet!.id + 1, occupants: [], charge: -2, outlet: 'T1', landed: true });
  expect(lab.state.counts.tubes.T1).toBe(0);
  expect(lab.state.counts.dropTubes.T1).toBe(1);
  stop(lab);
  const run = parseRun(JSON.stringify(makeRun(lab.state, lab.particles)));
  expect(run.events[0].addressedDrop).toBe(run.droplets!.find(d => d.id === b.addressedDrop!.id));
  expect(run.events[0].droplet?.id).toBe(b.droplet!.id);
  expect(new TextDecoder().decode(encodeFcs(run))).toContain('$TOT|' + lab.state.detected + '|');
  lab.command({ type: 'repeat', key: 'delayPeriods', value: 0, particle: b });
  const c = firstBead(lab);
  expect(c.droplet?.outlet).toBe('T1');
  for (const e of [b, c]) {
    expect(e.raw).toEqual(a.raw);
    expect(e.record).toEqual(a.record);
    for (const ch of ['FSC', 'SSC', ...CHANNELS] as const) expect(pulseFor(e, ch)).toEqual(pulseFor(a, ch));
  }
  results.delay = [a, b, c].map(e => ({
    bead: e.id, physicalDrop: e.droplet!.id, addressedDrop: e.addressedDrop!.id,
    requested: e.record!.destination, chargeOnBeadDrop: e.droplet!.charge,
    physicalArrival: e.droplet!.arrival, addressedArrival: e.addressedDrop!.arrival,
  }));
  const altered = JSON.parse(JSON.stringify(run));
  altered.events[0].addressedDrop = altered.events[0].droplet;
  expect(() => parseRun(JSON.stringify(altered))).toThrow();
});

it('intersects all four tube mouths, the central catcher and a gap between mouths', () => {
  const lab = new Cytometer();
  lab.command({ type: 'run' });
  lab.advanceTicks(260);
  stop(lab);
  for (const tube of ['T1', 'T2', 'T3', 'T4'] as const) {
    const drop = lab.events.find(e => e.record?.destination === tube)!.droplet!;
    expect(intercept(drop)).toBe(tube);
    const [x, y, z] = flightPoint(drop, 1);
    expect([y,z]).toEqual([sorterGeometry.mouthY, sorterGeometry.jetZ]);
    expect(x).toBeCloseTo(drop.charge! * sorterGeometry.tubePitch, 8);
    expect(flightPoint(drop, 0.05)[0]).toBeCloseTo(0, 8);
  }
  const off = new Cytometer();
  off.command({ type: 'field', value: 0.75 });
  const bead = firstBead(off);
  expect(bead.droplet?.arrival?.outlet).toBe('miss');
  stop(off);
  expect(off.state.counts.missedAperture).toBeGreaterThan(0);
  expect(makeRun(off.state, off.particles).events[0].droplet?.outlet).toBe('miss');
});

it('seals the identical delayed run for manual steps, individual ticks and large batches', () => {
  const labs = [new Cytometer(831), new Cytometer(831), new Cytometer(831)];
  for (const [i, lab] of labs.entries()) {
    lab.command({ type: 'load', sample: 'mixed' });
    lab.command({ type: 'inlet', key: 'delayPeriods', value: 1 });
    lab.command({ type: 'limit', value: 85 });
    lab.command({ type: 'run' });
    while (lab.state.status !== 'finished') {
      if (i === 2) lab.command({ type: 'step' });
      else lab.advanceTicks(i ? 400 : 1);
    }
    expect(lab.state.counts.arrivals).toBe(lab.state.counts.input);
    expect(makeRun(lab.state, lab.particles).events).toHaveLength(85);
  }
  expect(labs[1].particles).toEqual(labs[0].particles);
  expect(labs[2].particles).toEqual(labs[0].particles);
});

it.each([0.2, 1])('matches empty, singlet and crowded fractions in 10,000 periods at mean %s', mean => {
  const lab = new Cytometer(24491);
  lab.command({ type: 'load', sample: 'beads' });
  lab.command({ type: 'inlet', key: 'concentration', value: mean / 0.6 });
  lab.command({ type: 'run' });
  lab.advanceTicks(120000);
  stop(lab);
  const slots = new Uint32Array(10000);
  for (const p of lab.particles) {
    const slot = p.droplet!.id - 10;
    if (slot >= 0 && slot < slots.length) slots[slot]++;
  }
  const p0 = Math.exp(-mean), p1 = mean * p0;
  const actual = [slots.filter(n => n === 0), slots.filter(n => n === 1), slots.filter(n => n > 1)].map(x => x.length / slots.length);
  results['occupancy_' + mean] = { periods: slots.length, observed: actual, predicted: [p0, p1, 1 - p0 - p1] };
  for (const [i, expected] of [p0, p1, 1 - p0 - p1].entries()) expect(Math.abs(actual[i] - expected)).toBeLessThan(0.02);
}, 30000);

it('halves the background-subtracted single-color control mean in all four filter paths', () => {
  for (const ch of CHANNELS) {
    const intensity = (transmission: number) => {
      const inst = defaultInstrument();
      inst.transmission![ch] = transmission;
      const mean = (kind: string) => {
        const values = acquireControl(kind, inst);
        return values.reduce((a, r) => a + r[ch], 0) / values.length;
      };
      return mean(ch) - mean('unstained');
    };
    const ratio = intensity(0.5) / intensity(1);
    results['halfTransmission_' + ch] = ratio;
    expect(Math.abs(ratio - 0.5)).toBeLessThan(0.025);
  }
});

it('preserves particle velocity while concentration changes the Poisson arrival rate', () => {
  const inputs = [1, 3].map(concentration => {
    const lab = new Cytometer(93);
    lab.command({ type: 'load', sample: 'mixed' });
    lab.command({ type: 'inlet', key: 'concentration', value: concentration });
    lab.command({ type: 'run' });
    lab.advanceTicks(6000);
    return lab.particles;
  });
  expect(inputs[1].length / inputs[0].length).toBeGreaterThan(2.6);
  expect(inputs[1][30].transit?.velocity).toBe(inputs[0][30].transit?.velocity);
  expect(inputs[1][30].ideal).toEqual(inputs[0][30].ideal);
});

it('aligns the packaged laser intercepts and aperture anchors with the working geometry', () => {
  const bytes = readFileSync('public/models/cytometer.glb');
  const nodes = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()).nodes as {
    name: string; translation?: number[]; mesh?: number;
  }[];
  const anchor = (name: string) => nodes.find(n => n.name === name)!.translation!;
  for (const [i, laser] of (['405', '488'] as const).entries()) {
    expect(paths.excitation[laser].at(-1)).toEqual(paths.sample[7 + i]);
    anchor('anchor_' + laser + '_2').forEach((v, axis) => expect(v).toBeCloseTo(paths.sample[7 + i][axis], 6));
  }
  for (const [i, tube] of (['T1','T2','waste','T3','T4'] as const).entries()) {
    const expected = [(i - 2) * sorterGeometry.tubePitch, sorterGeometry.mouthY, sorterGeometry.jetZ];
    anchor('anchor_' + tube + '_4').forEach((v, axis) => expect(v).toBeCloseTo(expected[axis], 6));
  }
  for (const name of ['nozzle_section','nozzle_front','charge_contact','cuvette_window','objective_glass','filter_cartridges','plate_feedthroughs'])
    expect(nodes.find(n => n.name === name)?.mesh).toBeTypeOf('number');
});

it('separates the electronic noise floor, photon variance and downstream detector gain', () => {
  let seed = 9183;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  function moments(input: number, gain: number) {
    const n = 16000;
    let sum = 0, squares = 0;
    for (let i = 0; i < n; i++) {
      const sample = fluorescenceSample(input * gain, gain, random);
      sum += sample;
      squares += sample * sample;
    }
    const mean = sum / n;
    return { mean, variance: squares / n - mean * mean };
  }
  const dark = moments(0, 1), dim = moments(2, 1), bright = moments(8, 1), amplified = moments(2, 2);
  const ratio = (a: number, b: number) => (a - dark.variance) / (b - dark.variance);
  expect(dark.mean).toBeCloseTo(0.035, 2);
  expect(Math.sqrt(dark.variance)).toBeCloseTo(0.045, 2);
  expect((bright.mean - dark.mean) / (dim.mean - dark.mean)).toBeCloseTo(4, 1);
  expect((amplified.mean - dark.mean) / (dim.mean - dark.mean)).toBeCloseTo(2, 1);
  for (const [a, b] of [[bright, dim], [amplified, dim]]) {
    expect(ratio(a.variance, b.variance)).toBeGreaterThan(3.7);
    expect(ratio(a.variance, b.variance)).toBeLessThan(4.3);
  }
  results.detectorMoments = { dark, dim, bright, amplified };
});
