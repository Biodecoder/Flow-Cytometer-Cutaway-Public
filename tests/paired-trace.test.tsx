// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PhysicsLens } from '../src/PhysicsLens';
import { PairComparison } from '../src/PhysicsBench';
import { Cytometer, pulseFor } from '../src/engine';

it('compares the leader measurements of a selected merged particle across a one-change repeat', () => {
  const lab = new Cytometer();
  lab.command({ type: 'inlet', key: 'concentration', value: 16 });
  function run() {
    lab.command({ type: 'run' });
    for (let i = 0; i < 20 && lab.particles.length < 2; i++) lab.advanceTicks(1);
    lab.command({ type: 'finish' });
    lab.advanceTicks(500);
  }
  run();
  const passenger = structuredClone(lab.particles.find(p => p.disposition === 'merged')!);
  const leader = structuredClone(lab.particles.find(p => p.id === passenger.measurementId)!);
  lab.command({ type: 'repeat', key: 'alignment', value: 0.2, particle: passenger });
  run();
  const current = lab.particles.find(p => p.id === passenger.id)!;
  const measurement = lab.particles.find(p => p.id === current.measurementId)!;
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(
    <PairComparison pair={{ baseline: passenger, baselineMeasurement: leader, key: 'alignment', value: 0.2 }}
      current={current} currentMeasurement={measurement} detector="FSC" time={current.arriveAt} />
  );
  for (const [i, m] of [leader, measurement].entries()) {
    expect(m.id).not.toBe(passenger.id);
    const card = root.querySelectorAll('article')[i];
    expect(card.textContent).toContain('Shared measurement M' + m.id);
    expect(card.textContent).toContain('Height ' + pulseFor(m, 'FSC').height.toFixed(1));
    expect(card.textContent).toContain('Plot (' + m.raw['FSC-A'].toFixed(1) + ', ' + m.raw['SSC-A'].toFixed(1) + ')');
    expect(card.textContent).toContain('Gate request ' + m.record!.destination);
    expect(card.textContent).toContain('Drop D' + (i ? current : passenger).droplet!.id);
  }
});

it('shows both delayed droplets descending to separate mouths on the same landing plane', () => {
  const lab = new Cytometer();
  lab.command({ type: 'inlet', key: 'delayPeriods', value: 1 });
  lab.command({ type: 'step' });
  const bead = lab.particles[0];
  for (let stage = 1; stage <= 6; stage++) lab.command({ type: 'step', id: bead.id });
  const drop = bead.droplet!, neighbor = bead.addressedDrop!;
  const positions = (time: number) => {
    const root = document.createElement('div');
    root.innerHTML = renderToStaticMarkup(<PhysicsLens cell={bead} measurement={bead} time={time}
      detector="FSC" lasers={lab.state.instrument.lasers} beams view="Collection" />);
    return [drop, neighbor].map(d => {
      const transform = root.querySelector('g[aria-label="Drop D' + d.id + '"]')!.getAttribute('transform')!;
      return transform.slice('translate('.length, -1).split(' ').map(Number);
    });
  };
  const comparison = renderToStaticMarkup(<PairComparison pair={{ baseline: bead, baselineMeasurement: bead, key: 'delayPeriods', value: 0 }}
    current={null} currentMeasurement={null} time={0} detector="FSC" />);
  expect(comparison).toContain('Commanded D' + neighbor.id + ' · Empty · Charge -2 · Arrived at T1');
  const atBreak = positions(neighbor.breakAt);
  const atLanding = positions(neighbor.landAt);
  expect(atBreak[0][1]).toBeGreaterThan(atBreak[1][1]);
  expect(atLanding[1][1]).toBeGreaterThan(atBreak[1][1]);
  expect(atLanding[1][1]).toBe(atLanding[0][1]);
  expect(atLanding[1][0]).toBeLessThan(atLanding[0][0]);
});
