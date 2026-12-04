import { describe, expect, it, vi } from 'vitest';
import {
  checkInstanceReadiness,
  compareMods,
  portalCoordinates,
  resourceStacks,
  chunkCoordinates,
} from './minecraft-tools';
import { createDefaultState } from './model';
import type { InstanceContentItem, InstalledInstance } from './native';
import type { ModConflictReport } from './mod-conflicts';
import { minecraftToolsText } from './minecraft-tools.i18n';
import { locales } from './i18n';
import { render } from 'svelte/server';
import MinecraftTools from './MinecraftTools.svelte';

describe('portal coordinates', () => {
  it('scales both directions and floors negative block coordinates', () => {
    expect(portalCoordinates('81', '-81', true)).toEqual({ x: 10, z: -11 });
    expect(portalCoordinates('10', '-11', false)).toEqual({ x: 80, z: -88 });
    expect(portalCoordinates('-1', '-7', true)).toEqual({ x: -1, z: -1 });
  });
  it.each(['', ' ', 'NaN', 'Infinity', '1.5', '30000001'])(
    'rejects invalid coordinate %s',
    (x) => {
      expect(portalCoordinates(x, '0', true)).toBeNull();
      expect(portalCoordinates('0', x, true)).toBeNull();
    }
  );
  it('rejects a destination outside the world border', () => {
    expect(portalCoordinates('4000000', '0', false)).toBeNull();
    expect(portalCoordinates('30000000', '0', true)).toEqual({
      x: 3750000,
      z: 0,
    });
  });
});

describe('resource calculator', () => {
  it('converts building materials into full stacks, remaining items and required containers', () => {
    expect(resourceStacks('4096', 64)).toEqual({
      fullStacks: 64,
      loose: 0,
      slots: 64,
      shulkers: 3,
    });
    expect(resourceStacks('1729', 64)).toEqual({
      fullStacks: 27,
      loose: 1,
      slots: 28,
      shulkers: 2,
    });
    expect(resourceStacks('1728', 64)?.shulkers).toBe(1);
  });
  it('supports stack sizes of 16 and 1, zero items and the last partly filled slot', () => {
    expect(resourceStacks('17', 16)).toEqual({
      fullStacks: 1,
      loose: 1,
      slots: 2,
      shulkers: 1,
    });
    expect(resourceStacks('28', 1)).toEqual({
      fullStacks: 28,
      loose: 0,
      slots: 28,
      shulkers: 2,
    });
    expect(resourceStacks('0', 64)).toEqual({
      fullStacks: 0,
      loose: 0,
      slots: 0,
      shulkers: 0,
    });
  });
  it.each(['', ' ', '-1', '2.5', 'Infinity', '9007199254740992'])(
    'rejects invalid item counts: %s',
    (amount) => {
      expect(resourceStacks(amount, 64)).toBeNull();
    }
  );
  it('rejects unsupported stack sizes without silently changing the calculation', () => {
    expect(resourceStacks('64', 0)).toBeNull();
    expect(resourceStacks('64', 32)).toBeNull();
    expect(resourceStacks('64', NaN)).toBeNull();
    expect(resourceStacks(String(Number.MAX_SAFE_INTEGER), 1)?.slots).toBe(
      Number.MAX_SAFE_INTEGER
    );
  });
});

describe('chunk calculator', () => {
  it('locates blocks at positive and negative chunk boundaries', () => {
    expect(chunkCoordinates('31', '32')).toEqual({
      x: 1,
      z: 2,
      localX: 15,
      localZ: 0,
      minX: 16,
      maxX: 31,
      minZ: 32,
      maxZ: 47,
    });
    expect(chunkCoordinates('-1', '-17')).toEqual({
      x: -1,
      z: -2,
      localX: 15,
      localZ: 15,
      minX: -16,
      maxX: -1,
      minZ: -32,
      maxZ: -17,
    });
    expect(chunkCoordinates('-16', '0')).toMatchObject({
      x: -1,
      z: 0,
      localX: 0,
      localZ: 0,
    });
  });
  it('keeps local coordinates in 0–15 and reconstructs the original block', () => {
    for (let x = -40; x <= 40; x++)
      for (const z of [-33, -16, 0, 15, 16]) {
        const result = chunkCoordinates(String(x), String(z))!;
        expect(result.localX).toBeGreaterThanOrEqual(0);
        expect(result.localX).toBeLessThan(16);
        expect(result.localZ).toBeGreaterThanOrEqual(0);
        expect(result.localZ).toBeLessThan(16);
        expect(result.minX + result.localX).toBe(x);
        expect(result.minZ + result.localZ).toBe(z);
        expect(result.maxX - result.minX).toBe(15);
        expect(result.maxZ - result.minZ).toBe(15);
      }
  });
  it.each(['', ' ', 'NaN', 'Infinity', '-2.5', '30000001', '-30000001'])(
    'rejects invalid block coordinates: %s',
    (coordinate) => {
      expect(chunkCoordinates(coordinate, '0')).toBeNull();
      expect(chunkCoordinates('0', coordinate)).toBeNull();
    }
  );
});

