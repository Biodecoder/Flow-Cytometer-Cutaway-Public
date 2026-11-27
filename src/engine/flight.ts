import geometry from './sorter-geometry.json';
import type { Drop, Outlet } from './physics';

import { delivered, epochAt, type HydraulicEpoch } from './fluidics';

const referenceVolume = geometry.referenceVolume;
export const dropRadius = (volume: number) => geometry.referenceDropRadius * Math.cbrt(volume / referenceVolume);
function periodVolume(history: readonly HydraulicEpoch[], from: number, to: number) {
  if (!history.length) return referenceVolume;
  let volume = 0;
  for (let i = history.indexOf(epochAt(history, from)); from < to; i++) {
    const end = Math.min(to, history[i + 1]?.at ?? to);
    const flow = delivered(history[i], from, end);
    volume += flow.sample + flow.sheath;
    from = end;
  }
  return volume;
}

export const sorterGeometry = geometry;
export interface JetState { period: number; axialSpeed: number; drive?: number; breakY?: number; held?: boolean; delayTicks?: number; gap?: number; targetGap?: number }
export type JetEpoch = JetState & { at: number };
export function jetState(flightTicks: number, period: number, drive = 1, previouslyHeld = false, flow = 12): JetState {
  const axialSpeed = (geometry.breakY - geometry.mouthY) * 60 / flightTicks;
  // At fixed excitation frequency the perturbation grows along the jet.
  // A smaller initial perturbation needs more travel time to pinch off.
  const delayTicks = Math.max(0, Math.min(4, Math.round(-4 * Math.log(drive))));
  const extension = axialSpeed * delayTicks / 60;
  // Compare the upper edge of the first drop at a fixed half-cycle exposure.
  const targetGap = Math.max(0, axialSpeed * period / 2 - dropRadius(flow * period) * 1.08);
  const gap = Math.max(0, targetGap - extension);
  const tolerance = previouslyHeld ? .018 : .038;
  const held = extension > tolerance || targetGap - gap > tolerance;
  return { period, axialSpeed, gap, targetGap, drive, delayTicks, breakY: geometry.breakY - extension, held };
}
export function jetFrame(time: number, jet: JetState, records: ReadonlyMap<number, Drop>, history: readonly JetEpoch[] = [], hydraulics: readonly HydraulicEpoch[] = []) {
  const at = (t: number) => {
    return history.length ? epochAt(history, t) : jet;
  };
  const elapsedPeriods = Math.max(0, time) / jet.period;
  const whole = Math.floor(elapsedPeriods + 1e-9);
  const drops = [];
  for (let id = Math.max(0, whole - 12); id < whole; id++) {
    const record = records.get(id);
    const boundary = (id + 1) * jet.period;
    const state = at(boundary + 1e-9);
    const breakAt = record?.breakAt ?? boundary + (state.delayTicks ?? 0) / 60;
    if (breakAt > time + 1e-9) continue;
    const age = Math.max(0, time - breakAt);
    const [x, y] = record ? flightPoint(record, age / (record.landAt - breakAt)) :
      [0, (state.breakY ?? geometry.breakY) - age * state.axialSpeed];
    if (y > geometry.mouthY + 1e-6 || record && Math.abs(time - record.landAt) < 1e-8)
      drops.push({ id, x, y, breakAt, radius: state.drive === undefined ? .046 : dropRadius(record?.volume ?? periodVolume(hydraulics, boundary - jet.period, boundary)), occupants: record?.occupants ?? [], charge: record?.charge ?? 0 });
  }
  const current = at(time);
  const latestId = drops.at(-1)?.id ?? -1;
  const phase = ((elapsedPeriods - (current.delayTicks ?? 0) / (60 * jet.period)) % 1 + 1) % 1;
  return { current, phase: Math.abs(phase-1)<1e-9 ? 0 : phase, latestId, spacing: at(time).axialSpeed * jet.period, drops };
}
const span = geometry.breakY - geometry.mouthY;
const enter = (geometry.breakY - geometry.plateTop) / span;
const leave = (geometry.breakY - geometry.plateBottom) / span;
const inField = leave - enter;
// Unit charge travels one tube pitch at the reference jet speed. Integrate the
// constant transverse field between the plates, then coast to the mouth plane.
const unitAcceleration = geometry.tubePitch / (inField * (1 - leave + inField / 2));
export function flightPoint(drop: Drop, phase: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, phase));
  const duration = (drop.landAt - drop.breakAt) * 60 / geometry.referenceFlightTicks;
  const start = drop.breakY ?? geometry.breakY;
  const distance = start - geometry.mouthY;
  const entry = (start - geometry.plateTop) / distance;
  const exit = (start - geometry.plateBottom) / distance;
  const exposed = Math.max(0, Math.min(exit-entry, t-entry));
  const coast = Math.max(0, t - exit);
  const x = (drop.charge ?? 0) * (drop.fieldScale ?? 1) * unitAcceleration * duration ** 2 *
    (exposed * exposed / 2 + exposed * coast);
  return [x, start - t * distance, geometry.jetZ];
}
export function intercept(drop: Drop): Outlet {
  return apertureImpact(drop).outlet;
}

export function apertureImpact(drop: Drop) {
  const [x, , z] = flightPoint(drop, 1);
  const mouths = ['T1', 'T2', 'waste', 'T3', 'T4'] as const;
  const candidates = mouths.map((mouth, index) => {
    const dx = x - (index - 2) * geometry.tubePitch;
    const dz = z - geometry.jetZ - (mouth === 'waste' ? 0 : drop.holderDepth ?? 0);
    const radius = mouth === 'waste' ? geometry.wasteRadius : geometry.tubeRadius;
    return { mouth, dx, dz, clearance: radius - Math.hypot(dx, dz) };
  });
  const closest = candidates.reduce((a, b) => a.clearance >= b.clearance ? a : b);
  const radius = drop.holderDepth === undefined ? 0 : dropRadius(drop.volume ?? referenceVolume);
  const clearance = closest.clearance - radius;
  const lip = closest.mouth === 'waste' ? geometry.wasteRimThickness : geometry.rimThickness;
  const contact = clearance >= (drop.holderDepth === undefined ? 0 : -1e-12) ? 'captured' : closest.clearance >= -radius - lip ? 'rim strike' : 'catch tray';
  const outlet: Outlet = contact === 'captured' ? closest.mouth : 'miss';
  return { ...closest, x, z, radius, clearance, contact, outlet };
}
