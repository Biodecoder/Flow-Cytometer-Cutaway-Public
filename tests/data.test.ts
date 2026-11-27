import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { Cytometer } from '../src/engine';
import { makeRun, parseRun } from '../src/data/session';
import { encodeCsv, encodeFcs } from '../src/data/files';
function sample() {
  const c = new Cytometer(300);
  c.command({ type: 'run' });
  c.advanceTicks(180);
  c.command({ type: 'finish' });
  c.advanceTicks(400);
  return makeRun(c.state, c.particles);
}
describe('sealed run exchange', () => {
  it('preserves every gate, decision, pulse input and arrival', () => {
    const run = sample();
    expect(run.events.length).toBeGreaterThan(0);
    expect(parseRun(JSON.stringify(run))).toEqual(run);
    expect(encodeCsv(run).trimEnd().split('\r\n')).toHaveLength(run.events.length + 1);
  });
  it('rejects duplicate IDs, incomplete pulses and unsupported formats', () => {
    for (const corrupt of [
      (r: ReturnType<typeof sample>) => {
        r.events[1].id = r.events[0].id;
      },
      (r: ReturnType<typeof sample>) => {
        delete (r.events[0] as Partial<(typeof r.events)[0]>).amplitudes;
      },
      (r: ReturnType<typeof sample>) => {
        r.version = 8 as 1;
      },
    ]) {
      const r = sample();
      corrupt(r);
      expect(() => parseRun(JSON.stringify(r))).toThrow();
    }
  });
  it('rejects inconsistent physical history even when both droplet copies agree', () => {
    type Mutation = (r: ReturnType<typeof sample>) => void;
    const mutations: Record<string, Mutation> = {
      charge: (r) => {
        r.events[0].droplet!.charge = 19;
      },
      reason: (r) => {
        r.events[0].droplet!.reason = 'no-trigger';
      },
      requests: (r) => {
        r.events[0].droplet!.requests.pop();
      },
      measurement: (r) => {
        r.events[0].droplet!.measurements.push(r.events[0].id);
      },
      missingMeasurement: (r) => {
        r.events[0].droplet!.measurements = [];
        r.events[0].droplet!.requests = [];
      },
      revision: (r) => {
        r.events[0].droplet!.requests[0].revision++;
      },
      arrival: (r) => {
        r.events[0].droplet!.arrival!.at++;
      },
      member: (r) => {
        r.events[0].droplet!.arrival!.particleIds.pop();
      },
      formed: (r) => {
        r.snapshot.counts.formed++;
      },
      landed: (r) => {
        r.snapshot.counts.landed++;
      },
      waste: (r) => {
        r.snapshot.counts.waste++;
      },
      physicalTube: (r) => {
        r.snapshot.counts.tubes.T2++;
      },
      correct: (r) => {
        r.snapshot.counts.correct.T3++;
      },
      recordedTube: (r) => {
        r.snapshot.tubeCounts.T4++;
      },
      recordedWaste: (r) => {
        r.snapshot.waste++;
      },
      conflicts: (r) => {
        r.snapshot.conflicts++;
      },
      merged: (r) => {
        r.snapshot.counts.merged++;
      },
      threshold: (r) => {
        r.snapshot.counts.untriggered++;
      },
      limit: (r) => {
        r.snapshot.counts.afterLimit = 99;
      },
      deadTime: (r) => {
        r.snapshot.counts.deadTime = 99;
      },
      disposition: (r) => {
        r.events[0].disposition = 'merged';
      },
      duplicateContribution: (r) => {
        r.events[0].contributors!.push(r.events[0].contributors![0]);
      },
      missingContribution: (r) => {
        r.events[0].contributors = [];
      },
      conflictingCopy: (r) => {
        r.events[0].droplet = { ...r.events[0].droplet!, charge: 123 };
      },
    };
    const baseline = sample();
    for (const [name, mutate] of Object.entries(mutations)) {
      const r = structuredClone(baseline);
      mutate(r);
      expect(() => parseRun(JSON.stringify(r)), name).toThrow();
    }
  });
  it('reads early v2 landed records and preserves unknown unrecorded causes', () => {
    const r = parseRun(gunzipSync(readFileSync('tests/fixtures/sort-v2.json.gz')).toString());
    expect(r.version).toBe(2);
    expect(Buffer.from(encodeFcs(r))).toEqual(readFileSync('tests/fixtures/sort-v2.fcs'));
    const counts = r.snapshot.counts;
    counts.untriggered += (counts.deadTime ?? 0) + (counts.afterLimit ?? 0);
    delete (counts as Partial<typeof counts>).afterLimit;
    delete (counts as Partial<typeof counts>).deadTime;
    for (const e of [...r.events, ...r.otherParticles!]) {
      delete e.disposition;
      delete e.decisionRevision;
      delete e.sortingEnabled;
    }
    for (const d of r.droplets!) delete (d as Partial<typeof d>).arrival;
    const result = parseRun(JSON.stringify(r));
    expect(result.droplets!.every((d) => d.arrival?.outlet === d.outlet)).toBe(true);
    expect(result.otherParticles!.every((e) => e.disposition === undefined)).toBe(true);
  });
  it('only includes a spill matrix when instrument calibration matches', () => {
    const run = sample();
    expect(new TextDecoder().decode(encodeFcs(run))).toContain('$SPILLOVER');
    run.snapshot.analysis.compensation.calibratedRevision = null;
    expect(new TextDecoder().decode(encodeFcs(run))).not.toContain('$SPILLOVER');
  });
});
