import {
  baselineInlet,
  blueTransitInterval,
  arrivalGap,
  commandSlot,
  transferTicks,
  routingForRequests,
  blankTubes,
  clockHz,
  dropPeriod,
  makeTransit,
  termFor,
  type Inlet,
  type Drop,
  type PhysicalCounts,
  type Change,
} from './physics';
import { calibrationDrops } from './collection';
import { apertureImpact, intercept, sorterGeometry, jetState, type JetEpoch, type JetState } from './flight';
import { blueWindows, cartridges } from './optics';
export * from './optics';
export * from './flight';
import { addEpoch, compliance, downstreamResistance, delivered, distanceBetween, epoch, epochAt, flowAt, lineCapacity, newHydraulics, timeForDistance, timeForSample, type FilterCondition, type HydraulicEpoch, type Hydraulics } from './fluidics';
export * from './fluidics';
import { beadIntensity } from './beads';
export * from './physics';
import {
  CHANNELS,
  TUBES,
  defaultAnalysis,
  defaultInstrument,
  acquireControl,
  estimateCompensation,
  rawSignals,
  rng,
  gateMembership,
  measuredValues,
  validateAnalysis,
} from './science';
import type {
  LabEvent,
  InstrumentConfig,
  AnalysisConfig,
  Measurements,
  Channel,
  TubeId,
} from './science';
import { pulseFor, resolveGap } from './pulse';
export * from './science';
export * from './pulse';

export type Sample = 'beads' | 'mixed' | 'doublets' | 'aj01';
export type Fault = 'low sheath' | 'full waste' | 'obstructed line' | 'empty sample';
export type Status = 'priming' | 'ready' | 'running' | 'paused' | 'draining' | 'finished' | 'fault' | 'standby';
export interface QCResult {
  channel: Channel;
  peak: number;
  cv: number;
  target: [number, number];
  maxCV: number;
  pass: boolean;
}
export interface Snapshot {
  testSort?: Drop[];
  hydraulics?: Hydraulics;
  jet?: JetState;
  jetHistory?: JetEpoch[];
  inlet: Inlet;
  arrivalMode: 'teaching' | 'random';
  fieldScale: number;
  counts: PhysicalCounts;
  time: number;
  status: Status;
  seed: number;
  sample: Sample | null;
  primed: boolean;
  qc: QCResult[];
  controls: string[];
  instrument: InstrumentConfig;
  analysis: AnalysisConfig;
  revisions: AnalysisConfig[];
  targetEvents: number | null;
  threshold: number;
  flowRate: number;
  sorting: boolean;
  speed: number;
  sampleLevel: number;
  sheathLevel: number;
  wasteLevel: number;
  fault: Fault | null;
  detected: number;
  pending: number;
  tubeCounts: Record<TubeId, number>;
  waste: number;
  conflicts: number;
  active: LabEvent[];
  eventRate: number;
  missed: number;
  message: string;
}
export type Command =
  | {
      type:
        | 'run'
        | 'pause'
        | 'finish'
        | 'fresh'
        | 'service-step'
        | 'prime'
        | 'rinse'
        | 'park'
        | 'refill'
        | 'empty'
        | 'qc'
        | 'prepared'
        | 'test-sort'
        | 'calibrate';
    }
  | { type: 'sheath-filter'; condition: FilterCondition }
  | { type: 'inlet'; key: keyof Inlet; value: number }
  | { type: 'transit-speed'; value: number }
  | { type: 'strobe-step'; ticks: 3 | 12 }
  | { type: 'repeat'; key: Change; value: number; particle: LabEvent }
  | { type: 'step'; id?: number }
  | { type: 'follow-birth'; id: number }
  | { type: 'load'; sample: Sample | null }
  | { type: 'flow' | 'speed' | 'threshold' | 'limit' | 'field'; value: number }
  | { type: 'sorting'; value: boolean }
  | { type: 'instrument'; instrument: InstrumentConfig }
  | { type: 'apply'; analysis: AnalysisConfig }
  | { type: 'control'; kind: string }
  | { type: 'fault'; fault: Fault };
