import { unrecordedReason, type LabEvent } from './engine';
import { Icon } from './Icons';

interface Props {
  cell: LabEvent;
  measurement: LabEvent | null;
  time: number;
  recent: LabEvent[];
  onInspect: () => void;
}
export function TracePoint({ cell, measurement, time, recent, onInspect }: Props) {
  const point = measurement ?? cell;
  const measured = point.measured && time + 1e-7 >= (point.measuredAt ?? point.blueAt);
  const unrecorded = !point.measured && time >= cell.decisionAt;
  const x = (value: number) => 8 + Math.max(0, Math.min(1, value / 256)) * 138;
  const y = (value: number) => 61 - Math.max(0, Math.min(1, value / 120)) * 56;
  return (
    <div className="trace-point">
      <svg
        viewBox="0 0 154 70"
        role="img"
        aria-label={
          measured
            ? 'Selected event on the forward-scatter and side-scatter plot'
            : 'No measurement yet for the selected event'
        }
      >
        <path d="M8 5v56h138M8 33h138M77 5v56" fill="none" stroke="#cbd0c5" strokeWidth="1" />
        {recent
          .filter((e) => e.measured && (e.measuredAt ?? e.blueAt) <= time && e.id !== point.id)
          .map((e) => (
            <circle
              key={e.id}
              cx={x(e.raw['FSC-A'])}
              cy={y(e.raw['SSC-A'])}
              r="1.9"
              fill="#8297a8"
              opacity=".72"
            />
          ))}
        {measured && (
          <g>
            <circle
              cx={x(point.raw['FSC-A'])}
              cy={y(point.raw['SSC-A'])}
              r="6.7"
              stroke="#ae790b"
              fill="#fff0b9"
            />
            <circle cx={x(point.raw['FSC-A'])} cy={y(point.raw['SSC-A'])} r="3" fill="#885c08" />
          </g>
        )}
      </svg>
      <div>
        <strong>{measured ? 'Recorded point · M' + point.id + (point.id !== cell.id ? ' · Particle ' + cell.id : '') : unrecorded ? unrecordedReason(cell) : 'Awaiting scatter measurement'}</strong>
        <p>
          {measured
            ? 'FSC-A ' + point.raw['FSC-A'].toFixed(2) + ' · SSC-A ' + point.raw['SSC-A'].toFixed(2)
            : unrecorded ? 'No scatter point was recorded.' : 'The point appears when the digitizer records the pulse.'}
        </p>
      </div>
      {measured && (
        <button onClick={onInspect} aria-label={'Open scatter plot for cell ' + point.id}>
          <Icon name="analysis" size={20} />
        </button>
      )}
    </div>
  );
}
