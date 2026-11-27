// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cytometer, type Command } from '../src/engine';
import { Setup } from '../src/Setup';

describe('setup console interactions', () => {
  let root: Root, host: HTMLDivElement, engine: Cytometer;
  const commands: Command[] = [];
  const close = vi.fn();
  function draw() {
    root.render(
      <Setup
        snapshot={structuredClone(engine.state)}
        send={(cmd) => {
          commands.push(cmd);
          engine.command(cmd);
          draw();
        }}
        onClose={close}
      />,
    );
  }
  function button(name: string) {
    const result = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === name && !b.closest('[hidden]'),
    );
    if (!result) throw Error('Missing button ' + name);
    return result;
  }
  function click(name: string) {
    act(() => button(name).click());
  }
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    Object.assign(HTMLDialogElement.prototype, {
      showModal() {
        this.setAttribute('open', '');
      },
      close() {
        this.removeAttribute('open');
      },
    });
    engine = new Cytometer();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    commands.length = 0;
    close.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  it('navigates with the keyboard and completes manual bead calibration', () => {
    act(draw);
    click('Fresh setup');
    click('Load tube');
    click('Prime line');
    act(() => { engine.advanceTicks(360); draw(); });
    const first = host.querySelector('[role=tab]')!;
    act(() =>
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })),
    );
    expect(document.activeElement?.textContent).toBe('Optics');
    click('QC');
    click('Run bead QC');
    expect(engine.state.qc.every((r) => r.pass)).toBe(true);
    for (const label of ['Unstained', 'V450', 'V525', 'B530', 'B585']) click(label);
    click('Estimate spillover');
    expect(engine.state.analysis.compensation.calibratedRevision).toBe(1);
    host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(close).toHaveBeenCalledOnce();
  });
  it('asks before clearing a run and repairs an empty sample without deleting events', () => {
    engine.command({ type: 'run' });
    engine.advanceTicks(240);
    engine.command({ type: 'pause' });
    const records = engine.events.length;
    act(draw);
    click('Prepared setup');
    expect(document.activeElement?.textContent).toBe('Keep current run');
    click('Keep current run');
    expect(engine.events.length).toBe(records);
    engine.command({ type: 'fault', fault: 'empty sample' });
    act(draw);
    click('Service');
    click('Replace sample tube');
    expect(engine.state.fault).toBeNull();
    expect(engine.state.sampleLevel).toBe(100);
    expect(engine.events.length).toBe(records);
    click('Sample');
    click('Fresh setup');
    click('Replace run');
    expect(engine.state.sample).toBeNull();
    expect(engine.events).toHaveLength(0);
  });
});
