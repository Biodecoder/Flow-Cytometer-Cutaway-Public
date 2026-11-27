import { expect, it } from 'vitest';
import { Cytometer, pulseFor } from '../src/engine';

function acquire(blue: boolean, violet: boolean) {
  const lab = new Cytometer(1324);
  lab.command({ type: 'instrument', instrument: { ...lab.state.instrument, lasers: { blue, violet } } });
  lab.command({ type: 'run' });
  lab.advanceTicks(180);
  lab.command({ type: 'finish' });
  lab.advanceTicks(500);
  return lab;
}

it('requires blue illumination for an FSC trigger and keeps blue scatter independent of violet illumination', () => {
  const both = acquire(true, true);
  const blue = acquire(true, false);
  const violet = acquire(false, true);
  const dark = acquire(false, false);
  const restored = acquire(true, true);

  expect(both.events.length).toBeGreaterThan(0);
  expect(both.events.map(e => e.raw)).toEqual(restored.events.map(e => e.raw));
  for (const lab of [blue, violet, dark]) {
    expect(lab.particles.map(e => e.transit)).toEqual(both.particles.map(e => e.transit));
    expect(lab.state.counts.arrivals).toBe(both.state.counts.input);
  }
  for (const lab of [violet, dark]) {
    expect(lab.events).toHaveLength(0);
    expect(lab.particles.every(e => e.disposition === 'below-threshold')).toBe(true);
    expect(lab.particles.every(e => pulseFor(e, 'FSC').height < 0.2)).toBe(true);
  }
  expect(blue.events.map(e => pulseFor(e, 'FSC'))).toEqual(both.events.map(e => pulseFor(e, 'FSC')));
  expect(blue.events.map(e => e.raw.B530)).toEqual(both.events.map(e => e.raw.B530));
  expect(blue.events[0].raw.V450).toBeLessThan(both.events[0].raw.V450 / 5);
});
