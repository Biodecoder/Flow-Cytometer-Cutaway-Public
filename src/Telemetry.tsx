import { useMemo } from 'react';
import {
  CHANNELS,
  pulseFor,
  pulseAtTime,
  qcReferenceEvent,
  type Detector,
  type LabEvent,
  type Snapshot,
} from './engine';
import { Icon } from './Icons';
import './telemetry.css';

interface TelemetryProps {
  snapshot: Snapshot;
  selected: LabEvent | null;
  measurement?: LabEvent | null;
  latest: LabEvent | null;
  channel: Detector;
  onChannel: (channel: Detector) => void;
  onFlow: (value: number) => void;
  displayTime: number;
}

export function SignalPlot({
  pulse,
  threshold,
  cursor,
  total,
}: {
  cursor?: number;
  total?: number;
  pulse: ReturnType<typeof pulseFor> | null;
  threshold: number | null;
}) {
  const height = Math.max(16, pulse?.height ?? 0, threshold ?? 0) * 1.15;
  const x = (i: number) => 4 + (i * 272) / Math.max(1, (total ?? pulse?.samples.length ?? 49) - 1);
  const y = (v: number) => 68 - (60 * v) / height;
  const line = pulse?.samples
    .map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ' ' + y(v).toFixed(2))
    .join(' ');
  return (
    <svg
      className="tl-plot"
      viewBox="0 0 280 76"
      role="img"
      aria-label={
        pulse
          ? 'Detector pulse. Peak marked by a dot, integration samples shaded.'
          : 'Waiting for detector pulse.'
      }
    >
      {pulse && pulse.start >= 0 && (
        <rect
          x={x(pulse.start)}
          width={x(pulse.end) - x(pulse.start)}
          y="2"
          height="66"
          fill="#e9eef8"
        />
      )}
      {[8, 28, 48, 68].map((h) => (
        <path key={h} d={'M0 ' + h + 'H280'} stroke="#cdd3cd" strokeWidth=".8" />
      ))}
      {[4, 38, 72, 106, 140, 174, 208, 242, 276].map((w) => (
        <path key={w} d={'M' + w + ' 2V68'} stroke="#d3d8d2" strokeWidth=".7" />
      ))}
      {line && (
        <path
          d={line + ' L' + x((pulse?.samples.length ?? 1) - 1) + ' 68 L4 68 Z'}
          fill="#426cd3"
          fillOpacity=".23"
        />
      )}
      {threshold !== null && (
        <path d={'M0 ' + y(threshold) + 'H280'} stroke="#946329" strokeDasharray="4 3" />
      )}
      {pulse && 'crossings' in pulse && pulse.crossings?.filter(edge => edge <= pulse.samples.length - 1).map((edge,i) =>
        <path key={i} d={'M' + x(edge) + ' 5v63'} stroke="#a76427" strokeDasharray="2 3" />)}
      {line && (
        <path
          d={line}
          fill="none"
          stroke="#234fc1"
          strokeWidth="2.1"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {cursor !== undefined && pulse && cursor >= 0 && cursor < pulse.samples.length && (
        <path d={'M' + x(cursor) + ' 2V68'} stroke="#a65203" strokeWidth="2" />
      )}
      {pulse && pulse.height > 0 && (
        <circle
          cx={x(pulse.peakIndex)}
          cy={y(pulse.height)}
          r="3.3"
          fill="#234fc1"
          stroke="#fbfaf6"
          strokeWidth="1.3"
        />
      )}
    </svg>
  );
}

export function Telemetry({
  snapshot,
  selected,
  measurement,
  latest,
  channel,
  onChannel,
  onFlow,
  displayTime,
}: TelemetryProps) {
  const event = measurement ?? selected ?? latest;
  // Worker messages clone settings. A value key avoids rebuilding a reference on each frame.
  const configKey = JSON.stringify(snapshot.instrument);
  const showReference = !event && snapshot.qc.length > 0;
  const reference = useMemo(
    () => (showReference ? qcReferenceEvent(JSON.parse(configKey)) : null),
    [configKey, showReference]
  );
  const timed = event ? pulseAtTime(event, channel, displayTime) : null;
  const pulse = timed ? timed.pulse : reference ? pulseFor(reference, channel) : null;
  const threshold = event?.triggerLevel ?? snapshot.threshold;
  const status = event
    ? (selected && selected.id !== event.id ? 'Particle ' + selected.id + ' · ' : '') +
      'Event #' +
      event.id +
      (pulse ? '' : ' · awaiting intercept')
    : reference
      ? 'QC reference'
      : 'Awaiting sample';
  const levels: [string, number][] = [
    ['Sample', snapshot.sampleLevel],
    ['Sheath', snapshot.sheathLevel],
    ['Waste', snapshot.wasteLevel],
  ];
  return (
    <aside className="tl-rail" aria-label="Instrument telemetry">
      <section className="tl-panel">
        <h2>
          <Icon name="drop" />
          Fluidics
        </h2>
        <label className="tl-flow">
          <span>Sample flow</span>
          <strong>
            {snapshot.flowRate.toFixed(1)} <small>flow units</small>
          </strong>
          <input
            aria-label="Sample flow in relative units"
            type="range"
            min=".5"
            max="12"
            step=".1"
            value={snapshot.flowRate}
            onChange={(e) => onFlow(Number(e.target.value))}
          />
        </label>
        <div className="tl-levels">
          {levels.map(([name, value]) => (
            <div className={'tl-level tl-' + name.toLowerCase()} key={name}>
              <span>{name}</span>
              <meter min="0" max="100" value={value} aria-label={name + ' level'} />
              <b>{Math.round(value)}%</b>
            </div>
          ))}
        </div>
      </section>
      <section className="tl-panel">
        <header className="tl-signal-head">
          <h2>
            <Icon name="wave" />
            Detector signal
          </h2>
          <select
            aria-label="Detector channel"
            value={channel}
            onChange={(e) => onChannel(e.target.value as Detector)}
          >
            {['FSC', 'SSC', ...CHANNELS].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </header>
        <div className="tl-signal-source">{status}</div>
        <SignalPlot
          total={timed?.total}
          cursor={timed?.cursor}
          pulse={pulse}
          threshold={channel === 'FSC' ? threshold : null}
        />
        <div className="tl-caption">
          {channel === 'FSC' && (
            <span>
              <i />
              Trigger {threshold} ·{' '}
            </span>
          )}
          {pulse && pulse.start >= 0 ? 'Bins ' + pulse.start + '–' + pulse.end : 'Integration pending'}
        </div>
        <dl className="tl-stats">
          {(['area', 'height', 'width'] as const).map((k) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>
                {pulse && !(k === 'width' && timed && !timed.closed)
                  ? pulse[k].toFixed(k === 'width' ? 2 : 1)
                  : '—'}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </aside>
  );
}
