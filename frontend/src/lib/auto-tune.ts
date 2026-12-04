import type { NativeApp } from './native';
import { runGPUBenchmark } from './gpu-benchmark';

export interface HardwareGPUAdapter {
  id: string;
  name: string;
  kind: 'discrete' | 'integrated' | 'unknown';
  dedicatedMemoryMB: number;
  sharedMemoryMB: number;
  source: 'dxgi' | 'cim';
}

export interface HardwareBenchmark {
  id: string;
  measuredAt: string;
  cpuName: string;
  cpuThreads: number;
  totalMemoryMB: number;
  availableMemoryMB: number;
  gpuName: string;
  gpuMemoryMB: number;
  gpuAdapters?: HardwareGPUAdapter[];
  gpuRendererName?: string;
  cpuScore: number;
  memoryBandwidthMBps: number;
  gpuFrameMs: number;
  gpuStatus: string;
  warnings: string[];
}
export interface HardwareBenchmarkRequest {
  gpuName: string;
  gpuFrameMs: number;
  gpuStatus: string;
}
export interface AutoTuneRequest {
  instanceId: string;
  gameDirectory: string;
  javaPath: string;
  preferredGC: 'auto' | 'g1' | 'zgc' | 'shenandoah';
}
export interface AutoTuneMod {
  projectId: string;
  name: string;
  status: string;
  reason: string;
}
export interface AutoTuneProfile {
  benchmark: HardwareBenchmark;
  javaPath: string;
  javaMajor: number;
  requiredJavaMajor: number;
  memoryMB: number;
  javaArgs: string[];
  collector: string;
  tier: string;
  mods: AutoTuneMod[];
  warnings: string[];
}
export interface AutoTuneInstallResult {
  installed: string[];
  skipped: string[];
  warnings: string[];
}

let pendingBenchmark: Promise<HardwareBenchmark> | undefined;
// Settings share one job. Unsupported GPUs are recorded as attempted.
export function initializeHardwareBenchmark(
  native: NativeApp
): Promise<HardwareBenchmark> {
  if (pendingBenchmark) return pendingBenchmark;
  pendingBenchmark = native
    .GetHardwareBenchmark()
    .then(async (cached) => {
      if (
        !cached.id ||
        cached.gpuStatus === 'inspection-only' ||
        cached.gpuStatus === 'unsupported'
      ) {
        return native.RunHardwareBenchmark(await runGPUBenchmark());
      }
      return cached;
    })
    .finally(() => {
      pendingBenchmark = undefined;
    });
  return pendingBenchmark;
}

export async function rerunHardwareBenchmark(
  native: NativeApp
): Promise<HardwareBenchmark> {
  if (pendingBenchmark) return pendingBenchmark;
  pendingBenchmark = runGPUBenchmark()
    .then((sample) => native.RunHardwareBenchmark(sample))
    .finally(() => {
      pendingBenchmark = undefined;
    });
  return pendingBenchmark;
}