export interface Update {
  type: 'snapshot';
  snapshot: Snapshot;
  updates: LabEvent[];
  reset: boolean;
}
export const HZ = clockHz;
// Each wave has 24 sampled bins on either side of its center (5 bins per tick).
const REARM_TICKS = 10;
const MAX_EXCURSION_TICKS = 14;
const DECISION_DELAY = REARM_TICKS + 1;
const observedTick = (time: number) => Math.ceil(time * clockHz - 1e-8);
const DEFAULT_SEED = 0x72af8491;
const unit = (n: number) => Math.min(100, Math.max(0, n));
function qcAmplitudes(instrument: InstrumentConfig, random: ReturnType<typeof rng>) {
  const marker = Object.fromEntries(
    CHANNELS.map((c) => [c, 72 + (random.next() + random.next() - 1) * 5])
  ) as Record<Channel, number>;
  const signal = rawSignals(marker, instrument, random.next);
  return { ...signal, FSC: 56, SSC: 35 };
}
function qcRead(instrument: InstrumentConfig, inlet = baselineInlet): QCResult[] {
  const random = rng(90322);
  const readings = Array.from({ length: 128 }, (_, i) => {
    const amplitudes = qcAmplitudes(instrument, random);
    return CHANNELS.map(
      (c) =>
        pulseFor({ aggregate: false, amplitudes, transit: { ...makeTransit(90322, i + 1, inlet), detectorGains: instrument.gains } }, c).area
    );
  });
  return CHANNELS.map((channel, i) => {
    const values = readings.map((row) => row[i]);
    const peak = values.reduce((a, b) => a + b, 0) / values.length;
    const cv =
      (100 * Math.sqrt(values.reduce((s, v) => s + (v - peak) ** 2, 0) / (values.length - 1))) / peak;
    const throughput = channel === 'B530' && instrument.cartridge
      ? (blueWindows[instrument.cartridge].B530 + blueWindows[instrument.cartridge].B585) /
        (blueWindows['530/24'].B530 + blueWindows['530/24'].B585) : 1;
    const exposure = throughput * 12 / (inlet.sampleFlow + inlet.sheathFlow);
    const target: [number, number] = [72 * exposure, 100 * exposure];
    return {
      channel,
      peak,
      cv,
      target,
      maxCV: 6,
      pass: peak >= target[0] && peak <= target[1] && cv <= 6,
    };
  });
}
function createState(seed: number, prepared: boolean): Snapshot {
  const instrument = defaultInstrument(),
    analysis = defaultAnalysis(instrument);
  if (!prepared) analysis.compensation.calibratedRevision = null;
  return {
    time: 0,
    hydraulics: newHydraulics(prepared),
    arrivalMode: prepared ? 'teaching' : 'random',
    fieldScale: 1,
    jet: jetState(sorterGeometry.referenceFlightTicks, dropPeriod / HZ),
    jetHistory: [{ at: 0, ...jetState(sorterGeometry.referenceFlightTicks, dropPeriod / HZ) }],
    inlet: { ...baselineInlet },
    counts: {
      input: 0,
      arrivals: 0,
      formed: 0,
      landed: 0,
      waste: 0,
      tubes: blankTubes(),
      correct: blankTubes(),
      merged: 0,
      untriggered: 0,
      afterLimit: 0,
      deadTime: 0, targets: blankTubes(), dropTubes: blankTubes(),
      emptyAddressed: 0, missedAperture: 0, missedMeasurements: 0,
    },
    status: 'ready',
    seed,
    sample: prepared ? 'beads' : null,
    primed: prepared,
    qc: prepared ? qcRead(instrument) : [],
    controls: prepared ? ['unstained', ...CHANNELS] : [],
    instrument,
    analysis,
    revisions: [analysis],
    targetEvents: null,
    threshold: 8,
    flowRate: 3,
    sorting: true,
    speed: 1,
    sampleLevel: prepared ? 100 : 0,
    sheathLevel: 100,
    wasteLevel: 0,
    fault: null,
    detected: 0,
    pending: 0,
    tubeCounts: { T1: 0, T2: 0, T3: 0, T4: 0 },
    waste: 0,
    conflicts: 0,
    active: [],
    eventRate: 0,
    missed: 0,
    message: '',
  };
}
/** Recorded events remain in 512-event chunks, independently of the display budget. */
export class Cytometer {
  state: Snapshot;
  chunks: LabEvent[][] = [];
  private dirty = new Map<number, LabEvent>();
  private history: LabEvent[] = [];
  private drops = new Map<number, Drop>();
  private open: LabEvent[] = [];
  // Retain recent beam crossings while an overlong continuous excursion holds the detector busy.
  private deadTimeTail: LabEvent[] = [];
  get particles(): readonly LabEvent[] {
    return this.history;
  }
  private tick = 0;
  private serviceEnd = 0;
  private parkAfterService = false;
  // Parcels between the nominal cycle boundary and physical neck separation
  // still belong to the jet. Transfer their volume only when they detach.
  private queuedBreaks: {tick: number; volume: number}[] = [];
  private cycleVolume = 0;
  private blankFlights: { tick: number; volume: number }[] = [];
  private arrivalRandom: () => number;
  private nextId = 1;
  private nextBirth = 12;
  private pauseAtBirth: number | null = null;
  private ending = false;
  private started = false;
  private resetPending = true;
  private controls: Record<string, Measurements[]> = {};
  private recent: number[] = [];
  constructor(seed = DEFAULT_SEED) {
    this.state = createState(seed, true);
    this.arrivalRandom = rng(seed ^ 0x2179db03).next;
  }
  get events() {
    return this.chunks.flat();
  }
  takeUpdate(): Update {
    const update: Update = {
      type: 'snapshot',
      snapshot: this.state,
      updates: [...this.dirty.values()],
      reset: this.resetPending,
    };
    this.dirty.clear();
    this.resetPending = false;
    return update;
  }
  private restartArrivals() {
    const s = this.state;
    this.arrivalRandom = rng(s.seed ^ 0x2179db03).next;
    this.nextBirth = this.tick + (s.arrivalMode === 'teaching' ? 12 : arrivalGap(this.arrivalRandom(), s.flowRate * s.inlet.concentration));
  }
  private ready() {
    const s = this.state;
    if (!s.sample || !s.primed || s.fault) {
      s.message = s.fault ?? 'Load a tube and prime fluidics first.';
      return false;
    }
    return true;
  }
  command(cmd: Command) {
    const s = this.state;
    s.message = '';
    const setup = () => {
      if (this.started || s.status === 'finished') {
        s.message = 'Start fresh setup to change run-wide settings.';
        return false;
      }
      return true;
    };
    switch (cmd.type) {
      case 'fresh':
      case 'prepared': {
        this.state = createState(s.seed, cmd.type === 'prepared');
        this.chunks = [];
        this.history = [];
        this.drops.clear();
        this.open = [];
        this.deadTimeTail = [];
        this.tick = 0;
        this.serviceEnd = 0;
        this.parkAfterService = false;
        this.blankFlights = [];
        this.queuedBreaks = [];
        this.cycleVolume = 0;
        this.nextId = 1;
        this.restartArrivals();
        this.pauseAtBirth = null;
        this.ending = false;
        this.started = false;
        this.dirty.clear();
        this.controls = {};
        this.recent = [];
        this.resetPending = true;
        break;
      }
      case 'test-sort':
        if (setup() && s.primed && s.jet && !s.fault && s.status !== 'priming') {
          const flow = flowAt(s.hydraulics!.epochs.at(-1)!,s.time);
          s.testSort = calibrationDrops(s.inlet.holderDepth ?? 0,s.fieldScale,s.jet,flow.sample+flow.sheath);
        }
        break;
      case 'follow-birth':
        if (s.status === 'priming' && Number.isSafeInteger(cmd.id) && cmd.id >= this.nextId) { this.pauseAtBirth=cmd.id; break; }
        if (!Number.isSafeInteger(cmd.id) || cmd.id < this.nextId || s.status === 'finished' || !this.ready()) break;
        this.pauseAtBirth = cmd.id;
        this.started = true;
        s.status = this.ending ? 'draining' : 'running';
        break;
      case 'service-step':
        if(this.serviceEnd && !s.primed) {
          s.status='priming'; this.advanceTicks(15);
          if(s.status==='priming') s.status='paused';
        }
        break;
      case 'run':
        if(this.serviceEnd && !s.primed) {s.status='priming';break;}
        this.pauseAtBirth = null;
        if (s.status !== 'finished' && this.ready()) {
          this.started = true;
          s.status = this.ending ? 'draining' : 'running';
        }
        break;
      case 'pause':
        this.pauseAtBirth = null;
        if (s.status === 'running' || s.status === 'draining' || s.status==='priming') s.status = 'paused';
        break;
      case 'finish':
        if(this.serviceEnd && !s.primed) {s.message='Complete priming before finishing the run.';break;}
        this.pauseAtBirth = null;
        this.ending = true;
        s.status = s.active.length || this.drops.size || this.blankFlights.length || s.hydraulics!.inJet ? 'draining' : 'finished';
        break;
      case 'step': {
        this.pauseAtBirth = null;
        if (s.status === 'finished' || (!this.ending && !this.ready())) break;
        this.started = true;
        s.status = this.ending ? 'draining' : 'running';
        const requested = cmd.id ? this.history[cmd.id - 1] : null;
        const e = requested && (!requested.arrived || (requested.addressedDrop && !requested.addressedDrop.landed)) ? requested : s.active[0];
        const target = e
          ? [e.focusAt, e.violetAt, e.blueAt, e.decisionAt, Math.max(e.chargeAt, e.addressedDrop?.breakAt ?? 0), Math.max(e.arriveAt, e.addressedDrop?.landAt ?? 0)]
              .map(observedTick)
              .find((t) => t > this.tick)
          : Math.ceil(this.nextBirth);
        this.advanceTicks(Math.max(1, (target ?? this.tick + 1) - this.tick));
        if (
          e &&
          target !== undefined &&
          target >= observedTick(e.blueAt) + 1 &&
          target < Math.round(e.decisionAt * HZ)
        ) {
          while (
            (s.status === 'running' || s.status === 'draining') &&
            this.tick < Math.round(e.decisionAt * HZ)
          )
            this.advanceTicks(1);
        }
        if (this.state.status === 'running' || this.state.status === 'draining')
          this.state.status = 'paused';
        break;
      }
      case 'strobe-step': {
        if (![3, 12].includes(cmd.ticks) || s.status === 'finished' || !this.ready()) break;
        this.started = true;
        this.pauseAtBirth = null;
        s.status = this.ending ? 'draining' : 'running';
        this.advanceTicks(cmd.ticks);
        if (this.state.status === 'running' || this.state.status === 'draining') s.status = 'paused';
        break;
      }
      case 'load':
        if (s.fault === 'empty sample' && cmd.sample === s.sample) {
          s.sampleLevel = 100;
          s.fault = null;
          s.status = 'paused';
          break;
        }
        if (setup()) {
          s.sample = cmd.sample;
          s.arrivalMode = 'random';
          this.restartArrivals();
          s.sampleLevel = cmd.sample ? 100 : 0;
        }
        break;
      case 'prime':
        if (s.sample && !s.fault && !this.started && s.status !== 'priming') this.beginService('prime');
        else s.message = 'Load a tube and finish intake before priming.';
        break;
      case 'sheath-filter':
        if (['finished','standby','priming'].includes(s.status) || !['clean','restricted'].includes(cmd.condition)) break;
        if (cmd.condition === 'clean' && s.active.length) { s.message = 'Drain the run before replacing the filter.'; break; }
        this.changeFlow(cmd.condition);
        if (cmd.condition === 'clean') this.beginService('prime');
        break;
      case 'rinse':
        if (!this.started || s.fault === 'obstructed line' || s.status === 'finished') {
          if (s.status !== 'finished' && !s.active.length) this.beginService('rinse');
          if (s.fault === 'obstructed line') {
            s.fault = null;
            s.status = 'paused';
          }
        } else s.message = 'Finish intake before rinsing.';
        break;
      case 'park':
        if (s.status === 'priming') { this.parkAfterService = true; break; }
        if (!s.active.length && (s.status === 'finished' || !this.started)) {
          this.parkFluidics();
        } else s.message = 'Finish the acquisition and drain all droplets first.';
        break;
      case 'repeat': {
        if (!['finished', 'standby'].includes(s.status) || !cmd.particle.transit || !s.sample) {
          s.message = 'Finish the baseline run before repeating it.';
          break;
        }
        const baseline = this.history.find((e) => e.id === cmd.particle.id);
        if (!baseline?.transit || !baseline.arrived) break;
        const t = baseline.transit;
        const measured = baseline.measurementId ? this.history[baseline.measurementId - 1] : baseline;
        const revision = measured.decisionRevision ?? baseline.decisionRevision;
        const analysis = s.revisions.find(r => r.revision === revision) ?? s.analysis;
        this.command({ type: 'prepared' });
        Object.assign(this.state, {
          sample: s.sample,
          arrivalMode: s.arrivalMode,
          fieldScale: s.fieldScale,
          instrument: structuredClone(s.instrument),
          analysis: structuredClone(analysis),
          revisions: [structuredClone(analysis)],
          threshold: s.threshold,
          sorting: measured.sortingEnabled ?? baseline.sortingEnabled ?? s.sorting,
          speed: s.speed,
          targetEvents: s.targetEvents,
          testSort: structuredClone(s.testSort),
          qc: s.qc,
          controls: s.controls,
        });
        this.state.inlet = {
          sampleFlow: t.hydraulic?.sampleSetting ?? t.sampleFlow,
          concentration: t.concentration,
          alignment: t.alignment,
          sheathFlow: t.hydraulic?.sheathSetting ?? t.sheathFlow,
          holderDepth: baseline.droplet?.holderDepth ?? 0, delayPeriods: t.delayPeriods, drive: t.drive ?? 1,
        };
        this.state.flowRate = this.state.inlet.sampleFlow;
        this.changeFlow(t.hydraulic?.filter ?? 'clean', true);
        this.state.jet = jetState(this.flightTicks(flowAt(this.state.hydraulics!.epochs[0],0).sheath), dropPeriod / HZ, this.state.inlet.drive);
        this.state.jetHistory = [{ at: 0, ...this.state.jet }];
        this.restartArrivals();
        if (cmd.key === 'sheathFilter') {
          this.changeFlow(cmd.value === 1 ? 'restricted' : 'clean', cmd.value === 1);
          if (cmd.value === 0) this.beginService('prime');
        } else if (cmd.key === 'transitSpeed') this.command({ type: 'transit-speed', value: cmd.value });
        else if (cmd.key === 'cartridge') this.command({ type: 'instrument', instrument: {
          ...this.state.instrument, cartridge: cmd.value === 1 ? '515/16' : '530/24',
        } });
        else this.command({ type: 'inlet', key: cmd.key, value: cmd.value });
        break;
      }
      case 'transit-speed':
        if (setup() && (cmd.value === 1 || cmd.value === 2)) {
          this.command({ type: 'inlet', key: 'sampleFlow', value: 2 * cmd.value });
          this.command({ type: 'inlet', key: 'sheathFlow', value: 6 * cmd.value });
        }
        break;
      case 'inlet': {
        if (!Number.isFinite(cmd.value) || s.status === 'priming') break;
        const range: Record<keyof Inlet, [number, number]> = {
          sampleFlow: [0.5, 12],
          sheathFlow: [4, 16],
          concentration: [0.25, 16],
          alignment: [-0.9, 0.9],
          delayPeriods: [0, 1], drive: [.4, 1], holderDepth: [0, .3],
        };
        if (['alignment', 'delayPeriods', 'holderDepth'].includes(cmd.key) && !setup()) break;
        if (cmd.key === 'delayPeriods' && !Number.isInteger(cmd.value)) break;
        if (s.status === 'finished' || s.status === 'standby') break;
        const oldConcentration = s.inlet.concentration;
        const [lo, hi] = range[cmd.key];
        s.inlet = { ...s.inlet, [cmd.key]: Math.max(lo, Math.min(hi, cmd.value)) };
        s.flowRate = s.inlet.sampleFlow;
        if (cmd.key === 'sampleFlow' || cmd.key === 'sheathFlow') this.changeFlow(s.hydraulics!.epochs.at(-1)!.filter, !this.started);
        const flow = flowAt(s.hydraulics!.epochs.at(-1)!,s.time);
        s.jet = jetState(this.flightTicks(flow.sheath), dropPeriod / HZ, s.inlet.drive, s.jet?.held, flow.sample+flow.sheath);
        if (s.jetHistory?.at(-1)?.axialSpeed !== s.jet.axialSpeed || s.jetHistory?.at(-1)?.drive !== s.jet.drive || s.jetHistory?.at(-1)?.gap !== s.jet.gap) {
          if (s.jetHistory?.at(-1)?.at === s.time) s.jetHistory.pop();
          s.jetHistory?.push({ at: s.time, ...s.jet });
        }
        if (s.arrivalMode === 'random' && oldConcentration !== s.inlet.concentration) {
          const supply = s.hydraulics!.epochs.at(-1)!;
          if (supply.target.sample > 0) {
            const remaining = delivered(supply, s.time, Math.max(s.time, this.nextBirth / HZ)).sample;
            this.nextBirth = HZ * timeForSample(supply, s.time, remaining * oldConcentration / s.inlet.concentration);
          } else this.restartArrivals();
        }
        break;
      }
      case 'field':
        if (setup() && Number.isFinite(cmd.value)) s.fieldScale = Math.max(0.5, Math.min(1.5, cmd.value));
        break;
      case 'flow':
        this.command({ type: 'inlet', key: 'sampleFlow', value: cmd.value });
        break;
      case 'speed':
        if (Number.isFinite(cmd.value)) s.speed = Math.max(0.25, Math.min(128, cmd.value));
        break;
      case 'limit':
        if (setup() && Number.isSafeInteger(cmd.value))
          s.targetEvents = cmd.value > 0 ? cmd.value : null;
        break;
      case 'threshold':
        if (setup() && Number.isFinite(cmd.value)) s.threshold = Math.min(255, Math.max(0, cmd.value));
        break;
      case 'sorting':
        if (s.status !== 'finished' && s.status !== 'standby' && s.sorting !== cmd.value) {
          s.sorting = cmd.value;
          s.analysis = { ...s.analysis, revision: s.analysis.revision + 1 };
          s.revisions = [...s.revisions, s.analysis];
        }
        break;
      case 'instrument':
        if (setup()) {
          if (cmd.instrument.cartridge !== undefined && !Object.hasOwn(cartridges, cmd.instrument.cartridge)) break;
          if (
            CHANNELS.some(
              (c) =>
                !Number.isFinite(cmd.instrument.gains[c]) ||
                cmd.instrument.gains[c] <= 0 ||
                cmd.instrument.gains[c] > 16 ||
                (cmd.instrument.transmission !== undefined && (!Number.isFinite(cmd.instrument.transmission[c]) || cmd.instrument.transmission[c] < 0 || cmd.instrument.transmission[c] > 1))
            )
          ) {
            s.message = 'Detector gains must be positive and at most 16.';
            break;
          }
          s.instrument = {
            ...structuredClone(cmd.instrument),
            cartridge: cmd.instrument.cartridge ?? '530/24',
            revision: s.instrument.revision + 1,
          };
          s.controls = [];
          s.qc = [];
          this.controls = {};
          s.analysis = {
            ...s.analysis,
            compensation: { ...s.analysis.compensation, calibratedRevision: null },
          };
          s.revisions = [s.analysis];
        }
        break;
      case 'qc':
        if (setup() && s.sample === 'beads' && s.primed) s.qc = qcRead(s.instrument, s.inlet);
        else s.message = 'QC requires a primed bead tube in setup.';
        break;
      case 'control':
        if (!setup()) break;
        if (!s.primed || !s.qc.length || s.qc.some((row) => !row.pass)) {
          s.message = 'Run passing bead QC before acquiring controls.';
          break;
        }
        if (cmd.kind !== 'unstained' && !CHANNELS.some((c) => c === cmd.kind)) break;
        this.controls[cmd.kind] = acquireControl(cmd.kind, s.instrument, s.inlet);
        s.controls = Object.keys(this.controls);
        break;
      case 'calibrate':
        if (setup()) {
          if (s.controls.length === 5 && !Object.keys(this.controls).length) {
            for (const kind of s.controls)
              this.controls[kind] = acquireControl(kind, s.instrument, s.inlet);
          }
          try {
            s.analysis = {
              ...s.analysis,
              compensation: estimateCompensation(this.controls, s.instrument),
            };
            s.revisions = [s.analysis];
          } catch (e) {
            s.message = String(e);
          }
        }
        break;
      case 'apply': {
        if (s.status === 'finished' || s.status === 'standby') {
          s.message = 'This run is sealed.';
          break;
        }
        const a = {
          ...structuredClone(cmd.analysis),
          revision: s.analysis.revision + 1,
          compensation: s.analysis.compensation,
        };
        const errors = validateAnalysis(a);
        if (errors.length) {
          s.message = errors.join(' ');
          break;
        }
        s.analysis = a;
        s.revisions = [...s.revisions, a];
        break;
      }
      case 'fault':
        if (s.status === 'finished' || s.status === 'standby') break;
        s.fault = cmd.fault;
        s.status = 'fault';
        if (cmd.fault === 'low sheath') s.sheathLevel = 0;
        if (cmd.fault === 'full waste') s.wasteLevel = 100;
        if (cmd.fault === 'empty sample') s.sampleLevel = 0;
        break;
      case 'refill':
        s.sheathLevel = 100;
        if (s.fault === 'low sheath') {
          s.fault = null;
          s.status = 'paused';
        }
        break;
      case 'empty':
        s.wasteLevel = 0;
        if (s.fault === 'full waste') {
          s.fault = null;
          s.status = 'paused';
        }
        break;
    }
  }
  private changeFlow(filter: FilterCondition, settled = false) {
    const s = this.state, h = s.hydraulics!, prev = h.epochs.at(-1)!;
    const current = flowAt(prev, s.time);
    const service=!s.primed && s.status!=='priming' ? 'idle' : 'acquire';
    const next = epoch(s.time, s.inlet.sampleFlow, s.inlet.sheathFlow, filter, service, settled ? undefined : current);
    addEpoch(h, next);
    if (!this.started && s.time===0) h.elastic=h.initialElastic=compliance*downstreamResistance*next.initial.sheath;
    else if(settled) {const elastic=compliance*downstreamResistance*next.initial.sheath;h.sheathUsed+=elastic-h.elastic;h.elastic=elastic; }
    if (this.started && current.sample>0 && next.target.sample>0) {
      const remaining=delivered(prev,s.time,Math.max(s.time,this.nextBirth/HZ)).sample;
      this.nextBirth=HZ*timeForSample(next,s.time,remaining);
    }
    for (const e of s.active) {
      if (!e.droplet) { this.updateTransit(e); this.dirty.set(e.id,e); }
    }
  }

