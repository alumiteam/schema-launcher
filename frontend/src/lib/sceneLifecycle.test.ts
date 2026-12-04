import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSceneScheduler, type SceneClock } from './sceneLifecycle';

function testClock(): SceneClock {
  let nextFrame = 0;
  const frames = new Map<number, ReturnType<typeof setTimeout>>();
  return {
    now: () => Date.now(),
    setTimer: (callback, delay) => setTimeout(callback, delay),
    clearTimer: (timer) => clearTimeout(timer),
    requestFrame(callback) {
      const frame = ++nextFrame;
      frames.set(
        frame,
        setTimeout(() => {
          frames.delete(frame);
          callback(Date.now());
        }, 0)
      );
      return frame;
    },
    cancelFrame(frame) {
      const timer = frames.get(frame);
      if (timer !== undefined) clearTimeout(timer);
      frames.delete(frame);
    },
  };
}

/** Model a real display: a timer requests the next refresh, never paints itself. */
function displayClock(refreshRate = 60) {
  let now = 0;
  let nextId = 0;
  const refresh = 1000 / refreshRate;
  const pending = new Map<number, { at: number; run: () => void }>();
  const enqueue = (at: number, run: () => void) => {
    const id = ++nextId;
    pending.set(id, { at, run });
    return id;
  };
  const clock: SceneClock = {
    now: () => now,
    setTimer: (callback, delay) =>
      enqueue(now + delay, callback) as unknown as ReturnType<
        typeof setTimeout
      >,
    clearTimer: (timer) => pending.delete(timer as unknown as number),
    requestFrame(callback) {
      const at = (Math.floor(now / refresh + 1e-7) + 1) * refresh;
      return enqueue(at, () => callback(at));
    },
    cancelFrame: (frame) => pending.delete(frame),
  };
  return {
    clock,
    pending,
    block(milliseconds: number) {
      now += milliseconds;
    },
    advance(milliseconds: number) {
      const end = now + milliseconds;
      for (;;) {
        const next = [...pending].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        pending.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].run();
      }
      now = end;
    },
  };
}

afterEach(() => vi.useRealTimers());

