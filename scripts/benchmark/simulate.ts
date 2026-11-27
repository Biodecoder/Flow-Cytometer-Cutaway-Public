import { writeFileSync } from 'node:fs';
import { Cytometer, median } from '../../src/engine';
const c = new Cytometer(911);
c.command({ type: 'load', sample: 'aj01' });
// Dilute the random stream for the intensity benchmark. Score every triggered row.
c.command({ type: 'inlet', key: 'concentration', value: 0.25 });
c.command({ type: 'limit', value: 16384 });
c.command({ type: 'run' });
for (let batch = 0; batch < 60 && c.state.status !== 'finished'; batch++) {
  c.advanceTicks(30000);
  if (c.state.status !== 'fault') continue;
  switch (c.state.fault) {
    case 'empty sample': c.command({ type: 'load', sample: 'aj01' }); break;
    case 'full waste': c.command({ type: 'empty' }); break;
    case 'low sheath': c.command({ type: 'refill' }); break;
    default: throw Error('Unexpected benchmark fault: ' + c.state.fault);
  }
  c.command({ type: 'run' });
}
if (c.state.status !== 'finished' || c.events.length !== 16384) throw Error('Incomplete benchmark');
const peaks = Array.from({ length: 8 }, (_, rank) => {
  const a = c.events.filter((e) => e.transit?.beadPeak === rank).map((e) => e.raw.B530);
  const m = median(a);
  return {
    median: m,
    cv: (148.26 * median(a.map((x) => Math.abs(x - m)))) / m,
    count: a.length,
    ratio: 0,
  };
});
for (const p of peaks) p.ratio = p.median / peaks[3].median;
const q = (xs: number[]) => {
  xs.sort((a, b) => a - b);
  return [0.1, 0.5, 0.9].map(f => {
    const index = f * (xs.length - 1), left = Math.floor(index);
    return xs[left] + (index-left) * (xs[Math.ceil(index)]-xs[left]);
  });
};
function scatterAudit(values: number[]) {
  const interior = values.filter(v => v > 0);
  const [lo, median, hi] = q(interior);
  return { count: values.length, quantiles: q(values), floorFraction: 1-interior.length/values.length,
    ceilingFraction: null, interiorCount: interior.length, interiorSpread: (hi-lo)/median };
}
writeFileSync(
  process.argv.at(-1)!,
  JSON.stringify({
    seed: c.state.seed,
    concentration: c.state.inlet.concentration,
    arrivalModel: c.state.arrivalMode,
    mergedCompanions: c.state.counts.merged,
    events: c.events.length,
    peaks,
    scatterAudit: { FSCA: scatterAudit(c.events.map(e => e.raw['FSC-A'])), FSCW: scatterAudit(c.events.map(e => e.raw['FSC-W']!)) },
    scatter: {
      FSCA: q(c.events.map((e) => e.raw['FSC-A'])),
      FSCW: q(c.events.map((e) => e.raw['FSC-W']!)),
    },
  })
);