  private parkFluidics() {
    const s = this.state, h = s.hydraulics!;
    const last = h.epochs.at(-1)!;
    // Vent the compliant line to the waste bottle when isolating the inlet.
    h.outlets.waste += h.elastic;
    s.wasteLevel = unit(s.wasteLevel + h.elastic / 3000);
    h.elastic = 0;
    addEpoch(h, epoch(s.time, s.inlet.sampleFlow, s.inlet.sheathFlow, last.filter, 'idle'));
    s.status = 'standby';
    s.primed = false;
    s.sampleLevel = 0;
  }

  private beginService(service: 'prime' | 'rinse') {
    const s = this.state, h = s.hydraulics!, prev = h.epochs.at(-1)!;
    if (service === 'prime') {
      h.outlets.waste += h.filled;
      s.wasteLevel = unit(s.wasteLevel + h.filled / 3000);
      h.filled = 0;
    }
    const initial = { sample: 0, sheath: flowAt(prev,s.time).sheath };
    addEpoch(h,epoch(s.time,s.inlet.sampleFlow,s.inlet.sheathFlow,prev.filter,service,initial));
    s.primed = false;
    s.status = 'priming';
    this.serviceEnd = this.tick + Math.ceil(60 * (lineCapacity / Math.max(1,s.inlet.sheathFlow/1.5) + 2.5));
  }

