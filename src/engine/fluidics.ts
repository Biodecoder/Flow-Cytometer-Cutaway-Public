// Relative hydraulic units. Downstream resistance is 0.8; the clean and
// restricted filters add 0.2 and 0.7 respectively. The two pressure taps
// bracket the filter. A compliant line settles toward its new steady flow.
export const settlingTime = 0.35;
export const lineCapacity = 8;
export const downstreamResistance = 0.8;
export const compliance = 0.9375;
export function sheathTimeConstant(filter: FilterCondition) {
  const resistance = filter === 'restricted' ? 0.7 : 0.2;
  return (compliance * downstreamResistance * resistance) / (resistance + downstreamResistance);
}
export type FilterCondition = 'clean' | 'restricted';
export interface Flow {
  sample: number;
  sheath: number;
}
export interface HydraulicEpoch {
  at: number;
  initial: Flow;
  target: Flow;
  pressure: number;
  sampleSetting: number;
  filter: FilterCondition;
  service: 'acquire' | 'prime' | 'rinse' | 'idle';
}
export interface Hydraulics {
  epochs: HydraulicEpoch[];
  filled: number;
  initialFill: number;
  elastic: number;
  initialElastic: number;
  sampleUsed: number;
  sheathUsed: number;
  inFlight: number;
  inJet: number;
  outlets: Record<'T1' | 'T2' | 'T3' | 'T4' | 'waste' | 'miss', number>;
}
export function epoch(
  at: number,
  sample: number,
  pressure: number,
  filter: FilterCondition,
  service: HydraulicEpoch['service'],
  previous?: Flow
): HydraulicEpoch {
  const target = {
    sample: service === 'acquire' ? sample : 0,
    sheath: service === 'idle' ? 0 : pressure / (filter === 'restricted' ? 1.5 : 1),
  };
  return { at, initial: previous ?? target, target, pressure, sampleSetting: sample, filter, service };
}
export function newHydraulics(primed: boolean): Hydraulics {
  const filled = primed ? lineCapacity : 0;
  const elastic = primed ? compliance * downstreamResistance * 9 : 0;
  return {
    epochs: [epoch(0, 3, 9, 'clean', primed ? 'acquire' : 'idle')],
    filled,
    initialFill: filled,
    elastic,
    initialElastic: elastic,
    sampleUsed: 0,
    sheathUsed: 0,
    inFlight: 0,
    inJet: 0,
    outlets: { T1: 0, T2: 0, T3: 0, T4: 0, waste: 0, miss: 0 },
  };
}
export function epochAt<T extends { at: number }>(epochs: readonly T[], at: number) {
  let lo = 0,
    hi = epochs.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (epochs[mid].at <= at) lo = mid;
    else hi = mid;
  }
  return epochs[lo];
}
export function flowAt(e: HydraulicEpoch, at: number): Flow {
  if (e.initial.sample === e.target.sample && e.initial.sheath === e.target.sheath) return e.target;
  const elapsed = Math.max(0, at - e.at);
  return {
    sample: e.target.sample + (e.initial.sample - e.target.sample) * Math.exp(-elapsed / settlingTime),
    sheath:
      e.target.sheath +
      (e.initial.sheath - e.target.sheath) * Math.exp(-elapsed / sheathTimeConstant(e.filter)),
  };
}
export function delivered(e: HydraulicEpoch, from: number, to: number): Flow {
  const dt = to - from;
  const integral = (tau: number) => tau * Math.exp(-(from - e.at) / tau) * -Math.expm1(-dt / tau);
  return {
    sample: e.target.sample * dt + (e.initial.sample - e.target.sample) * integral(settlingTime),
    sheath:
      e.target.sheath * dt + (e.initial.sheath - e.target.sheath) * integral(sheathTimeConstant(e.filter)),
  };
}
export function massResidual(h: Hydraulics) {
  return (
    h.sampleUsed +
    h.sheathUsed +
    h.initialFill +
    h.initialElastic -
    h.elastic -
    h.filled -
    h.inFlight -
    h.inJet -
    Object.values(h.outlets).reduce((sum, x) => sum + x, 0)
  );
}
// Velocity is linear in both branch flows for a bead at a fixed fractional
// cross-sectional radius, including the radial velocity correction in makeTransit.
export function travelled(flow: Flow, radialFractionSquared: number) {
  return (flow.sheath + flow.sample * (1 - 0.12 * 0.35 ** 2 * radialFractionSquared)) / 12;
}
export function distanceBetween(epochs: HydraulicEpoch[], from: number, to: number, radius2: number) {
  let sum = 0;
  for (let i = epochs.indexOf(epochAt(epochs, from)); i < epochs.length && from < to; i++) {
    const end = Math.min(to, epochs[i + 1]?.at ?? to);
    sum += travelled(delivered(epochs[i], from, end), radius2);
    from = end;
  }
  return sum;
}
export function timeForDistance(e: HydraulicEpoch, from: number, distance: number, radius2: number) {
  if (distance <= 0) return from;
  const v = travelled(e.target, radius2);
  if (e.initial.sample === e.target.sample && e.initial.sheath === e.target.sheath)
    return from + distance / v;
  let lo = from,
    hi = from + distance / Math.max(0.001, Math.min(travelled(flowAt(e, from), radius2), v));
  while (travelled(delivered(e, from, hi), radius2) < distance) hi += hi - from;
  for (let i = 0; i < 38; i++) {
    const mid = (lo + hi) / 2;
    if (travelled(delivered(e, from, mid), radius2) < distance) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
export function timeForSample(e: HydraulicEpoch, from: number, volume: number) {
  if (e.initial.sample === e.target.sample) return from + volume / e.target.sample;
  let lo = from,
    hi = from + volume / e.target.sample + 2 * settlingTime;
  while (delivered(e, from, hi).sample < volume) hi += hi - from;
  for (let i = 0; i < 38; i++) {
    const mid = (lo + hi) / 2;
    if (delivered(e, from, mid).sample < volume) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
export function addEpoch(h: Hydraulics, e: HydraulicEpoch) {
  if (h.epochs.at(-1)?.at === e.at) h.epochs.pop();
  h.epochs.push(e);
}
