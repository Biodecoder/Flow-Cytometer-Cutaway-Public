import { beamExposure, beamFor, flowCell, sigmaBins, termFor, binsPerTick, clockHz } from './physics';
import { fluorescenceSample } from './optics';
import { rng } from './science';
import type { Detector, LabEvent } from './science';

const SAMPLE_COUNT = 49;
export const PULSE_BIN_DURATION = 1 / 8;
// Gaussian transit through a focused beam. This sigma gives an integrated
// singlet area of one normalized time unit per unit of peak amplitude.
const SIGMA = 8 / Math.sqrt(2 * Math.PI);
const gaussian = (x: number) => Math.exp(-0.5 * (x / SIGMA) ** 2);
const singlet = Array.from({ length: SAMPLE_COUNT }, (_, i) => gaussian(i - 24));
// Two close particles form a partially resolved pulse. The unequal lobes
// give the composite a larger area-to-height ratio than an isolated bead.
const doublet = Array.from(
  { length: SAMPLE_COUNT },
  (_, i) => gaussian(i - 21) + 0.85 * gaussian(i - 29)
);

function legacyPulse(event: Pick<LabEvent, 'aggregate' | 'amplitudes'>, detector: Detector) {
  const profile = event.aggregate ? doublet : singlet;
  const amplitude = event.amplitudes[detector];
  const samples = profile.map((weight) =>
    Math.max(0, Math.min(255, Math.round(16 * amplitude * weight) / 16))
  );
  const height = Math.max(...samples);
  const peakIndex = samples.indexOf(height);
  // A short noise-free acquisition window encompasses the contiguous
  // excursion above the first resolvable digitizer increment.
  const start = samples.findIndex((sample) => sample > 0);
  let end = samples.length - 1;
  while (end >= 0 && samples[end] <= 0) end--;
  const width = start < 0 ? 0 : (end - start + 1) * PULSE_BIN_DURATION;
  const area = samples.reduce((sum, sample) => sum + sample, 0) * PULSE_BIN_DURATION;
  return { samples, height, area, width, peakIndex, start, end, clipped: height === 255 };
}

type PulseEvent = Pick<LabEvent, 'aggregate' | 'amplitudes'> &
  Partial<Pick<LabEvent, 'id' | 'transit' | 'contributors' | 'triggerLevel' | 'blueAt' | 'violetAt'>>;
