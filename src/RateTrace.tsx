import { useMemo } from 'react';
import type { LabEvent } from './engine';

export function RateTrace({
  time,
  events,
  lastId,
}: {
  time: number;
  events: Map<number, LabEvent>;
  lastId: number;
}) {
  const oldest = Math.floor(time) - 19;
  const bins = useMemo(() => {
    const counts = Array<number>(20).fill(0);
    for (let id = lastId; id > 0; id--) {
      const e = events.get(id);
      if (!e) continue;
      const bin = Math.floor(e.blueAt) - oldest;
      if (bin < 0) break;
      if (e.measured && bin < counts.length) counts[bin]++;
    }
    return counts;
  }, [oldest, events, lastId]);
  const scale = Math.max(6, ...bins);
  const pts = bins.map((n, i) => i * 4 + ',' + (20 - (n / scale) * 18)).join(' ');
  return (
    <svg
      className="rate-trace"
      viewBox="0 0 78 24"
      role="img"
      aria-label="Recorded events per simulated second over the last twenty seconds"
    >
      <path d="M0 21h77" fill="none" stroke="#cdd4c7" />
      <polyline fill="none" stroke="#476e95" strokeWidth="1.7" points={pts} />
    </svg>
  );
}
