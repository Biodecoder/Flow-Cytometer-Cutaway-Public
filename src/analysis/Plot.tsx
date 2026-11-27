import { useMemo, useState } from 'react';
import { CHANNELS, type Gate, type LabEvent, type Measurements, type Parameter } from '../engine';
export interface Point {
  event: LabEvent;
  values: Measurements;
}
const colors: Record<string, string> = {
  T1: '#00695d',
  T2: '#814893',
  T3: '#a64b16',
  T4: '#2352b1',
  waste: '#68716f',
  reject: '#9a3935',
};
const modes = ['Scatter', 'Singlets', 'Histogram', 'Density'] as const;
export function Plot({
  points,
  gate,
  selected,
  onSelect,
}: {
  points: Point[];
  gate?: Gate;
  selected: number | null;
  onSelect: (id: number) => void;
}) {
  const [mode, setMode] = useState<(typeof modes)[number]>('Scatter');
  const [channel, setChannel] = useState<Parameter>('V450'),
    [other, setOther] = useState<Parameter>('B530');
  const hist = mode === 'Histogram',
    density = mode === 'Density';
  const x: Parameter = mode === 'Scatter' || mode === 'Singlets' ? 'FSC-A' : channel;
  const y: Parameter = mode === 'Scatter' ? 'SSC-A' : mode === 'Singlets' ? 'FSC-H' : other;
  const W = 680,
    H = 310,
    L = 72,
    R = 20,
    T = 20,
    B = 55,
    w = W - L - R,
    h = H - T - B;
  const domain = (par: Parameter): [number, number] => {
    let lo = par.startsWith('FSC') || par.startsWith('SSC') ? 0 : -20,
      hi = 100;
    for (const p of points) {
      lo = Math.min(lo, p.values[par]);
      hi = Math.max(hi, p.values[par]);
    }
    return [Math.floor(lo / 20) * 20, Math.ceil(hi / 20) * 20];
  };
  const xd = useMemo(() => domain(x), [points, x]),
    yd = useMemo(() => domain(y), [points, y]);
  const px = (v: number) => L + (w * (v - xd[0])) / (xd[1] - xd[0]);
  const py = (v: number) => T + h - (h * (v - yd[0])) / (yd[1] - yd[0]);
  const bins = useMemo(() => {
    const a = Array.from({ length: 40 }, () => Array<number>(hist ? 1 : 24).fill(0));
    if (hist || density)
      for (const p of points) {
        const i = Math.min(39, Math.max(0, Math.floor((40 * (p.values[x] - xd[0])) / (xd[1] - xd[0]))));
        const j = hist
          ? 0
          : Math.min(23, Math.max(0, Math.floor((24 * (p.values[y] - yd[0])) / (yd[1] - yd[0]))));
        a[i][j]++;
      }
    return a;
  }, [points, hist, density, x, y, xd, yd]);
  const peak = Math.max(1, ...bins.flat());
  const stride = Math.max(1, Math.ceil(points.length / 1800)),
    marks = points.filter((_, i) => i % stride === 0);
  const current = points.find((p) => p.event.id === selected);
  const g = gate?.geometry;
  const ticks = (d: [number, number]) =>
    Array.from({ length: 5 }, (_, i) => d[0] + ((d[1] - d[0]) * i) / 4);
  function nearest(ev: React.MouseEvent<SVGSVGElement>) {
    const svg = ev.currentTarget,
      pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const m = svg.getScreenCTM();
    if (!m) return;
    const loc = pt.matrixTransform(m.inverse());
    if (loc.x < L || loc.x > W - R || loc.y < T || loc.y > H - B) return;
    let closest: Point | undefined,
      min = hist ? Infinity : 22 ** 2;
    for (const p of hist || density ? points : marks) {
      const dist = (px(p.values[x]) - loc.x) ** 2 + (hist ? 0 : (py(p.values[y]) - loc.y) ** 2);
      if (dist < min) {
        min = dist;
        closest = p;
      }
    }
    if (closest) onSelect(closest.event.id);
  }
  return (
    <section className="aw-plot">
      <div className="aw-bar">
        <h2>Population plot</h2>
        <span>{points.length.toLocaleString()} events</span>
      </div>
      <div className="aw-modes">
        {modes.map((m) => (
          <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
            {m}
          </button>
        ))}
      </div>
      {(hist || density) && (
        <div className="aw-controls">
          <label>
            Horizontal axis
            <select
              value={channel}
              onChange={(e) => {
                const c = e.target.value as Parameter;
                setChannel(c);
                if (c === other) setOther(channel);
              }}
            >
              {CHANNELS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {density && (
            <label>
              Vertical axis
              <select value={other} onChange={(e) => setOther(e.target.value as Parameter)}>
                {CHANNELS.filter((c) => c !== channel).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="aw-scroll">
        <svg
          viewBox={'0 0 ' + W + ' ' + H}
          role="img"
          aria-label={
            mode +
            ' plot of ' +
            x +
            (hist ? '' : ' and ' + y) +
            '. Select an event using the event ledger.'
          }
          onClick={nearest}
        >
          <defs>
            <clipPath id="aw-plot-area">
              <rect x={L} y={T} width={w} height={h} />
            </clipPath>
          </defs>
          {ticks(xd).map((v, i) => (
            <g key={i}>
              <path d={'M' + px(v) + ' ' + T + 'v' + h} className="aw-gridline" />
              <text x={px(v)} y={H - B + 23} textAnchor="middle">
                {Math.round(v)}
              </text>
            </g>
          ))}
          {ticks(hist ? [0, peak] : yd).map((v, i) => {
            const yy = hist ? T + h - (h * v) / peak : py(v);
            return (
              <g key={i}>
                <path d={'M' + L + ' ' + yy + 'h' + w} className="aw-gridline" />
                <text x={L - 9} y={yy + 5} textAnchor="end">
                  {Math.round(v)}
                </text>
              </g>
            );
          })}
          <g clipPath="url(#aw-plot-area)">
            {hist || density
              ? bins.map((col, i) =>
                  col.map(
                    (n, j) =>
                      n > 0 && (
                        <rect
                          key={i + '-' + j}
                          x={L + (i * w) / 40}
                          y={hist ? T + h - (h * n) / peak : T + h - ((j + 1) * h) / 24}
                          width={w / 40 - 0.3}
                          height={hist ? (h * n) / peak : h / 24}
                          fill="#1852ad"
                          opacity={hist ? 0.86 : 0.14 + (0.86 * Math.log1p(n)) / Math.log1p(peak)}
                        />
                      )
                  )
                )
              : marks.map((p) => (
                  <circle
                    key={p.event.id}
                    cx={px(p.values[x])}
                    cy={py(p.values[y])}
                    r="2.8"
                    fill={colors[p.event.record?.destination ?? 'waste']}
                    opacity=".65"
                  />
                ))}
            {g &&
              g.x === x &&
              (g.kind === 'range' ? (
                <rect
                  x={px(g.min)}
                  y={T}
                  width={Math.max(0, px(g.max) - px(g.min))}
                  height={h}
                  className="aw-gate"
                />
              ) : (
                !hist &&
                g.y === y &&
                (g.kind === 'rectangle' ? (
                  <rect
                    x={px(g.xMin)}
                    y={py(g.yMax)}
                    width={Math.max(0, px(g.xMax) - px(g.xMin))}
                    height={Math.max(0, py(g.yMin) - py(g.yMax))}
                    className="aw-gate"
                  />
                ) : (
                  <polygon
                    points={g.vertices.map(([a, b]) => px(a) + ',' + py(b)).join(' ')}
                    className="aw-gate"
                  />
                ))
              ))}
            {current &&
              (hist ? (
                <line
                  x1={px(current.values[x])}
                  x2={px(current.values[x])}
                  y1={T}
                  y2={T + h}
                  stroke="#111"
                  strokeWidth="2"
                />
              ) : (
                <circle
                  cx={px(current.values[x])}
                  cy={py(current.values[y])}
                  r="7"
                  fill="none"
                  stroke="#111"
                  strokeWidth="2.5"
                />
              ))}
          </g>
          <text x={L + w / 2} y={H - 5} textAnchor="middle">
            {x}
            {hist || density ? ' · compensated' : ''}
          </text>
          <text transform={'translate(19 ' + (T + h / 2) + ') rotate(-90)'} textAnchor="middle">
            {hist ? 'Event count' : y + (density ? ' · compensated' : '')}
          </text>
        </svg>
      </div>
      {!points.length && <p>Run the sample to populate this plot.</p>}
      {!hist && !density && points.length > marks.length && (
        <p>
          {marks.length.toLocaleString()} points displayed. Statistics use all{' '}
          {points.length.toLocaleString()} events.
        </p>
      )}
      {!hist && !density && (
        <div className="aw-legend">
          {Object.entries(colors).map(([n, c]) => (
            <span key={n}>
              <i style={{ background: c }} />
              {n}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