  // Integrate the existing pressure history up to the current clock edge. Only
  // the future part of a bead's path may be rescheduled by an operator command.
  private updateTransit(e: LabEvent) {
    const s=this.state, epochs=s.hydraulics!.epochs, latest=epochs.at(-1)!;
    const t=e.transit!, radius2=(t.lateral**2+t.radial**2)/t.coreRadius**2;
    const travelledBefore=distanceBetween(epochs,e.bornAt,s.time,radius2);
    const arrival=(distance:number)=>timeForDistance(latest,s.time,distance-travelledBefore,radius2);
    const initial=e.bornAt===s.time;
    if (initial || e.focusAt>s.time) e.focusAt=Math.max(e.bornAt+1/HZ,Math.round(arrival(21/HZ)*HZ)/HZ);
    if (initial || e.violetAt>s.time) e.violetAt=arrival(48/HZ);
    const nextBlue=initial || e.blueAt>s.time;
    if (nextBlue) {
      e.blueAt=arrival(48/HZ+blueTransitInterval(1));
      e.decisionAt=(observedTick(e.blueAt)+DECISION_DELAY)/HZ;
      const violet=flowAt(epochAt(epochs,e.violetAt),e.violetAt), blue=flowAt(latest,e.blueAt);
      const atFlow=(f:typeof blue)=>makeTransit(s.seed,e.id,{...s.inlet,sampleFlow:f.sample,sheathFlow:f.sheath});
      const v=atFlow(violet), b=atFlow(blue);
      e.transit={...t,velocity:b.velocity,coreRadius:b.coreRadius,lateral:b.lateral,radial:b.radial,
        sampleFlow:blue.sample,sheathFlow:blue.sheath,
        violetOptics:{velocity:v.velocity,lateral:v.lateral,radial:v.radial},
        hydraulic:{sampleSetting:latest.sampleSetting,sheathSetting:latest.pressure,filter:latest.filter,violet,blue}};
    }
    if (initial || e.nozzleAt!>s.time) {
      const physicalArrival=arrival(48/HZ+blueTransitInterval(1)+27/HZ);
      const blueTick=Math.round(e.blueAt*HZ);
      const nozzleTick=Math.max(this.tick+1,blueTick+Math.max(24,Math.round((physicalArrival-e.blueAt)*HZ)));
      e.nozzleAt=nozzleTick/HZ;
      const end=(Math.floor(nozzleTick/dropPeriod)+1)*dropPeriod;
      e.chargeAt=(end + (s.jet?.delayTicks ?? 0))/HZ;
      e.arriveAt=(end+this.flightTicks(flowAt(latest,e.chargeAt).sheath))/HZ;
    }
  }

