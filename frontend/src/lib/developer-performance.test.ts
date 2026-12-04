import { describe, expect, it, vi } from 'vitest';
import {
  createDeveloperPerformanceMonitor,
  type DeveloperPerformanceEnvironment,
  type DeveloperPerformanceSnapshot,
} from './developer-performance';

function fakeEnvironment() {
  let hidden = false;
  let visibilityChanged = () => {};
  let recordTask = (_durationMS: number) => {};
  let tick = () => {};
  const disconnect = vi.fn();
  const removeListener = vi.fn();
  const environment: DeveloperPerformanceEnvironment = {
    observeLongTasks: vi.fn((record) => {
      recordTask = record;
      return { disconnect };
    }),
    readHeap: vi.fn(() => ({ used: 1024, limit: 4096 })),
    isHidden: () => hidden,
    onVisibilityChange: vi.fn((listener) => {
      visibilityChanged = listener;
      return removeListener;
    }),
    setInterval: vi.fn((listener) => {
      tick = listener;
      return 1;
    }),
    clearInterval: vi.fn(),
  };
  const snapshots: DeveloperPerformanceSnapshot[] = [];
  const monitor = createDeveloperPerformanceMonitor(
    (snapshot) => snapshots.push(snapshot),
    environment
  );
  return {
    monitor,
    environment,
    snapshots,
    disconnect,
    removeListener,
    recordTask: (durationMS: number) => recordTask(durationMS),
    captureTaskRecorder: () => recordTask,
    tick: () => tick(),
    hide(value: boolean) {
      hidden = value;
      visibilityChanged();
    },
  };
}

describe('opt-in developer performance monitor', () => {
  it('retains only finite counters and publishes at the sampling interval', () => {
    const fake = fakeEnvironment();
    expect(fake.environment.setInterval).not.toHaveBeenCalled();
    fake.monitor.configure(1000);
    expect(fake.environment.setInterval).toHaveBeenCalledWith(
      expect.any(Function),
      1000
    );
    for (const duration of [51, 90, NaN, Infinity, -10, 20]) {
      fake.recordTask(duration);
    }
    expect(fake.snapshots).toHaveLength(1);
    fake.tick();
    expect(fake.snapshots[fake.snapshots.length - 1]).toEqual({
      longTasksSupported: true,
      longTaskCount: 2,
      maxLongTaskMS: 90,
      heapUsedBytes: 1024,
      heapLimitBytes: 4096,
      paused: false,
    });
    fake.recordTask(Number.MAX_VALUE);
    fake.tick();
    expect(fake.snapshots[fake.snapshots.length - 1]?.maxLongTaskMS).toBe(
      Number.MAX_SAFE_INTEGER
    );
    fake.monitor.destroy();
  });

  it('disconnects in hidden windows and while paused, then resumes without stale entries', () => {
    const fake = fakeEnvironment();
    fake.monitor.configure(2000);
    fake.recordTask(80);
    const oldRecorder = fake.captureTaskRecorder();
    fake.hide(true);
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.environment.clearInterval).toHaveBeenCalledTimes(1);
    expect(fake.snapshots[fake.snapshots.length - 1]?.paused).toBe(true);
    expect(fake.snapshots[fake.snapshots.length - 1]?.heapUsedBytes).toBeNull();
    fake.hide(false);
    oldRecorder(500);
    fake.recordTask(60);
    fake.tick();
    expect(fake.snapshots[fake.snapshots.length - 1]?.longTaskCount).toBe(2);
    expect(fake.snapshots[fake.snapshots.length - 1]?.maxLongTaskMS).toBe(80);
    fake.monitor.configure(2000, true);
    fake.hide(true);
    fake.hide(false);
    expect(fake.snapshots[fake.snapshots.length - 1]?.paused).toBe(true);
    expect(fake.environment.observeLongTasks).toHaveBeenCalledTimes(2);
    fake.monitor.destroy();
  });

  it('replaces one timer when the interval changes and removes everything on destruction', () => {
    const fake = fakeEnvironment();
    fake.monitor.configure(1);
    expect(fake.environment.setInterval).toHaveBeenLastCalledWith(
      expect.any(Function),
      2000
    );
    fake.monitor.configure(2000);
    expect(fake.environment.setInterval).toHaveBeenCalledTimes(1);
    fake.monitor.configure(5000);
    expect(fake.environment.clearInterval).toHaveBeenCalledTimes(1);
    expect(fake.environment.setInterval).toHaveBeenLastCalledWith(
      expect.any(Function),
      5000
    );
    fake.monitor.destroy();
    fake.monitor.destroy();
    const published = fake.snapshots.length;
    fake.tick();
    fake.hide(true);
    fake.monitor.configure(1000);
    expect(fake.snapshots).toHaveLength(published);
    expect(fake.removeListener).toHaveBeenCalledTimes(1);
    expect(fake.disconnect).toHaveBeenCalledTimes(2);
    expect(fake.environment.clearInterval).toHaveBeenCalledTimes(2);
  });

  it('does not schedule work when neither browser metric is supported', () => {
    const fake = fakeEnvironment();
    delete fake.environment.observeLongTasks;
    delete fake.environment.readHeap;
    // Build again because feature support is captured at creation.
    fake.monitor.destroy();
    const publish = vi.fn();
    const monitor = createDeveloperPerformanceMonitor(
      publish,
      fake.environment
    );
    monitor.configure(2000);
    expect(fake.environment.setInterval).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith({
      longTasksSupported: false,
      longTaskCount: 0,
      maxLongTaskMS: 0,
      heapUsedBytes: null,
      heapLimitBytes: null,
      paused: false,
    });
    monitor.destroy();
  });

  it('tolerates rejected observer and heap APIs without recurring useless work', () => {
    const fake = fakeEnvironment();
    fake.monitor.destroy();
    fake.environment.observeLongTasks = () => {
      throw new Error('unsupported entry type');
    };
    delete fake.environment.readHeap;
    const publish = vi.fn();
    const monitor = createDeveloperPerformanceMonitor(
      publish,
      fake.environment
    );
    expect(() => monitor.configure(2000)).not.toThrow();
    expect(fake.environment.setInterval).not.toHaveBeenCalled();
    expect(publish.mock.lastCall?.[0].longTasksSupported).toBe(false);
    monitor.destroy();
  });

  it('handles missing or invalid memory samples without breaking counters', () => {
    const fake = fakeEnvironment();
    fake.environment.readHeap = () => {
      throw new Error('memory metrics unavailable');
    };
    expect(() => fake.monitor.configure(2000)).not.toThrow();
    fake.recordTask(65);
    fake.environment.readHeap = () => ({ used: NaN, limit: -1 });
    fake.tick();
    const snapshot = fake.snapshots[fake.snapshots.length - 1];
    expect(snapshot.heapUsedBytes).toBeNull();
    expect(snapshot.heapLimitBytes).toBeNull();
    expect(snapshot.longTaskCount).toBe(1);
    fake.monitor.destroy();
  });

  it('requests only new browser long-task entries with no buffered replay', () => {
    vi.useFakeTimers();
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeObserver {
      static supportedEntryTypes = ['longtask'];
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal('PerformanceObserver', FakeObserver);
    const monitor = createDeveloperPerformanceMonitor(() => {});
    try {
      monitor.configure(2000);
      expect(observe).toHaveBeenCalledWith({
        type: 'longtask',
        buffered: false,
      });
    } finally {
      monitor.destroy();
      expect(disconnect).toHaveBeenCalledTimes(1);
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
