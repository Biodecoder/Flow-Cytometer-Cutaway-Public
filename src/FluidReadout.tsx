import { downstreamResistance, epochAt, flowAt, lineCapacity, type Snapshot } from './engine';

export function FluidReadout({ snapshot, time = snapshot.time }: { snapshot: Snapshot; time?: number }) {
  const h = snapshot.hydraulics;
  if (!h) return null;
  const e = epochAt(h.epochs, time),
    q = flowAt(e, time);
  const flushing = e.service === 'prime' || e.service === 'rinse';
  return (
    <section className="fluid-readout" aria-label="Fluidics readings">
      <h3>Fluidics manifold</h3>
      <dl>
        <div>
          <dt>Before filter</dt>
          <dd>{e.pressure.toFixed(2)} rel.</dd>
        </div>
        <div>
          <dt>After filter</dt>
          <dd>{(q.sheath * downstreamResistance).toFixed(2)} rel.</dd>
        </div>
        <div>
          <dt>Sheath flow</dt>
          <dd>{q.sheath.toFixed(2)} units</dd>
        </div>
        <div>
          <dt>Sample flow</dt>
          <dd>{q.sample.toFixed(2)} units</dd>
        </div>
      </dl>
      <p>
        {e.service === 'acquire' ? 'Sample valve open' : 'Sample valve closed'}
        {flushing && ' · diverting to waste'}
        {flushing && time === snapshot.time && ' · ' + Math.round((100 * h.filled) / lineCapacity) + '% filled'}
      </p>
    </section>
  );
}