  private advanceLiquid() {
    const s=this.state,h=s.hydraulics!,ep=h.epochs.at(-1)!;
    const from=(this.tick-1)/HZ;
    const service=s.status==='priming';
    const flowing=service || !this.ending || s.active.some(e=>!e.droplet) ||
      Array.from(this.drops.values()).some(drop => drop.volume === undefined);
    const amount=flowing ? delivered(ep,from,s.time) : {sample:0,sheath:0};
    const elastic=flowing ? compliance*downstreamResistance*flowAt(ep,s.time).sheath : h.elastic;
    const supplied=amount.sheath+elastic-h.elastic;
    h.elastic=elastic; h.sampleUsed+=amount.sample; h.sheathUsed+=supplied;
    s.sampleLevel=unit(s.sampleLevel-amount.sample*.002);
    s.sheathLevel=unit(s.sheathLevel-supplied/3000);
    const liquid=amount.sample+amount.sheath;
    if (service) {
      const filling=Math.min(lineCapacity-h.filled,liquid);
      h.filled+=filling; h.outlets.waste+=liquid-filling;
      s.wasteLevel=unit(s.wasteLevel+(liquid-filling)/3000);
      if (this.tick>=this.serviceEnd && h.filled>=lineCapacity-1e-7) {
        this.serviceEnd=0;
        this.changeFlow(ep.filter,true);
        this.nextBirth=this.tick+12;
        if (s.arrivalMode==='random') {
          if(this.started) this.nextBirth=this.tick+arrivalGap(this.arrivalRandom(),s.inlet.sampleFlow*s.inlet.concentration);
          else this.restartArrivals();
        }
        s.status=this.parkAfterService?'standby':this.pauseAtBirth!==null?'running':'ready';
        if(this.pauseAtBirth!==null) this.started=true;
        s.primed=!this.parkAfterService;
        if (this.parkAfterService) this.parkFluidics();
        this.parkAfterService=false;
      }
      return;
    }
    h.inJet+=liquid;
    this.cycleVolume+=liquid;
    const currentFlow=flowAt(ep,s.time);
    const flightTicks=this.flightTicks(currentFlow.sheath);
    const jet=jetState(flightTicks,dropPeriod/HZ,s.inlet.drive,s.jet?.held,currentFlow.sample + currentFlow.sheath);
    if(s.jet?.axialSpeed!==jet.axialSpeed || s.jet.drive!==jet.drive || s.jet.gap!==jet.gap) {
      s.jet=jet;
      if(s.jetHistory!.at(-1)?.at===s.time) s.jetHistory!.pop();
      s.jetHistory!.push({at:s.time,...jet});
    }
    if ((this.tick%dropPeriod===0 || !flowing) && this.cycleVolume>0) {
      const drop=this.tick%dropPeriod===0 ? this.drops.get(this.tick/dropPeriod-1) : undefined;
      const volume = this.cycleVolume;
      this.queuedBreaks.push({tick:this.tick+(jet.delayTicks ?? 0), volume});
      if(drop) {
        drop.volume=volume;
        drop.breakAt=(this.tick + (jet.delayTicks ?? 0))/HZ;
        drop.breakY=jet.breakY;
        drop.held=jet.held;
        drop.landAt=(this.tick+flightTicks)/HZ;
        for(const id of drop.occupants) {
          this.history[id-1].chargeAt=drop.breakAt;
          this.history[id-1].arriveAt=drop.landAt;
        }
      } else this.blankFlights.push({tick:this.tick+flightTicks,volume});
      this.cycleVolume=0;
    }
    while (this.queuedBreaks.length && this.queuedBreaks[0].tick<=this.tick) {
      const {volume}=this.queuedBreaks.shift()!;
      h.inFlight+=volume;
      h.inJet=this.queuedBreaks.length ? Math.max(0,h.inJet-volume) : this.cycleVolume;
    }
    // At changing jet speeds a subsequent empty drop can arrive first.
    for(let i=this.blankFlights.length-1;i>=0;i--) {
      const flight=this.blankFlights[i];
      if(flight.tick>this.tick) continue;
      h.inFlight-=flight.volume;h.outlets.waste+=flight.volume;
      s.wasteLevel=unit(s.wasteLevel+flight.volume/3000);
      this.blankFlights.splice(i,1);
    }
  }

