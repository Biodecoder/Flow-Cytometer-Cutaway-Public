import { CHANNELS, PARAMETERS } from '../engine';
import type { RunFile } from './session';

export const FCS_CHANNELS = ['Time', ...PARAMETERS, 'FSC-W'] as const;
const descriptions = [
  'Acquisition time (seconds)',
  'Forward scatter area',
  'Forward scatter height',
  'Side scatter area',
  '405 nm excitation / 450 nm detector area',
  '405 nm excitation / 525 nm detector area',
  '488 nm excitation / 530 nm detector area',
  '488 nm excitation / 585 nm detector area',
];

export function encodeFcs(run: RunFile): Uint8Array<ArrayBuffer> {
  const events = run.events;
  const parameters = run.version === 1 ? PARAMETERS : [...PARAMETERS, 'FSC-W' as const];
  const channels = run.version >= 2 ? FCS_CHANNELS : FCS_CHANNELS.slice(0, -1);
  const value = (e: (typeof events)[number], i: number) =>
    i === 0 ? e.blueAt : e.raw[parameters[i - 1]]!;
  if (!events.length) throw new Error('Acquire at least one event before exporting FCS.');
  const maxima = channels.map((_, i) =>
    Math.max(1, Math.ceil(events.reduce((v, e) => Math.max(v, value(e, i)), 0)) + 1)
  );
  const meta: Record<string, string> = {
    $BEGINANALYSIS: '0',
    $ENDANALYSIS: '0',
    $BEGINSTEXT: '0',
    $ENDSTEXT: '0',
    $BEGINDATA: '0000000000',
    $ENDDATA: '0000000000',
    $BYTEORD: '1,2,3,4',
    $DATATYPE: 'F',
    $MODE: 'L',
    $NEXTDATA: '0',
    $PAR: String(channels.length),
    $TOT: String(events.length),
    $TIMESTEP: '1',
    $CYT: 'Cytometer Cutaway Simulator',
    SYNTHETIC: 'TRUE',
    PROVENANCE: run.provenance,
    SIMULATOR_SEED: String(run.snapshot.seed),
    SIMULATOR_SAMPLE: String(run.snapshot.sample),
    SIGNAL_DOMAIN: 'Raw uncompensated detector output',
  };
  channels.forEach((name, i) => {
    const p = '$P' + (i + 1);
    Object.assign(meta, {
      [p + 'N']: name,
      [p + 'S']: descriptions[i] ?? 'Forward scatter trigger width (simulated time units)',
      [p + 'B']: '32',
      [p + 'E']: '0,0',
      [p + 'R']: String(maxima[i]),
    });
  });
  const c = run.snapshot.analysis.compensation;
  if (c.calibratedRevision !== null && c.calibratedRevision === run.snapshot.instrument.revision) {
    const [ab, ba, cd, dc] = c.spill;
    meta.$SPILLOVER = [4, ...CHANNELS, 1, ab, 0, 0, ba, 1, 0, 0, 0, 0, 1, cd, 0, 0, dc, 1].join(',');
    meta.SIMULATOR_BASELINE = CHANNELS.map((ch) => c.baseline[ch]).join(',');
  }
  const enc = new TextEncoder();
  const writeText = () =>
    enc.encode(
      '|' +
        Object.entries(meta)
          .flat()
          .map((v) => v.replaceAll('|', '||'))
          .join('|') +
        '|'
    );
  const startText = 58,
    startData = startText + writeText().length;
  const endData = startData + events.length * channels.length * 4 - 1;
  meta.$BEGINDATA = String(startData).padStart(10, '0');
  meta.$ENDDATA = String(endData).padStart(10, '0');
  const field = (v: number) => String(v > 99999999 ? 0 : v).padStart(8, ' ');
  const header = 'FCS3.1    ' + [startText, startData - 1, startData, endData, 0, 0].map(field).join('');
  const out = new Uint8Array(endData + 1);
  out.set(enc.encode(header));
  out.set(writeText(), startText);
  const view = new DataView(out.buffer);
  let offset = startData;
  for (const e of events)
    for (const value of [e.blueAt, ...parameters.map((p) => e.raw[p]!)]) {
      view.setFloat32(offset, value, true);
      offset += 4;
    }
  return out;
}
export function encodeCsv(run: RunFile): string {
  const csv = (v: unknown) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
  const head = [
    'event_id',
    'time_s',
    ...PARAMETERS.map((p) => 'raw_' + p),
    ...PARAMETERS.map((p) => 'compensated_' + p),
    'gate_revision',
    'matched_gates',
    run.version >= 2 ? 'gate_request' : 'destination',
    'reason',
    'arrived',
    ...(run.version >= 3 ? ['addressed_drop_id', 'applied_charge'] : []),
    ...(run.version >= 2
      ? ['FSC-W', 'particle_ids', 'measurement_id', 'droplet_id', 'charge', 'physical_outlet']
      : []),
  ];
  return (
    [
      head.join(','),
      ...run.events.map((e) =>
        [
          e.id,
          e.blueAt,
          ...PARAMETERS.map((p) => e.raw[p]),
          ...PARAMETERS.map((p) => e.record?.values[p]),
          e.record?.revision,
          e.record?.matchedGateIds.join('|'),
          e.record?.destination,
          e.record?.reason,
          e.arrived,
          ...(run.version >= 3 ? [e.addressedDrop?.id, e.addressedDrop?.charge] : []),
          ...(run.version >= 2
            ? [
                e.raw['FSC-W'],
                e.contributors?.map((c) => c.id).join('|'),
                e.measurementId,
                e.droplet?.id,
                e.droplet?.charge,
                e.droplet?.outlet,
              ]
            : []),
        ]
          .map(csv)
          .join(',')
      ),
    ].join('\r\n') + '\r\n'
  );
}
export function downloadRun(run: RunFile, kind: 'fcs' | 'json' | 'csv') {
  const data = kind === 'fcs' ? encodeFcs(run) : kind === 'json' ? JSON.stringify(run) : encodeCsv(run);
  const blob = new Blob([data], {
    type:
      kind === 'json' ? 'application/json' : kind === 'csv' ? 'text/csv' : 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cytometer-' + run.snapshot.seed + '-' + run.id.slice(0, 8) + '.' + kind;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
