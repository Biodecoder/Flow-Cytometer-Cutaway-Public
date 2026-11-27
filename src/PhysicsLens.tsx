import { SignalPlot } from './Telemetry';
import { flightPoint, sorterGeometry, flowCell, beamExposure, pulseAtTime, type Drop, type LabEvent, type Detector, type InstrumentConfig } from './engine';
// Map both droplets and the five physical apertures into the same section plane.
const sectionX = (worldX: number) => 76 + worldX * 25 / sorterGeometry.tubePitch;
const sectionY = (worldY: number) => 30 + 73 * (sorterGeometry.breakY - worldY) / (sorterGeometry.breakY - sorterGeometry.mouthY);

function CollectorSection({ drop, neighbor, bead, time }: { drop: Drop; neighbor?: Drop; bead: number; time: number }) {
  const top = sectionY(sorterGeometry.plateTop);
  const bottom = sectionY(sorterGeometry.plateBottom);
  return <svg viewBox="0 0 152 125" role="img" aria-label={'Collector flight of D' + drop.id + (neighbor ? ' and D' + neighbor.id : '')}>
    <path d="M62 5h28l-9 17H71Z" fill="#656f70" />
    {[48, 100].map(x => <rect key={x} x={x} y={top} width="4" height={bottom - top} rx="1" fill="#a56d37" />)}
    {['T1', 'T2', 'waste', 'T3', 'T4'].map((name, index) => {
      const x = sectionX((index - 2) * sorterGeometry.tubePitch);
      const radius = name === 'waste' ? sorterGeometry.wasteRadius : sorterGeometry.tubeRadius;
      return <ellipse key={name} cx={x} cy={sectionY(sorterGeometry.mouthY)} rx={sectionX(radius) - sectionX(0)} ry="3.4"
        fill={name === 'waste' ? '#646763' : '#c5dcdf'} stroke="#537079"><title>{name}</title></ellipse>;
    })}
    {(neighbor ? [drop, neighbor] : [drop]).map(d => {
      const phase = (time - d.breakAt) / (d.landAt - d.breakAt);
      const [x, y] = flightPoint(d, phase);
      const beforeBreak = Math.min(8, Math.max(0, -phase) * 36);
      return <g key={d.id} aria-label={'Drop D' + d.id} transform={'translate(' + sectionX(x) + ' ' + (sectionY(y) - beforeBreak) + ')'}>
        <ellipse rx="6.5" ry={phase < 0 ? 9 : 7} fill="#c6e7ed" stroke={d.id === drop.id ? '#39798b' : '#3862ab'} strokeWidth="1.5" />
        {d.occupants.slice(0, 4).map((id, i, ids) => <circle key={id} cx={(i - (ids.length - 1) / 2) * 2.3} cy="0" r="2.5"
          fill={id === bead ? '#d58913' : '#356ca2'} />)}
      </g>;
    })}
  </svg>;
}

