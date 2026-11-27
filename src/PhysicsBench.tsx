import { useState } from 'react';
import {
  beamExposure,
  finalOutlet,
  pulseFor,
  unrecordedReason,
  type Change,
  type LabEvent,
  type Detector,
  type Snapshot,
} from './engine';
import fit from './engine/aj01-fit.json';
import check from './engine/aj01-acceptance.json';
import './physics.css';

const controls: Record<Change, { title: string; values: number[]; unit: string }> = {
  holderDepth: { title: 'Collection holder depth', values: [0, .3], unit: ' scene units' },
  drive: { title: 'Nozzle drive', values: [1, .4], unit: '' },
  concentration: { title: 'Particle concentration', values: [0.25, 0.5, 1, 2, 3, 4, 8, 16], unit: '×' },
  sampleFlow: { title: 'Sample flow', values: [1, 3, 6, 9, 12], unit: ' flow units' },
  delayPeriods: { title: 'Charge delay', values: [0, 1], unit: ' extra periods' },
  alignment: { title: 'Beam alignment', values: [-0.5, -0.2, 0, 0.2, 0.5], unit: ' beam radii' },
  transitSpeed: { title: 'Transit speed · fixed core', values: [1, 2], unit: '' },
  sheathFilter: { title: 'Sheath filter condition', values: [0, 1], unit: '' },
  cartridge: { title: 'B530 emission filter', values: [0, 1], unit: '' },
};
function setting(cell: LabEvent, key: Change) {
  const t = cell.transit!;
  if (key === 'sheathFilter') return t.hydraulic?.filter === 'restricted' ? 1 : 0;
  if (key === 'cartridge') return t.cartridge === '515/16' ? 1 : 0;
  if (key === 'transitSpeed') return t.sheathFlow === 3 * t.sampleFlow ? t.sampleFlow / 2 : NaN;
  if (key === 'holderDepth') return cell.droplet?.holderDepth ?? 0;
  if (key === 'drive') return t.drive ?? 1;
  return t[key];
}
function settingLabel(key: Change, v: number) {
  if (key === 'sheathFilter') return v ? 'Partially restricted' : 'Fresh filter · prime to waste';
  if (key === 'cartridge') return v ? '515/16 nm' : '530/24 nm';
  if (key === 'transitSpeed') return Number.isFinite(v) ? v + '× · sample ' + 2*v + ' / sheath ' + 6*v : 'Custom flow';
  if (key === 'holderDepth') return v ? 'Forward by 0.30' : 'Centered';
  if (key === 'drive') return v === 1 ? 'Stable drive' : 'Weak drive';
  if (key === 'delayPeriods') return v === 0 ? 'Calibrated' : 'One period late';
  return v + controls[key].unit;
}
export interface Pair {
  baseline: LabEvent;
  baselineMeasurement: LabEvent | null;
  key: Change;
  value: number;
}
export function TraceFacts({ cell, measurement, time }: { cell: LabEvent; measurement?: LabEvent | null; time: number }) {
  const t = cell.transit;
  if (!t) return null;
  const charge = time + 1e-7 >= cell.chargeAt && cell.droplet?.charge != null;
  const leader = measurement ?? (cell.measured ? cell : null);
  const acquired = time >= (leader?.measuredAt ?? cell.decisionAt);
  const decided = time >= (leader?.decisionAt ?? cell.decisionAt);
  return (
    <dl className="physics-facts">
      <div>
        <dt>Core radius</dt>
        <dd>
          {t.coreRadius.toFixed(3)} <small>relative</small>
        </dd>
      </div>
      <div>
        <dt>Transit velocity</dt>
        <dd>{t.velocity.toFixed(2)}×</dd>
      </div>
      {t.hydraulic && time >= cell.blueAt && <div><dt>Flow at blue crossing</dt><dd>{t.hydraulic.blue.sample.toFixed(2)} sample · {t.hydraulic.blue.sheath.toFixed(2)} sheath</dd></div>}
      {t.model === 4 && <div><dt>Recorded B530 cartridge</dt><dd>{t.cartridge} nm</dd></div>}
      <div>
        <dt>488 nm geometric overlap</dt>
        <dd>{(100 * beamExposure(t, 'FSC')).toFixed(1)}%</dd>
      </div>
      <div>
        <dt>Measurement</dt>
        <dd>
          {acquired
            ? leader
              ? (leader.id === cell.id ? 'M' : 'Shared M') + leader.id
              : unrecordedReason(cell)
            : 'Awaiting pulse'}
        </dd>
      </div>
      <div>
        <dt>Gate request</dt>
        <dd>{decided ? (leader?.record?.destination ?? 'None') : 'Pending'}</dd>
      </div>
      <div>
        <dt>Droplet</dt>
        <dd>
          {charge
            ? 'D' + cell.droplet!.id + ' · ' + cell.droplet!.occupants.length + ' occupants'
            : 'In transit'}
        </dd>
      </div>
      {decided && leader?.addressedDrop && <div><dt>Addressed drop</dt><dd>D{leader.addressedDrop.id} · {time >= leader.addressedDrop.breakAt ? 'charge ' + leader.addressedDrop.charge : 'scheduled'}</dd></div>}
    </dl>
  );
}
function MiniScope({ pulse, label, maximum, left, right }: {
  pulse: ReturnType<typeof pulseFor>;
  label: string;
  maximum: number;
  left: number;
  right: number;
}) {
  const p = pulse;
  const origin = 'originBin' in p ? Number(p.originBin) : 24;
  const x = (i: number) => 8 + ((i - origin - left) * 284) / Math.max(1, right - left);
  const y = (v: number) => 67 - (v * 61) / maximum;
  return (
    <svg viewBox="0 0 300 74" role="img" aria-label={label}>
      {p.start >= 0 && (
        <rect x={x(p.start)} y="3" width={x(p.end) - x(p.start)} height="64" fill="#e3eaf7" />
      )}
      <path d="M8 5v62h284M8 36h284" stroke="#c0c9c3" fill="none" />
      <polyline
        fill="none"
        stroke="#254fc2"
        strokeWidth="2.4"
        points={p.samples.map((v, i) => x(i) + ',' + y(v)).join(' ')}
      />
      {'crossings' in p && p.crossings?.map((edge, i) => <path key={i} d={'M' + x(edge) + ' 8v58'} stroke="#9f541c" strokeDasharray="3 3" />)}
    </svg>
  );
}
export function PairComparison({
  pair,
  current,
  currentMeasurement,
  detector,
  time,
}: {
  pair: Pair;
  current: LabEvent | null;
  currentMeasurement: LabEvent | null;
  detector: Detector;
  time: number;
}) {
  const source = pair.baseline,
    other = current?.id === source.id ? current : null;
  const measurements = [pair.baselineMeasurement, currentMeasurement];
  const pulses = measurements.flatMap((m, i) =>
    m && (i === 0 || (other && time >= (m.measuredAt ?? m.decisionAt))) ? [pulseFor(m, detector)] : []
  );
  const maximum = Math.max(1, ...pulses.map((p) => p.height)) * 1.08;
  const origins = pulses.map((p) => 'originBin' in p ? Number(p.originBin) : 24);
  const left = Math.min(-24, ...origins.map((origin) => -origin));
  const right = Math.max(24, ...pulses.map((p, i) => p.samples.length - 1 - origins[i]));
  return (
    <section className="physics-compare">
      <header>
        <h2>Paired experiment</h2>
        <span>Particle {source.id} · Same seed and gates</span>
      </header>
      <p>
        {pair.key === 'delayPeriods'
          ? (pair.value === 0 ? 'Restored calibrated charge timing.' : 'Applied charge one drop period late.')
          : controls[pair.key].title + ' changed from ' + settingLabel(pair.key, setting(source, pair.key)) + ' to ' + settingLabel(pair.key, pair.value) + '.'}
      </p>
      <div className="pair-columns">
        {[source, other].map((e, i) => {
          const m = measurements[i];
          const addressed = m?.addressedDrop;
          const recordedTime = i === 0 ? Infinity : time;
          const visible = e && (i === 0 || time >= (m?.measuredAt ?? e.decisionAt));
          const decided = e && (i === 0 || time >= (m?.decisionAt ?? e.decisionAt));
          const charged = e && (i === 0 || time >= e.chargeAt);
          const landed = e?.arrived && (i === 0 || time >= e.arriveAt);
          const pulse = visible && m ? pulseFor(m, detector) : null;
          return (
            <article key={i}>
              <h3>{i ? 'Repeat' : 'Baseline'}</h3>
              {visible && m && pulse ? (
                <>
                  <p>{m.id === e.id ? 'Measurement M' : 'Shared measurement M'}{m.id}</p>
                  <MiniScope pulse={pulse} label={detector + ' waveform for measurement M' + m.id}
                    maximum={maximum} left={left} right={right} />
                  <p>
                    {detector} · Height {pulse.height.toFixed(1)} · Area {pulse.area.toFixed(2)} · Width {pulse.width.toFixed(2)}
                  </p>
                  <p>Plot ({m.raw['FSC-A'].toFixed(1)}, {m.raw['SSC-A'].toFixed(1)}) FSC-A / SSC-A</p>
                  {e.transit?.model === 4 && <p>405 → 488 transit {((e.blueAt-e.violetAt)*1000).toFixed(1)} ms · B530 filter {e.transit.cartridge} nm</p>}
                  {e.transit?.hydraulic && <p>Sheath {e.transit.hydraulic.blue.sheath.toFixed(2)} · Core diameter {(2*e.transit.coreRadius).toFixed(3)} · Pressure before / after filter {e.transit.hydraulic.sheathSetting.toFixed(2)} / {(e.transit.hydraulic.blue.sheath*.8).toFixed(2)} rel.</p>}
                  <p>Gate request <b>{decided ? m.record?.destination ?? 'Pending' : 'Pending'}</b></p>
                </>
              ) : visible ? (
                <p>{unrecordedReason(e)} · No recorded point or gate request.</p>
              ) : (
                <p>Waiting for this particle’s measurement.</p>
              )}
              {charged && e.droplet && (
                <p>
                  Drop D{e.droplet.id} · Particles {e.droplet.occupants.join(', ')} · Charge{' '}
                  {e.droplet.charge}
                  <br />
                  {e.droplet.requests
                    .map((r) => 'M' + r.measurementId + ' requested ' + r.destination)
                    .join(' · ')}
                </p>
              )}
              {charged && addressed && addressed.id !== e.droplet?.id && recordedTime >= addressed.breakAt && (
                <p>Commanded D{addressed.id} · {addressed.occupants.length || 'Empty'}{addressed.occupants.length ? ' occupants' : ''} · Charge {addressed.charge}
                  {addressed.arrival && recordedTime >= addressed.landAt && ' · Arrived at ' + addressed.arrival.outlet.toUpperCase()}</p>
              )}
              {landed && e && (
                <strong>
                  Arrived at {finalOutlet(e).toUpperCase()} · {e.droplet?.reason.replaceAll('-', ' ')}
                </strong>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
export function RepeatControls({
  cell,
  initialKey,
  onRepeat,
  busy,
}: {
  cell: LabEvent;
  onRepeat: (key: Change, value: number) => void;
  initialKey: Change;
  busy: boolean;
}) {
  const [key, setKey] = useState<Change>(initialKey),
    [choice, setChoice] = useState<number | null>(null);
  const options = controls[key].values.filter((v) => v !== setting(cell, key));
  const value =
    choice !== null && options.includes(choice)
      ? choice
      : key === 'concentration' && options.includes(3)
        ? 3
        : options[options.length - 1];
  return (
    <div className="repeat-controls">
      <div>
        <h3>Repeat with one change</h3>
        <p>Save this run and trace particle {cell.id} again.</p>
      </div>
      <label>
        Variable
        <select
          aria-label="Variable"
          value={key}
          onChange={(e) => {
            setKey(e.target.value as Change);
            setChoice(null);
          }}
        >
          {Object.entries(controls).map(([k, c]) => (
            <option key={k} value={k}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        New value
        <select aria-label="New value" value={value} onChange={(e) => setChoice(+e.target.value)}>
          {options.map((v) => (
            <option key={v} value={v}>
              {settingLabel(key, v)}
            </option>
          ))}
        </select>
      </label>
      <button disabled={busy} onClick={() => onRepeat(key, value)}>
        {busy ? 'Preparing repeat…' : 'Start repeat'}
      </button>
    </div>
  );
}
export function ParticleAccounting({ s }: { s: Snapshot }) {
  if (!s.counts) return null;
  const c = s.counts;
  return (
    <details className="physics-accounts">
      <summary>Physical collection and purity</summary>
      <p>
        {c.input.toLocaleString()} input particles · {s.detected.toLocaleString()} triggered measurements
        · {c.arrivals.toLocaleString()} particle arrivals · {c.landed.toLocaleString()} {c.dropTubes ? 'occupied or addressed droplets' : 'occupied droplets'} landed.
      </p>
      <p>
        {c.merged} additional particles in triggered merged pulses · {c.untriggered} {c.afterLimit === undefined ? 'unrecorded (legacy total)' : 'below trigger'}
        {c.afterLimit !== undefined && <> · {c.afterLimit} after the recording limit · {c.deadTime} during detector dead time</>}
        {' · '}{c.waste} particles in waste.
        {c.dropTubes && <> {c.emptyAddressed} empty addressed drops · {c.missedAperture} particles missed an aperture.</>}
      </p>
      <div className="account-grid">
        {(['T1', 'T2', 'T3', 'T4'] as const).map((t) => (
          <div key={t}>
            <b>
              {t} · {c.tubes[t]} particles
            </b>
            <span>
              {c.tubes[t] ? ((100 * c.correct[t]) / c.tubes[t]).toFixed(1) + '%' : '—'} target purity
            </span>
            {c.targets && <span>{c.targets[t] ? ((100 * c.correct[t]) / c.targets[t]).toFixed(1) + '%' : '—'} recovery · {c.dropTubes[t]} drops landed</span>}
          </div>
        ))}
      </div>
      <small>
        Purity counts correct targets among particles in the tube. Recovery counts correct arrivals among all input targets for that tube.
      </small>
    </details>
  );
}
export function BeadBenchmark() {
  return (
    <details className="bead-reference">
      <summary>AJ01 measured bead benchmark</summary>
      <p>
        Fitted on {fit.events.toLocaleString()} beads. Tested against {check.events.toLocaleString()}{' '}
        beads acquired on a separate day. The simulated run uses 0.25× concentration and includes every triggered measurement. Each acquisition is normalized to its fourth peak.
      </p>
      <div className="benchmark-scroll">
        <table>
          <thead>
            <tr>
              <th>Peak</th>
              <th>Simulated ratio</th>
              <th>Held-out ratio</th>
              <th>CV difference</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {check.checks.map((c) => (
              <tr key={c.rank}>
                <th>{c.rank}</th>
                <td>{check.simulated.peaks[c.rank - 1].ratio.toFixed(3)}</td>
                <td>{check.peaks[c.rank - 1].ratio.toFixed(3)}</td>
                <td>{c.cvError.toFixed(2)} pp</td>
                <td>{c.passed ? 'Pass' : 'Outside target'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Targets · ≤0.10 log₁₀ normalized median error and ≤2 percentage points or 25% relative CV error,
        whichever is larger.
      </p>
      <p>
        Scatter 10th / 50th / 90th percentiles, in acquisition-native units. FSCA{' '}
        {check.scatter.FSCA.join(' / ')}. FSCW {check.scatter.FSCW.join(' / ')}. Simulated units: FSC-A{' '}
        {check.simulated.scatter.FSCA.map((v) => v.toFixed(1)).join(' / ')}; FSC-W{' '}
        {check.simulated.scatter.FSCW.map((v) => v.toFixed(2)).join(' / ')}.
      </p>
      <p><strong>Empirical FSC width · {check.widthComparison.status}.</strong>{' '}
        The spread among gated measurements inside the digitizer limits is {check.widthComparison.measuredSpread.toFixed(3)} on the measured instrument
        and {check.widthComparison.simulatedSpread.toFixed(3)} in the simulator. The target is 25% relative agreement.
        The acquisition records the channel range, but its discriminator and time conversion are unknown.</p>
      <div className="benchmark-scroll"><table>
        <caption>Measured scatter and digitizer limits</caption>
        <thead><tr>{['Acquisition', 'Population', 'Channel', 'Events', 'P10 / P50 / P90', 'Floor', 'Ceiling'].map(label=><th key={label}>{label}</th>)}</tr></thead>
        <tbody>{([['Fit', fit.scatterAudit], ['Cross-day', check.scatterAudit]] as const).flatMap(([name, audit]) =>
          (['all','gated'] as const).flatMap(group => (['FSCA','FSCW'] as const).map(channel => {
            const row = audit[group][channel];
            return <tr key={[name,group,channel].join('-')}><th>{name}</th><td>{group}</td><td>{channel}</td>
              <td>{row.count.toLocaleString()}</td><td>{row.quantiles.join(' / ')}</td>
              <td>{(row.floorFraction*100).toFixed(2)}%</td><td>{(row.ceilingFraction*100).toFixed(2)}%</td></tr>;
          })))}</tbody>
      </table></div>
      <p>
        <a
          href={'https://github.com/taborlab/FlowCal/tree/' + fit.revision + '/examples'}
          target="_blank"
          rel="noreferrer"
        >
          FlowCal bead acquisitions and manifest
        </a>
      </p>
    </details>
  );
}
