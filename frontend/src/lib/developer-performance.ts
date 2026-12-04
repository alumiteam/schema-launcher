import { normalizeDeveloperSamplingInterval } from './developer-settings';

export interface DeveloperPerformanceSnapshot {
  longTasksSupported: boolean;
  longTaskCount: number;
  maxLongTaskMS: number;
  heapUsedBytes: number | null;
  heapLimitBytes: number | null;
  paused: boolean;
}

export interface DeveloperPerformanceEnvironment {
  observeLongTasks?: (record: (durationMS: number) => void) => {
    disconnect(): void;
  };
  readHeap?: () => { used: number; limit: number } | undefined;
  isHidden(): boolean;
  onVisibilityChange(listener: () => void): () => void;
  setInterval(listener: () => void, intervalMS: number): unknown;
  clearInterval(handle: unknown): void;
}

function browserEnvironment(): DeveloperPerformanceEnvironment {
  const performanceAPI = globalThis.performance as
    | (Performance & {
        memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
      })
    | undefined;
  const observerAPI = globalThis.PerformanceObserver;
  const supportsLongTasks =
    typeof observerAPI === 'function' &&
    (!observerAPI.supportedEntryTypes ||
      observerAPI.supportedEntryTypes.includes('longtask'));
  return {
    ...(supportsLongTasks
      ? {
          observeLongTasks(record: (durationMS: number) => void) {
            const observer = new observerAPI((list) => {
              for (const entry of list.getEntries()) record(entry.duration);
            });
            try {
              // Do not replay entries produced before this opt-in monitor.
              observer.observe({ type: 'longtask', buffered: false });
            } catch (error) {
              observer.disconnect();
              throw error;
            }
            return observer;
          },
        }
      : {}),
    ...(performanceAPI?.memory
      ? {
          readHeap() {
            const memory = performanceAPI.memory;
            return memory
              ? { used: memory.usedJSHeapSize, limit: memory.jsHeapSizeLimit }
              : undefined;
          },
        }
      : {}),
    isHidden: () => typeof document !== 'undefined' && document.hidden,
    onVisibilityChange(listener) {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    setInterval: (listener, intervalMS) => setInterval(listener, intervalMS),
    clearInterval: (handle) =>
      clearInterval(handle as ReturnType<typeof setInterval>),
  };
}

/** Stores counters only, with no retained performance entries or DOM inspection. */
export function createDeveloperPerformanceMonitor(
  publish: (snapshot: DeveloperPerformanceSnapshot) => void,
  environment: DeveloperPerformanceEnvironment = browserEnvironment()
) {
  let intervalMS = 2000;
  let requestedPause = true;
  let destroyed = false;
  let timer: unknown;
  let observer: { disconnect(): void } | undefined;
  let longTasksSupported = !!environment.observeLongTasks;
  let count = 0;
  let maximumMS = 0;
  let active = false;
  let generation = 0;

  function sample() {
    let heapUsedBytes: number | null = null;
    let heapLimitBytes: number | null = null;
    if (active && environment.readHeap) {
      try {
        const heap = environment.readHeap();
        if (heap && Number.isFinite(heap.used) && heap.used >= 0) {
          heapUsedBytes = Math.min(heap.used, Number.MAX_SAFE_INTEGER);
        }
        if (heap && Number.isFinite(heap.limit) && heap.limit > 0) {
          heapLimitBytes = Math.min(heap.limit, Number.MAX_SAFE_INTEGER);
        }
      } catch {
        // Memory metrics are optional and may be blocked by the host.
      }
    }
    publish({
      longTasksSupported,
      longTaskCount: count,
      maxLongTaskMS: maximumMS,
      heapUsedBytes,
      heapLimitBytes,
      paused: !active,
    });
  }

  function stop() {
    active = false;
    generation++;
    if (timer !== undefined) environment.clearInterval(timer);
    timer = undefined;
    observer?.disconnect();
    observer = undefined;
  }

  function synchronize() {
    if (destroyed) return;
    const shouldRun = !requestedPause && !environment.isHidden();
    if (shouldRun === active) return;
    stop();
    active = shouldRun;
    if (active) {
      if (longTasksSupported && environment.observeLongTasks) {
        try {
          const currentGeneration = generation;
          observer = environment.observeLongTasks((durationMS) => {
            if (
              !active ||
              currentGeneration !== generation ||
              !Number.isFinite(durationMS) ||
              durationMS < 50
            )
              return;
            count = Math.min(count + 1, Number.MAX_SAFE_INTEGER);
            maximumMS = Math.min(
              Math.max(maximumMS, durationMS),
              Number.MAX_SAFE_INTEGER
            );
          });
        } catch {
          longTasksSupported = false;
        }
      }
      if (longTasksSupported || environment.readHeap) {
        timer = environment.setInterval(() => {
          if (active && !destroyed) sample();
        }, intervalMS);
      }
    }
    sample();
  }

  const removeVisibilityListener = environment.onVisibilityChange(synchronize);
  return {
    configure(nextIntervalMS: number, paused = false) {
      if (destroyed) return;
      const normalized = normalizeDeveloperSamplingInterval(nextIntervalMS);
      if (intervalMS !== normalized && active) stop();
      intervalMS = normalized;
      requestedPause = paused;
      synchronize();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      removeVisibilityListener();
    },
  };
}
