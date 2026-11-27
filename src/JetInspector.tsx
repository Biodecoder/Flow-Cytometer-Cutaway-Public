import { apertureImpact, jetFrame, type Drop, type LabEvent, type Snapshot } from './engine';

export function JetInspector({ snapshot, records, time, frozen, onFreeze, selected, advance }: {
  snapshot: Snapshot; records: ReadonlyMap<number, Drop>; time: number; frozen: number | null;
  onFreeze: (time: number | null) => void; selected?: LabEvent | null; advance?: (ticks: 3 | 12) => void;
}) {
  const jet = snapshot.jet;
  if (!jet) return null;
  const shown = Math.min(frozen ?? time, snapshot.time);
  const frame = jetFrame(shown, jet, records, snapshot.jetHistory, snapshot.hydraulics?.epochs);
  const next = (fraction: number) => {
    const t = Math.max(0, shown + fraction * jet.period);
    if (t > snapshot.time + 1e-8 && advance) {
      advance(fraction === 1 ? 12 : 3);
      onFreeze(t);
    } else onFreeze(Math.min(t, snapshot.time));
  };
  const primary = selected?.droplet, addressed = selected?.addressedDrop;
  const predicted = primary && primary.holderDepth !== undefined && shown >= primary.breakAt ? apertureImpact(primary) : null;
  const tube = predicted?.mouth;
  const contents = { drops:0, particles:0, volume:0 };
  if (tube && tube !== 'waste') {
    for (const group of [snapshot.testSort ?? [], records.values()]) for (const d of group) {
      if (d.arrival?.outlet !== tube || (d.reason !== 'test-sort' && d.landAt > shown)) continue;
      contents.drops++;
      contents.particles += d.occupants.length;
      contents.volume += d.volume ?? 0;
    }
  }
  return <section className="jet-inspector" aria-label="Nozzle inspection camera">
    <header><h3>Jet strobe</h3><span>{frozen === null ? 'Tracking trace' : 'Frozen image'} · enlarged teaching scale</span></header>
    <p>Phase {(frame.phase * 360).toFixed(0)}° · {frame.latestId < 0 ? 'Before first drop' : 'Last breakoff D' + frame.latestId} · spacing {frame.spacing.toFixed(3)} scene units</p>
    {frame.current.breakY !== undefined && <p>Breakoff {frame.current.breakY.toFixed(3)} · target 2.550 scene units · {frame.current.held ? 'Charge held' : 'Charge enabled'}</p>}
    {frame.current.gap !== undefined && <p>Half-cycle gap {frame.current.gap.toFixed(3)} · target {frame.current.targetGap!.toFixed(3)} scene units</p>}
    {primary && shown >= primary.breakAt && <p>Selected D{primary.id} · {primary.occupants.length} {primary.occupants.length===1 ? 'occupant' : 'occupants'} · request {primary.requests.map(r => r.destination).join(' / ') || 'none'} · charge {primary.charge} · {primary.reason.replaceAll('-', ' ')}{primary.arrival && shown >= primary.landAt && ' · arrived at ' + primary.arrival.outlet.toUpperCase()}</p>}
    {predicted && primary && shown < primary.landAt && <p>Predicted landing · {predicted.outlet==='miss'?'catch tray':predicted.outlet} · edge clearance {predicted.clearance.toFixed(3)} scene units</p>}
    {primary?.impact && shown >= primary.landAt && <p>{primary.impact.mouth} lip · lateral offset {primary.impact.dx.toFixed(3)} · depth offset {primary.impact.dz.toFixed(3)} · edge clearance {primary.impact.clearance.toFixed(3)} scene units · {primary.impact.contact} · {primary.volume?.toFixed(2)} volume units</p>}
    {tube && tube !== 'waste' && shown >= (primary?.breakAt ?? Infinity) && <p>{tube} received {contents.drops} {contents.drops===1?'drop':'drops'} · {contents.particles} {contents.particles===1?'particle':'particles'} · {contents.volume.toFixed(2)} volume units</p>}
    <div className="jet-buttons">
      {primary && <button disabled={primary.landAt > snapshot.time} onClick={()=>onFreeze(primary.landAt)}>Freeze at tube lip</button>}
      <button onClick={() => onFreeze(frozen === null ? time : null)}>{frozen === null ? 'Freeze image' : 'Track trace'}</button>
      <button disabled={shown <= 0} onClick={() => next(-0.25)}>Previous phase</button>
      <button disabled={!advance && shown >= snapshot.time} onClick={() => next(0.25)}>Next phase</button>
      <button disabled={!advance && shown >= snapshot.time} onClick={() => next(1)}>Next drop</button>
      {primary && <button onClick={() => onFreeze(primary.breakAt)} disabled={primary.breakAt > snapshot.time}>Inspect D{primary.id} breakoff</button>}
    </div>
    <p className="jet-readout">{frame.drops.slice(-3).reverse().map(d =>
      'D' + d.id + ' · ' + (d.occupants.length ? 'beads ' + d.occupants.join(', ') : 'empty') + ' · charge ' + d.charge
    ).join('   /   ') || 'Awaiting breakoff'}</p>
    {addressed && addressed.id !== primary?.id && shown >= (selected?.decisionAt ?? Infinity) &&
      <p>M{selected?.id} addressed D{addressed.id} · {shown >= addressed.breakAt ? 'charge ' + addressed.charge : 'scheduled'}</p>}
  </section>;
}
