import { useMemo, useState } from 'react';
import {
  CHANNELS,
  PARAMETERS,
  TUBES,
  gateMembership,
  validateAnalysis,
  type AnalysisConfig,
  type Gate,
  type Geometry,
  type Parameter,
} from '../engine';
import type { Point } from './Plot';
type Props = {
  analysis: AnalysisConfig;
  points: Point[];
  locked: boolean;
  onApply: (config: AnalysisConfig) => void;
  onPreview: (gate: Gate) => void;
};
function bounds(kind: Geometry['kind'], x: Parameter, y: Parameter): Geometry {
  if (kind === 'range') return { kind, x, min: 0, max: 100 };
  if (kind === 'rectangle') return { kind, x, y, xMin: 0, xMax: 100, yMin: 0, yMax: 100 };
  return {
    kind,
    x,
    y,
    vertices: [
      [0, 0],
      [100, 0],
      [50, 100],
    ],
  };
}
export function Gates({ analysis, points, locked, onApply, onPreview }: Props) {
  const [draft, setDraft] = useState(() => structuredClone(analysis)),
    [id, setId] = useState(analysis.gates[0]?.id ?? '');
  const [medianCh, setMedianCh] = useState<(typeof CHANNELS)[number]>('V450');
  const gate = draft.gates.find((g) => g.id === id) ?? draft.gates[0],
    g = gate?.geometry;
  const errors = validateAnalysis(draft);
  const stats = useMemo(() => {
    let parent = 0;
    const v: number[] = [];
    if (gate)
      for (const p of points) {
        const m = gateMembership(p.values, draft.gates);
        if (!gate.parentId || m.includes(gate.parentId)) parent++;
        if (m.includes(gate.id)) v.push(p.values[medianCh]);
      }
    v.sort((a, b) => a - b);
    const i = Math.floor(v.length / 2);
    return {
      parent,
      n: v.length,
      median: v.length ? (v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2) : null,
    };
  }, [points, draft, gate, medianCh]);
  if (!gate || !g) return null;
  function modify(patch: Partial<Gate>) {
    const a = { ...gate, ...patch };
    setDraft({ ...draft, gates: draft.gates.map((o) => (o.id === id ? a : o)) });
    onPreview(a);
  }
  const geom = (patch: Partial<Geometry>) => modify({ geometry: { ...g, ...patch } as Geometry });
  return (
    <section>
      <div className="aw-bar">
        <h2>Gate editor</h2>
        <span>Revision {analysis.revision}</span>
      </div>
      <div className="aw-controls">
        <label>
          Population
          <select
            aria-label="Population"
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              onPreview(draft.gates.find((v) => v.id === e.target.value)!);
            }}
          >
            {draft.gates.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Median channel
          <select value={medianCh} onChange={(e) => setMedianCh(e.target.value as typeof medianCh)}>
            {CHANNELS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <p>
        <strong>{stats.n.toLocaleString()}</strong> in gate ·{' '}
        {stats.parent ? ((100 * stats.n) / stats.parent).toFixed(1) + '%' : '—'} of{' '}
        {stats.parent.toLocaleString()}{' '}
        {gate.parentId
          ? (draft.gates.find((v) => v.id === gate.parentId)?.name ?? 'parent')
          : 'recorded'}{' '}
        events · Median {medianCh} {stats.median?.toFixed(2) ?? '—'}
      </p>
      <fieldset disabled={locked}>
        <legend>Measurement coordinates</legend>
        <div className="aw-modes">
          <button
            disabled={draft.gates.length >= 16}
            onClick={() => {
              let serial = 1;
              while (draft.gates.some((o) => o.id === 'population-' + serial)) serial++;
              const added: Gate = {
                id: 'population-' + serial,
                name: 'Population ' + (draft.gates.length + 1),
                parentId: null,
                geometry: bounds('range', 'V450', 'B530'),
              };
              setDraft({ ...draft, gates: [...draft.gates, added] });
              setId(added.id);
              onPreview(added);
            }}
          >
            Add population
          </button>
          <button
            disabled={draft.gates.length <= 1 || draft.gates.some((o) => o.parentId === gate.id)}
            onClick={() => {
              const remaining = draft.gates.filter((o) => o.id !== id),
                routes = { ...draft.routes };
              TUBES.forEach((t) => {
                if (routes[t] === id) routes[t] = null;
              });
              setDraft({ ...draft, gates: remaining, routes });
              setId(remaining[0].id);
              onPreview(remaining[0]);
            }}
          >
            Remove population
          </button>
        </div>
        <div className="aw-controls">
          <label>
            Population name
            <input value={gate.name} onChange={(e) => modify({ name: e.target.value })} />
          </label>
          <label>
            Parent
            <select
              value={gate.parentId ?? ''}
              onChange={(e) => modify({ parentId: e.target.value || null })}
            >
              <option value="">All events</option>
              {draft.gates
                .filter((v) => v.id !== id)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Shape
            <select
              value={g.kind}
              onChange={(e) =>
                modify({
                  geometry: bounds(
                    e.target.value as Geometry['kind'],
                    g.x,
                    g.kind === 'range' ? (g.x === 'B530' ? 'V450' : 'B530') : g.y
                  ),
                })
              }
            >
              {['range', 'rectangle', 'polygon'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {(['x', ...(g.kind === 'range' ? [] : ['y'])] as ('x' | 'y')[]).map((axis) => (
            <label key={axis}>
              {axis.toUpperCase()} channel
              <select
                value={axis === 'x' ? g.x : g.kind !== 'range' ? g.y : ''}
                onChange={(e) => geom({ [axis]: e.target.value })}
              >
                {PARAMETERS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          ))}
          {g.kind !== 'polygon' &&
            (g.kind === 'range' ? ['min', 'max'] : ['xMin', 'xMax', 'yMin', 'yMax']).map((k) => (
              <label key={k}>
                {
                  {
                    min: 'Minimum',
                    max: 'Maximum',
                    xMin: 'X minimum',
                    xMax: 'X maximum',
                    yMin: 'Y minimum',
                    yMax: 'Y maximum',
                  }[k]
                }
                <input
                  type="number"
                  step="any"
                  value={
                    Number.isFinite((g as unknown as Record<string, number>)[k])
                      ? (g as unknown as Record<string, number>)[k]
                      : ''
                  }
                  onChange={(e) => geom({ [k]: e.target.valueAsNumber })}
                />
              </label>
            ))}
          {g.kind === 'polygon' &&
            g.vertices.map((v, i) =>
              v.map((a, j) => (
                <label key={i + '-' + j}>
                  Vertex {i + 1} {j ? 'Y' : 'X'}
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(a) ? a : ''}
                    onChange={(e) => {
                      const vs = structuredClone(g.vertices);
                      vs[i][j] = e.target.valueAsNumber;
                      geom({ vertices: vs });
                    }}
                  />
                </label>
              ))
            )}
        </div>
        {g.kind === 'polygon' && (
          <div className="aw-modes">
            <button
              disabled={g.vertices.length >= 12}
              onClick={() => {
                const first = g.vertices[0],
                  last = g.vertices[g.vertices.length - 1];
                geom({
                  vertices: [...g.vertices, [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2]],
                });
              }}
            >
              Add vertex
            </button>
            <button
              disabled={g.vertices.length <= 3}
              onClick={() => geom({ vertices: g.vertices.slice(0, -1) })}
            >
              Remove last vertex
            </button>
          </div>
        )}
        <div className="aw-controls">
          {TUBES.map((t) => (
            <label key={t}>
              {t} route
              <select
                value={draft.routes[t] ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, routes: { ...draft.routes, [t]: e.target.value || null } })
                }
              >
                <option value="">Unassigned</option>
                {draft.gates
                  .filter((v) => !draft.gates.some((c) => c.parentId === v.id))
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        {errors.length > 0 && <p role="alert">{errors.join(' ')}</p>}
        <button
          className="aw-primary"
          disabled={!!errors.length || JSON.stringify(draft) === JSON.stringify(analysis)}
          onClick={() => onApply({ ...draft, revision: analysis.revision + 1 })}
        >
          Apply to future events
        </button>
      </fieldset>
    </section>
  );
}
