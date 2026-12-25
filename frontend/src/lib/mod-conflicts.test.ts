import { describe, expect, it } from 'vitest';
import { createTranslator } from './i18n';
import {
  blockingConflictLines,
  checkModsBeforeLaunch,
  cacheModConflictReport,
  modDependencyStatus,
  parseModConflictReport,
  type ModConflictReport,
  type ModDependencyEdge,
} from './mod-conflicts';

const instanceId = 'fabric-survival';

function scan(): ModConflictReport {
  return {
    instanceId,
    checkedAt: '2026-10-10T10:30:00Z',
    scannedFiles: 1,
    complete: true,
    blocking: false,
    issues: [],
    nodes: [
      {
        id: 'example',
        name: 'Example mod',
        version: '1.2.0',
        file: 'example.jar',
        loader: 'fabric',
        embedded: false,
        builtin: false,
      },
      {
        id: 'example-library',
        name: 'Embedded library',
        version: '2.0.0',
        file: 'example.jar!/META-INF/jars/library.jar',
        loader: 'fabric',
        embedded: true,
        builtin: false,
      },
      {
        id: 'minecraft',
        name: 'Minecraft',
        version: '1.21.1',
        file: '',
        loader: 'fabric',
        embedded: false,
        builtin: true,
      },
    ],
    edges: [
      {
        from: 'example',
        to: 'example-library',
        kind: 'depends',
        constraint: '>=2.0.0',
        satisfied: true,
        unknown: false,
      },
      {
        from: 'example',
        to: 'minecraft',
        kind: 'depends',
        constraint: '~1.21.1',
        satisfied: true,
        unknown: false,
      },
    ],
  };
}

function warning(): ModConflictReport['issues'][number] {
  return {
    severity: 'warning',
    code: 'overlappingFeatures',
    message: 'These renderer mods overlap in functionality',
    mods: ['sodium', 'nvidium'],
    files: ['sodium.jar', 'nvidium.jar'],
  };
}

describe('native mod conflict report validation', () => {
  it('bounds retained graphs to two recent builds, refreshes recency, and releases removed builds', () => {
    const reports = Array.from({ length: 4 }, (_, index) => ({
      ...scan(),
      instanceId: `build-${index}`,
    }));
    let cache: Record<string, ModConflictReport> = {};
    for (const report of reports)
      cache = cacheModConflictReport(cache, report.instanceId, report);
    expect(Object.keys(cache)).toEqual(['build-2', 'build-3']);
    expect(cache['build-3']).toBe(reports[3]);
    expect(cache['build-3'].nodes).toBe(reports[3].nodes);
    const earlier = cache;
    cache = cacheModConflictReport(cache, 'build-2', reports[2]);
    cache = cacheModConflictReport(cache, 'build-0', reports[0]);
    expect(Object.keys(cache)).toEqual(['build-2', 'build-0']);
    expect(Object.keys(earlier)).toEqual(['build-2', 'build-3']);
    cache = cacheModConflictReport(cache, 'build-2', null);
    expect(Object.keys(cache)).toEqual(['build-0']);
    expect(cache['build-0']).toBe(reports[0]);
  });
  it('retains the full virtual graph including embedded and runtime providers', () => {
    const report = scan();
    report.edges.push({
      from: 'example-library',
      to: 'unknown-api',
      kind: 'recommends',
      constraint: 'custom:latest',
      satisfied: false,
      unknown: true,
    });
    expect(parseModConflictReport(report, instanceId)).toEqual(report);
    expect(report.nodes.map((node) => node.id)).toEqual([
      'example',
      'example-library',
      'minecraft',
    ]);
    expect(report.edges[2]).toMatchObject({
      unknown: true,
      constraint: 'custom:latest',
    });
  });

  it('rejects a stale result for a previously selected instance', () => {
    expect(() => parseModConflictReport(scan(), 'other-instance')).toThrow(
      'modConflicts.invalidReport'
    );
  });

  it('rejects missing native results rather than treating them as a clean scan', () => {
    for (const value of [undefined, null, [], {}, 'clean']) {
      expect(() => parseModConflictReport(value, instanceId)).toThrow(
        'modConflicts.invalidReport'
      );
    }
  });

  it.each([
    { checkedAt: null },
    { checkedAt: '' },
    { checkedAt: 'not-a-date' },
    { scannedFiles: -1 },
    { scannedFiles: 0.5 },
    { scannedFiles: '1' },
    { scannedFiles: Number.NaN },
    { scannedFiles: Number.POSITIVE_INFINITY },
    { complete: 'true' },
    { blocking: undefined },
    { issues: null },
    { nodes: {} },
    { edges: undefined },
  ])('rejects malformed scan data %j', (patch) => {
    expect(() =>
      parseModConflictReport({ ...scan(), ...patch }, instanceId)
    ).toThrow('modConflicts.invalidReport');
  });

  it.each([
    null,
    { ...warning(), severity: 'info' },
    { ...warning(), severity: null },
    { ...warning(), code: 17 },
    { ...warning(), message: null },
    { ...warning(), mods: ['sodium', 42] },
    { ...warning(), files: 'sodium.jar' },
    { ...warning(), dependency: 42 },
    { ...warning(), constraint: [] },
  ])('rejects malformed issue data %j', (issue) => {
    expect(() =>
      parseModConflictReport({ ...scan(), issues: [issue] }, instanceId)
    ).toThrow('modConflicts.invalidReport');
  });

  it('rejects malformed embedded nodes and edges rather than hiding them', () => {
    const report = scan();
    expect(() =>
      parseModConflictReport(
        {
          ...report,
          nodes: [report.nodes[0], { ...report.nodes[1], embedded: 'true' }],
        },
        instanceId
      )
    ).toThrow('modConflicts.invalidReport');
    expect(() =>
      parseModConflictReport(
        { ...report, nodes: [{ ...report.nodes[0], version: 12 }] },
        instanceId
      )
    ).toThrow('modConflicts.invalidReport');
    expect(() =>
      parseModConflictReport({ ...report, nodes: [null] }, instanceId)
    ).toThrow('modConflicts.invalidReport');
    expect(() =>
      parseModConflictReport(
        { ...report, edges: [{ ...report.edges[0], unknown: 0 }] },
        instanceId
      )
    ).toThrow('modConflicts.invalidReport');
    expect(() =>
      parseModConflictReport(
        { ...report, edges: [{ ...report.edges[0], to: ['minecraft'] }] },
        instanceId
      )
    ).toThrow('modConflicts.invalidReport');
    expect(() =>
      parseModConflictReport({ ...report, edges: [null] }, instanceId)
    ).toThrow('modConflicts.invalidReport');
  });
});

