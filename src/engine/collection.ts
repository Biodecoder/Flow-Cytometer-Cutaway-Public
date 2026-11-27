import geometry from './sorter-geometry.json';
import { apertureImpact } from './flight';
import type { Drop } from './physics';

export const collectionGeometry = {
  mouthY: geometry.mouthY, tubeRadius: geometry.tubeRadius, jetZ: geometry.jetZ,
  wasteRadius: geometry.wasteRadius, pitch: geometry.tubePitch, rim: geometry.rimThickness, wasteRim: geometry.wasteRimThickness,
  bottom: .845, shoulder: 1.07, baseRadius: .064, liquidRadius: .174,
  referenceDropRadius: geometry.referenceDropRadius, referenceVolume: geometry.referenceVolume, startingVolume: 24,
};
export const liquidScale = 4 * Math.PI * collectionGeometry.referenceDropRadius ** 3 / (3 * collectionGeometry.referenceVolume);
const { bottom, shoulder, baseRadius, liquidRadius } = collectionGeometry;
export function volumeBelow(y: number) {
  const h = Math.max(0, Math.min(shoulder, y) - bottom);
  const r = baseRadius + (liquidRadius - baseRadius) * h / (shoulder - bottom);
  return (Math.PI * h * (baseRadius ** 2 + baseRadius * r + r ** 2) / 3 +
    Math.PI * liquidRadius ** 2 * Math.max(0, y - shoulder)) / liquidScale;
}
export function surfaceHeight(volume: number) {
  let lo = bottom, hi = geometry.mouthY;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (volumeBelow(mid) < volume) lo = mid;
    else hi = mid;
  }
  return (hi + lo) / 2;
}

// A separate bead-free setup cycle. Times use the same enlarged flight scale as acquisition.
export function calibrationDrops(depth: number, fieldScale: number, jet: {held?:boolean;breakY?:number;axialSpeed:number;period:number}, flow: number): Drop[] {
  return [-2, -1, 0, 1, 2].map((charge, i) => {
    const breakAt = i * jet.period;
    const breakY = jet.breakY ?? geometry.breakY;
    const drop: Drop = { id:i, breakAt, breakY, landAt:breakAt + (breakY-geometry.mouthY)/jet.axialSpeed,
      charge:jet.held ? 0 : charge, volume:flow*jet.period, holderDepth:depth, fieldScale,
      occupants:[], requests:[], measurements:[], landed:true, reason:'test-sort', outlet:null, arrival:null };
    drop.impact = apertureImpact(drop);
    drop.outlet = drop.impact.outlet;
    drop.arrival = { at:drop.landAt, outlet:drop.outlet, particleIds:[] };
    return drop;
  });
}

