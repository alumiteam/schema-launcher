import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HardwareBenchmark } from './auto-tune';
import type { GPUBenchmarkSample } from './gpu-benchmark';
import type { NativeApp } from './native';

const { gpuBenchmark } = vi.hoisted(() => ({ gpuBenchmark: vi.fn() }));
vi.mock('./gpu-benchmark', () => ({ runGPUBenchmark: gpuBenchmark }));

const measuredGPU: GPUBenchmarkSample = {
  gpuName: 'ANGLE (Intel UHD Graphics)',
  gpuFrameMs: 3.5,
  gpuStatus: 'measured',
};

function hardware(
  overrides: Partial<HardwareBenchmark> = {}
): HardwareBenchmark {
  return {
    id: 'benchmark-1',
    measuredAt: '2026-10-10T12:00:00Z',
    cpuName: 'Intel Core',
    cpuThreads: 8,
    totalMemoryMB: 16384,
    availableMemoryMB: 8192,
    gpuName: measuredGPU.gpuName,
    gpuMemoryMB: 2048,
    cpuScore: 2000,
    memoryBandwidthMBps: 8000,
    gpuFrameMs: measuredGPU.gpuFrameMs,
    gpuStatus: 'measured',
    warnings: [],
    ...overrides,
  };
}

function nativeBenchmark(cached = hardware()) {
  const get = vi.fn(async () => cached);
  const run = vi.fn(async (sample: GPUBenchmarkSample) => {
    cached = hardware({ ...sample, id: 'benchmark-new' });
    return cached;
  });
  const native = {
    GetHardwareBenchmark: get,
    RunHardwareBenchmark: run,
  } as unknown as NativeApp;
  return { native, get, run };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetModules();
  gpuBenchmark.mockReset();
  gpuBenchmark.mockResolvedValue(measuredGPU);
});

describe('shared hardware benchmark initialization', () => {
  it('uses a completed native cache without allocating WebGL or rerunning CPU stress', async () => {
    const { initializeHardwareBenchmark } = await import('./auto-tune');
    const { native, get, run } = nativeBenchmark();
    expect(await initializeHardwareBenchmark(native)).toEqual(hardware());
    expect(get).toHaveBeenCalledOnce();
    expect(gpuBenchmark).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    { id: '', gpuStatus: '' },
    { id: 'inspection', gpuStatus: 'inspection-only' },
    { id: 'legacy', gpuStatus: 'unsupported' },
  ])(
    'measures a cache requiring an initial GPU attempt: %j',
    async (cached) => {
      const { initializeHardwareBenchmark } = await import('./auto-tune');
      const { native, run } = nativeBenchmark(hardware(cached));
      const result = await initializeHardwareBenchmark(native);
      expect(result.id).toBe('benchmark-new');
      expect(gpuBenchmark).toHaveBeenCalledOnce();
      expect(run).toHaveBeenCalledExactlyOnceWith(measuredGPU);
    }
  );

  it.each(['unavailable', 'software'] as const)(
    'persists a %s GPU attempt so opening settings does not stress the PC again',
    async (gpuStatus) => {
      const { initializeHardwareBenchmark } = await import('./auto-tune');
      const sample: GPUBenchmarkSample = {
        gpuName: gpuStatus === 'software' ? 'SwiftShader' : '',
        gpuFrameMs: 0,
        gpuStatus,
      };
      gpuBenchmark.mockResolvedValue(sample);
      const { native, get, run } = nativeBenchmark(
        hardware({ gpuStatus: 'inspection-only' })
      );
      expect(await initializeHardwareBenchmark(native)).toMatchObject(sample);
      expect(await initializeHardwareBenchmark(native)).toMatchObject(sample);
      expect(get).toHaveBeenCalledTimes(2);
      expect(gpuBenchmark).toHaveBeenCalledOnce();
      expect(run).toHaveBeenCalledExactlyOnceWith(sample);
    }
  );

  it('shares one read and one measurement between startup and an opened settings panel', async () => {
    const { initializeHardwareBenchmark } = await import('./auto-tune');
    const read = deferred<HardwareBenchmark>();
    const { native, get, run } = nativeBenchmark();
    get.mockReturnValueOnce(read.promise);
    const startup = initializeHardwareBenchmark(native);
    const settings = initializeHardwareBenchmark(native);
    expect(settings).toBe(startup);
    expect(get).toHaveBeenCalledOnce();
    read.resolve(hardware({ gpuStatus: 'inspection-only' }));
    const [startupResult, settingsResult] = await Promise.all([
      startup,
      settings,
    ]);
    expect(settingsResult).toEqual(startupResult);
    expect(gpuBenchmark).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledOnce();
  });

  it('clears a failed cache read so the next initialization can retry', async () => {
    const { initializeHardwareBenchmark } = await import('./auto-tune');
    const { native, get, run } = nativeBenchmark(
      hardware({ gpuStatus: 'inspection-only' })
    );
    get.mockRejectedValueOnce(new Error('cache temporarily unavailable'));
    await expect(initializeHardwareBenchmark(native)).rejects.toThrow('cache');
    expect(gpuBenchmark).not.toHaveBeenCalled();
    expect((await initializeHardwareBenchmark(native)).gpuStatus).toBe(
      'measured'
    );
    expect(get).toHaveBeenCalledTimes(2);
    expect(gpuBenchmark).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledOnce();
  });

  it('clears a failed native measurement so a manual retry can produce a new cache', async () => {
    const { initializeHardwareBenchmark, rerunHardwareBenchmark } =
      await import('./auto-tune');
    const { native, run } = nativeBenchmark(
      hardware({ gpuStatus: 'inspection-only' })
    );
    run.mockRejectedValueOnce(new Error('cache write failed'));
    await expect(initializeHardwareBenchmark(native)).rejects.toThrow(
      'cache write'
    );
    expect((await rerunHardwareBenchmark(native)).id).toBe('benchmark-new');
    expect(gpuBenchmark).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('reruns a completed measurement when explicitly requested', async () => {
    const { initializeHardwareBenchmark, rerunHardwareBenchmark } =
      await import('./auto-tune');
    const { native, get, run } = nativeBenchmark();
    await initializeHardwareBenchmark(native);
    const replacement = await rerunHardwareBenchmark(native);
    expect(replacement.id).toBe('benchmark-new');
    expect(get).toHaveBeenCalledOnce();
    expect(gpuBenchmark).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledExactlyOnceWith(measuredGPU);
  });

  it('coalesces rerun requests while a first-run benchmark is already in flight', async () => {
    const { initializeHardwareBenchmark, rerunHardwareBenchmark } =
      await import('./auto-tune');
    const read = deferred<HardwareBenchmark>();
    const { native, get, run } = nativeBenchmark();
    get.mockReturnValueOnce(read.promise);
    const startup = initializeHardwareBenchmark(native);
    const rerunOne = rerunHardwareBenchmark(native);
    const rerunTwo = rerunHardwareBenchmark(native);
    read.resolve(hardware({ gpuStatus: 'inspection-only' }));
    const results = await Promise.all([startup, rerunOne, rerunTwo]);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
    expect(get).toHaveBeenCalledOnce();
    expect(gpuBenchmark).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledOnce();
  });
});