export function pulseFor(event: PulseEvent, detector: Detector) {
  if (!event.transit) return legacyPulse(event, detector);
  const t = event.transit;
  const terms = event.contributors ?? [
    {
      id: event.id ?? 0,
      shift: 0,
      violetShift: 0,
      transit: t,
      amplitudes: event.amplitudes,
      aggregate: event.aggregate,
    },
  ];
  const centers = terms.map((x) => (detector.startsWith('V') ? x.violetShift : x.shift));
  const crossing = detector.startsWith('V') ? event.violetAt : event.blueAt;
  const adcTime = (crossing ?? 0) * clockHz * binsPerTick - (t.adcPhase ?? 0);
  const phase = t.model === 4 ? adcTime - Math.round(adcTime) : 0;
  const left = Math.min(-24, Math.floor(Math.min(...centers)) - 24);
  const right = Math.max(24, Math.ceil(Math.max(...centers)) + 24);
  const noise = rng(
    t.noiseSeed ^ (detector.charCodeAt(0) * 131 + detector.charCodeAt(detector.length - 1))
  ).next;
  const bench = t.beadPeak !== undefined;
  const quant = bench ? 65536 : 16,
    ceiling = bench ? 65535 : 255;
  const response = terms.map((term, j) => {
    const transit = detector.startsWith('V') && term.transit.violetOptics ? { ...term.transit, ...term.transit.violetOptics } : term.transit;
    return ({
    center: centers[j] + phase,
    // Moment match a uniformly fluorescent sphere projected onto the axial beam profile.
    sigma: term.transit.model === 4
      ? Math.hypot(beamFor(detector).axialSigma, term.transit.diameter * flowCell.beadDiameter / Math.sqrt(20)) *
        clockHz * binsPerTick / (flowCell.referenceSpeed * transit.velocity)
      : sigmaBins(term.transit),
    amp: term.amplitudes[detector] * beamExposure(transit, detector),
    aggregate: term.aggregate,
  }); });
  const samples = Array.from({ length: right - left + 1 }, (_, bin) => {
    const u = bin + left;
    let signal = 0;
    for (const term of response) {
      const { amp, sigma } = term,
        x = u - term.center;
      const gauss = (z: number) => Math.exp(-0.5 * (z / sigma) ** 2);
      signal += amp * (term.aggregate ? gauss(x + 3) + 0.85 * gauss(x - 5) : gauss(x));
    }
    if (t.detectorGains && detector !== 'FSC' && detector !== 'SSC') {
      const value = fluorescenceSample(signal, t.detectorGains[detector], noise);
      return Math.max(0, Math.min(ceiling, Math.round(value * quant) / quant));
    }
    const baselineNoise = (noise() + noise() - 1) * (bench ? 0.0003 : 0.16);
    return Math.max(0, Math.min(ceiling, Math.round((signal + baselineNoise) * quant) / quant));
  });
  const height = Math.max(...samples),
    peakIndex = samples.indexOf(height);
  // Electronics extend a modest window on either side of the resolved excursion.
  const level =
    detector === 'FSC'
      ? Math.max(0.2, event.triggerLevel ?? 8)
      : Math.max(bench ? 0.0008 : 0.2, height * 0.04);
  const first = samples.findIndex((v) => v >= level);
  let last = samples.length - 1;
  while (last >= 0 && samples[last] < level) last--;
  const start = first < 0 ? -1 : Math.max(0, first - 4),
    end = last < 0 ? -1 : Math.min(samples.length - 1, last + 4);
  const area =
    start < 0 ? 0 : samples.slice(start, end + 1).reduce((a, b) => a + b, 0) * PULSE_BIN_DURATION;
  let crossings: [number, number] | undefined;
  if (t.model === 4 && first >= 0) {
    const edge = (outside: number, inside: number) => samples[inside] === samples[outside]
      ? inside : outside + (inside - outside) * (level - samples[outside]) / (samples[inside] - samples[outside]);
    crossings = [first === 0 ? 0 : edge(first - 1, first), last === samples.length - 1 ? last : edge(last + 1, last)];
  }
  return {
    samples,
    height,
    area,
    originBin: -left + phase,
    ...(crossings ? { crossings } : {}),
    width: crossings ? (crossings[1] - crossings[0]) * PULSE_BIN_DURATION : first < 0 ? 0 : (last - first + 1) * PULSE_BIN_DURATION,
    peakIndex,
    start,
    end,
    clipped: height === ceiling,
  };
}

export function pulseAtTime(event: LabEvent, detector: Detector, time: number) {
  const full = pulseFor(event, detector);
  const intercept = detector.startsWith('V') ? event.violetAt : event.blueAt;
  const origin = 'originBin' in full ? Number(full.originBin) : 24;
  const cursor = Math.floor(origin + (time - intercept) * clockHz * binsPerTick + 1e-7);
  const total = full.samples.length;
  const closed = full.start >= 0 ? cursor >= full.end : cursor >= total - 1;
  if (cursor < 0) return { pulse: null, cursor, total, closed };
  if (cursor >= total - 1) return { pulse: full, cursor, total, closed };
  const samples = full.samples.slice(0, cursor + 1);
  const height = Math.max(...samples);
  const start = full.start >= 0 && full.start <= cursor ? full.start : -1;
  const end = start < 0 ? -1 : Math.min(cursor, full.end);
  const area = start < 0 ? 0 : samples.slice(start, end + 1).reduce((a, b) => a + b, 0) * PULSE_BIN_DURATION;
  const pulse = {
    ...full,
    samples,
    height,
    peakIndex: samples.indexOf(height),
    start,
    end,
    area,
    width: closed ? full.width : 0,
    clipped: full.clipped && height === full.height,
  };
  return { pulse, cursor, total, closed };
}

export function resolveGap(preceding: readonly LabEvent[], next: LabEvent, threshold: number) {
  const last = preceding[preceding.length - 1];
  const spacing = Math.round((next.blueAt - last.blueAt) * clockHz * binsPerTick);
  if (spacing > 48) return true;
  const leader = preceding[0];
  const composite = pulseFor({
    ...leader,
    contributors: [...preceding, next].map(p => termFor(p, leader)),
  }, 'FSC');
  const origin = 'originBin' in composite ? Number(composite.originBin) : 24;
  const start = Math.round(origin + (last.blueAt - leader.blueAt) * clockHz * binsPerTick);
  return composite.samples.slice(start, start + spacing + 1).some(v => v < Math.max(0.2, threshold));
}