describe('scene demand scheduling', () => {
  it('keeps economy static even with repeated pointer activity', () => {
    vi.useFakeTimers();
    const onFrame = vi.fn();
    const scheduler = createSceneScheduler({
      fps: 0,
      continuous: false,
      canAnimate: () => true,
      onFrame,
      clock: testClock(),
    });
    for (let i = 0; i < 100; i++) {
      scheduler.activity();
      scheduler.sync();
    }
    vi.advanceTimersByTime(600000);
    expect(onFrame).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    scheduler.dispose();
  });

  it('sleeps after three idle seconds and resumes at the capped rate', () => {
    vi.useFakeTimers();
    const onFrame = vi.fn();
    const scheduler = createSceneScheduler({
      fps: 12,
      continuous: false,
      canAnimate: () => true,
      onFrame,
      clock: testClock(),
    });
    scheduler.activity();
    vi.advanceTimersByTime(3100);
    const initialFrames = onFrame.mock.calls.length;
    expect(initialFrames).toBeGreaterThan(0);
    expect(initialFrames).toBeLessThanOrEqual(36);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(600000);
    expect(onFrame).toHaveBeenCalledTimes(initialFrames);
    // Repeated input neither multiplies timers nor postpones each render.
    for (let i = 0; i < 100; i++) scheduler.activity();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(onFrame.mock.calls.length - initialFrames).toBeLessThanOrEqual(12);
    expect(onFrame.mock.calls.length).toBeGreaterThan(initialFrames);
    const timestamps = onFrame.mock.calls.map(([timestamp]) => timestamp);
    for (let i = 1; i < timestamps.length; i++)
      expect(timestamps[i] - timestamps[i - 1]).toBeGreaterThanOrEqual(
        Math.floor(1000 / 12)
      );
    scheduler.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([12, 24])(
    'keeps the %i FPS budget on a 60Hz display without timer-to-frame drift',
    (fps) => {
      const display = displayClock();
      const timestamps: number[] = [];
      const scheduler = createSceneScheduler({
        fps,
        continuous: true,
        canAnimate: () => true,
        onFrame: (timestamp) => timestamps.push(timestamp),
        clock: display.clock,
      });
      scheduler.sync();
      display.advance(10000);
      expect(timestamps.length).toBeGreaterThanOrEqual(fps * 10 - 1);
      expect(timestamps.length).toBeLessThanOrEqual(fps * 10);
      // Refresh quantization can add at most one display frame to a deadline,
      // rather than accumulating that delay on every rendered frame.
      timestamps.forEach((timestamp, index) => {
        const lateness = timestamp - ((index + 1) * 1000) / fps;
        expect(lateness).toBeGreaterThanOrEqual(-1);
        expect(lateness).toBeLessThanOrEqual(1000 / 60 + 1);
      });
      scheduler.dispose();
      expect(display.pending.size).toBe(0);
    }
  );

  it.each([15, 30])(
    'keeps %i FPS paints evenly spaced on a 60Hz display',
    (fps) => {
      const display = displayClock();
      const timestamps: number[] = [];
      const scheduler = createSceneScheduler({
        fps,
        continuous: true,
        canAnimate: () => true,
        onFrame: (timestamp) => timestamps.push(timestamp),
        clock: display.clock,
      });
      scheduler.sync();
      display.advance(10000);
      expect(timestamps.length).toBeGreaterThanOrEqual(fps * 10 - 1);
      for (let i = 1; i < timestamps.length; i++)
        expect(timestamps[i] - timestamps[i - 1]).toBeCloseTo(1000 / fps);
      scheduler.dispose();
    }
  );

  it('excludes idle time from the first movement after activity resumes', () => {
    const display = displayClock();
    const steps: number[] = [];
    const scheduler = createSceneScheduler({
      fps: 15,
      continuous: false,
      canAnimate: () => true,
      onFrame: (_timestamp, elapsedMs) => steps.push(elapsedMs),
      clock: display.clock,
    });
    scheduler.activity();
    display.advance(3100);
    expect(display.pending.size).toBe(0);
    const before = steps.length;
    display.advance(60000);
    scheduler.activity();
    display.advance(70);
    expect(steps).toHaveLength(before + 1);
    expect(steps[steps.length - 1]).toBeCloseTo(1000 / 15);
    scheduler.dispose();
  });

  it('does not reset movement time for repeated activity during an active run', () => {
    const display = displayClock();
    const steps: number[] = [];
    const scheduler = createSceneScheduler({
      fps: 15,
      continuous: false,
      canAnimate: () => true,
      onFrame: (_timestamp, elapsedMs) => steps.push(elapsedMs),
      clock: display.clock,
    });
    scheduler.activity();
    for (let i = 0; i < 100; i++) {
      display.advance(10);
      scheduler.activity();
    }
    expect(steps.length).toBeGreaterThan(10);
    steps.forEach((elapsed) => expect(elapsed).toBeCloseTo(1000 / 15));
    scheduler.dispose();
  });

  it('skips missed deadlines after a stall instead of drawing a catch-up burst', () => {
    const display = displayClock();
    const timestamps: number[] = [];
    const scheduler = createSceneScheduler({
      fps: 24,
      continuous: true,
      canAnimate: () => true,
      onFrame: (timestamp) => timestamps.push(timestamp),
      clock: display.clock,
    });
    scheduler.sync();
    display.advance(400);
    const before = timestamps.length;
    display.block(1000);
    display.advance(17);
    expect(timestamps.length - before).toBe(1);
    expect(display.pending.size).toBe(1);
    display.advance(1000);
    expect(timestamps.length - before).toBeLessThanOrEqual(25);
    scheduler.dispose();
  });

  it('ignores a cancelled callback arriving after a pause and resume', () => {
    vi.useFakeTimers();
    const callbacks: Array<(timestamp: number) => void> = [];
    const clock = testClock();
    clock.requestFrame = (callback) => {
      callbacks.push(callback);
      return callbacks.length;
    };
    const onFrame = vi.fn();
    const scheduler = createSceneScheduler({
      fps: 24,
      continuous: true,
      canAnimate: () => true,
      onFrame,
      clock,
    });
    scheduler.sync();
    vi.advanceTimersByTime(42);
    scheduler.sync();
    vi.advanceTimersByTime(42);
    expect(callbacks).toHaveLength(2);
    callbacks[0](Date.now());
    expect(onFrame).not.toHaveBeenCalled();
    callbacks[1](Date.now());
    expect(onFrame).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    scheduler.dispose();
  });

  it('cancels queued frames on pause and cannot restart after disposal', () => {
    vi.useFakeTimers();
    let allowed = true;
    let deliverFrame: ((timestamp: number) => void) | undefined;
    const cancelFrame = vi.fn();
    const onFrame = vi.fn();
    const clock = testClock();
    clock.requestFrame = (callback) => {
      deliverFrame = callback;
      return 7;
    };
    clock.cancelFrame = cancelFrame;
    const scheduler = createSceneScheduler({
      fps: 24,
      continuous: true,
      canAnimate: () => allowed,
      onFrame,
      clock,
    });
    scheduler.sync();
    vi.advanceTimersByTime(42);
    expect(deliverFrame).toBeTypeOf('function');
    allowed = false;
    scheduler.sync();
    expect(cancelFrame).toHaveBeenCalledWith(7);
    deliverFrame!(Date.now());
    expect(onFrame).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    allowed = true;
    scheduler.sync();
    expect(vi.getTimerCount()).toBe(1);
    scheduler.dispose();
    scheduler.activity();
    scheduler.sync();
    vi.advanceTimersByTime(10000);
    expect(vi.getTimerCount()).toBe(0);
    expect(onFrame).not.toHaveBeenCalled();
  });
});
