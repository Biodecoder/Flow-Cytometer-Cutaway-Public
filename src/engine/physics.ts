import type { Channel, Detector, LabEvent, TubeId } from './science';
import { rng } from './science';
import cell from './flow-cell.json';
import type { Cartridge } from './optics';
export { cell as flowCell };

export type Outlet = TubeId | 'waste' | 'miss';
export interface Inlet {
  concentration: number;
  sampleFlow: number;
  sheathFlow: number;
  alignment: number;
  delayPeriods: number;
  drive?: number;
  holderDepth?: number;
}
export type Change = 'concentration' | 'sampleFlow' | 'alignment' | 'delayPeriods' | 'transitSpeed' | 'cartridge' | 'sheathFilter' | 'drive' | 'holderDepth';
export interface Transit extends Inlet {
  model?: 4;
  adcPhase?: number;
  violetOptics?: Pick<Transit,'velocity'|'lateral'|'radial'>;
  hydraulic?: { sampleSetting: number; sheathSetting: number; filter: 'clean'|'restricted'; violet: {sample:number; sheath:number}; blue: {sample:number; sheath:number} };
  cartridge?: Cartridge;
  velocity: number;
  coreRadius: number;
  lateral: number;
  radial: number;
  diameter: number;
  noiseSeed: number;
  beadPeak?: number;
  detectorGains?: Record<Channel, number>;
}
export interface Contribution {
  id: number;
  shift: number;
  violetShift: number;
  transit: Transit;
  amplitudes: Record<Detector, number>;
  aggregate: boolean;
}
export interface Drop {
  impact?: ReturnType<typeof import('./flight').apertureImpact>;
  id: number;
  volume?: number;
  breakY?: number;
  held?: boolean;
  occupants: number[];
  measurements: number[];
  requests: { measurementId: number; destination: string; revision: number }[];
  breakAt: number;
  landAt: number;
  charge: number | null;
  outlet: Outlet | null;
  reason: string;
  landed: boolean;
  fieldScale?: number;
  holderDepth?: number;
  arrival: { at: number; outlet: Outlet; particleIds: number[] } | null;
}
export interface PhysicalCounts {
  input: number;
  arrivals: number;
  formed: number;
  landed: number;
  waste: number;
  tubes: Record<TubeId, number>;
  correct: Record<TubeId, number>;
  merged: number;
  untriggered: number;
  afterLimit: number;
  deadTime: number;
  targets: Record<TubeId, number>;
  dropTubes: Record<TubeId, number>;
  emptyAddressed: number;
  missedAperture: number;
  missedMeasurements: number;
}
export const blankTubes = (): Record<TubeId, number> => ({ T1: 0, T2: 0, T3: 0, T4: 0 });
export const baselineInlet: Inlet = { concentration: 1, sampleFlow: 3, sheathFlow: 9, alignment: 0, delayPeriods: 0, drive: 1, holderDepth: 0 };
export const binsPerTick = 5;
export const clockHz = 60;
export const dropPeriod = 12; // ticks per simulated droplet, in the enlarged teaching view
export function makeTransit(seed: number, id: number, inlet: Inlet): Transit {
  const r = rng(seed ^ Math.imul(id, 0x9e3779b1)).next;
  const coreRadius = 0.35 * Math.sqrt(inlet.sampleFlow / (inlet.sampleFlow + inlet.sheathFlow));
  const radius = coreRadius * Math.sqrt(r()),
    angle = 2 * Math.PI * r();
  const lateral = radius * Math.cos(angle),
    radial = radius * Math.sin(angle);
  const velocity = ((inlet.sheathFlow + inlet.sampleFlow) / 12) * (1 - 0.12 * radius ** 2);
  return {
    ...inlet,
    coreRadius,
    lateral,
    radial,
    velocity,
    diameter: 0.98 + 0.04 * r(),
    noiseSeed: Math.floor(r() * 0x7fffffff),
    model: 4,
    adcPhase: rng(seed ^ 0x173e627).next(),
    cartridge: '530/24',
  };
}
export function beamExposure(t: Transit, detector: Detector) {
  const waist = t.model === 4 ? beamFor(detector).lateralSigma / cell.coreScale : detector.startsWith('V') ? 0.48 : 0.52;
  return Math.exp((-0.5 * ((t.lateral - t.alignment) ** 2 + t.radial ** 2)) / waist ** 2);
}
export const beamFor = (detector: Detector) => detector.startsWith('V') ? cell.violet : cell.blue;
export function blueTransitInterval(velocity: number) {
  return (cell.violet.center[1] - cell.blue.center[1]) / (cell.referenceSpeed * velocity);
}
export function termFor(e: LabEvent, leader: LabEvent): Contribution {
  return {
    id: e.id,
    shift: (e.blueAt - leader.blueAt) * clockHz * binsPerTick,
    violetShift: (e.violetAt - leader.violetAt) * clockHz * binsPerTick,
    transit: e.transit!,
    amplitudes: e.amplitudes,
    aggregate: e.aggregate,
  };
}
export function sigmaBins(t: Transit) {
  return Math.sqrt((3 * t.diameter) ** 2 + 1.1 ** 2) / t.velocity;
}
// Unrounded arrival times retain multiple births per simulation tick.
export function arrivalGap(uniform: number, rate: number) {
  return -Math.log1p(-uniform) * clockHz / rate;
}
export function transferTicks(velocity: number) {
  return Math.max(24, Math.round(27 / velocity));
}
export function commandSlot(blueAt: number, inlet: Inlet) {
  const bulkVelocity = (inlet.sampleFlow + inlet.sheathFlow) / 12;
  return Math.floor((Math.round(blueAt * clockHz) + transferTicks(bulkVelocity)) / dropPeriod) + inlet.delayPeriods;
}
export function routingForRequests(requests: Drop['requests']) {
  const destinations = new Set(requests.map(r => r.destination));
  const first = requests[0]?.destination;
  const tube = first === 'T1' || first === 'T2' || first === 'T3' || first === 'T4';
  const outlet: Outlet = destinations.size === 1 && tube ? first : 'waste';
  const reason = destinations.size > 1 ? 'conflicting-requests' : outlet !== 'waste'
    ? 'requested-tube' : requests.length ? 'no-charge' : 'no-trigger';
  const charge = { T1: -2, T2: -1, T3: 1, T4: 2, waste: 0 }[outlet];
  return { outlet, reason, charge };
}

export function unrecordedReason(e: LabEvent) {
  switch (e.disposition) {
    case 'recording-closed': return 'Recording limit reached';
    case 'detector-dead-time': return 'Detector overload · waiting to re-arm';
    case 'below-threshold': return 'Below trigger';
    default: return 'Unrecorded · cause unavailable';
  }
}
export function finalOutlet(e: LabEvent): Outlet {
  if (e.droplet) return e.droplet.arrival?.outlet ?? e.droplet.outlet ?? 'waste';
  const dest = e.record?.destination;
  return dest && dest !== 'reject' ? dest : 'waste';
}
