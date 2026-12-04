import { afterEach, describe, expect, it, vi } from 'vitest';
import { StartupWorkQueue } from './startup-work';

afterEach(() => vi.useRealTimers());

describe('optional startup work', () => {
  it('prioritizes current Java status without overlapping an installation already in progress', async () => {
    vi.useFakeTimers();
    const queue = new StartupWorkQueue();
    let finish!: () => void;
    const order: string[] = [];
    queue.enqueue('selected-installation', async () => {
      order.push('selected');
      await new Promise<void>((resolve) => (finish = resolve));
    });
    queue.enqueue('artwork', async () => {
      order.push('artwork');
    });
    queue.setPaused(false);
    await vi.advanceTimersByTimeAsync(750);
    queue.enqueue(
      'java-status',
      async () => {
        order.push('java');
      },
      { priority: true }
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(order).toEqual(['selected']);
    finish();
    await vi.advanceTimersByTimeAsync(100);
    expect(order).toEqual(['selected', 'java', 'artwork']);
    queue.dispose();
  });

  it('cancels obsolete inspections and runs only the latest queued Java request', async () => {
    vi.useFakeTimers();
    const queue = new StartupWorkQueue();
    const stale = vi.fn(async () => {});
    const latest = vi.fn(async () => {});
    queue.enqueue('java-status', stale);
    queue.setPaused(false);
    queue.cancel('java-status');
    expect(vi.getTimerCount()).toBe(0);
    queue.enqueue('java-status', latest);
    await vi.advanceTimersByTimeAsync(750);
    expect(stale).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledOnce();
    queue.dispose();
  });

  it('waits for the first render and serializes inspection without overlapping requests', async () => {
    vi.useFakeTimers();
    const queue = new StartupWorkQueue();
    let resolve!: () => void;
    const first = vi.fn(() => new Promise<void>((done) => (resolve = done)));
    const second = vi.fn(async () => {});
    queue.enqueue('selected', first);
    queue.enqueue('other', second);
    queue.setPaused(false);
    await vi.advanceTimersByTimeAsync(749);
    expect(first).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(first).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10000);
    expect(second).not.toHaveBeenCalled();
    resolve();
    await vi.advanceTimersByTimeAsync(50);
    expect(second).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    queue.dispose();
  });

  it('does no work behind Welcome or while hidden and resumes pending jobs once', async () => {
    vi.useFakeTimers();
    const queue = new StartupWorkQueue();
    const task = vi.fn(async () => {});
    queue.enqueue('install', task);
    await vi.advanceTimersByTimeAsync(10000);
    expect(task).not.toHaveBeenCalled();
    queue.setPaused(false);
    queue.setPaused(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10000);
    expect(task).not.toHaveBeenCalled();
    queue.setPaused(false);
    await vi.advanceTimersByTimeAsync(750);
    expect(task).toHaveBeenCalledOnce();
    queue.dispose();
  });

  it('coalesces pending imports and continues after an unavailable installation', async () => {
    vi.useFakeTimers();
    const queue = new StartupWorkQueue();
    const stale = vi.fn(async () => {});
    const current = vi.fn(async () => {
      throw new Error('offline');
    });
    const next = vi.fn(async () => {});
    queue.enqueue('install', stale);
    queue.enqueue('install', current);
    queue.enqueue('artwork', next);
    queue.setPaused(false);
    await vi.advanceTimersByTimeAsync(800);
    expect(stale).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    queue.dispose();
  });

  it('cannot start more work after disposal while a request is pending', async () => {
    vi.useFakeTimers();
    const queue = new StartupWorkQueue();
    let resolve!: () => void;
    queue.enqueue('first', () => new Promise<void>((done) => (resolve = done)));
    const next = vi.fn(async () => {});
    queue.enqueue('next', next);
    queue.setPaused(false);
    await vi.advanceTimersByTimeAsync(750);
    queue.dispose();
    resolve();
    await vi.advanceTimersByTimeAsync(10000);
    expect(next).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
