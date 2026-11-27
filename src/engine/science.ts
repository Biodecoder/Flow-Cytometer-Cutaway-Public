import { spectralResponse, blueWindows, type Cartridge } from './optics';
import { pulseFor } from './pulse';
import { baselineInlet, makeTransit } from './physics';
import type { Inlet, Transit, Contribution, Drop } from './physics';
/** Seeded educational cytometer. All readings and timings are illustrative. */
export const CHANNELS = ['V450', 'V525', 'B530', 'B585'] as const;
export type Channel = (typeof CHANNELS)[number];
export const PARAMETERS = ['FSC-A', 'FSC-H', 'SSC-A', ...CHANNELS] as const;
export type Parameter = (typeof PARAMETERS)[number];
export const TUBES = ['T1', 'T2', 'T3', 'T4'] as const;
export type TubeId = (typeof TUBES)[number];
export type Measurements = Record<Parameter, number> & { 'FSC-W'?: number };
export interface InstrumentConfig {
  cartridge?: Cartridge;
  revision: number;
  lasers: { violet: boolean; blue: boolean };
  gains: Record<Channel, number>;
  transmission?: Record<Channel, number>;
}
export interface Compensation {
  baseline: Record<Channel, number>;
  spill: [number, number, number, number];
  calibratedRevision: number | null;
}
export type Geometry =
  | {
      kind: 'rectangle';
      x: Parameter;
      y: Parameter;
      xMin: number;
      xMax: number;
      yMin: number;
      yMax: number;
    }
  | { kind: 'range'; x: Parameter; min: number; max: number }
  | { kind: 'polygon'; x: Parameter; y: Parameter; vertices: [number, number][] };
