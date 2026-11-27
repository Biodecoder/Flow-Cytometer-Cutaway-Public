import fit from './aj01-fit.json';
export { fit as beadFit };
// Convert the fitted robust CV to log-normal scatter. One seed supplies the same
// specimen brightness in every paired acquisition. Overall reference gain is arbitrary.
export function beadIntensity(rank: number, random: () => number) {
  const peak = fit.peaks[rank];
  const normal = Math.sqrt(-2 * Math.log(Math.max(1e-9, random()))) * Math.cos(2 * Math.PI * random());
  return 64 * peak.ratio * Math.exp((normal * peak.cv) / 100);
}
