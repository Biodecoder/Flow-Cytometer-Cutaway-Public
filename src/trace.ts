import { finalOutlet, type LabEvent } from './engine';

export const stageNames = [
  'Sample tube',
  'Sheath focus',
  '405 nm laser',
  '488 nm laser',
  'Sort decision',
  'Breakoff',
  'Collection',
];
export const traceEnd = (e: LabEvent) => Math.max(e.arriveAt, e.addressedDrop?.landAt ?? 0);
export const stageTimes = (event: LabEvent) => [
  event.bornAt,
  event.focusAt,
  event.violetAt,
  event.blueAt,
  event.decisionAt,
  Math.max(event.chargeAt, event.addressedDrop?.breakAt ?? 0),
  traceEnd(event),
];
export function stageIndex(event: LabEvent, time: number) {
  return stageTimes(event).reduce((stage, t, i) => (time + 1e-7 >= t ? i : stage), 0);
}
export function destination(event: LabEvent) {
  return finalOutlet(event);
}
export const readable = (s: string) => s.replaceAll('-', ' ');
export const fmtTime = (v: number) =>
  String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(Math.floor(v % 60)).padStart(2, '0');

export const TRACE_PLAYBACK_SPEED = 0.5;

export function playRecordedTrace(
  from: number, until: number, onTime: (time: number) => void, onFinish: () => void
) {
  const start = performance.now();
  let frame: number;
  function advance(now: number) {
    const time = Math.min(until, from + ((now - start) / 1000) * TRACE_PLAYBACK_SPEED);
    onTime(time);
    if (time >= until) onFinish();
    else frame = requestAnimationFrame(advance);
  }
  frame = requestAnimationFrame(advance);
  return () => cancelAnimationFrame(frame);
}