  private birth() {
    const s = this.state,
      id = this.nextId++,
      random = rng(s.seed ^ Math.imul(id, 0x1b873593)).next;
    const jitter = (amp: number) => (random() + random() + random() - 1.5) * amp;
    const isBead = s.sample === 'beads' || s.sample === 'aj01';
    const group = isBead ? (id - 1) % 4 : Math.floor(random() * 4);
    const debris = !isBead && random() < 0.07;
    const aggregate = !isBead && !debris && random() < (s.sample === 'doublets' ? 0.45 : 0.09);
    const spread = isBead ? 3 : 20;
    const ideal = {
      V450: Math.max(0, (group < 2 ? 76 : 18) + jitter(spread)),
      V525: Math.max(0, (group % 2 ? 62 : 22) + jitter(spread)),
      B530: Math.max(0, (group % 2 === 0 ? 78 : 17) + jitter(spread)),
      B585: Math.max(0, (group > 1 ? 67 : 24) + jitter(spread)),
    };
    if (debris) for (const c of CHANNELS) ideal[c] *= 0.2;
    const amplitudes = {
      ...rawSignals(ideal, s.instrument, random),
      FSC: debris ? 10 + random() * 8 : 50 + group * 5 + jitter(spread * 0.65),
      SSC: debris ? 4 + random() * 8 : 30 + group * 8 + jitter(spread * 0.6),
    };
    if (!s.instrument.lasers.blue) {
      amplitudes.FSC = 0;
      amplitudes.SSC = 0;
    }
    const transit = makeTransit(s.seed, id, s.inlet);
    transit.detectorGains = s.instrument.gains;
    transit.cartridge = s.instrument.cartridge ?? '530/24';
    if (s.sample === 'aj01') {
      transit.beadPeak = (id - 1) % 8;
      const specimen = beadIntensity(transit.beadPeak, random);
      ideal.B530 = specimen;
      amplitudes.B530 = s.instrument.lasers.blue ? specimen * blueWindows[transit.cartridge].B530 * (s.instrument.transmission?.B530 ?? 1) * s.instrument.gains.B530 : 0;
    }
    const bornAt = this.tick / HZ,
      at = (distance: number) => (this.tick + Math.max(1, Math.round(distance / transit.velocity))) / HZ;
    const violetAt = bornAt + 48 / (HZ * transit.velocity);
    const blueAt = violetAt + blueTransitInterval(transit.velocity);
    const nozzleTick = Math.round(blueAt * HZ) + transferTicks(transit.velocity);
    const breakTick = (Math.floor(nozzleTick / dropPeriod) + 1) * dropPeriod;
    const raw = {} as Measurements;
    const event: LabEvent = {
      id,
      bornAt,
      transit,
      measurementId: null,
      triggerLevel: s.threshold,
      nozzleAt: nozzleTick / HZ,
      focusAt: at(21),
      violetAt,
      blueAt,
      decisionAt: (observedTick(blueAt) + DECISION_DELAY) / HZ,
      chargeAt: (breakTick + (s.jet?.delayTicks ?? 0)) / HZ,
      arriveAt: (breakTick + this.flightTicks(transit.sheathFlow)) / HZ,
      measured: false,
      arrived: false,
      record: null,
      raw,
      amplitudes,
      ideal,
      truth: aggregate || debris ? null : TUBES[group],
      aggregate,
      coincident: false,
    };
    this.updateTransit(event);
    s.active.push(event);
    this.history.push(event);
    s.counts.input++;
    if (event.truth) s.counts.targets[event.truth]++;
    this.dirty.set(id, event);
    const source=s.hydraulics!.epochs.at(-1)!;
    const rate=source.target.sample*s.inlet.concentration;
    let gap: number;
    if (s.arrivalMode === 'random') gap=arrivalGap(this.arrivalRandom(),rate);
    else {
      const spacing = rng(s.seed ^ Math.imul(id, 0x27d4eb2d)).next();
      // The teaching specimen leaves one vacant slot after its first target at 1×.
      gap=(id === 1 ? 1.12 : 0.78 + 0.44 * spacing) * HZ / rate;
    }
    this.nextBirth=source.initial.sample===source.target.sample ? this.nextBirth+gap : HZ*timeForSample(source,this.nextBirth/HZ,gap*source.target.sample/HZ);
  }
  private flightTicks(sheath: number) {
    return Math.round(sorterGeometry.referenceFlightTicks / Math.sqrt(sheath / 9));
  }
  private slot(id: number): Drop {
    let drop = this.drops.get(id);
    if (!drop) {
      const end = (id + 1) * dropPeriod;
      drop = {
        id, occupants: [], measurements: [], requests: [], breakAt: (end + (this.state.jet?.delayTicks ?? 0)) / HZ,
        landAt: (end + this.flightTicks(flowAt(this.state.hydraulics!.epochs.at(-1)!,end/HZ).sheath)) / HZ,
        holderDepth: this.state.inlet.holderDepth ?? 0, fieldScale: this.state.fieldScale, charge: null, outlet: null, reason: 'pending',
        arrival: null, landed: false,
      };
      this.drops.set(id, drop);
    }
    return drop;
  }
  private closePulse() {
    if (!this.open.length) return;
    const [primary, ...others] = this.open;
    primary.contributors = this.open.map((e) => termFor(e, primary));
    this.measure(primary);
    for (const e of this.open) {
      e.measurementId = primary.measured ? primary.id : null;
      e.disposition = e !== primary && primary.measured ? 'merged' : primary.disposition;
      if (e.disposition === 'below-threshold') this.state.counts.untriggered++;
      if (e.disposition === 'recording-closed') this.state.counts.afterLimit++;
      this.dirty.set(e.id, e);
    }
    if (primary.measured) this.state.counts.merged += others.length;
    this.open = [];
  }
  private rejectOverload(e: LabEvent) {
    e.disposition = 'detector-dead-time';
    this.state.counts.deadTime++;
    this.dirty.set(e.id, e);
  }
  private crossing(e: LabEvent) {
    if (this.deadTimeTail.length) {
      if (!resolveGap(this.deadTimeTail, e, this.state.threshold)) {
        this.rejectOverload(e);
        this.deadTimeTail = this.deadTimeTail.filter(p => (e.blueAt - p.blueAt) * HZ < REARM_TICKS);
        this.deadTimeTail.push(e);
        return;
      }
      this.deadTimeTail = [];
    }
    if (this.open.length && resolveGap(this.open, e, this.state.threshold)) this.closePulse();
    if (this.open.length && this.tick - Math.round(this.open[0].blueAt * HZ) > MAX_EXCURSION_TICKS) {
      // Discard the entire overloaded window. Another row needs a fresh threshold crossing.
      this.deadTimeTail = [...this.open, e];
      for (const p of this.deadTimeTail) this.rejectOverload(p);
      this.open = [];
      return;
    }
    this.open.push(e);
    const primary = this.open[0];
    primary.contributors = this.open.map((p) => termFor(p, primary));
    this.dirty.set(primary.id, primary);
    for (const particle of this.open) particle.decisionAt = (this.tick + DECISION_DELAY) / HZ;
  }
  private measure(e: LabEvent) {
    const s = this.state,
      fsc = pulseFor(e, 'FSC');
    e.raw['FSC-H'] = fsc.height;
    e.raw['FSC-A'] = fsc.area;
    e.raw['FSC-W'] = fsc.width;
    e.raw['SSC-A'] = pulseFor(e, 'SSC').area;
    for (const c of CHANNELS) e.raw[c] = pulseFor(e, c).area;
    const crossed = fsc.start >= 0;
    const closed = s.targetEvents !== null && s.detected >= s.targetEvents;
    e.disposition = !crossed ? 'below-threshold' : closed ? 'recording-closed' : 'recorded';
    e.measured = e.disposition === 'recorded';
    if (e.measured) {
      e.measuredAt = s.time;
      s.detected++;
      s.pending++;
      this.recent.push(this.tick);
      let chunk = this.chunks.at(-1);
      if (!chunk || chunk.length === 512) {
        chunk = [];
        this.chunks.push(chunk);
      }
      chunk.push(e);
      if (s.targetEvents === s.detected) {
        this.ending = true;
        s.status = 'draining';
      }
    } else if (e.disposition === 'below-threshold') s.missed++;
  }
  private decide(e: LabEvent) {
    const s = this.state,
      a = s.analysis,
      values = measuredValues(e, a.compensation);
    const matchedGateIds = gateMembership(values, a.gates);
    const destinations = TUBES.filter((t) => a.routes[t] && matchedGateIds.includes(a.routes[t]!));
    const reason = !s.sorting
      ? 'sorting-disabled'
      : a.compensation.calibratedRevision !== s.instrument.revision
        ? 'invalid-calibration'
        : destinations.length > 1
          ? 'overlapping-sort-gates'
          : !destinations.length
            ? 'outside-sort-gates'
            : 'matched-population';
    const destination =
      reason === 'matched-population'
        ? destinations[0]
        : ['coincidence', 'overlapping-sort-gates', 'invalid-calibration'].includes(reason)
          ? 'reject'
          : 'waste';
    const addressed = this.slot(commandSlot(e.blueAt, e.transit!));
    addressed.requests.push({ measurementId: e.id, destination, revision: a.revision });
    e.addressedDrop = addressed;
    if (e.droplet) e.droplet.measurements.push(e.id);
    e.record = {
      revision: a.revision,
      values,
      matchedGateIds,
      gateParents: Object.fromEntries(a.gates.map((g) => [g.id, g.parentId])),
      reason,
      destination,
    };
  }
  private breakOff(drop: Drop) {
    const routing = routingForRequests(drop.requests);
    drop.held = this.state.jet!.held;
    drop.charge = drop.held ? 0 : routing.charge;
    drop.reason = drop.requests.length ? routing.reason : 'no-charge-command';
    if (drop.held && routing.charge) drop.reason = 'breakoff-hold';
    drop.outlet = intercept(drop);
    for (const r of drop.requests) this.dirty.set(r.measurementId, this.history[r.measurementId - 1]);
    this.state.counts.formed++;
    for (const id of drop.occupants) {
      const particle = this.history[id - 1];
      particle.coincident = drop.occupants.length > 1;
      this.dirty.set(id, particle);
    }
  }
  private land(drop: Drop) {
    const s = this.state;
    const outlet = intercept(drop);
    const volume=drop.volume ?? 0;
    s.hydraulics!.inFlight-=volume;
    s.hydraulics!.outlets[outlet]+=volume;
    if(outlet==='waste') s.wasteLevel=unit(s.wasteLevel+volume/3000);
    drop.impact = apertureImpact(drop);
    drop.arrival = { at: s.time, outlet, particleIds: [...drop.occupants] };
    drop.landed = true;
    s.counts.landed++;
    if (!drop.occupants.length) s.counts.emptyAddressed++;
    if (outlet !== 'waste' && outlet !== 'miss') s.counts.dropTubes[outlet]++;
    for (const r of drop.requests) this.dirty.set(r.measurementId, this.history[r.measurementId - 1]);
    for (const id of drop.occupants) {
      const e = this.history[id - 1];
      e.arrived = true;
      s.counts.arrivals++;
      if (outlet === 'miss') s.counts.missedAperture++;
      else if (outlet === 'waste') s.counts.waste++;
      else {
        s.counts.tubes[outlet]++;
        if (e.truth === outlet) s.counts.correct[outlet]++;
      }
      if (e.measured) {
        s.pending--;
        if (outlet === 'miss') s.counts.missedMeasurements++;
        else if (outlet === 'waste') s.waste++;
        else s.tubeCounts[outlet]++;
        if (drop.reason === 'conflicting-requests' || e.record?.reason === 'overlapping-sort-gates')
          s.conflicts++;
      }
      this.dirty.set(id, e);
    }
    this.drops.delete(drop.id);
  }
  advanceTicks(count: number) {
    if (!Number.isFinite(count) || count <= 0) return;
    const s = this.state;
    for (let i = 0; i < Math.floor(count) && ['running','draining','priming'].includes(s.status); i++) {
      this.tick++;
      s.time = this.tick / HZ;
      const servicing=s.status==='priming';
      this.advanceLiquid();
      if(servicing) continue;
      if (!this.ending) {
        while (this.tick >= this.nextBirth) this.birth();
      }
      if (this.open.length && this.tick - Math.round(this.open.at(-1)!.blueAt * HZ) >= REARM_TICKS)
        this.closePulse();
      if (this.deadTimeTail.length && this.tick - Math.round(this.deadTimeTail.at(-1)!.blueAt * HZ) >= REARM_TICKS)
        this.deadTimeTail = [];
      for (const e of s.active) {
        if (this.tick === observedTick(e.blueAt)) this.crossing(e);
        if (s.time === e.decisionAt) {
          e.decisionRevision = s.analysis.revision;
          e.sortingEnabled = s.sorting;
          if (e.measured) this.decide(e);
          this.dirty.set(e.id, e);
        }
        if (s.time === e.nozzleAt) {
          const drop = this.slot(Math.floor(this.tick / dropPeriod));
          e.droplet = drop;
          drop.occupants.push(e.id);
          if (e.record) drop.measurements.push(e.id);
          e.chargeAt = drop.breakAt;
          e.arriveAt = drop.landAt;
          this.dirty.set(e.id, e);
        }
      }
      let arrived = false;
      for (const drop of this.drops.values()) {
        if (drop.breakAt === s.time) this.breakOff(drop);
        if (drop.landAt === s.time) {
          this.land(drop);
          arrived = true;
        }
      }
      if (arrived) s.active = s.active.filter((e) => !e.arrived);
      while (this.recent.length && this.recent[0] <= this.tick - 2 * HZ) this.recent.shift();
      s.eventRate = this.recent.length / 2;
      if (this.ending && !s.active.length && !this.drops.size && !this.blankFlights.length && !s.hydraulics!.inJet) {
        s.status = 'finished';
        if (this.pauseAtBirth !== null) {
          s.message = 'Recording finished before the selected particle entered the instrument.';
          this.pauseAtBirth = null;
        }
      } else if (this.pauseAtBirth !== null && this.nextId > this.pauseAtBirth) {
        s.status = 'paused';
        this.pauseAtBirth = null;
      } else if (!this.ending && (s.sheathLevel <= 0 || s.wasteLevel >= 100 || s.sampleLevel <= 0)) {
        s.fault =
          s.sheathLevel <= 0 ? 'low sheath' : s.wasteLevel >= 100 ? 'full waste' : 'empty sample';
        s.status = 'fault';
      }
    }
  }
}
export function qcReferenceEvent(instrument = defaultInstrument()): LabEvent {
  const lab = new Cytometer();
  lab.state.instrument = instrument;
  lab.command({ type: 'run' });
  lab.advanceTicks(108);
  const event = lab.particles[0];
  delete event.contributors;
  event.transit!.detectorGains = instrument.gains;
  event.amplitudes = qcAmplitudes(instrument, rng(90322));
  if (!instrument.lasers.blue) {
    event.amplitudes.FSC = 0;
    event.amplitudes.SSC = 0;
  }
  event.ideal = { V450: 72, V525: 72, B530: 72, B585: 72 };
  const fsc = pulseFor(event, 'FSC');
  event.raw = {
    'FSC-H': fsc.height,
    'FSC-A': fsc.area,
    'SSC-A': pulseFor(event, 'SSC').area,
    ...Object.fromEntries(CHANNELS.map((c) => [c, pulseFor(event, c).area])),
  } as Measurements;
  event.id = 0;
  event.record = null;
  event.truth = null;
  return event;
}