// The section views magnify the same recorded transit and droplet used by the 3D overlays.
export function PhysicsLens({ cell, measurement, detector, lasers, beams, time, view }: {
  cell: LabEvent; measurement: LabEvent | null; detector: Detector; lasers: InstrumentConfig['lasers'];
  beams: boolean; time: number; view: string;
}) {
  const t = cell.transit,
    d = cell.droplet;
  if (!t || !['Flow cell', 'Collection'].includes(view)) return null;
  const neighbor = cell.addressedDrop?.id !== d?.id ? cell.addressedDrop : undefined;
  const optical = view === 'Flow cell';
  const norm = (x: number) => Math.max(0, Math.min(1, x));
  const y =
    time < cell.violetAt
      ? 8 + norm((time - cell.focusAt) / (cell.violetAt - cell.focusAt)) * 43
      : 51 +
        norm((time - cell.violetAt) / (cell.blueAt - cell.violetAt)) * 49 +
        norm((time - cell.blueAt) / 0.3) * 35;
  const x = 76 + t.lateral * 80,
    beamX = 76 + t.alignment * 80,
    core = 7 + t.coreRadius * 23;
  const pinching = norm(
    (time - (cell.nozzleAt ?? cell.decisionAt)) / (cell.chargeAt - (cell.nozzleAt ?? cell.decisionAt))
  );
  const released = time >= cell.chargeAt;
  const source = measurement ?? cell;
  const { pulse: visible, total, cursor } = pulseAtTime(source, detector, time);
  const enabled = detector.startsWith('V') ? lasers.violet : lasers.blue;
  return (
    <div className="physics-lens">
      <h3>{optical ? 'Cuvette section' : 'Droplet section'}</h3>
      {optical ? (
        <svg
          viewBox="0 0 152 140"
          role="img"
          aria-label={'Cell ' + cell.id + ' in the focused sample core'}
        >
          <rect x="25" y="5" width="102" height="130" rx="6" fill="#d7eeec" stroke="#799e9c" />
          <path
            d={`M42 6 Q${76 - core} 38 ${76 - core} 64 V135 H${76 + core} V64 Q${76 + core} 38 110 6Z`}
            fill="#90c4cf"
          />
          {beams && [51, 100].map((h, i) => (i ? lasers.blue : lasers.violet) && (
            <g key={h}>
              <path d={'M15 ' + h + 'H136'} stroke={i ? '#287dce' : '#9060d4'} strokeWidth="3" />
              <ellipse cx={beamX} cy={h} rx={t.model===4 ? (i ? flowCell.blue : flowCell.violet).lateralSigma*150 : 22}
                ry={t.model===4 ? (i ? flowCell.blue : flowCell.violet).axialSigma*flowCell.spotMagnification*150 : 5}
                fill={i ? '#319cde' : '#ab67e0'} opacity=".42" />
            </g>
          ))}
          <circle cx={x} cy={y} r={t.model===4 ? t.diameter*flowCell.beadDiameter*150*flowCell.spotMagnification/2 : 6} fill="#ffc35b" stroke="#694308" strokeWidth="2" />
        </svg>
      ) : released && d?.fieldScale !== undefined ? (
        <CollectorSection drop={d} neighbor={neighbor} bead={cell.id} time={time} />
      ) : d ? (
        <svg
          viewBox="0 0 152 125"
          role="img"
          aria-label={
            released
              ? 'Drop D' + d.id + ' contains ' + d.occupants.length + ' particles'
              : 'Fluid neck forming'
          }
        >
          <path d="M53 3h46l-13 17H66Z" fill="#656f70" />
          <path
            d={`M68 20 Q${75 + pinching * 2} 37 69 44 H83 Q${77 - pinching * 2} 37 84 20Z`}
            fill="#8ccbd8"
          />
          <g
            transform={
              'translate(' +
              (released
                ? (d.charge ?? 0) * 8 * norm((time - cell.chargeAt) / (cell.arriveAt - cell.chargeAt))
                : 0) +
              ' ' +
              (released ? 16 + 15 * norm((time - cell.chargeAt) / (cell.arriveAt - cell.chargeAt)) : 0) +
              ')'
            }
          >
            <ellipse
              cx="76"
              cy="63"
              rx="23"
              ry={released ? 24 : 23 + 5 * pinching}
              fill="#d0e9ec"
              stroke="#4e91a3"
            />
            {(released ? d.occupants : [cell.id]).slice(0, 8).map((id, i, ids) => (
              <circle
                key={id}
                cx={76 + (i - (ids.length - 1) / 2) * Math.min(12, 32 / ids.length)}
                cy="64"
                r="4.6"
                fill={id === cell.id ? '#e8a323' : '#357bb4'}
              />
            ))}
          </g>
        </svg>
      ) : <p>Jet approaching breakoff</p>}
      {optical && (
        <div className="lens-scope">
          <b>{detector === 'FSC' ? 'FSC trigger ' + (source.triggerLevel ?? 8) : detector + ' detector'}</b>
          <SignalPlot
            pulse={visible}
            total={total}
            cursor={cursor}
            threshold={detector === 'FSC' ? (source.triggerLevel ?? 8) : null}
          />
          <span>
            {source.id !== cell.id && 'Shared M' + source.id + ' · '}
            {visible && visible.start >= 0
              ? 'Window ' + visible.start + '–' + visible.end
              : 'Awaiting window'}
          </span>
        </div>
      )}
      <p>
        {optical
          ? detector + ' relative exposure ' + (enabled ? 100 * beamExposure(t, detector) : 0).toFixed(1) + '%'
          : released && d
            ? 'D' + d.id + ' · ' + d.occupants.length + ' occupants'
            : 'Neck forming · before breakoff'}
      </p>
      {neighbor && d && !optical && time >= cell.chargeAt && <p className="neighbor-drop">
        D{neighbor.id} · {time >= neighbor.breakAt ? (neighbor.occupants.length ? neighbor.occupants.length + ' occupants' : 'empty') + ' · charge ' + neighbor.charge : 'awaiting charge'}
      </p>}
    </div>
  );
}
