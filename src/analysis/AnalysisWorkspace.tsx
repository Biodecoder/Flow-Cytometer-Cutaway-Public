import { ArchivedTrace } from './ArchivedTrace';
import { ParticleAccounting } from '../PhysicsBench';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  TUBES,
  measuredValues,
  type AnalysisConfig,
  type Gate,
  type LabEvent,
  type Snapshot,
} from '../engine';
import { makeRun, parseRun, type RunFile } from '../data/session';
import { listRuns, loadRun, storeRun, type RunSummary } from '../data/archive';
import { downloadRun } from '../data/files';
import { Gates } from './Gates';
import { Plot } from './Plot';
import { Inspector, Ledger } from './Inspector';
import './analysis.css';
export interface AnalysisWorkspaceProps {
  snapshot: Snapshot;
  events: LabEvent[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onApply: (analysis: AnalysisConfig) => void;
  sealed: boolean;
  section?: 'analysis' | 'runs';
}
export function AnalysisWorkspace({
  snapshot,
  events,
  selectedId,
  onSelect,
  onApply,
  sealed,
  section = 'analysis',
}: AnalysisWorkspaceProps) {
  const [archive, setArchive] = useState<RunFile | null>(null),
    [archiveId, setArchiveId] = useState<number | null>(null);
  const [library, setLibrary] = useState<RunSummary[]>([]),
    [message, setMessage] = useState(''),
    [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<Gate>();
  const importer = useRef<HTMLInputElement>(null);
  const s = archive?.snapshot ?? snapshot,
    recorded = useMemo(() => archive?.events ?? events.filter((e) => e.measured), [archive, events]);
  const selected = archive ? archiveId : selectedId,
    choose = archive ? setArchiveId : onSelect;
  const points = useMemo(
    () =>
      recorded.map((event) => ({
        event,
        values: event.record?.values ?? measuredValues(event, s.analysis.compensation),
      })),
    [recorded, s.analysis.compensation]
  );
  useEffect(() => {
    if (section === 'runs')
      listRuns()
        .then(setLibrary)
        .catch((e) => setMessage('Local storage unavailable. ' + String(e)));
  }, [section]);
  const file = () => archive ?? makeRun(snapshot, events);
  const open = (run: RunFile) => {
    setArchive(run);
    setArchiveId(run.events[0]?.id ?? null);
    setPreview(undefined);
    setMessage('');
  };
  return (
    <div className="aw">
      {archive && (
        <div className="aw-notice">
          <strong>Reviewing saved {archive.snapshot.sample ?? ''} run</strong>
          <span>{new Date(archive.savedAt).toLocaleString()}</span>
          <button
            onClick={() => {
              setArchive(null);
              setPreview(undefined);
            }}
          >
            Return to live run
          </button>
        </div>
      )}
      {section === 'runs' && (
        <section>
          <div className="aw-bar">
            <h2>Run files</h2>
            <span>Local archive</span>
          </div>
          <p>
            {archive || sealed ? 'Completed acquisition' : 'Current acquisition'} ·{' '}
            {recorded.length.toLocaleString()} measured events · Seed {s.seed}
          </p>
          <div className="aw-modes">
            <button
              className="aw-primary"
              disabled={(!sealed && !archive) || saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const run = file();
                  await storeRun(run);
                  setLibrary(await listRuns());
                  setMessage('Saved ' + run.events.length.toLocaleString() + ' events in this browser.');
                } catch (e) {
                  setMessage(String(e));
                } finally {
                  setSaving(false);
                }
              }}
            >
              Save completed run
            </button>
            {(['fcs', 'csv', 'json'] as const).map((k) => (
              <button
                key={k}
                disabled={!recorded.length || (!sealed && !archive)}
                onClick={() => {
                  try {
                    downloadRun(file(), k);
                    setMessage(k.toUpperCase() + ' exported.');
                  } catch (e) {
                    setMessage(String(e));
                  }
                }}
              >
                Export {k.toUpperCase()}
              </button>
            ))}
            <button onClick={() => importer.current?.click()}>Open run JSON</button>
            <input
              aria-label="Import simulator JSON"
              hidden
              ref={importer}
              type="file"
              accept=".json,application/json"
              onChange={async (ev) => {
                const f = ev.target.files?.[0];
                ev.target.value = '';
                if (f)
                  try {
                    open(parseRun(await f.text()));
                  } catch (e) {
                    setMessage(String(e));
                  }
              }}
            />
          </div>
          {!sealed && !archive && (
            <p>Finish acquisition and allow droplets to arrive before saving or exporting.</p>
          )}
          <p role="status">{message}</p>
          <h3>Saved in this browser</h3>
          {!library.length && <p>No saved runs yet.</p>}
          {library.map((r) => (
            <div className="aw-library-row" key={r.id}>
              <div>
                <b>
                  {r.sample ?? 'Sample'} · {r.count.toLocaleString()} events
                </b>
                <br />
                {new Date(r.savedAt).toLocaleString()}
                {r.delayPeriods !== undefined && (r.delayPeriods ? ' · One period late' : ' · Calibrated charge')}
              </div>
              <button
                onClick={async () => {
                  try {
                    open(await loadRun(r.id));
                  } catch (e) {
                    setMessage(String(e));
                  }
                }}
              >
                Reopen
              </button>
            </div>
          ))}
        </section>
      )}
      {(section === 'analysis' || archive) && (
        <>
          <div className="aw-counts">
            {[
              ...TUBES.map((t) => [t, s.tubeCounts[t]]),
              ['Waste', s.waste],
              ...(s.counts?.missedMeasurements ? [['Missed aperture', s.counts.missedMeasurements]] : []),
              ['Conflicts', s.conflicts],
              ['Pending', s.pending],
            ].map(([label, v]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{Number(v).toLocaleString()}</strong>
              </div>
            ))}
          </div>
          <ParticleAccounting s={s} />
          <div className="aw-columns">
            <Plot
              points={points}
              gate={preview ?? s.analysis.gates[0]}
              selected={selected}
              onSelect={choose}
            />
            <div>
              <Inspector event={recorded.find((e) => e.id === selected)} s={s} />
              {archive && recorded.some((e) => e.id === selected) && (
                <ArchivedTrace
                  key={archive.id + '-' + selected}
                  s={s}
                  passengers={archive.otherParticles?.filter((p) => p.measurementId === selected)}
                  droplets={archive.droplets}
                  particle={recorded.find((e) => e.id === selected)!}
                />
              )}
            </div>
          </div>
          <Gates
            key={(archive?.id ?? 'live') + '-' + s.analysis.revision + '-' + s.instrument.revision}
            analysis={s.analysis}
            points={points}
            locked={!!archive || sealed}
            onApply={onApply}
            onPreview={setPreview}
          />
          <Ledger events={recorded} selected={selected} onSelect={choose} />
        </>
      )}
    </div>
  );
}
