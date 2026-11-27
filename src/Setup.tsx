import { BeadBenchmark } from './PhysicsBench';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FluidReadout } from './FluidReadout';
import { CHANNELS, cartridges, cartridgePass, type Cartridge, type Command, type Fault, type Sample, type Snapshot } from './engine';
import { Icon } from './Icons';
import './setup.css';

const tabs = ['Sample', 'Optics', 'QC', 'Acquisition', 'Test sort', 'Service'] as const;
type Tab = (typeof tabs)[number];
type Props = { snapshot: Snapshot; send: (cmd: Command) => void; onClose: () => void };
const sampleNames: Record<Sample, string> = {
  beads: 'Reference beads',
  aj01: 'AJ01 benchmark beads',
  mixed: 'Mixed populations',
  doublets: 'Doublet-rich sample',
};
const faultActions: Record<Fault, { label: string; explanation: string }> = {
  'low sheath': {
    label: 'Refill sheath',
    explanation: 'Sheath pressure has fallen below the working range.',
  },
  'full waste': { label: 'Empty waste', explanation: 'The waste vessel has reached capacity.' },
  'obstructed line': {
    label: 'Rinse line',
    explanation: 'A line obstruction has stopped sample flow.',
  },
  'empty sample': {
    label: 'Replace sample tube',
    explanation: 'The loaded tube has reached its minimum level.',
  },
};
export function Setup({ snapshot: s, send, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const cancelReset = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<Tab>(s.fault ? 'Service' : 'Sample');
  const [reset, setReset] = useState<'prepared' | 'fresh' | null>(null);
  const [fault, setFault] = useState<Fault>('obstructed line');
  const [choice, setChoice] = useState<Sample>(s.sample ?? 'beads');
  const locked = s.counts.input > 0 || ['running','draining','priming','finished'].includes(s.status);
  const sealed = s.status === 'finished' || (s.status === 'standby' && s.time > 0);
  const pass = s.qc.length > 0 && s.qc.every((q) => q.pass);
  const calibrated = s.analysis.compensation.calibratedRevision === s.instrument.revision;
  useEffect(() => {
    const node = dialog.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    node.showModal();
    return () => {
      node.close();
      opener?.focus();
    };
  }, []);
  useEffect(() => {
    if (reset) cancelReset.current?.focus();
  }, [reset]);
  function newSetup(kind: 'fresh' | 'prepared') {
    if (
      s.time > 0 ||
      s.detected > 0 ||
      s.active.length ||
      s.status === 'running' ||
      s.status === 'draining'
    ) {
      setReset(kind);
      return;
    }
    send({ type: kind });
    setChoice('beads');
    setTab('Sample');
  }
  function keyTabs(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    let next = i;
    if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    setTab(tabs[next]);
    tabButtons.current[next]?.focus();
  }
  function recover() {
    if (s.fault === 'empty sample' && s.sample) send({ type: 'load', sample: s.sample });
    if (s.fault === 'low sheath') send({ type: 'refill' });
    if (s.fault === 'full waste') send({ type: 'empty' });
    if (s.fault === 'obstructed line') send({ type: 'rinse' });
  }
  return (
    <dialog
      className="setup-dialog"
      ref={dialog}
      aria-labelledby="setup-title"
      onCancel={(e) => {
        e.preventDefault();
        if (reset) setReset(null);
        else onClose();
      }}
    >
      <div className="setup-shell">
        <header className="setup-header">
          <div>
            <span className="setup-kicker">
              <Icon name="settings" size={19} /> Operator console
            </span>
            <h2 id="setup-title">Instrument setup</h2>
          </div>
          <button className="setup-close" aria-label="Close instrument setup" onClick={onClose}>
            <Icon name="close" size={22} />
          </button>
        </header>
        <div className="setup-tabs" role="tablist" aria-label="Instrument setup sections">
          {tabs.map((t, i) => (
            <button
              key={t}
              ref={(el) => {
                tabButtons.current[i] = el;
              }}
              type="button"
              role="tab"
              id={'setup-tab-' + t.replaceAll(' ', '-')}
              aria-controls={'setup-panel-' + t.replaceAll(' ', '-')}
              aria-selected={tab === t}
              tabIndex={tab === t ? 0 : -1}
              onKeyDown={(e) => keyTabs(e, i)}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="setup-body">
          {reset && (
            <section className="setup-confirm" role="alert" aria-label="Confirm new setup">
              <strong>Replace the current run?</strong>
              <p>Unsaved events and gate history will be cleared. Saved runs stay in the archive.</p>
              <div className="setup-actions">
                <button ref={cancelReset} onClick={() => setReset(null)}>
                  Keep current run
                </button>
                <button
                  className="setup-danger"
                  onClick={() => {
                    send({ type: reset });
                    setReset(null);
                    setTab('Sample');
                    setChoice('beads');
                  }}
                >
                  Replace run
                </button>
              </div>
            </section>
          )}
          {tabs.map((t) => (
            <section
              key={t}
              role="tabpanel"
              id={'setup-panel-' + t.replaceAll(' ', '-')}
              aria-labelledby={'setup-tab-' + t.replaceAll(' ', '-')}
              hidden={tab !== t}
              tabIndex={0}
            >
              {t === 'Sample' && (
                <>
                  <h3>Sample bay</h3>
                  <div className="setup-keyline">
                    <Icon name="tube" />
                    <div>
                      <small>Loaded tube</small>
                      <strong>{s.sample ? sampleNames[s.sample] : 'Bay empty'}</strong>
                    </div>
                    <span className="setup-state">{s.status === 'priming' ? 'Priming…' : s.primed ? 'Primed' : 'Unprimed'}</span>
                  </div>
                  <div className="setup-row">
                    <label htmlFor="setup-sample">Sample material</label>
                    <select
                      id="setup-sample"
                      value={choice}
                      onChange={(e) => setChoice(e.target.value as Sample)}
                      disabled={locked}
                    >
                      {Object.entries(sampleNames).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="setup-actions">
                    <button
                      className="setup-primary"
                      disabled={locked}
                      onClick={() => send({ type: 'load', sample: choice })}
                    >
                      Load tube
                    </button>
                    <button
                      disabled={locked || !s.sample}
                      onClick={() => send({ type: 'load', sample: null })}
                    >
                      Unload
                    </button>
                    <button
                      disabled={locked || !s.sample || Boolean(s.fault)}
                      onClick={() => send({ type: 'prime' })}
                    >
                      Prime line
                    </button>
                  </div>
                  <h4>New setup</h4>
                  <p>
                    Prepared setup loads calibrated reference beads. Fresh setup starts with an empty bay
                    for manual QC.
                  </p>
                  <div className="setup-actions">
                    <button onClick={() => newSetup('prepared')}>Prepared setup</button>
                    <button onClick={() => newSetup('fresh')}>Fresh setup</button>
                  </div>
                </>
              )}
              {t === 'Optics' && (
                <>
                  <h3>Optical settings</h3>
                  <p>
                    {locked
                      ? 'The current run retains its acquisition settings. Start a new setup to adjust the optics.'
                      : 'Changing a laser or gain requires fresh bead QC and compensation controls.'}
                  </p>
                  <fieldset disabled={locked}>
                    <legend>Excitation lasers</legend>
                    <div className="setup-split">
                      {(['violet', 'blue'] as const).map((laser, i) => (
                        <label className="setup-check" key={laser}>
                          <input
                            type="checkbox"
                            checked={s.instrument.lasers[laser]}
                            onChange={(e) =>
                              send({
                                type: 'instrument',
                                instrument: {
                                  ...s.instrument,
                                  lasers: { ...s.instrument.lasers, [laser]: e.target.checked },
                                },
                              })
                            }
                          />
                          <span>{i === 0 ? '405 nm violet' : '488 nm blue'}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset disabled={locked}>
                    <legend>Detector gain</legend>
                    {CHANNELS.map((c) => (
                      <label className="setup-row" key={c}>
                        <span>{c}</span>
                        <select
                          value={s.instrument.gains[c]}
                          onChange={(e) =>
                            send({
                              type: 'instrument',
                              instrument: {
                                ...s.instrument,
                                gains: { ...s.instrument.gains, [c]: +e.target.value },
                              },
                            })
                          }
                        >
                          {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4, 8, 16].map((v) => (
                            <option key={v} value={v}>
                              {v}×
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </fieldset>
                  <fieldset disabled={locked}>
                    <legend>B530 bandpass cartridge</legend>
                    <label className="setup-row"><span>Emission window</span>
                      <select aria-label="B530 emission window" value={s.instrument.cartridge ?? '530/24'}
                        onChange={e => send({ type: 'instrument', instrument: { ...s.instrument, cartridge: e.target.value as Cartridge } })}>
                        {Object.keys(cartridges).map(key => <option key={key} value={key}>{key} nm</option>)}
                      </select>
                    </label>
                    <svg className="passband-curve" viewBox="0 0 300 62" role="img" aria-label={'Transmission curve for ' + (s.instrument.cartridge ?? '530/24') + ' nm'}>
                      <path d="M4 6v46h292" fill="none" stroke="#a6b1ab" />
                      <polyline fill="none" stroke="#237864" strokeWidth="3" points={Array.from({length:81},(_,i) =>
                        (4+i*3.65)+','+(52-43*cartridgePass(485+i,s.instrument.cartridge ?? '530/24'))).join(' ')} />
                    </svg>
                    <p>485–565 nm · relative transmission from 0 to 100%</p>
                  </fieldset>
                  <fieldset disabled={locked}>
                    <legend>Filter transmission</legend>
                    {CHANNELS.map(c => <label className="setup-row" key={c}>
                      <span>{c} transmission</span>
                      <select aria-label={c + ' transmission'} value={s.instrument.transmission?.[c] ?? 1} onChange={e => send({
                        type: 'instrument', instrument: { ...s.instrument, transmission: {
                          V450: 1, V525: 1, B530: 1, B585: 1, ...s.instrument.transmission, [c]: +e.target.value,
                        } },
                      })}>{[1, 0.5, 0.25, 0].map(v => <option key={v} value={v}>{v * 100}%</option>)}</select>
                    </label>)}
                  </fieldset>
                  <label className="setup-row">
                    <span>FSC-H trigger (a.u.)</span>
                    <input
                      type="number"
                      min="0"
                      max="255"
                      step="1"
                      disabled={locked}
                      key={s.threshold}
                      defaultValue={s.threshold}
                      onBlur={(e) => {
                        if (e.target.value !== '' && e.target.validity.valid)
                          send({ type: 'threshold', value: e.target.valueAsNumber });
                        else e.target.value = String(s.threshold);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                    />
                  </label>
                </>
              )}
              {t === 'QC' && (
                <>
                  <h3>Bead quality control</h3>
                  <BeadBenchmark />
                  <p>
                    Measure 128 reference beads per channel. Compare signal peaks and coefficients of
                    variation against the stored ranges.
                  </p>
                  <button
                    className="setup-primary"
                    disabled={locked || !s.primed || s.sample !== 'beads'}
                    onClick={() => send({ type: 'qc' })}
                  >
                    Run bead QC
                  </button>
                  {s.qc.length > 0 && (
                    <ul className="setup-qc">
                      {s.qc.map((r) => (
                        <li key={r.channel}>
                          <div>
                            <strong>{r.channel}</strong>
                            <span className={r.pass ? 'setup-ok' : 'setup-fail'}>
                              {r.pass ? 'Pass' : 'Outside target'}
                            </span>
                          </div>
                          <span>
                            Peak <b>{r.peak.toFixed(1)}</b> a.u.
                            <small>Target {r.target.join('–')} a.u.</small>
                          </span>
                          <span>
                            CV <b>{r.cv.toFixed(1)}%</b>
                            <small>Limit {r.maxCV}%</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <h4>Compensation controls</h4>
                  <p>
                    Acquire an unstained control and each single-positive control, then estimate
                    spillover.
                  </p>
                  <div className="setup-actions">
                    {['unstained', ...CHANNELS].map((c) => (
                      <button
                        key={c}
                        aria-label={
                          'Acquire ' + c + ' control' + (s.controls.includes(c) ? ', acquired' : '')
                        }
                        disabled={locked || !pass || !s.primed}
                        onClick={() => send({ type: 'control', kind: c })}
                      >
                        {s.controls.includes(c) && <Icon name="check" size={17} />}{' '}
                        {c === 'unstained' ? 'Unstained' : c}
                      </button>
                    ))}
                  </div>
                  <div className="setup-row">
                    <span>
                      {calibrated
                        ? 'Compensation calibrated'
                        : s.controls.length + ' of 5 controls acquired'}
                    </span>
                    <button
                      disabled={locked || s.controls.length !== 5}
                      onClick={() => send({ type: 'calibrate' })}
                    >
                      Estimate spillover
                    </button>
                  </div>
                </>
              )}
              {t === 'Test sort' && <>
                <h3>Bead-free alignment check</h3>
                <p>Fit fresh test tubes and send five empty drops across the four tubes and the fixed waste inlet. Each result shows the liquid delivered by that drop.</p>
                <label className="setup-row"><span>Test holder depth</span>
                  <select disabled={locked} value={s.inlet.holderDepth ?? 0} onChange={e=>send({type:'inlet',key:'holderDepth',value:+e.target.value})}>
                    <option value={0}>Centered</option><option value={.3}>Forward by 0.30</option>
                  </select>
                </label>
                <button disabled={locked || !s.primed || !!s.fault} onClick={()=>send({type:'test-sort'})}>Run test pattern</button>
                {s.testSort && <div aria-live="polite"><p>5 drops · 0 particles · 0 FCS rows</p>
                  {s.testSort.map(d=><p key={d.id}>Charge {d.charge} → {d.outlet==='miss'?'catch tray':d.outlet} · {d.volume?.toFixed(2)} volume units</p>)}</div>}
              </>}
              {t === 'Acquisition' && (
                <>
                  <h3>Acquisition settings</h3>
                  <p>{s.arrivalMode === 'teaching' ? 'Prepared bead sequence for repeatable demonstrations.' : 'Random particle arrivals at the selected sample flow and concentration.'}</p>
                  <label className="setup-row"><span>Collection holder depth</span>
                    <select disabled={locked} value={s.inlet.holderDepth ?? 0} onChange={e=>send({type:'inlet',key:'holderDepth',value:Number(e.target.value)})}>
                      <option value={0}>Centered</option><option value={.3}>Forward by 0.30</option>
                    </select>
                  </label>
                  <label className="setup-row"><span>Nozzle drive</span>
                    <select value={s.inlet.drive ?? 1} onChange={e=>send({type:'inlet',key:'drive',value:Number(e.target.value)})}>
                      <option value={1}>Stable drive</option><option value={0.4}>Weak drive</option>
                    </select>
                  </label>
                  <label className="setup-row"><span>Charge delay</span>
                    <select aria-label="Charge delay" disabled={locked} value={s.inlet.delayPeriods} onChange={e => send({ type: 'inlet', key: 'delayPeriods', value: +e.target.value })}>
                      <option value={0}>Calibrated</option><option value={1}>One period late</option>
                    </select>
                  </label>
                  <label className="setup-row"><span>Deflection field</span>
                    <select aria-label="Deflection field" disabled={locked} value={s.fieldScale} onChange={e => send({ type: 'field', value: +e.target.value })}>
                      {[0.75, 1, 1.25].map(v => <option key={v} value={v}>{v * 100}%</option>)}
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Matched transit preset</span>
                    <select aria-label="Matched transit preset" disabled={locked}
                      value={s.inlet.sheathFlow === 3*s.inlet.sampleFlow && [2,4].includes(s.inlet.sampleFlow) ? s.inlet.sampleFlow/2 : ''}
                      onChange={e => send({type:'transit-speed', value:+e.target.value})}>
                      <option value="" disabled>Custom flow</option>
                      <option value={1}>1× · sample 2 / sheath 6</option>
                      <option value={2}>2× · sample 4 / sheath 12</option>
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Sample flow (relative units)</span>
                    <select
                      value={s.flowRate}
                      disabled={sealed}
                      onChange={(e) => send({ type: 'flow', value: +e.target.value })}
                    >
                      {[...new Set([0.5, 1, 2, 3, 4, 6, 8, 10, 12, s.flowRate])]
                        .sort((a, b) => a - b)
                        .map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Particle concentration</span>
                    <select
                      value={s.inlet.concentration}
                      onChange={(e) =>
                        send({ type: 'inlet', key: 'concentration', value: +e.target.value })
                      }
                      disabled={sealed}
                    >
                      {[0.25, 0.5, 1, 2, 3, 4, 8, 16].map((x) => (
                        <option value={x} key={x}>
                          {x}×
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Sheath flow</span>
                    <select
                      value={s.inlet.sheathFlow}
                      onChange={(e) =>
                        send({ type: 'inlet', key: 'sheathFlow', value: +e.target.value })
                      }
                      disabled={sealed}
                    >
                      {[4, 6, 9, 12, 16].map((x) => (
                        <option key={x} value={x}>
                          {x} flow units
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Beam alignment</span>
                    <select
                      value={s.inlet.alignment}
                      onChange={(e) => send({ type: 'inlet', key: 'alignment', value: +e.target.value })}
                      disabled={locked}
                    >
                      {[-0.5, -0.2, 0, 0.2, 0.5].map((x) => (
                        <option key={x} value={x}>
                          {x} beam radii
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Playback speed</span>
                    <select
                      value={s.speed}
                      onChange={(e) => send({ type: 'speed', value: +e.target.value })}
                    >
                      {[...new Set([0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, s.speed])]
                        .sort((a, b) => a - b)
                        .map((v) => (
                          <option key={v} value={v}>
                            {v}×
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="setup-row">
                    <span>Recording limit</span>
                    <select
                      disabled={locked}
                      value={s.targetEvents ?? 0}
                      onChange={(e) => send({ type: 'limit', value: +e.target.value })}
                    >
                      {[0, 100, 1000, 10000].map((v) => (
                        <option key={v} value={v}>
                          {v ? v.toLocaleString() + ' events' : 'Open-ended'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="setup-check setup-sort">
                    <input
                      type="checkbox"
                      disabled={sealed}
                      checked={s.sorting}
                      onChange={(e) => send({ type: 'sorting', value: e.target.checked })}
                    />
                    <span>Enable four-way sorting</span>
                  </label>
                  <p>
                    Sorting applies to future decisions. Playback speed changes how quickly the
                    simulation clock advances.
                  </p>
                </>
              )}
              {t === 'Service' && (
                <>
                  <h3>Fluidics service</h3>
                  <FluidReadout snapshot={s}/>
                  {!s.primed && ['priming','paused'].includes(s.status) && <div className="setup-actions"><button onClick={()=>send({type:s.status==='priming'?'pause':'run'})}>{s.status==='priming'?'Pause priming':'Resume priming'}</button><button onClick={()=>send({type:'service-step'})}>Step priming</button></div>}
                  <div className="setup-actions">
                    <button disabled={sealed || s.status==='priming' || s.hydraulics?.epochs.at(-1)?.filter==='restricted'} onClick={()=>send({type:'sheath-filter',condition:'restricted'})}>Restrict sheath filter</button>
                    <button disabled={sealed || s.active.length>0 || s.status==='priming' || !s.sample} onClick={()=>send({type:'sheath-filter',condition:'clean'})}>Replace filter and prime</button>
                  </div>
                  {s.fault && (
                    <div className="setup-fault" role="alert">
                      <strong>{s.fault}</strong>
                      <p>{faultActions[s.fault].explanation}</p>
                      <button className="setup-primary" onClick={recover}>
                        {faultActions[s.fault].label}
                      </button>
                    </div>
                  )}
                  <div className="setup-levels">
                    {[
                      ['Sheath', s.sheathLevel],
                      ['Sample', s.sampleLevel],
                      ['Waste', s.wasteLevel],
                    ].map(([name, v]) => (
                      <div key={name}>
                        <small>{name}</small>
                        <strong>{Number(v).toFixed(1)}%</strong>
                        <meter aria-label={String(name)} min={0} max={100} value={v} />
                      </div>
                    ))}
                  </div>
                  <div className="setup-actions">
                    <button onClick={() => send({ type: 'refill' })} disabled={sealed}>
                      Refill sheath
                    </button>
                    <button onClick={() => send({ type: 'empty' })} disabled={sealed}>
                      Empty waste
                    </button>
                    <button
                      disabled={locked && !sealed && s.fault !== 'obstructed line'}
                      onClick={() => send({ type: 'rinse' })}
                    >
                      Rinse line
                    </button>
                    <button
                      disabled={s.active.length > 0 || (locked && !sealed)}
                      onClick={() => {
                        send({ type: 'rinse' });
                        send({ type: 'park' });
                      }}
                    >
                      Rinse and park
                    </button>
                  </div>
                  <h4>Simulate a fault</h4>
                  <label className="setup-row">
                    <span>Fluidics condition</span>
                    <select value={fault} onChange={(e) => setFault(e.target.value as Fault)}>
                      {(['obstructed line', 'low sheath', 'full waste', 'empty sample'] as const).map(
                        (f) => (
                          <option key={f}>{f}</option>
                        )
                      )}
                    </select>
                  </label>
                  <button
                    disabled={sealed || Boolean(s.fault) || !s.sample}
                    onClick={() => send({ type: 'fault', fault })}
                  >
                    Introduce fault
                  </button>
                </>
              )}
            </section>
          ))}
        </div>
        <footer className="setup-footer">
          <span role="status">
            {s.message ||
              (s.fault ? 'Fault · ' + s.fault : s.status.charAt(0).toUpperCase() + s.status.slice(1))}
          </span>
          <button className="setup-primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </dialog>
  );
}
