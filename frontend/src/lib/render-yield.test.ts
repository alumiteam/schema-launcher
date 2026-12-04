import { afterEach, describe, expect, it, vi } from 'vitest';
import { yieldToPaint } from './render-yield';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function browser(hidden = false) {
  vi.useFakeTimers();
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const request = vi.fn((callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  const cancel = vi.fn((id: number) => frames.delete(id));
  vi.stubGlobal('document', { hidden });
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  return {
    request,
    cancel,
    frames,
    paint() {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(0);
    },
  };
}

describe('yielding to a rendered frame', () => {
  it('resumes only in the task after an animation frame and releases its fallback', async () => {
    const view = browser();
    let resumed = false;
    const pending = yieldToPaint().then(() => (resumed = true));
    await Promise.resolve();
    expect(resumed).toBe(false);
    view.paint();
    await Promise.resolve();
    expect(resumed).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    await pending;
    expect(resumed).toBe(true);
    expect(view.frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds a suspended frame to 100ms and ignores a late cancelled callback', async () => {
    const view = browser();
    let resumed = false;
    const pending = yieldToPaint().then(() => (resumed = true));
    const lateFrame = view.frames.get(1)!;
    await vi.advanceTimersByTimeAsync(99);
    expect(resumed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(resumed).toBe(true);
    expect(view.cancel).toHaveBeenCalledWith(1);
    expect(view.frames.size).toBe(0);
    lateFrame(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('finishes immediately for a hidden window without requesting a suspended frame', async () => {
    const view = browser(true);
    await yieldToPaint();
    expect(view.request).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('permits environments without animation frames without leaving timers', async () => {
    browser();
    vi.stubGlobal('requestAnimationFrame', undefined);
    await yieldToPaint();
    expect(vi.getTimerCount()).toBe(0);
  });
});