describe('mod launch blocking and incomplete scans', () => {
  it('continues launch with an incomplete warning when the native detector fails', async () => {
    const report = await checkModsBeforeLaunch(
      () => Promise.reject(new Error('configuration unreadable')),
      instanceId
    );
    expect(report.blocking).toBe(false);
    expect(report.complete).toBe(false);
    expect(report.issues).toMatchObject([
      { severity: 'warning', code: 'inspectionUnavailable' },
    ]);
    expect(parseModConflictReport(report, instanceId)).toEqual(report);
  });

  it('warns instead of forbidding launch for malformed or stale inspection results', async () => {
    for (const result of [
      null,
      { ...scan(), instanceId: 'other-instance' },
      { ...scan(), issues: null },
    ]) {
      const report = await checkModsBeforeLaunch(
        () => Promise.resolve(result),
        instanceId
      );
      expect(report.blocking).toBe(false);
      expect(report.complete).toBe(false);
      expect(report.issues[0].severity).toBe('warning');
    }
  });

  it('still stops launch for a verified mandatory missing dependency', async () => {
    const nativeReport = scan();
    nativeReport.issues = [
      {
        ...warning(),
        severity: 'error',
        code: 'missingDependency',
        mods: ['example'],
        dependency: 'required-library',
      },
    ];
    const report = await checkModsBeforeLaunch(
      () => Promise.resolve(nativeReport),
      instanceId
    );
    expect(report.blocking).toBe(true);
    expect(report.issues[0].dependency).toBe('required-library');
  });

  it('preserves nonblocking configuration warnings from the native detector', async () => {
    const nativeReport = scan();
    nativeReport.complete = false;
    nativeReport.issues = [
      {
        ...warning(),
        code: 'loaderConfiguration',
        mods: [],
        files: ['config/fabric_loader_dependencies.json'],
      },
    ];
    const report = await checkModsBeforeLaunch(
      () => Promise.resolve(nativeReport),
      instanceId
    );
    expect(report.blocking).toBe(false);
    expect(report).toEqual(nativeReport);
  });
  it('infers a launch blocker from a confirmed error even if native blocking is false', () => {
    const report = scan();
    report.issues = [
      {
        ...warning(),
        severity: 'error',
        code: 'missingDependency',
        mods: ['example'],
        dependency: 'fabric-api',
        constraint: '>=0.100.0',
      },
    ];
    expect(parseModConflictReport(report, instanceId).blocking).toBe(true);
    expect(report.blocking).toBe(false);
    report.complete = false;
    expect(parseModConflictReport(report, instanceId).blocking).toBe(true);
  });

  it('keeps functional overlap warnings nonblocking', () => {
    const report = scan();
    report.issues = [warning()];
    const parsed = parseModConflictReport(report, instanceId);
    expect(parsed.blocking).toBe(false);
    expect(parsed.issues).toEqual([warning()]);
  });

  it('requires a verified fatal issue instead of trusting a bare native blocker flag', () => {
    const report = scan();
    report.blocking = true;
    expect(parseModConflictReport(report, instanceId).blocking).toBe(false);
  });

  it.each([
    'loaderConfiguration',
    'inspectionUnavailable',
    'catalogConflict',
    'loaderMismatch',
    'gameVersionMismatch',
    'unreadableMetadata',
  ])(
    'keeps %s advisory even if an older detector marks it as an error',
    (code) => {
      const report = {
        ...scan(),
        blocking: true,
        issues: [{ ...warning(), severity: 'error' as const, code }],
      };
      const parsed = parseModConflictReport(report, instanceId);
      expect(parsed.blocking).toBe(false);
      expect(parsed.issues[0].severity).toBe('warning');
    }
  );

  it('retains an incomplete scan without upgrading it to a clean guarantee', () => {
    const report = scan();
    report.complete = false;
    report.scannedFiles = 0;
    report.nodes = [];
    report.edges = [];
    const parsed = parseModConflictReport(report, instanceId);
    expect(parsed.complete).toBe(false);
    expect(parsed.blocking).toBe(false);
    expect(parsed.issues).toEqual([]);
    expect(parsed).toEqual(report);
  });
});

