import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  startVisiblePolling,
  widgetPollInterval,
} from './performance';

class Visibility extends EventTarget {
  hidden = false;
  change(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}
const tick = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
afterEach(() => vi.useRealTimers());

describe('visibility-aware refresh scheduling', () => {
  it('defers startup and visibility refreshes and cancels the delay while hidden', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    const task = vi.fn(async () => {});
    const stop = startVisiblePolling(task, 2000, visibility, 300);
    await vi.advanceTimersByTimeAsync(299);
    expect(task).not.toHaveBeenCalled();
    visibility.change(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10000);
    expect(task).not.toHaveBeenCalled();
    visibility.change(false);
    await vi.advanceTimersByTimeAsync(299);
    expect(task).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2000);
    expect(task).toHaveBeenCalledTimes(2);
    visibility.change(true);
    visibility.change(false);
    await vi.advanceTimersByTimeAsync(299);
    expect(task).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledTimes(3);
    stop();
  });

  it('cancels deferred work on disposal and does not schedule it while initially hidden', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    visibility.hidden = true;
    const task = vi.fn(async () => {});
    const stop = startVisiblePolling(task, null, visibility, 900);
    expect(vi.getTimerCount()).toBe(0);
    visibility.change(false);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(450);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    visibility.change(true);
    visibility.change(false);
    await vi.advanceTimersByTimeAsync(10000);
    expect(task).not.toHaveBeenCalled();
  });

  it('does not overlap a slow deferred refresh when visibility changes', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    let resolve!: () => void;
    const task = vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        })
    );
    const stop = startVisiblePolling(task, 2000, visibility, 600);
    await vi.advanceTimersByTimeAsync(600);
    expect(task).toHaveBeenCalledOnce();
    visibility.change(true);
    visibility.change(false);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10000);
    expect(task).toHaveBeenCalledOnce();
    resolve();
    await tick();
    await vi.advanceTimersByTimeAsync(1999);
    expect(task).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledTimes(2);
    stop();
    resolve();
    await tick();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes all timer work while hidden and refreshes once on return', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    const task = vi.fn(async () => {});
    const stop = startVisiblePolling(task, 2000, visibility);
    await tick();
    expect(vi.getTimerCount()).toBe(1);
    visibility.change(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60000);
    expect(task).toHaveBeenCalledOnce();
    visibility.change(false);
    await tick();
    expect(task).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for slow requests before scheduling another and cannot restart after unmount', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    let resolve!: () => void;
    const task = vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        })
    );
    const stop = startVisiblePolling(task, 2000, visibility);
    visibility.change(true);
    visibility.change(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(task).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    stop();
    resolve();
    await tick();
    visibility.change(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(task).toHaveBeenCalledOnce();
  });

  it('keeps an idle gallery fresh on return without a periodic decode timer', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    const task = vi.fn(async () => {});
    const stop = startVisiblePolling(task, null, visibility);
    await tick();
    await vi.advanceTimersByTimeAsync(600000);
    expect(vi.getTimerCount()).toBe(0);
    expect(task).toHaveBeenCalledOnce();
    visibility.change(true);
    visibility.change(false);
    await tick();
    expect(task).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does not request data on mount while the launcher is hidden', async () => {
    vi.useFakeTimers();
    const visibility = new Visibility();
    visibility.hidden = true;
    const task = vi.fn(async () => {});
    const stop = startVisiblePolling(task, 2000, visibility);
    await tick();
    expect(task).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    visibility.change(false);
    await tick();
    expect(task).toHaveBeenCalledOnce();
    stop();
  });
});

describe('performance budgets', () => {
  it('keeps idle galleries and Discord widgets free of periodic polling', () => {
    for (const mode of ['economy', 'balanced', 'quality'] as const) {
      expect(widgetPollInterval('screenshots', mode, false)).toBeNull();
      expect(widgetPollInterval('discord', mode, true)).toBeNull();
      expect(widgetPollInterval('resources', mode, false)).toBeGreaterThan(
        widgetPollInterval('resources', mode, true)!
      );
    }
  });

});
