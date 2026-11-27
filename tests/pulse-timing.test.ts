import { describe, expect, it, vi } from 'vitest';
import { Cytometer, binsPerTick, clockHz, pulseAtTime, pulseFor } from '../src/engine';
import { playRecordedTrace } from '../src/trace';

describe('detector time on a recorded trace', () => {
  it('reveals only elapsed bins and releases width exactly when integration closes', () => {
    const lab = new Cytometer();
    lab.command({ type: 'step' });
    const event = lab.state.active[0];
    for (const detector of ['FSC', 'V450'] as const) {
      const full = pulseFor(event, detector);
      const intercept = detector === 'FSC' ? event.blueAt : event.violetAt;
      const origin = 'originBin' in full ? Number(full.originBin) : 24;
      const at = (bin: number) => intercept + (bin - origin) / (binsPerTick * clockHz);
      expect(pulseAtTime(event, detector, at(-1)).pulse).toBeNull();
      expect(full.end).toBeGreaterThan(24);
      expect(full.end).toBeLessThan(full.samples.length - 1);
      const center = pulseAtTime(event, detector, intercept);
      expect(center.pulse?.samples).toEqual(full.samples.slice(0, Math.floor(origin) + 1));
      expect(center.pulse!.area).toBeLessThan(full.area);
      expect(center.closed).toBe(false);
      expect(pulseAtTime(event, detector, at(full.end - 1)).closed).toBe(false);
      const close = pulseAtTime(event, detector, at(full.end));
      expect(close.closed).toBe(true);
      expect(close.pulse?.area).toEqual(full.area);
      expect(close.pulse?.width).toEqual(full.width);
      expect(pulseAtTime(event, detector, event.arriveAt).pulse).toEqual(full);
    }
  });

  it('advances from the paused position and finishes on the exact arrival timestamp', () => {
    let frame: FrameRequestCallback | undefined;
    const now = 1000;
    vi.spyOn(performance, 'now').mockReturnValue(now);
    vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => { frame = next; return 8; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    try {
      const update = vi.fn(), finish = vi.fn();
      const cancel = playRecordedTrace(1, 1.5, update, finish);
      frame!(now + 500);
      expect(update).toHaveBeenLastCalledWith(1.25);
      expect(finish).not.toHaveBeenCalled();
      frame!(now + 1500);
      expect(update).toHaveBeenLastCalledWith(1.5);
      expect(finish).toHaveBeenCalledOnce();
      cancel();
      expect(cancelAnimationFrame).toHaveBeenCalledWith(8);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