describe('dependency graph status shown to the player', () => {
  const required: ModDependencyEdge = {
    from: 'sodium',
    to: 'fabric-api',
    kind: 'depends',
    constraint: '>=0.100.0',
    satisfied: true,
    unknown: false,
  };

  it('distinguishes an installed required dependency from a missing one', () => {
    expect(modDependencyStatus(required)).toBe('satisfied');
    expect(modDependencyStatus({ ...required, satisfied: false })).toBe(
      'missing'
    );
    expect(
      modDependencyStatus({ ...required, kind: 'recommends', satisfied: false })
    ).toBe('missing');
  });

  it.each(['breaks', 'conflicts'])(
    'shows a matched %s provider as incompatible instead of a satisfied dependency',
    (kind) => {
      const edge = { ...required, to: 'optifine', kind };
      expect(modDependencyStatus(edge)).toBe('incompatible');
      expect(modDependencyStatus({ ...edge, satisfied: false })).toBe(
        'compatible'
      );
    }
  );

  it.each(['optional', 'suggests'])(
    'does not present absent %s dependencies as missing requirements',
    (kind) => {
      const edge = { ...required, kind, satisfied: false };
      expect(modDependencyStatus(edge)).toBe('optional');
      expect(modDependencyStatus({ ...edge, satisfied: true })).toBe(
        'satisfied'
      );
    }
  );

  it('shows uncertain version checks as unknown for dependencies and incompatibilities', () => {
    for (const kind of [
      'depends',
      'breaks',
      'conflicts',
      'optional',
      'suggests',
    ]) {
      for (const satisfied of [true, false]) {
        expect(
          modDependencyStatus({ ...required, kind, satisfied, unknown: true })
        ).toBe('unknown');
      }
    }
  });
});

describe('launch anyway prompt', () => {
  const issue = (
    code: string,
    severity: 'error' | 'warning',
    mods: string[]
  ) => ({
    severity,
    code,
    message: code,
    mods,
    files: [],
    dependency: 'fabric-api',
    constraint: '>=0.100',
  });

  it('lists only the localized blocking errors, without duplicates', () => {
    const report: ModConflictReport = {
      ...scan(),
      blocking: true,
      issues: [
        issue('unsupportedConstraint', 'warning', ['polytone']),
        issue('duplicateMod', 'error', ['sodium']),
        issue('duplicateMod', 'error', ['sodium']),
        issue('missingDependency', 'error', ['iris']),
      ],
    };
    const lines = blockingConflictLines(report, createTranslator('ru'));
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.startsWith('• '))).toBe(true);
    expect(lines[0]).toContain('sodium');
    expect(lines[1]).toContain('iris');
    expect(lines.join('')).not.toContain('polytone');
  });

  it('caps a long list and reports how many lines were left out', () => {
    const report: ModConflictReport = {
      ...scan(),
      blocking: true,
      issues: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
        issue('missingDependency', 'error', [id])
      ),
    };
    const lines = blockingConflictLines(report, createTranslator('en'), 4);
    expect(lines).toHaveLength(5);
    expect(lines[4]).toBe('• +2');
  });

  it('has the prompt texts in every language', () => {
    for (const locale of ['en', 'ru', 'uk', 'es', 'pl', 'de'] as const) {
      const t = createTranslator(locale);
      expect(t('modConflictLaunchAnywayTitle')).not.toBe('');
      expect(t('modConflictLaunchAnyway')).not.toBe('');
      expect(t('modConflictDontLaunch')).not.toBe('');
      expect(
        t('modConflictLaunchAnywayMessage', { issues: '• x' })
      ).toContain('• x');
    }
    expect(createTranslator('ru')('modConflictLaunchAnyway')).toBe('Запустить');
  });
});
