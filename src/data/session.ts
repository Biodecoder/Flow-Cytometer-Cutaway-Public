import { collectionGeometry } from '../engine/collection';
import { apertureImpact,
  distanceBetween, epochAt, flowAt, lineCapacity, massResidual, makeTransit,
  CHANNELS,
  blankTubes,
  commandSlot,
  intercept, sorterGeometry,
  clockHz,
  blueTransitInterval,
  cartridges,
  dropPeriod,
  routingForRequests,
  PARAMETERS,
  TUBES,
  validateAnalysis,
  type LabEvent,
  type Snapshot,
  type Drop,
  type Transit,
} from '../engine';

export interface RunFile {
  captureGeometry?: typeof collectionGeometry;
  format: 'flow-cytometer-cutaway';
  version: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  id: string;
  savedAt: string;
  provenance: 'Synthetic educational acquisition';
  snapshot: Snapshot;
  events: LabEvent[];
  otherParticles?: LabEvent[];
  droplets?: Drop[];
}
export function makeRun(snapshot: Snapshot, events: readonly LabEvent[]): RunFile {
  if (!['finished', 'standby'].includes(snapshot.status) || snapshot.pending)
    throw new Error('Finish the acquisition before archiving it.');
  const particles = structuredClone([...events]);
  if (snapshot.counts?.input !== particles.length)
    throw new Error('Full particle history is required for the run archive.');
  const drops = new Map<number, Drop>();
  for (const e of particles) {
    if (!e.droplet?.landed) throw new Error('A particle is still in transit.');
    drops.set(e.droplet.id, e.droplet);
    if (e.addressedDrop) drops.set(e.addressedDrop.id, e.addressedDrop);
  }
  return validateRun({
    ...(snapshot.inlet?.holderDepth !== undefined ? {captureGeometry: {...collectionGeometry}} : {}),
    format: 'flow-cytometer-cutaway',
    version: snapshot.inlet?.holderDepth !== undefined ? 7 : snapshot.jet?.drive !== undefined ? 6 : snapshot.hydraulics ? 5 : 4,
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    provenance: 'Synthetic educational acquisition',
    snapshot: structuredClone(snapshot),
    events: particles.filter((e) => e.measured),
    otherParticles: particles.filter((e) => !e.measured),
    droplets: [...drops.values()],
  });
}
function validRun(file: RunFile) {
  if (
    file?.format !== 'flow-cytometer-cutaway' ||
    ![1, 2, 3, 4, 5, 6, 7].includes(file.version) ||
    file.provenance !== 'Synthetic educational acquisition' ||
    typeof file.id !== 'string' ||
    !file.id ||
    !Number.isFinite(Date.parse(file.savedAt)) ||
    !Array.isArray(file.events)
  )
    return false;
  const s = file.snapshot;
  if (
    !s ||
    !s.instrument?.lasers ||
    !s.tubeCounts ||
    !Number.isFinite(s.time) ||
    !['finished', 'standby'].includes(s.status) ||
    s.detected !== file.events.length ||
    s.pending !== 0 ||
    !TUBES.every((t) => Number.isSafeInteger(s.tubeCounts[t]) && s.tubeCounts[t] >= 0) ||
    !Number.isSafeInteger(s.waste) ||
    s.waste < 0 ||
    (typeof s.sample !== 'string' && s.sample !== null) ||
    !Number.isFinite(s.threshold) ||
    !s.analysis ||
    validateAnalysis(s.analysis).length ||
    !Array.isArray(s.revisions) ||
    s.revisions.some((r) => validateAnalysis(r).length)
  )
    return false;
  if (file.version>=5) {
    const h=s.hydraulics;
    if(!h || !Array.isArray(h.epochs) || h.epochs[0]?.at!==0 ||
      h.epochs.some((e,i)=>!Number.isFinite(e.at) || e.at>s.time || (i>0 && e.at<=h.epochs[i-1].at) ||
        !['acquire','prime','rinse','idle'].includes(e.service) || !['clean','restricted'].includes(e.filter) ||
        ![e.sampleSetting,e.pressure,e.initial.sample,e.initial.sheath,e.target.sample,e.target.sheath].every(n=>Number.isFinite(n)&&n>=0) ||
        e.pressure<4 || e.pressure>16 || e.sampleSetting<.5 || e.sampleSetting>12 ||
        e.target.sample!==(e.service==='acquire'?e.sampleSetting:0) ||
        e.target.sheath!==(e.service==='idle'?0:e.pressure/(e.filter==='restricted'?1.5:1))) ||
      ![h.sheathUsed,h.sampleUsed,h.initialElastic,h.elastic,h.initialFill,h.filled,h.inFlight,h.inJet,...['T1','T2','T3','T4','waste','miss'].map(k=>h.outlets[k as keyof typeof h.outlets])].every(n=>Number.isFinite(n)&&n>=-1e-7) ||
      h.filled>lineCapacity || h.initialFill>lineCapacity || Math.abs(massResidual(h))>1e-6*Math.max(1,h.sampleUsed+h.sheathUsed)) return false;
  }
  const revisions = new Set(s.revisions.map((r) => r.revision));
  const ids = new Set<number>();
  const basic = file.events.every((e) => {
    if (
      e?.measured !== true ||
      typeof e.aggregate !== 'boolean' ||
      e.arrived !== true ||
      !e.record ||
      ![...CHANNELS, 'FSC', 'SSC'].every((c) =>
        Number.isFinite(e.amplitudes?.[c as keyof typeof e.amplitudes])
      ) ||
      !Number.isInteger(e.id) ||
      ids.has(e.id) ||
      ![e.bornAt, e.focusAt, e.violetAt, e.blueAt, e.decisionAt, e.chargeAt, e.arriveAt].every(
        Number.isFinite
      ) ||
      !PARAMETERS.every((p) => Number.isFinite(e.raw?.[p]))
    )
      return false;
    ids.add(e.id);
    return (
      !e.record ||
      (revisions.has(e.record.revision) &&
        Array.isArray(e.record.matchedGateIds) &&
        ['T1', 'T2', 'T3', 'T4', 'waste', 'reject'].includes(e.record.destination) &&
        PARAMETERS.every((p) => Number.isFinite(e.record?.values?.[p])))
    );
  });
  if (!basic) return false;
  if (file.version === 1) return file.events.every((e) => !e.transit);
  if (!Array.isArray(file.otherParticles) || !Array.isArray(file.droplets) || !s.counts)
    return false;
  const ps = [...file.events, ...file.otherParticles],
    byId = new Map(ps.map((e) => [e.id, e]));
  if (ps.length !== byId.size || s.counts.input !== ps.length || s.counts.arrivals !== ps.length)
    return false;
  const validTransit = (t: Transit | undefined) =>
    t &&
    (file.version >= 4 ? t.model === 4 && Number.isFinite(t.adcPhase) && t.adcPhase! >= 0 && t.adcPhase! < 1 &&
      t.cartridge === s.instrument.cartridge : t.model === undefined) &&
    [
      t.velocity,
      t.coreRadius,
      t.diameter,
      t.lateral,
      t.radial,
      t.alignment,
      t.sampleFlow,
      t.sheathFlow,
      t.concentration,
      t.noiseSeed,
    ].every(Number.isFinite) &&
    (t.beadPeak === undefined || Number.isFinite(t.beadPeak)) &&
    t.velocity > 0 &&
    t.velocity < 8 &&
    t.coreRadius > 0 &&
    t.diameter > 0 &&
    t.diameter < 4;
  const measured = new Set(file.events.map((e) => e.id));
  const drops = new Map(file.droplets.map((d) => [d.id, d]));
  if (
    drops.size !== file.droplets.length ||
    s.counts.formed !== drops.size ||
    s.counts.landed !== drops.size
  )
    return false;
  if (file.version === 7 && !(Number.isFinite(s.inlet?.holderDepth) && s.inlet.holderDepth! >= 0 && s.inlet.holderDepth! <= .3)) return false;
  if (file.version === 7 && !matchesRecord(file.captureGeometry, collectionGeometry)) return false;
  if (s.testSort && (file.version !== 7 || !Array.isArray(s.testSort) || s.testSort.length !== 5 ||
      !s.testSort.every((d,i)=>d?.id===i && d.reason==='test-sort' && (d.charge===i-2 || d.charge===0) &&
        d.occupants?.length===0 && d.measurements?.length===0 && d.requests?.length===0 &&
        Number.isFinite(d.volume) && d.volume!>0 && Number.isFinite(d.holderDepth) &&
        matchesRecord(d.impact,apertureImpact(d)) && d.outlet===d.impact?.outlet &&
        d.landed && d.arrival?.outlet===d.outlet && d.arrival?.at===d.landAt))) return false;
  const physical = file.version >= 3;
  if (file.version >= 4 && (!Object.hasOwn(cartridges, s.instrument.cartridge ?? '') ||
      !s.jet || s.jet.period !== dropPeriod / clockHz || !Number.isFinite(s.jet.axialSpeed) || s.jet.axialSpeed <= 0 ||
      !Array.isArray(s.jetHistory) || s.jetHistory[0]?.at !== 0 || s.jetHistory.at(-1)?.axialSpeed !== s.jet.axialSpeed ||
      s.jetHistory.some((j,i,h) => !Number.isFinite(j.at) || j.at > s.time || (i > 0 && j.at <= h[i-1].at) ||
        j.period !== dropPeriod / clockHz || !Number.isFinite(j.axialSpeed) || j.axialSpeed <= 0))) return false;
  if (file.version >= 6) {
    const history = s.jetHistory!;
    for (const j of [...history, s.jet!]) {
      if (typeof j.held !== 'boolean' || !Number.isFinite(j.drive) || j.drive! < .4 || j.drive! > 1 ||
          !Number.isInteger(j.delayTicks) || j.delayTicks !== Math.min(4,Math.round(-4*Math.log(j.drive!))) ||
          !Number.isFinite(j.breakY) || Math.abs(j.breakY! - (sorterGeometry.breakY-j.axialSpeed*j.delayTicks!/clockHz)) > 1e-9 ||
          !Number.isFinite(j.targetGap) || j.targetGap! < 0 || !Number.isFinite(j.gap) ||
          Math.abs(j.gap!-Math.max(0,j.targetGap! - j.axialSpeed*j.delayTicks!/clockHz)) > 1e-9) return false;
      const error = sorterGeometry.breakY-j.breakY!;
      if (error > .038000001 && !j.held || error < .017999999 && j.held) return false;
    }
    const last = history.at(-1)!;
    if (last.drive !== s.jet!.drive || last.held !== s.jet!.held || last.gap !== s.jet!.gap) return false;
  }
  if (physical && (!['teaching', 'random'].includes(s.arrivalMode) ||
      !Number.isFinite(s.fieldScale) || s.fieldScale < 0.5 || s.fieldScale > 1.5 ||
      ![0, 1].includes(s.inlet?.delayPeriods) || !Number.isSafeInteger(s.counts.deadTime) ||
      !Number.isSafeInteger(s.counts.afterLimit))) return false;
  const addressed = new Set<number>();
  const volumes = { ...blankTubes(), miss: 0, waste: 0 };
  const targets = blankTubes(), dropTubes = blankTubes();
  let missed = 0, missedMeasurements = 0, emptyAddressed = 0;
  const classified = s.counts.afterLimit !== undefined || s.counts.deadTime !== undefined;
  const occupants = new Set<number>();
  const measuredTubes = blankTubes(),
    physicalTubes = blankTubes(),
    correct = blankTubes();
  let measuredWaste = 0,
    waste = 0,
    conflicts = 0;
  for (const d of drops.values()) {
    if (
      !Number.isSafeInteger(d.id) ||
      !Array.isArray(d.occupants) ||
      (!d.occupants.length && !(physical && d.requests?.length)) ||
      !Array.isArray(d.measurements) ||
      !Array.isArray(d.requests) ||
      !Number.isFinite(d.breakAt) ||
      !Number.isFinite(d.landAt) ||
      d.breakAt >= d.landAt ||
      d.landAt > s.time ||
      d.landed !== true
    )
      return false;
    // Early v2 archives persisted the landed flag, timestamp and outlet separately.
    if (!classified && d.arrival === undefined && d.outlet)
      d.arrival = { at: d.landAt, outlet: d.outlet, particleIds: [...d.occupants] };
    if (
      !d.arrival ||
      d.arrival.at !== d.landAt ||
      d.arrival.outlet !== d.outlet ||
      !sameIds(d.arrival.particleIds, d.occupants)
    )
      return false;

    const measuredOccupants = new Set(d.occupants.filter((id) => measured.has(id)));
    if (d.measurements.length !== measuredOccupants.size ||
        !d.measurements.every(id => measuredOccupants.delete(id))) return false;
    if (!physical && (d.requests.length !== d.measurements.length ||
        !d.requests.every((r, i) => r.measurementId === d.measurements[i]))) return false;
    for (const request of d.requests) {
      const e = byId.get(request.measurementId);
      if (!e?.record || !measured.has(e.id) || addressed.has(e.id) ||
          request.destination !== e.record.destination || request.revision !== e.record.revision) return false;
      if (physical) {
        if (!e.transit || !e.addressedDrop || !sameDrop(e.addressedDrop, d, true) ||
            commandSlot(e.blueAt, e.transit) !== d.id || e.decisionAt > d.breakAt) return false;
        e.addressedDrop = d;
      }
      addressed.add(e.id);
    }
    if (file.version === 7 ? d.holderDepth !== s.inlet.holderDepth : d.holderDepth !== undefined) return false;
    if (file.version === 7 && !matchesRecord(d.impact, apertureImpact(d))) return false;
    const routing = routingForRequests(d.requests);
    let delay = 0;
    if (file.version >= 6) {
      if (!Number.isFinite(d.breakY) || typeof d.held !== 'boolean' || !Number.isFinite(d.volume) || d.volume! <= 0) return false;
      const nominal = (d.id + 1) * dropPeriod / clockHz;
      const state = epochAt(s.jetHistory!, nominal - 1e-10);
      const next = epochAt(s.jetHistory!, nominal);
      const captured = [state,next].find(j=>j.breakY===d.breakY && d.breakAt===((d.id+1)*dropPeriod+(j.delayTicks ?? 0))/clockHz);
      if (!captured || ![d.breakAt-1e-10,d.breakAt].some(t=>epochAt(s.jetHistory!,t).held===d.held)) return false;
      delay = captured.delayTicks ?? 0;
    }
    if (physical && (d.fieldScale !== s.fieldScale || d.breakAt !== ((d.id + 1) * dropPeriod + delay) / clockHz)) return false;
    if (d.outlet !== (physical ? intercept(d) : routing.outlet) ||
        d.charge !== (file.version>=6 && d.held ? 0 : routing.charge) || d.reason !== (file.version>=6 && d.held && routing.charge ? 'breakoff-hold' : physical && !d.requests.length ? 'no-charge-command' : routing.reason)) return false;
    volumes[d.outlet] += d.volume ?? 0;
    if (!d.occupants.length) emptyAddressed++;
    if (d.outlet !== 'waste' && d.outlet !== 'miss') dropTubes[d.outlet]++;
    for (const id of d.occupants) {
      const e = byId.get(id);
      if (occupants.has(id) || !e?.droplet || !sameDrop(e.droplet, d, classified)) return false;
      occupants.add(id);
      e.droplet = d;
      if (e.truth) targets[e.truth]++;
      if (d.outlet === 'miss') {
        missed++;
        if (measured.has(id)) missedMeasurements++;
      } else if (d.outlet === 'waste') {
        waste++;
        if (measured.has(id)) measuredWaste++;
      } else {
        physicalTubes[d.outlet]++;
        if (e.truth === d.outlet) correct[d.outlet]++;
        if (measured.has(id)) measuredTubes[d.outlet]++;
      }
      if (
        measured.has(id) &&
        (d.reason === 'conflicting-requests' || e.record?.reason === 'overlapping-sort-gates')
      )
        conflicts++;
    }
  }
  if (
    (file.version === 7 && [...TUBES,'miss' as const].some(t =>
      Math.abs(volumes[t]-s.hydraulics!.outlets[t]) > 1e-7*Math.max(1,volumes[t]))) ||
    addressed.size !== measured.size ||
    (physical && (s.counts.missedAperture !== missed || s.counts.missedMeasurements !== missedMeasurements ||
      s.counts.emptyAddressed !== emptyAddressed ||
      !TUBES.every(t => s.counts.targets?.[t] === targets[t] && s.counts.dropTubes?.[t] === dropTubes[t]))) ||
    occupants.size !== ps.length ||
    s.counts.waste !== waste ||
    s.waste !== measuredWaste ||
    s.conflicts !== conflicts ||
    !TUBES.every(
      (t) =>
        s.tubeCounts[t] === measuredTubes[t] &&
        s.counts.tubes?.[t] === physicalTubes[t] &&
        s.counts.correct?.[t] === correct[t]
    )
  )
    return false;

  let merged = 0,
    untriggered = 0,
    afterLimit = 0,
    deadTime = 0;
  const contributors = new Set<number>();
  for (const e of ps) {
    const d = e.droplet!;
    if(file.version>=5) {
      const h=e.transit?.hydraulic, epochs=s.hydraulics!.epochs;
      if(!h || !e.transit?.violetOptics || ![e.bornAt,e.violetAt,e.blueAt,e.nozzleAt].every(Number.isFinite) || e.violetAt<e.bornAt || e.blueAt<=e.violetAt) return false;
      const transit = e.transit;
      const fraction = (transit.lateral ** 2 + transit.radial ** 2) / transit.coreRadius ** 2;
      const close = (actual: number, expected: number) => Math.abs(actual - expected) < 1e-6;
      if (!close(distanceBetween(epochs, e.bornAt, e.violetAt, fraction), 48 / clockHz) ||
          !close(distanceBetween(epochs, e.violetAt, e.blueAt, fraction), blueTransitInterval(1))) return false;
      for(const [at,flow] of [[e.violetAt,h.violet],[e.blueAt,h.blue]] as const) {
        const expected=flowAt(epochAt(epochs,at-1e-10),at);
        if(!flow || ![flow.sample,flow.sheath].every(Number.isFinite) || Math.abs(flow.sample-expected.sample)>1e-6 || Math.abs(flow.sheath-expected.sheath)>1e-6) return false;
        const optics = makeTransit(s.seed, e.id, {...s.inlet, sampleFlow:flow.sample, sheathFlow:flow.sheath});
        const recorded = at === e.violetAt ? transit.violetOptics! : transit;
        if (!close(recorded.velocity,optics.velocity) || !close(recorded.lateral,optics.lateral) ||
            !close(recorded.radial,optics.radial)) return false;
      }
    }
    if (
      e.arrived !== true ||
      !Number.isSafeInteger(e.id) ||
      !validTransit(e.transit) ||
      (file.version === 4 && Math.abs(e.blueAt - e.violetAt - blueTransitInterval(e.transit!.velocity)) > 1e-8) ||
      (physical && (!Number.isFinite(e.nozzleAt) || Math.floor(Math.round(e.nozzleAt! * clockHz) / dropPeriod) !== d.id ||
        e.transit!.delayPeriods !== s.inlet.delayPeriods || !!e.addressedDrop !== e.measured ||
        !CHANNELS.every(ch => e.transit!.detectorGains?.[ch] === s.instrument.gains[ch] && s.instrument.gains[ch] > 0))) ||
      d.landAt !== e.arriveAt ||
      d.breakAt !== e.chargeAt ||
      (e.truth !== null && !TUBES.includes(e.truth)) ||
      (e.decisionRevision !== undefined && !revisions.has(e.decisionRevision)) ||
      (e.sortingEnabled !== undefined && typeof e.sortingEnabled !== 'boolean') ||
      (!classified && e.disposition !== undefined)
    )
      return false;
    if (!measured.has(e.id)) {
      if (e.measured !== false || e.record !== null) return false;
      if (e.measurementId !== null) {
        if (!measured.has(e.measurementId!) || (classified && e.disposition !== 'merged'))
          return false;
        merged++;
      } else if (!classified || e.disposition === 'below-threshold') untriggered++;
      else if (e.disposition === 'recording-closed') afterLimit++;
      else if (e.disposition === 'detector-dead-time') deadTime++;
      else return false;
      continue;
    }
    if (
      e.measurementId !== e.id ||
      (classified && e.disposition !== 'recorded') ||
      (e.decisionRevision !== undefined && e.decisionRevision !== e.record!.revision) ||
      (e.sortingEnabled !== undefined &&
        e.sortingEnabled === (e.record!.reason === 'sorting-disabled')) ||
      !Number.isFinite(e.raw['FSC-W']) ||
      !Array.isArray(e.contributors) ||
      !e.contributors.length ||
      e.contributors.length > 64
    )
      return false;
    for (const c of e.contributors) {
      if (
        contributors.has(c.id) ||
        byId.get(c.id)?.measurementId !== e.id ||
        !validTransit(c.transit) ||
        ![c.shift, c.violetShift].every((x) => Number.isFinite(x) && Math.abs(x) < 360) ||
        ![...CHANNELS, 'FSC', 'SSC'].every((ch) =>
          Number.isFinite(c.amplitudes[ch as keyof typeof c.amplitudes])
        )
      )
        return false;
      contributors.add(c.id);
    }
  }
  return (
    contributors.size === measured.size + merged &&
    s.counts.merged === merged &&
    s.counts.untriggered === untriggered &&
    (!classified || (s.counts.afterLimit === afterLimit && s.counts.deadTime === deadTime))
  );
}
function sameIds(a: number[], b: number[]) {
  return Array.isArray(a) && a.length === b.length && a.every((id, i) => id === b[i]);
}
function matchesRecord<T extends object>(actual: T | undefined, expected: T) {
  return !!actual && (Object.keys(expected) as (keyof T)[]).every(k => actual[k] === expected[k]);
}
function sameDrop(copy: Drop, d: Drop, classified: boolean) {
  // JSON duplicates each particle's droplet. Verify both representations before sharing the canonical object.
  return (
    (!d.impact || matchesRecord(copy.impact,d.impact)) && copy.id === d.id && copy.breakY === d.breakY && copy.held === d.held &&
    copy.holderDepth === d.holderDepth && copy.fieldScale === d.fieldScale && copy.volume === d.volume &&
    copy.breakAt === d.breakAt &&
    copy.landAt === d.landAt &&
    copy.landed === d.landed &&
    copy.outlet === d.outlet &&
    copy.reason === d.reason &&
    copy.charge === d.charge &&
    sameIds(copy.occupants, d.occupants) &&
    sameIds(copy.measurements, d.measurements) &&
    Array.isArray(copy.requests) &&
    copy.requests.length === d.requests.length &&
    copy.requests.every(
      (r, i) =>
        r.measurementId === d.requests[i].measurementId &&
        r.destination === d.requests[i].destination &&
        r.revision === d.requests[i].revision
    ) &&
    ((!classified && copy.arrival === undefined) ||
      (!!copy.arrival &&
        copy.arrival.at === d.landAt &&
        copy.arrival.outlet === d.outlet &&
        sameIds(copy.arrival.particleIds, d.occupants)))
  );
}
export function parseRun(source: string): RunFile {
  let run: RunFile;
  try {
    run = JSON.parse(source);
  } catch {
    throw new Error('Choose a valid version 1–7 Cytometer Cutaway JSON run.');
  }
  return validateRun(run);
}

export function validateRun(run: RunFile): RunFile {
  try {
    if (validRun(run)) return run;
  } catch {
    /* Malformed nested data can have arbitrary types. */
  }
  throw new Error('Choose a valid version 1–7 Cytometer Cutaway JSON run.');
}
