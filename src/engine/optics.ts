import type { Channel } from './science';
export const cartridges = {
  '530/24': { center: 530, width: 24 },
  '515/16': { center: 515, width: 16 },
} as const;
export type Cartridge = keyof typeof cartridges;
// Pinned teaching curves. Wavelengths and edge slopes are expressed in nm.
export function cartridgePass(nm: number, cartridge: Cartridge) {
  const { center, width } = cartridges[cartridge];
  return Math.max(0, Math.min(1, (width / 2 + 1 - Math.abs(nm - center)) / 2));
}
export const splitterPass = (nm: number) => Math.max(0, Math.min(1, (560 - nm) / 10));

// Educational emission spectra and bandpass widths in nm, grouped by excitation laser.
export const filters = {
  V450: { center: 450, width: 30, sigma: 39 }, V525: { center: 525, width: 30, sigma: 32 },
  B530: { center: 530, width: 24, sigma: 31 }, B585: { center: 585, width: 24, sigma: 25 },
};
function overlap(source: Channel, detector: Channel) {
  const emission = filters[source], band = filters[detector];
  let integral = 0;
  for (let i = 0; i < band.width; i++) {
    const nm = band.center - band.width / 2 + i + 0.5;
    integral += Math.exp(-0.5 * ((nm - emission.center) / emission.sigma) ** 2);
  }
  return integral;
}
const channels = Object.keys(filters) as Channel[];
export const spectralResponse = Object.fromEntries(channels.map(detector => [detector,
  Object.fromEntries(channels.map(source => [source, source[0] === detector[0]
    ? overlap(source, detector) / overlap(source, source) : 0])),
])) as Record<Channel, Record<Channel, number>>;

export function lightThroughWindow(emission: (nm: number) => number, cartridge: Cartridge) {
  let sum = 0;
  for (let nm = 460.5; nm < 620; nm++) {
    sum += emission(nm) * splitterPass(nm) * cartridgePass(nm, cartridge);
  }
  return sum;
}
function blueResponse(source: Channel, cartridge: Cartridge) {
  const emission = filters[source];
  return lightThroughWindow(nm => Math.exp(-0.5 * ((nm-emission.center)/emission.sigma)**2), cartridge) / overlap(source, source);
}
export const blueWindows = Object.fromEntries(Object.keys(cartridges).map(key => {
  const cartridge = key as Cartridge;
  return [key, Object.fromEntries(channels.map(ch => [ch, ch.startsWith('B') ? blueResponse(ch, cartridge) : 0]))];
})) as Record<Cartridge, Record<Channel, number>>;

// Integrated optical power on each side of the blue dichroic, before either bandpass.
// The same source normalization is used for the recorded B530 response above.
function splitPower(source: 'B530' | 'B585') {
  const { center, sigma } = filters[source];
  let short = 0, long = 0;
  for (let nm = 380.5; nm < 800; nm++) {
    const energy = Math.exp(-.5 * ((nm - center) / sigma) ** 2);
    const fraction = splitterPass(nm);
    short += energy * fraction;
    long += energy * (1 - fraction);
  }
  const norm = overlap(source,source);
  return { short: short / norm, long: long / norm };
}
const blueSplit = { B530: splitPower('B530'), B585: splitPower('B585') };
export function opticalPower(green: number, orange: number, cartridge: Cartridge) {
  const band = blueWindows[cartridge];
  return {
    short: green * blueSplit.B530.short + orange * blueSplit.B585.short,
    long: green * blueSplit.B530.long + orange * blueSplit.B585.long,
    filtered: green * band.B530 + orange * band.B585,
  };
}

function normal(random: () => number) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}
function photoelectrons(mean: number, random: () => number) {
  if (mean < 24) {
    const cutoff = Math.exp(-mean);
    let product = 1, count = 0;
    while ((product *= random()) > cutoff) count++;
    return count;
  }
  return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal(random)));
}
export function fluorescenceSample(signal: number, gain: number, random: () => number) {
  const electronsPerUnit = 48;
  const count = photoelectrons(Math.max(0, signal) * electronsPerUnit / gain, random);
  return count * gain / electronsPerUnit + 0.035 + 0.045 * normal(random);
}
