import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { pulseAtTime, type Drop, type LabEvent, type Snapshot } from '../engine';
import { FluidReadout } from '../FluidReadout';
import { JetInspector } from '../JetInspector';
import { destination, playRecordedTrace, stageIndex, stageNames, stageTimes, traceEnd } from '../trace';
import { PhysicsLens } from '../PhysicsLens';
import { SignalPlot } from '../Telemetry';
import { TraceFacts } from '../PhysicsBench';
const Scene = lazy(() =>
  import('../scene/InstrumentScene').then((m) => ({ default: m.InstrumentScene }))
);
export function ArchivedTrace({ particle, passengers = [], droplets, s }: {
  particle: LabEvent; passengers?: LabEvent[]; droplets?: Drop[]; s: Snapshot;
}) {
  const [selectedId, setSelectedId] = useState(particle.id);
  const [jetTime, setJetTime] = useState<number | null>(null);
  const [collectionView,setCollectionView]=useState<'Collection'|'Side stream'|'Tube mouth'>('Collection');
  const drops = useMemo(() => new Map(droplets?.map(d => [d.id,d])), [droplets]);
  const e = passengers.find((p) => p.id === selectedId) ?? particle;
  const [open, setOpen] = useState(false),
    [time, setTime] = useState(e.bornAt),
    [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      setReduced(q.matches);
      if (q.matches) setPlaying(false);
    };
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!playing) return;
    return playRecordedTrace(time, traceEnd(e), setTime, () => setPlaying(false));
  }, [playing, e.id]);
  const stage = stageIndex(e, time);
  const preset = stage < 1 ? 'Sample loader' : stage < 5 ? 'Flow cell' : collectionView;
  const { pulse, closed, cursor, total } = pulseAtTime(particle, 'FSC', time);
  return (
    <div className="archived-trace">
      <button
        onClick={() => {
          setOpen(!open);
          setPlaying(false);
          setJetTime(null);
          setTime(e.bornAt);
        }}
      >
        {open ? 'Close archived trace' : 'Replay archived cell'}
      </button>
      {open && (
        <>
          {s.hydraulics && <FluidReadout snapshot={s} time={time}/>}
          {passengers.length > 0 && (
            <label>
              Particle in measurement M{particle.id}
              <select value={e.id} onChange={(event) => {
                const id = Number(event.target.value);
                const next = passengers.find((p) => p.id === id) ?? particle;
                setPlaying(false);
                setJetTime(null);
                setTime(next.bornAt);
                setSelectedId(id);
              }}>
                {[particle, ...passengers].map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}
              </select>
            </label>
          )}
          <p role="status">
            Particle {e.id} · {stageNames[stage]} · {time.toFixed(3)} s
          </p>
          {stage >= 5 && s.inlet?.holderDepth !== undefined && <label>Collection camera
            <select value={collectionView} onChange={e=>setCollectionView(e.target.value as typeof collectionView)}>
              {['Collection','Side stream','Tube mouth'].map(v=><option key={v}>{v}</option>)}
            </select>
          </label>}
          <div className="archive-scene">
            <Suspense fallback={<p>Loading cutaway…</p>}>
              <Scene
                snapshot={{ ...s, active: [] }}
                selected={e}
                time={time}
                playback
                channel="FSC"
                view="Cutaway"
                preset={s.jet && jetTime !== null && s.inlet?.holderDepth === undefined ? 'Nozzle section' : preset}
                jetTime={jetTime}
                jetDrops={drops}
                reset={0}
                zoom={1}
                layers={{ fluid: true, beams: true, emission: true, labels: false }}
                low={false}
                reduced={reduced}
                hatchOpen={false}
                onPart={() => {}}
                onSelect={() => {}}
              />
            </Suspense>
            <PhysicsLens
              cell={e}
              measurement={particle}
              detector="FSC"
              lasers={s.instrument.lasers}
              beams
              time={time}
              view={preset}
            />
          </div>
          {s.jet && stage >= 5 && <JetInspector snapshot={s} records={drops} time={time}
            frozen={jetTime} onFreeze={setJetTime} selected={e}/>}
          <button
            onClick={() => {
              setJetTime(null);
              setPlaying(false);
              setTime(stageTimes(e)[(stage + 1) % 7]);
            }}
          >
            {stage === 6 ? 'Replay from sample tube' : 'Next recorded stage'}
          </button>
          {!reduced && (
            <button
              onClick={() => {
                if (time >= traceEnd(e)) setTime(e.bornAt);
                setPlaying(!playing);
              }}
            >
              {playing ? 'Pause replay' : 'Play recorded trace'}
            </button>
          )}
          <SignalPlot
            pulse={pulse}
            total={total}
            cursor={cursor}
            threshold={particle.triggerLevel ?? s.threshold}
          />
          <p>
            {pulse
              ? `FSC peak ${pulse.height.toFixed(2)} · Area ${pulse.area.toFixed(2)} · Width ${closed ? pulse.width.toFixed(2) : '—'}`
              : 'Awaiting recorded blue intercept'}
            {stage === 6 ? ' · Arrived at ' + destination(e).toUpperCase() : ''}
          </p>
          <TraceFacts cell={e} measurement={particle} time={time} />
        </>
      )}
    </div>
  );
}