export interface Gate {
  id: string;
  parentId: string | null;
  name: string;
  geometry: Geometry;
}
export interface AnalysisConfig {
  revision: number;
  compensation: Compensation;
  gates: Gate[];
  routes: Record<TubeId, string | null>;
}
export interface SortRecord {
  revision: number;
  values: Measurements;
  matchedGateIds: string[];
  gateParents: Record<string, string | null>;
  destination: TubeId | 'waste' | 'reject';
  reason: string;
}
export interface LabEvent {
  transit?: Transit;
  nozzleAt?: number;
  droplet?: Drop;
  addressedDrop?: Drop;
  measurementId?: number | null;
  measuredAt?: number;
  disposition?: 'recorded' | 'merged' | 'below-threshold' | 'recording-closed' | 'detector-dead-time';
  decisionRevision?: number;
  sortingEnabled?: boolean;
  contributors?: Contribution[];
  triggerLevel?: number;
  id: number;
  bornAt: number;
  focusAt: number;
  violetAt: number;
  blueAt: number;
  decisionAt: number;
  chargeAt: number;
  arriveAt: number;
  amplitudes: Record<Detector, number>;
  measured: boolean;
  raw: Measurements;
  ideal: Record<Channel, number>;
  truth: TubeId | null;
  aggregate: boolean;
  coincident: boolean;
  record: SortRecord | null;
  arrived: boolean;
}
const channelValues = (value: number): Record<Channel, number> => ({
  V450: value,
  V525: value,
  B530: value,
  B585: value,
});
const DEFAULT_SEED = 0x72af8491;
const EPSILON = 1e-9;
export const COINCIDENCE_WINDOW = 0.12;
export type Detector = Channel | 'FSC' | 'SSC';
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export function rng(seed: number) {
  let state = seed >>> 0 || DEFAULT_SEED;
  return {
    next: () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 0x100000000;
    },
    state: () => state,
  };
}
export function defaultInstrument(): InstrumentConfig {
  return { revision: 1, cartridge: '530/24', lasers: { violet: true, blue: true }, gains: channelValues(1), transmission: channelValues(1) };
}
export function rawSignals(
  ideal: Record<Channel, number>,
  instrument: InstrumentConfig,
  random: () => number
): Record<Channel, number> {
  const output = channelValues(0);
  for (const ch of CHANNELS) {
    const enabled = ch[0] === 'V' ? instrument.lasers.violet : instrument.lasers.blue;
    const background = 4 + (random() + random() - 1) * 3;
    const response = ch === 'B530' && instrument.cartridge ? blueWindows[instrument.cartridge] : spectralResponse[ch];
    const light = CHANNELS.reduce((sum, source) => sum + ideal[source] * response[source], background);
    output[ch] = enabled ? light * (instrument.transmission?.[ch] ?? 1) * instrument.gains[ch] : 0;
  }
  return output;
}
/** Separate calibration RNG: looking at controls never changes the experiment sequence. */
export function acquireControl(kind: string, instrument: InstrumentConfig, inlet: Inlet = baselineInlet): Measurements[] {
  const hash = [...kind].reduce((acc, char) => ((acc * 31) ^ char.charCodeAt(0)) >>> 0, 41917);
  const random = rng(hash);
  return Array.from({ length: 128 }, (_, i) => {
    const ideal = channelValues(0);
    for (const channel of CHANNELS) {
      const positive = kind === channel || (kind.startsWith('FMO:') && kind.slice(4) !== channel);
      ideal[channel] = positive ? 75 + (random.next() + random.next() - 1) * 20 : 0;
    }
    const fsc = 50 + random.next() * 15;
    const fluorescence = rawSignals(ideal, instrument, random.next);
    const transit = makeTransit(8117, i + 1, inlet);
    transit.detectorGains = instrument.gains;
    const event = { aggregate: false, transit, amplitudes: { ...fluorescence, FSC: fsc, SSC: 35 } };
    for (const channel of CHANNELS) fluorescence[channel] = pulseFor(event, channel).area;
    return {
      ...fluorescence,
      'FSC-A': fsc,
      'FSC-H': fsc + (random.next() - 0.5) * 5,
      'SSC-A': 35 + random.next() * 20,
    };
  });
}
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
export function estimateCompensation(
  controls: Record<string, Measurements[]>,
  instrument: InstrumentConfig
): Compensation {
  if (!controls.unstained?.length || CHANNELS.some((channel) => !controls[channel]?.length))
    throw new Error('Acquire an unstained control and all four single-positive controls.');
  const baseline = channelValues(0);
  for (const channel of CHANNELS)
    baseline[channel] = median(controls.unstained.map((value) => value[channel]));
  const pairs: [Channel, Channel][] = [
    ['V450', 'V525'],
    ['V525', 'V450'],
    ['B530', 'B585'],
    ['B585', 'B530'],
  ];
  const spill = pairs.map(([source, destination]) => {
    const primary = median(controls[source].map((value) => value[source])) - baseline[source];
    const secondary =
      median(controls[source].map((value) => value[destination])) - baseline[destination];
    if (!Number.isFinite(primary) || primary < 10)
      throw new Error(
        `The ${source} control has insufficient signal. Enable its laser and reacquire controls.`
      );
    const coefficient = secondary / primary;
    if (!Number.isFinite(coefficient) || coefficient > 0.5 || coefficient < -0.03)
      throw new Error('Control measurements are outside this teaching model’s compensation range.');
    return clamp(coefficient, 0, 0.5);
  }) as Compensation['spill'];
  return { baseline, spill, calibratedRevision: instrument.revision };
}
export function defaultAnalysis(instrument = defaultInstrument()): AnalysisConfig {
  const controls: Record<string, Measurements[]> = {
    unstained: acquireControl('unstained', instrument),
  };
  CHANNELS.forEach((channel) => {
    controls[channel] = acquireControl(channel, instrument);
  });
  let compensation: Compensation;
  try {
    compensation = estimateCompensation(controls, instrument);
  } catch {
    compensation = { baseline: channelValues(4), spill: [0, 0, 0, 0], calibratedRevision: null };
  }
  const rectangle = (xMin: number, xMax: number, yMin: number, yMax: number): Geometry => ({
    kind: 'rectangle',
    x: 'V450',
    y: 'B530',
    xMin,
    xMax,
    yMin,
    yMax,
  });
  return {
    revision: 1,
    compensation,
    gates: [
      {
        id: 'cells',
        parentId: null,
        name: 'Cells',
        geometry: {
          kind: 'rectangle',
          x: 'FSC-A',
          y: 'SSC-A',
          xMin: 22,
          xMax: 140,
          yMin: 10,
          yMax: 100,
        },
      },
      {
        id: 'singlets',
        parentId: 'cells',
        name: 'Singlets',
        geometry: {
          kind: 'polygon',
          x: 'FSC-A',
          y: 'FSC-H',
          vertices: [
            [20, 10],
            [125, 115],
            [125, 135],
            [20, 30],
          ],
        },
      },
      {
        id: 'p1',
        parentId: 'singlets',
        name: 'Double positive',
        geometry: rectangle(50, 160, 50, 160),
      },
      {
        id: 'p2',
        parentId: 'singlets',
        name: 'V450 positive',
        geometry: rectangle(50, 160, -30, 49.999),
      },
      {
        id: 'p3',
        parentId: 'singlets',
        name: 'B530 positive',
        geometry: rectangle(-30, 49.999, 50, 160),
      },
      {
        id: 'p4',
        parentId: 'singlets',
        name: 'Double negative',
        geometry: rectangle(-30, 49.999, -30, 49.999),
      },
    ],
    routes: { T1: 'p1', T2: 'p2', T3: 'p3', T4: 'p4' },
  };
}
function onSegment(point: [number, number], a: [number, number], b: [number, number]) {
  const cross = (point[0] - a[0]) * (b[1] - a[1]) - (point[1] - a[1]) * (b[0] - a[0]);
  return (
    Math.abs(cross) < EPSILON &&
    point[0] >= Math.min(a[0], b[0]) - EPSILON &&
    point[0] <= Math.max(a[0], b[0]) + EPSILON &&
    point[1] >= Math.min(a[1], b[1]) - EPSILON &&
    point[1] <= Math.max(a[1], b[1]) + EPSILON
  );
}
function contains(geometry: Geometry, values: Measurements): boolean {
  const x = values[geometry.x];
  if (!Number.isFinite(x)) return false;
  if (geometry.kind === 'range') return x >= geometry.min && x <= geometry.max;
  const y = values[geometry.y];
  if (!Number.isFinite(y)) return false;
  if (geometry.kind === 'rectangle')
    return x >= geometry.xMin && x <= geometry.xMax && y >= geometry.yMin && y <= geometry.yMax;
  let inside = false;
  for (let i = 0, j = geometry.vertices.length - 1; i < geometry.vertices.length; j = i++) {
    const a = geometry.vertices[j],
      b = geometry.vertices[i];
    if (onSegment([x, y], a, b)) return true;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
  }
  return inside;
}
/** Membership always includes every ancestor; NOT/OR graphs are deliberately excluded. */
export function gateMembership(values: Measurements, gates: Gate[]): string[] {
  const members = new Map<string, boolean>();
  const byId = new Map(gates.map((gate) => [gate.id, gate]));
  const visit = (id: string, path: Set<string>): boolean => {
    if (members.has(id)) return members.get(id)!;
    const gate = byId.get(id);
    if (!gate || path.has(id)) return false;
    const next = new Set(path).add(id);
    const result =
      (gate.parentId === null || visit(gate.parentId, next)) && contains(gate.geometry, values);
    members.set(id, result);
    return result;
  };
  return gates.filter((gate) => visit(gate.id, new Set())).map((gate) => gate.id);
}
function segmentsCross(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number]
): boolean {
  const orient = (p: [number, number], q: [number, number], r: [number, number]) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const abC = orient(a, b, c),
    abD = orient(a, b, d),
    cdA = orient(c, d, a),
    cdB = orient(c, d, b);
  return (
    (abC * abD < 0 && cdA * cdB < 0) ||
    onSegment(c, a, b) ||
    onSegment(d, a, b) ||
    onSegment(a, c, d) ||
    onSegment(b, c, d)
  );
}
export function validateAnalysis(config: AnalysisConfig): string[] {
  const errors: string[] = [],
    ids = new Set<string>();
  if (config.gates.length > 16) errors.push('Use at most 16 gates.');
  if (!Number.isInteger(config.revision) || config.revision < 1)
    errors.push('Analysis revision must be a positive integer.');
  if (
    config.compensation.spill.length !== 4 ||
    config.compensation.spill.some((value) => !Number.isFinite(value) || value < 0 || value > 0.5)
  )
    errors.push('Spillover coefficients must be between 0% and 50%.');
  if (CHANNELS.some((channel) => !Number.isFinite(config.compensation.baseline[channel])))
    errors.push('Compensation baselines must be finite.');
  for (const gate of config.gates) {
    if (!gate.id || ids.has(gate.id)) errors.push('Every gate needs a unique identifier.');
    ids.add(gate.id);
    if (!gate.name.trim()) errors.push('Every gate needs a name.');
    const g = gate.geometry;
    if (!PARAMETERS.includes(g.x)) errors.push(`${gate.name}: unknown horizontal parameter.`);
    if (g.kind !== 'range' && (!PARAMETERS.includes(g.y) || g.x === g.y))
      errors.push(`${gate.name}: choose two different parameters.`);
    if (g.kind === 'range' && (!Number.isFinite(g.min) || !Number.isFinite(g.max) || g.min >= g.max))
      errors.push(`${gate.name}: range minimum must be below maximum.`);
    if (
      g.kind === 'rectangle' &&
      (![g.xMin, g.xMax, g.yMin, g.yMax].every(Number.isFinite) || g.xMin >= g.xMax || g.yMin >= g.yMax)
    )
      errors.push(`${gate.name}: rectangle bounds must be finite and ordered.`);
    if (g.kind === 'polygon') {
      const n = g.vertices.length;
      if (n < 3 || n > 12 || !g.vertices.flat().every(Number.isFinite))
        errors.push(`${gate.name}: use 3–12 finite vertices.`);
      let area = 0,
        invalid = false;
      for (let i = 0; i < n; i++) {
        const a = g.vertices[i],
          b = g.vertices[(i + 1) % n];
        area += a[0] * b[1] - b[0] * a[1];
        if (a[0] === b[0] && a[1] === b[1]) invalid = true;
        for (let j = i + 1; j < n; j++) {
          if (j === i + 1 || (i === 0 && j === n - 1)) continue;
          if (segmentsCross(a, b, g.vertices[j], g.vertices[(j + 1) % n])) invalid = true;
        }
      }
      if (invalid || Math.abs(area) < EPSILON)
        errors.push(`${gate.name}: polygon must not cross itself or have zero area.`);
    }
  }
  for (const gate of config.gates) {
    let current: Gate | undefined = gate,
      depth = 0;
    const ancestors = new Set<string>();
    while (current) {
      if (ancestors.has(current.id)) {
        errors.push(`${gate.name}: cyclic ancestry is not allowed.`);
        break;
      }
      ancestors.add(current.id);
      depth++;
      if (depth > 5) {
        errors.push(`${gate.name}: use at most five hierarchy levels.`);
        break;
      }
      if (current.parentId === null) break;
      const parent = config.gates.find((candidate) => candidate.id === current!.parentId);
      if (!parent) {
        errors.push(`${gate.name}: parent gate is missing.`);
        break;
      }
      current = parent;
    }
  }
  const assigned = new Set<string>();
  for (const tube of TUBES) {
    const id = config.routes[tube];
    if (!id) continue;
    if (!ids.has(id)) errors.push(`${tube}: assigned gate is missing.`);
    if (assigned.has(id)) errors.push('A gate can feed only one collection tube.');
    if (config.gates.some((gate) => gate.parentId === id))
      errors.push(`${tube}: route a terminal population, not its parent.`);
    assigned.add(id);
  }
  return [...new Set(errors)];
}
export function measuredValues(event: Pick<LabEvent, 'raw'>, compensation: Compensation): Measurements {
  const values = { ...event.raw };
  for (let block = 0; block < 2; block++) {
    const a = CHANNELS[block * 2],
      b = CHANNELS[block * 2 + 1];
    const ab = compensation.spill[block * 2],
      ba = compensation.spill[block * 2 + 1];
    const primary = event.raw[a] - compensation.baseline[a],
      secondary = event.raw[b] - compensation.baseline[b];
    const determinant = 1 - ab * ba;
    values[a] = (primary - ba * secondary) / determinant;
    values[b] = (secondary - ab * primary) / determinant;
  }
  return values;
}
export function eventPhase(event: LabEvent, time: number): string {
  if (time < event.focusAt) return 'Sample entry';
  if (time < event.violetAt) return 'Sheath focusing';
  if (time < event.blueAt) return 'Violet measurement';
  if (time < event.decisionAt) return 'Blue measurement';
  if (time < event.chargeAt) return 'Sort decision';
  if (time < event.arriveAt) return 'Breakoff and deflection';
  return 'Arrival';
}
export function eventProgress(event: LabEvent, time: number): number {
  const interpolate = (start: number, end: number, a: number, b: number) =>
    a + (b - a) * clamp((time - start) / (end - start), 0, 1);
  if (time < event.violetAt) return interpolate(event.bornAt, event.violetAt, 0, 0.3);
  if (time < event.blueAt) return interpolate(event.violetAt, event.blueAt, 0.3, 0.45);
  if (time < event.chargeAt) return interpolate(event.blueAt, event.chargeAt, 0.45, 0.65);
  return interpolate(event.chargeAt, event.arriveAt, 0.65, 1);
}
