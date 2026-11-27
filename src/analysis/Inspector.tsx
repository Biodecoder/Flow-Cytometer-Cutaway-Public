import { useState } from 'react';
import { CHANNELS, pulseFor, type Detector, type LabEvent, type Snapshot } from '../engine';
export function Inspector({ event, s }: { event?: LabEvent; s: Snapshot }) {
  const [det, setDet] = useState<Detector>('FSC');
  if (!event)
    return (
      <section>
        <h2>Event inspector</h2>
        <p>Select a plot point or ledger entry to inspect its pulse and route.</p>
      </section>
    );
  const p = pulseFor(event, det),
    rec = event.record,
    peak = Math.max(20, p.height, det === 'FSC' ? s.threshold : 0);
  const xx = (i: number) => 10 + (i / Math.max(1, p.samples.length - 1)) * 500,
    yy = (v: number) => 104 - (96 * v) / peak;
  const gates = s.revisions.find((r) => r.revision === rec?.revision)?.gates ?? [];
  return (
    <section>
      <div className="aw-bar">
        <h2>Event #{event.id}</h2>
        <span>{event.arrived ? 'Arrived' : rec ? 'Committed' : 'Measured'}</span>
      </div>
      {event.transit && (
        <p>
          Particle {event.id} · Measurement M{event.measurementId} · Drop D{event.droplet?.id} ·
          Requested {event.record?.destination ?? 'pending'} · Charged{' '}
          {event.droplet?.charge ?? 'pending'} · Physical arrival{' '}
          {event.arrived ? event.droplet?.outlet : 'pending'}
          {event.addressedDrop && <> · Command addressed D{event.addressedDrop.id} · Applied charge {event.addressedDrop.charge ?? 'pending'}</>}
        </p>
      )}
      <label>
        Detector pulse{' '}
        <select value={det} onChange={(e) => setDet(e.target.value as Detector)}>
          {['FSC', 'SSC', ...CHANNELS].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <svg viewBox="0 0 520 116" role="img" aria-label={det + ' sampled pulse'}>
        <rect
          x={xx(Math.max(0, p.start))}
          y="3"
          width={Math.max(0, xx(p.end) - xx(Math.max(0, p.start)))}
          height="101"
          fill="#e0ebfb"
        />
        {det === 'FSC' && (
          <line
            x1="10"
            x2="510"
            y1={yy(s.threshold)}
            y2={yy(s.threshold)}
            stroke="#9e652d"
            strokeDasharray="5 3"
          />
        )}
        <polyline
          points={p.samples.map((v, i) => xx(i) + ',' + yy(v)).join(' ')}
          fill="none"
          stroke="#215bc0"
          strokeWidth="3"
        />
        <circle cx={xx(p.peakIndex)} cy={yy(p.height)} r="4" fill="#153a77" />
      </svg>
      <p>
        Area <b>{p.area.toFixed(2)}</b> · Height <b>{p.height.toFixed(2)}</b> · Width{' '}
        <b>{p.width.toFixed(2)}</b>
      </p>
      <p>
        Integration samples {p.start < 0 ? '—' : p.start + '–' + p.end} · Peak sample {p.peakIndex}
        {det === 'FSC' ? ' · FSC-H trigger ' + s.threshold : ''}
      </p>
      <dl className="aw-facts">
        {[
          ['405 nm intercept', event.violetAt],
          ['488 nm intercept', event.blueAt],
          ['Sort decision', event.decisionAt],
          ['Breakoff', event.chargeAt],
          ['Arrival', event.arriveAt],
        ].map(([label, t]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{s.time >= Number(t) ? Number(t).toFixed(3) + ' s' : 'Pending'}</dd>
          </div>
        ))}
      </dl>
      <p>
        <b>{rec?.destination ?? 'Awaiting decision'}</b>{' '}
        {rec && '· ' + rec.reason + ' · Revision ' + rec.revision}
      </p>
      {rec && (
        <p>
          Matched gates ·{' '}
          {rec.matchedGateIds.map((id) => gates.find((g) => g.id === id)?.name ?? id).join(' → ') ||
            'None'}
        </p>
      )}
    </section>
  );
}
export function Ledger({
  events,
  selected,
  onSelect,
}: {
  events: LabEvent[];
  selected: number | null;
  onSelect: (id: number) => void;
}) {
  const [page, setPage] = useState(0),
    [search, setSearch] = useState('');
  const source = search ? events.filter((o) => String(o.id) === search) : events,
    max = Math.max(0, Math.ceil(source.length / 12) - 1),
    cur = Math.min(page, max),
    rows = source.slice(cur * 12, cur * 12 + 12);
  return (
    <section>
      <div className="aw-bar">
        <h2>Event ledger</h2>
        <span>{events.length.toLocaleString()} measured</span>
      </div>
      <label>
        Find event ID{' '}
        <input
          type="search"
          inputMode="numeric"
          placeholder="Event number"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
      </label>
      <div className="aw-scroll">
        <table>
          <thead>
            <tr>
              {[
                'Event',
                'Time (s)',
                'FSC-A',
                'SSC-A',
                'Revision',
                'Gate request',
                'Physical arrival',
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} data-selected={e.id === selected}>
                <td>
                  <button aria-pressed={e.id === selected} onClick={() => onSelect(e.id)}>
                    #{e.id}
                  </button>
                </td>
                <td>{e.blueAt.toFixed(3)}</td>
                <td>{e.raw['FSC-A'].toFixed(1)}</td>
                <td>{e.raw['SSC-A'].toFixed(1)}</td>
                <td>{e.record?.revision ?? '—'}</td>
                <td>{e.record?.destination ?? 'Pending'}</td>
                <td>
                  {e.arrived ? (e.droplet?.outlet ?? e.record?.destination ?? 'waste') : 'In transit'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>{search ? 'No matching event.' : 'Waiting for the first measured event.'}</p>}
      {max > 0 && (
        <div className="aw-modes">
          <button disabled={!cur} onClick={() => setPage(cur - 1)}>
            Previous
          </button>
          <span>
            Page {cur + 1} of {max + 1}
          </span>
          <button disabled={cur === max} onClick={() => setPage(cur + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  );
}