const mod = (
  overrides: Partial<InstanceContentItem> = {}
): InstanceContentItem => ({
  fileName: 'a.jar',
  displayName: 'A',
  modId: 'a',
  enabled: true,
  version: '1.0',
  size: 10,
  modifiedAt: '',
  directory: false,
  iconDataURL: '',
  description: '',
  ...overrides,
});
describe('mod comparison', () => {
  it('matches IDs, preserves duplicates and detects version, enabled and size changes', () => {
    const result = compareMods(
      [
        mod(),
        mod({ modId: 'b' }),
        mod({ modId: 'c' }),
        mod({ modId: 'd' }),
        mod({ modId: 'duplicate' }),
        mod({ modId: 'duplicate', fileName: 'extra.jar' }),
      ],
      [
        mod({ modId: 'A' }),
        mod({ modId: 'b', enabled: false }),
        mod({ modId: 'c', version: '2' }),
        mod({ modId: 'd', size: 11 }),
        mod({ modId: 'duplicate' }),
        mod({ modId: 'new' }),
      ]
    );
    expect(result.same).toBe(1);
    expect(
      result.differences.filter((item) => item.kind === 'changed')
    ).toHaveLength(4);
    expect(
      result.differences.find((item) => item.key === 'id:duplicate')?.left
    ).toHaveLength(2);
    expect(result.differences.find((item) => item.key === 'id:new')?.kind).toBe(
      'rightOnly'
    );
  });
  it('handles empty lists and matches disabled filename fallback without guessing IDs', () => {
    expect(compareMods([], []).differences).toEqual([]);
    const result = compareMods(
      [mod({ modId: '' })],
      [mod({ modId: '', fileName: 'a.jar.disabled', enabled: false })]
    );
    expect(result.differences[0].kind).toBe('changed');
    expect(compareMods([mod()], []).differences[0].kind).toBe('leftOnly');
  });
});

