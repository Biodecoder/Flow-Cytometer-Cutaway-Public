import { FluidReadout } from './FluidReadout';
import { PhysicsLens } from './PhysicsLens';
import { JetInspector } from './JetInspector';
import {
  TraceFacts,
  RepeatControls,
  PairComparison,
  ParticleAccounting,
  type Pair,
} from './PhysicsBench';
import { makeRun } from './data/session';
import { storeRun } from './data/archive';
import type { Change } from './engine';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icons';
import { unrecordedReason, type Detector, type LabEvent, type Snapshot } from './engine';
import { useLab } from './useLab';
import { destination, fmtTime, playRecordedTrace, TRACE_PLAYBACK_SPEED, readable, stageIndex, stageNames, stageTimes, traceEnd } from './trace';
import { presets, type Preset, type View, type Layers } from './scene/views';
import { RateTrace } from './RateTrace';
import { TracePoint } from './TracePoint';
import { Telemetry } from './Telemetry';
import { Setup } from './Setup';

const InstrumentScene = lazy(() =>
  import('./scene/InstrumentScene').then((m) => ({ default: m.InstrumentScene }))
);
const Analysis = lazy(() =>
  import('./analysis/AnalysisWorkspace').then((m) => ({ default: m.AnalysisWorkspace }))
);
type Page = 'Instrument' | 'Analysis' | 'Runs';
const statusName: Record<Snapshot['status'], string> = {
  priming: 'Priming fluidics',
  ready: 'System ready',
  running: 'Acquiring',
  paused: 'Paused',
  draining: 'Finishing run',
  finished: 'Run complete',
  fault: 'Fluidics fault',
  standby: 'Standby',
};
const sampleName: Record<string, string> = {
  beads: 'Calibration beads',
  aj01: 'AJ01 benchmark beads',
  mixed: 'Mixed population',
  doublets: 'Doublet-rich sample',
};
const partInfo: Record<string, string> = {
  Chassis: 'The enclosure locates the flow cell, optical bench and collection train on one rigid base.',
  'Access cover':
    'The service cover encloses the optical bench. Switch to Cutaway to inspect the internal assemblies.',
  'Sample loader':
    'The lift presents a sample tube to the probe. The fluid line leads up to the sheath focusing chamber.',
  'Fluidics manifold':
    'Valves carry sample and sheath to the cuvette. Liquid levels and intake respond to the flow setting.',
  'Flow cell':
    'Sheath fluid narrows the sample core. Each particle crosses the violet beam, then the blue beam.',
  'Laser bench':
    'The 405 nm and 488 nm sources excite different fluorescent signals at two positions along the stream.',
  'Detection optics':
    'The collection objective, dichroics and filters separate scattered and emitted light into detector channels.',
  Digitizer:
    'Detector pulses are sampled here. The sampled height, area and width form the event measurements.',
  'Collection chamber':
    'The charge contact acts at breakoff. The plates accelerate each charged drop sideways before it coasts to the collection plane.',
};
function SmallButton({
  icon,
  label,
  onClick,
  children,
  selected,
  disabled,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  children?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={'tool-button' + (selected ? ' is-active' : '')}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}
function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(media.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return reduced;
}
function stageDetail(e: LabEvent, measurement: LabEvent | null, stage: number, lasers: { violet: boolean; blue: boolean }) {
  const dest = destination(e),
    d = e.droplet,
    r = (measurement ?? e).record;
  if (stage === 0) return 'The probe has taken up this particle from the loaded sample tube.';
  if (stage === 1)
    return 'Sheath and sample flow set the width of the core and this particle’s position inside it.';
  if (stage === 2 && !lasers.violet) return 'The particle passes the 405 nm intercept with violet excitation off.';
  if (stage === 3 && !lasers.blue) return 'The particle passes the 488 nm intercept with blue excitation off.';
  if (stage === 2)
    return 'The particle crosses the 405 nm beam. Its offset from the beam center changes the excitation reaching V450 and V525.';
  if (stage === 3)
    return 'The particle crosses the 488 nm beam. The digitizer waits for the FSC excursion to close before recording a measurement.';
  if (stage === 4)
    return r
      ? (measurement && measurement.id !== e.id ? 'Shared measurement M' : 'M') +
          e.measurementId +
          ' requested ' +
          r.destination.toUpperCase() +
          ' · ' +
          readable(r.reason) +
          ' · Gate revision ' +
          r.revision +
          '.'
      : e.measurementId
        ? 'The particle shares measurement M' + e.measurementId + ' and has no separate gate request.'
        : unrecordedReason(e) + '. No gate request was recorded.';
  const addressed = e.addressedDrop;
  if (stage >= 5 && d && addressed && addressed.id !== d.id) {
    const contents = addressed.occupants.length ? 'carrying ' + addressed.occupants.join(', ') : 'empty';
    if (stage === 5) return 'D' + d.id + ' carries particle ' + e.id + ' · Charge ' + d.charge +
      '. M' + e.id + ' requested ' + r?.destination + ' for D' + addressed.id + ' (' + contents + ') · Charge ' + addressed.charge + '.';
    return 'Arrived at ' + dest.toUpperCase() + ' in D' + d.id + '. D' + addressed.id + ' (' + contents +
      ') arrived at ' + addressed.arrival?.outlet.toUpperCase() + '.';
  }
  if (stage === 5)
    return d
      ? 'Droplet D' +
          d.id +
          ' contains particle' +
          (d.occupants.length === 1 ? ' ' : 's ') +
          d.occupants.join(', ') +
          '. ' +
          d.requests.map((r) => 'M' + r.measurementId + ' requested ' + r.destination).join(' · ') +
          ' · ' +
          readable(d.reason) +
          ' · Charge ' +
          d.charge +
          ' · Heading to ' +
          dest.toUpperCase() +
          '.'
      : 'Droplet in deflection.';
  return (
    'Arrived at ' +
    (dest==='miss' && d?.impact ? (d.impact.contact==='rim strike'?'catch tray (rim strike)':'catch tray') : dest.toUpperCase()) +
    ' · ' +
    readable(d?.reason ?? r?.reason ?? 'untriggered') +
    (r ? ' · Gate revision ' + r.revision : '') +
    '.'
  );
}
function TraceStrip({
  lasers,
  cell,
  time,
  auto,
  replaying,
  reduced,
  onFollow,
  onAuto,
  onStep,
  onReplay,
  onPlot,
  recent,
  measurement,
}: {
  lasers: { violet: boolean; blue: boolean };
  measurement: LabEvent | null;
  recent: LabEvent[];
  cell: LabEvent | null;
  time: number;
  auto: boolean;
  replaying: boolean;
  reduced: boolean;
  onFollow: () => void;
  onAuto: () => void;
  onStep: () => void;
  onReplay: () => void;
  onPlot: () => void;
}) {
  const idx = cell ? stageIndex(cell, time) : -1;
  return (
    <section className="trace-section" aria-labelledby="trace-title">
      <div className="trace-heading">
        <div className="trace-title">
          <span className="feature-icon">
            <Icon name="route" size={24} />
          </span>
          <div>
            <h2 id="trace-title">Cell trace</h2>
            <p>
              {cell
                ? 'Cell ' +
                  String(cell.id).padStart(4, '0') +
                  ' · ' +
                  stageNames[idx] +
                  (replaying ? ' · Replay' : '')
                : 'Follow one particle from sample intake to its collection tube.'}
            </p>
          </div>
        </div>
        <div className="trace-actions">
          {!cell ? (
            <button className="trace-primary" onClick={onFollow}>
              <Icon name="crosshair" />
              Follow one cell
            </button>
          ) : (
            <>
              {idx < 6 ? (
                <>
                  <button onClick={onAuto} disabled={reduced && replaying}>
                    <Icon name={auto ? 'pause' : 'play'} size={16} />
                    {auto ? 'Pause trace' : 'Play trace'}
                  </button>
                  <button className="trace-primary" onClick={onStep}>
                    Next stage
                    <Icon name="seek" size={16} />
                  </button>
                </>
              ) : (
                <button onClick={onReplay}>
                  <Icon name="replay" size={17} />
                  Replay cell
                </button>
              )}
              {(measurement?.measured || cell.measured) && idx >= 4 && (
                <button onClick={onPlot}>
                  <Icon name="analysis" size={17} />
                  Inspect point
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <ol className="trace-stages" aria-label="Cell transit stages">
        {stageNames.map((name, i) => (
          <li
            key={name}
            className={i === idx ? 'current' : i < idx ? 'done' : ''}
            aria-current={i === idx ? 'step' : undefined}
          >
            <span className="trace-node">{i < idx ? <Icon name="check" size={13} /> : i + 1}</span>
            <span>{name}</span>
          </li>
        ))}
      </ol>
      {cell && <TraceFacts cell={cell} measurement={measurement} time={time} />}
      {cell && (
        <div className="trace-evidence">
          <p className="stage-note" role="status">
            <b>{stageNames[idx]}.</b> {stageDetail(cell, measurement, idx, lasers)}
          </p>
          <TracePoint cell={cell} measurement={measurement} time={time} recent={recent} onInspect={onPlot} />
        </div>
      )}
    </section>
  );
}
export function App() {
  const lab = useLab(),
    s = lab.snapshot;
  const [page, setPage] = useState<Page>('Instrument'),
    [setup, setSetup] = useState(false),
    [view, setView] = useState<View>('Cutaway');
  const [preset, setPreset] = useState<Preset>('Overview'),
    [zoom, setZoom] = useState(1),
    [reset, setReset] = useState(0);
  const [hatchOpen, setHatchOpen] = useState(false);
  const [part, setPart] = useState(''),
    [layersOpen, setLayersOpen] = useState(false),
    [low, setLow] = useState(false);
  const [layers, setLayers] = useState<Layers>({
      fluid: true,
      beams: true,
      emission: true,
      labels: false,
    }),
    [channel, setChannel] = useState<Detector>('FSC');
  const [trackCamera, setTrackCamera] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null),
    [auto, setAuto] = useState(false),
    [replay, setReplay] = useState<number | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [repeatBusy, setRepeatBusy] = useState(false),
    [repeatError, setRepeatError] = useState('');
  const queued = useRef<Pair | null>(null);
  const repeatTarget = useRef<number | null>(null);
  const pendingFollow = useRef(false),
    previousSpeed = useRef<number | null>(null),
    layersPanel = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion(),
    cell = selectedId !== null ? (lab.store.current.get(selectedId) ?? null) : null;
  const measurement = cell?.measurementId ? (lab.store.current.get(cell.measurementId) ?? null) : null;
  const repeatCell = pair ? lab.store.current.get(pair.baseline.id) ?? null : null;
  const repeatMeasurement = repeatCell?.measurementId ? lab.store.current.get(repeatCell.measurementId) ?? null : null;
  const time = replay ?? s?.time ?? 0;
  const [jetTime, setJetTime] = useState<number | null>(null);
  useEffect(() => setJetTime(null), [lab.generation, cell?.id]);
  function requestRepeat(key: Change, value: number) {
    if (!s || !cell?.arrived || !cell.transit || queued.current || repeatBusy) return;
    setRepeatError('');
    setRepeatBusy(true);
    stopAuto();
    queued.current = { baseline: structuredClone(cell), baselineMeasurement: structuredClone(measurement), key, value };
    lab.send({ type: 'finish' });
  }
  useEffect(() => {
    if (s?.status !== 'finished' || !queued.current) return;
    const q = queued.current;
    queued.current = null;
    (async () => {
      try {
        await storeRun(makeRun(s, Array.from(lab.store.current.values())));
        setPair(q);
        repeatTarget.current = q.baseline.id;
        lab.send({ type: 'repeat', key: q.key, value: q.value, particle: q.baseline });
      } catch (err) {
        setRepeatError(String(err));
      } finally {
        setRepeatBusy(false);
      }
    })();
  }, [s, lab.store, lab.send]);
  const tracedStage = cell ? stageIndex(cell, time) : 0;
  const cameraPreset =
    trackCamera && cell
      ? (
          [
            'Sample loader',
            'Flow cell',
            'Flow cell',
            'Flow cell',
            'Flow cell',
            'Collection',
            'Collection',
          ] as const
        )[tracedStage]
      : preset;
  const recent = useMemo(() => {
    if (!cell) return [];
    const last = lab.latest.current?.id ?? cell.id;
    const events: LabEvent[] = [];
    for (let id = Math.max(1, last - 127); id <= last; id++) {
      const e = lab.store.current.get(id);
      if (e) events.push(e);
    }
    return events;
  }, [cell?.id, s?.detected, lab.store]);
  useEffect(() => {
    setSelectedId(null);
    setReplay(null);
    setAuto(false);
    pendingFollow.current = false;
    previousSpeed.current = null;
    const wanted = repeatTarget.current;
    if (wanted !== null) {
      setSelectedId(wanted);
      setView('Cutaway');
      setPreset('Overview');
      setPage('Instrument');
      lab.send({ type: 'follow-birth', id: wanted });
      repeatTarget.current = null;
    } else setPair(null);
  }, [lab.generation]);
  useEffect(() => {
    if (pendingFollow.current && s?.active.length) {
      pendingFollow.current = false;
      setSelectedId(s.active[0].id);
    }
  }, [s]);
  useEffect(() => {
    if (!auto || !cell || replay !== null || !s) return;
    if ((cell.arrived && s.time >= traceEnd(cell)) || s.fault || s.status === 'finished') {
      setAuto(false);
      if (s.status === 'running') lab.send({ type: 'pause' });
      if (previousSpeed.current !== null) {
        lab.send({ type: 'speed', value: previousSpeed.current });
        previousSpeed.current = null;
      }
    }
  }, [auto, cell, replay, s, lab.send]);
  useEffect(() => {
    if (!auto || replay === null || !cell) return;
    return playRecordedTrace(replay, traceEnd(cell), setReplay, () => setAuto(false));
  }, [auto, cell?.id, replay === null]);
  useEffect(() => {
    if (!layersOpen) return;
    const click = (e: PointerEvent) => {
      if (!layersPanel.current?.contains(e.target as Node)) setLayersOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayersOpen(false);
    };
    document.addEventListener('pointerdown', click);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', click);
      document.removeEventListener('keydown', key);
    };
  }, [layersOpen]);
  const allEvents = useMemo(
    () => (page === 'Instrument' ? [] : Array.from(lab.store.current.values())),
    [page, s, lab.store]
  );
  function stopAuto() {
    setAuto(false);
    if (previousSpeed.current !== null) {
      lab.send({ type: 'speed', value: previousSpeed.current });
      previousSpeed.current = null;
    }
  }
  function choose(id: number) {
    stopAuto();
    setSelectedId(id);
    setReplay(null);
  }
  function follow() {
    if (!s) return;
    setView('Cutaway');
    setPart('');
    setPreset('Overview');
    setReplay(null);
    stopAuto();
    const active = s.active[0];
    if (active) {
      lab.send({ type: 'pause' });
      setSelectedId(active.id);
    } else if (s.status === 'finished' || s.status === 'standby') {
      const first = lab.store.current.values().next().value;
      if (first) {
        setSelectedId(first.id);
        setReplay(first.bornAt);
      }
    } else {
      pendingFollow.current = true;
      lab.send({ type: 'step' });
    }
  }
  function next() {
    if (!cell) return;
    stopAuto();
    if (replay !== null) {
      setReplay(stageTimes(cell).find((t) => t > replay + 1e-6) ?? traceEnd(cell));
    } else lab.send({ type: 'step', id: cell.id });
  }
  function playTrace() {
    if (!s || !cell) return;
    if (auto) {
      if (replay === null) lab.send({ type: 'pause' });
      stopAuto();
      return;
    }
    if (replay === null) {
      previousSpeed.current = s.speed;
      lab.send({ type: 'speed', value: TRACE_PLAYBACK_SPEED });
      lab.send({ type: 'run' });
    }
    setAuto(true);
  }
  const changePage = (p: Page) => {
    setPage(p);
    setLayersOpen(false);
    setPart('');
  };
  const unzoom = () => {
    setTrackCamera(false);
    setPreset('Overview');
    setZoom(1);
    setReset((x) => x + 1);
    setPart('');
  };
  const run = () => {
    if (!s) return;
    stopAuto();
    setReplay(null);
    if (s.status === 'finished' || s.status === 'standby') {
      setSetup(true);
      return;
    }
    lab.send({ type: ['running','draining','priming'].includes(s.status) ? 'pause' : 'run' });
  };
  const sealed = !!s && (s.status === 'finished' || (s.status === 'standby' && s.detected > 0));
  const runLabel = s?.status==='priming' ? 'Pause priming' : s?.status==='paused' && !s.primed ? 'Resume priming' :
    s?.status === 'running' || s?.status === 'draining'
      ? 'Pause run'
      : s?.status === 'paused'
        ? 'Resume run'
        : s?.status === 'finished' || s?.status === 'standby'
          ? 'New run'
          : 'Run sample';
  return (
    <div className="app-shell">
      <a className="skip" href="#main">
        Skip to workspace
      </a>
      <header className="masthead">
        <div className="mast-inner">
          <div className="brand">
            <img src={import.meta.env.BASE_URL + 'cytometer.svg'} alt="" />
            <span>Cytometry Lab</span>
          </div>
          <nav aria-label="Workspace">
            {(['Instrument', 'Analysis', 'Runs'] as const).map((p, i) => (
              <button
                key={p}
                aria-current={page === p ? 'page' : undefined}
                onClick={() => changePage(p)}
              >
                <Icon name={(['instrument', 'analysis', 'archive'] as const)[i]} size={18} />
                {p}
              </button>
            ))}
          </nav>
          <div className="mast-right">
            <span className={'state ' + (s?.fault ? 'fault' : '')} role="status">
              <i />
              {s ? statusName[s.status] : 'Starting'}
            </span>
            <span className="mast-rule" />
            <button className="setup-button" onClick={() => setSetup(true)}>
              <Icon name="settings" />
              Setup
            </button>
          </div>
        </div>
      </header>
      <main id="main">
        <div className="page-head">
          <div>
            <div className="heading-kicker">
              <span />
              Two-laser instrument
            </div>
            <h1>
              {page === 'Instrument'
                ? 'Flow cytometer'
                : page === 'Analysis'
                  ? 'Acquisition analysis'
                  : 'Run library'}
            </h1>
          </div>
          <div className="head-actions">
            {s && s.time > 0 && !sealed && (
              <button
                className="secondary-btn finish"
                onClick={() => {
                  stopAuto();
                  setReplay(null);
                  lab.send({ type: 'finish' });
                }}
              >
                <Icon name="stop" size={15} />
                Finish run
              </button>
            )}
            <button
              className="primary-btn"
              onClick={run}
              disabled={!s || !!s.fault || (!s.sample && s.status !== 'standby')}
            >
              <Icon
                name={
                  s?.status === 'running' || s?.status === 'draining'
                    ? 'pause'
                    : sealed
                      ? 'plus'
                      : 'play'
                }
                size={17}
              />
              {runLabel}
            </button>
          </div>
        </div>
        {!s ? (
          <div className="boot" role="status">
            {lab.error || 'Starting acquisition workspace…'}
          </div>
        ) : (
          <>
            {(s.fault || s.message || lab.error) && (
              <div className="run-message" role="status">
                {s.fault ? 'Fluidics fault · ' + s.fault : s.message || lab.error}
                {s.fault && <button onClick={() => setSetup(true)}>Open service controls</button>}
              </div>
            )}
            {page === 'Instrument' ? (
              <>
                <div className="instrument-grid">
                  <section className="instrument-panel" aria-label="Interactive cytometer instrument">
                    <div className="model-viewport">
                      <div className="canvas-layer">
                        <Suspense fallback={<div className="boot">Loading cutaway…</div>}>
                          <InstrumentScene
                            snapshot={s}
                            jetTime={jetTime}
                            jetDrops={lab.drops.current}
                            selected={cell}
                            time={time}
                            playback={replay !== null}
                            channel={channel}
                            hatchOpen={hatchOpen}
                            view={view}
                            preset={cameraPreset}
                            reset={reset}
                            zoom={zoom}
                            layers={layers}
                            low={low}
                            reduced={reduced}
                            onPart={setPart}
                            onSelect={choose}
                          />
                        </Suspense>
                      </div>
                      {cell && view === 'Cutaway' && !['Fluidics bay','Filter section','Injector section'].includes(cameraPreset) && (
                        <PhysicsLens
                          cell={cell}
                          measurement={measurement}
                          detector={channel}
                          lasers={s.instrument.lasers}
                          beams={layers.beams}
                          time={(['Nozzle section','Collection','Side stream','Tube mouth'].includes(cameraPreset) ? jetTime : null) ?? time}
                          view={cameraPreset}
                        />
                      )}
                      <div className="scene-bar">
                        <div className="view-options" aria-label="Instrument housing">
                          {(['Exterior', 'Cutaway', 'Exploded'] as const).map((p) => (
                            <button
                              key={p}
                              aria-pressed={view === p}
                              onClick={() => {
                                setTrackCamera(false);
                                setView(p);
                                setPart('');
                                setPreset('Overview');
                                setZoom(1);
                              }}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                        <div className="layer-wrap" ref={layersPanel}>
                          <SmallButton
                            icon="layers"
                            label="Display layers"
                            selected={layersOpen}
                            onClick={() => setLayersOpen((x) => !x)}
                          />
                          {layersOpen && (
                            <div className="layer-menu">
                              <h3>Display layers</h3>
                              {(
                                Object.entries({
                                  fluid: 'Fluid paths',
                                  beams: 'Excitation beams',
                                  emission: 'Detector path',
                                  labels: 'Part labels',
                                }) as [keyof Layers, string][]
                              ).map(([k, t]) => (
                                <label key={k}>
                                  <input
                                    type="checkbox"
                                    checked={layers[k]}
                                    onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })}
                                  />
                                  {t}
                                </label>
                              ))}
                              <label>
                                <input
                                  type="checkbox"
                                  checked={low}
                                  onChange={(e) => setLow(e.target.checked)}
                                />
                                Reduced detail
                              </label>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="viewport-bottom">
                        <label className="camera-select">
                          <Icon name="cube" size={16} />
                          <select
                            aria-label="Camera view"
                            value={cameraPreset}
                            onChange={(e) => {
                              setTrackCamera(false);
                              const p = e.target.value as Preset;
                              setPreset(p);
                              if (p === 'Detector section') setChannel('B530');
                              setZoom(1);
                              setPart('');
                              if (p !== 'Overview') setView('Cutaway');
                            }}
                          >
                            {presets.map((p) => (
                              <option key={p}>{p}</option>
                            ))}
                          </select>
                        </label>
                        {view === 'Exterior' && (
                          <button
                            className="hatch-button"
                            aria-pressed={hatchOpen}
                            onClick={() => setHatchOpen(!hatchOpen)}
                          >
                            <Icon name="layers" size={16} />
                            {hatchOpen ? 'Close hatch' : 'Open hatch'}
                          </button>
                        )}
                        <div className="camera-tools">
                          <SmallButton
                            icon="minus"
                            label="Zoom out"
                            disabled={zoom <= 0.65}
                            onClick={() => setZoom((z) => Math.max(0.65, z - 0.15))}
                          />
                          <SmallButton
                            icon="plus"
                            label="Zoom in"
                            disabled={zoom >= 2.6}
                            onClick={() => setZoom((z) => Math.min(2.6, z + 0.15))}
                          />
                          <SmallButton icon="reset" label="Reset view" onClick={unzoom} />
                        </div>
                      </div>
                      {cell && (
                        <label className="track-camera">
                          <input
                            type="checkbox"
                            checked={trackCamera}
                            onChange={(e) => {
                              setTrackCamera(e.target.checked);
                              setView('Cutaway');
                              setZoom(1);
                            }}
                          />
                          Track cell camera
                        </label>
                      )}
                      {cameraPreset === 'Flow cell' && (
                        <span className="magnify-note">Flow cell · bead and beam height enlarged 6×</span>
                      )}
                      {part && (
                        <div className="part-info">
                          <div>
                            <strong>{part}</strong>
                            <button aria-label="Close part information" onClick={() => setPart('')}>
                              <Icon name="close" size={16} />
                            </button>
                          </div>
                          <p>{partInfo[part]}</p>
                        </div>
                      )}
                    </div>
                    {view === 'Cutaway' && ['Fluidics bay','Filter section','Injector section'].includes(cameraPreset) && <FluidReadout snapshot={s} time={time}/>}
                    {(cameraPreset === 'Nozzle section' || ['Collection','Side stream','Tube mouth'].includes(cameraPreset) && s.jet?.drive !== undefined) && view === 'Cutaway' && s.jet &&
                      <JetInspector snapshot={s} records={lab.drops.current} time={time} frozen={jetTime}
                        onFreeze={setJetTime} selected={cell}
                        advance={replay === null && !['finished','standby','fault'].includes(s.status)
                          ? ticks => lab.send({type:'strobe-step',ticks}) : undefined}/>}
                    <div className="instrument-readouts">
                      <div>
                        <span>Loaded sample</span>
                        <strong className="sample-value">
                          <i />
                          {s.sample ? sampleName[s.sample] : 'No tube'}
                        </strong>
                      </div>
                      <div>
                        <span>Recorded events</span>
                        <strong>{s.detected.toLocaleString()}</strong>
                      </div>
                      <div>
                        <span>Event rate</span>
                        <div className="rate-value">
                          <strong>
                            {s.eventRate.toFixed(1)} <small>ev/s</small>
                          </strong>
                          <RateTrace
                            time={s.time}
                            events={lab.store.current}
                            lastId={lab.latest.current?.id ?? 0}
                          />
                        </div>
                      </div>
                      <div>
                        <span>Elapsed</span>
                        <strong>{fmtTime(s.time)}</strong>
                      </div>
                    </div>
                  </section>
                  <Telemetry
                    snapshot={s}
                    selected={cell}
                    measurement={measurement}
                    latest={lab.latest.current}
                    channel={channel}
                    onChannel={setChannel}
                    onFlow={(value) => lab.send({ type: 'flow', value })}
                    displayTime={time}
                  />
                </div>
                <TraceStrip
                  lasers={s.instrument.lasers}
                  measurement={measurement}
                  recent={recent}
                  cell={cell}
                  time={time}
                  auto={auto}
                  replaying={replay !== null}
                  reduced={reduced}
                  onFollow={follow}
                  onAuto={playTrace}
                  onStep={next}
                  onReplay={() => {
                    if (cell) {
                      stopAuto();
                      setReplay(cell.bornAt);
                      setView('Cutaway');
                      setAuto(!reduced);
                    }
                  }}
                  onPlot={() => {
                    if (cell?.measurementId) setSelectedId(cell.measurementId);
                    changePage('Analysis');
                  }}
                />
                {cell?.arrived && time >= traceEnd(cell) && cell.transit && (
                  <RepeatControls cell={cell} initialKey={pair?.key ?? 'delayPeriods'} busy={repeatBusy} onRepeat={requestRepeat} />
                )}
                {pair && (
                  <PairComparison
                    pair={pair}
                    current={repeatCell}
                    currentMeasurement={repeatMeasurement}
                    detector={channel}
                    time={time}
                  />
                )}
                {repeatError && <p role="alert">{repeatError}</p>}
                <ParticleAccounting s={s} />
              </>
            ) : (
              <Suspense fallback={<p>Opening data workspace…</p>}>
                <Analysis
                  section={page === 'Analysis' ? 'analysis' : 'runs'}
                  snapshot={s}
                  events={allEvents}
                  selectedId={selectedId}
                  onSelect={choose}
                  onApply={(analysis) => lab.send({ type: 'apply', analysis })}
                  sealed={sealed}
                />
              </Suspense>
            )}
            <footer className="status-footer">
              <span>
                <i className="laser-violet" />
                405 nm
                <i className="laser-blue" />
                488 nm
              </span>
              <span>
                Four fluorescence channels <b>·</b> {s.sorting ? 'Four-way sorting' : 'Analyzer mode'}
              </span>
              <span>Synthetic acquisition</span>
            </footer>
            {setup && <Setup snapshot={s} send={lab.send} onClose={() => setSetup(false)} />}
          </>
        )}
      </main>
    </div>
  );
}