function fixture() {
  const state = createDefaultState();
  const instance = {
    ...state.instances[0],
    id: 'test',
    loader: 'Fabric' as const,
    version: '1.20.1',
    loaderVersion: '0.16',
    rootDirectory: 'D:\\games',
  };
  const installation: InstalledInstance = {
    instanceId: 'test',
    version: '1.20.1',
    loader: 'Fabric',
    loaderVersion: '0.16',
    directory: 'D:\\games\\instances\\test',
    rootDirectory: 'D:\\games',
    javaMajor: 21,
    installedAt: '',
    versionId: 'fabric',
  };
  const report: ModConflictReport = {
    instanceId: 'test',
    checkedAt: new Date().toISOString(),
    scannedFiles: 2,
    complete: true,
    blocking: false,
    issues: [],
    nodes: [],
    edges: [],
  };
  const native = {
    GetInstalledInstance: vi.fn().mockResolvedValue(installation),
    GetJavaStatus: vi.fn().mockResolvedValue({
      available: true,
      major: 21,
      requiredMajor: 21,
      path: 'java',
    }),
    AnalyzeModConflicts: vi.fn().mockResolvedValue(report),
  };
  return { state, instance, installation, report, native };
}
describe('readiness check', () => {
  it('reuses disk metadata for Java requirements and performs only three read-only operations', async () => {
    const { native, instance, state } = fixture();
    const result = await checkInstanceReadiness(
      native,
      instance,
      state.settings
    );
    expect(result.ready).toBe(true);
    expect(native.GetInstalledInstance).toHaveBeenCalledWith(
      'test',
      'D:\\games'
    );
    expect(native.GetJavaStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        instanceId: 'test',
        gameDirectory: 'D:\\games',
        requiredMajor: 21,
      })
    );
    expect(native.AnalyzeModConflicts).toHaveBeenCalledOnce();
  });
  it('does not report success for missing files, mismatched versions or an unavailable Java runtime', async () => {
    for (const installation of [
      null,
      { ...fixture().installation, version: '1.21' },
    ]) {
      const { native, instance, state } = fixture();
      native.GetInstalledInstance.mockResolvedValue(installation);
      native.GetJavaStatus.mockResolvedValue({
        available: false,
        major: 8,
        requiredMajor: 17,
      });
      const result = await checkInstanceReadiness(
        native,
        instance,
        state.settings
      );
      expect(result.ready).toBe(false);
      expect(result.checks.map((check) => check.status)).toEqual([
        'fail',
        'fail',
        'warning',
      ]);
      expect(native.AnalyzeModConflicts).not.toHaveBeenCalled();
    }
  });
  it('keeps incomplete, malformed and failed mod inspections advisory, never green', async () => {
    for (const value of [
      { ...fixture().report, complete: false },
      { bogus: true },
    ]) {
      const { native, instance, state } = fixture();
      native.AnalyzeModConflicts.mockResolvedValue(value);
      const result = await checkInstanceReadiness(
        native,
        instance,
        state.settings
      );
      expect(result.ready).toBe(false);
      expect(result.checks[2].status).toBe('warning');
    }
  });
  it('reports real dependency errors and catches disk/Java failures without launching anything', async () => {
    const { native, instance, state, report } = fixture();
    native.AnalyzeModConflicts.mockResolvedValue({
      ...report,
      issues: [
        {
          severity: 'error',
          code: 'missingDependency',
          message: 'Missing Fabric API',
          mods: [],
          files: [],
        },
      ],
    });
    expect(
      (await checkInstanceReadiness(native, instance, state.settings)).checks[2]
        .status
    ).toBe('fail');
    native.GetInstalledInstance.mockRejectedValue(
      new Error('disk unavailable')
    );
    native.GetJavaStatus.mockRejectedValue(new Error('java unavailable'));
    const result = await checkInstanceReadiness(
      native,
      instance,
      state.settings
    );
    expect(result.ready).toBe(false);
    expect(result.checks[0].detail).toContain('disk unavailable');
  });
  it('skips mod dependency scans for vanilla', async () => {
    const { native, instance, state, installation } = fixture();
    native.GetInstalledInstance.mockResolvedValue({
      ...installation,
      loader: 'Vanilla',
      loaderVersion: '',
    });
    expect(
      (
        await checkInstanceReadiness(
          native,
          { ...instance, loader: 'Vanilla', loaderVersion: '' },
          state.settings
        )
      ).ready
    ).toBe(true);
    expect(native.AnalyzeModConflicts).not.toHaveBeenCalled();
  });
});

it('provides tool labels in every launcher language', () => {
  for (const locale of locales)
    for (const key of [
      'title',
      'portals',
      'compare',
      'preflight',
      'resources',
      'chunks',
      'chunkBounds',
      'amount',
      'shulkers',
    ] as const)
      expect(minecraftToolsText(locale)(key)).toBeTruthy();
});

it('renders the styled portal calculator and five accessible tool buttons without a native API', () => {
  const state = createDefaultState();
  const html = render(MinecraftTools, {
    props: {
      instances: state.instances,
      settings: state.settings,
      locale: 'ru',
    },
  }).body;
  expect(html).toContain('Координаты портала');
  expect(html).toContain('Сравнение модов');
  expect(html).toContain('Проверка сборки');
  expect(html).toContain('Калькулятор ресурсов');
  expect(html).toContain('Калькулятор чанков');
  expect(html.match(/aria-pressed=/g)).toHaveLength(5);
  expect(html).toContain('Второй портал — здесь');
  expect(html).toMatch(/class="field tools-number-field/);
  expect(html).toContain('aria-pressed="true"');
});
