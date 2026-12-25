import type { TranslationKey, Translator } from './i18n';

export interface ModConflictIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  mods: string[];
  files: string[];
  dependency?: string;
  constraint?: string;
}
export interface ModDependencyNode {
  id: string;
  name: string;
  version: string;
  file: string;
  loader: string;
  embedded: boolean;
  builtin: boolean;
}
export interface ModDependencyEdge {
  from: string;
  to: string;
  kind: string;
  constraint: string;
  satisfied: boolean;
  unknown: boolean;
}
export interface ModConflictReport {
  instanceId: string;
  checkedAt: string;
  scannedFiles: number;
  complete: boolean;
  blocking: boolean;
  issues: ModConflictIssue[];
  nodes: ModDependencyNode[];
  edges: ModDependencyEdge[];
}

/** Retain current/previous build diagnostics without accumulating entire graphs. */
export function cacheModConflictReport(
  cache: Record<string, ModConflictReport>,
  instanceId: string,
  report: ModConflictReport | null
): Record<string, ModConflictReport> {
  const previous = Object.entries(cache).filter(([id]) => id !== instanceId);
  return Object.fromEntries(
    report ? [...previous.slice(-1), [instanceId, report]] : previous
  );
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const fatalModIssueCodes = new Set([
  'duplicateMod',
  'missingDependency',
  'dependencyVersion',
  'incompatibleMods',
]);

// Reject a mismatched or malformed result instead of presenting a clean scan.
// Inspection failures are handled separately as advisory, incomplete reports.
export function parseModConflictReport(
  value: unknown,
  instanceId: string
): ModConflictReport {
  if (
    !record(value) ||
    value.instanceId !== instanceId ||
    typeof value.checkedAt !== 'string' ||
    !value.checkedAt.trim() ||
    !Number.isFinite(Date.parse(value.checkedAt)) ||
    typeof value.scannedFiles !== 'number' ||
    !Number.isInteger(value.scannedFiles) ||
    value.scannedFiles < 0 ||
    typeof value.complete !== 'boolean' ||
    typeof value.blocking !== 'boolean' ||
    !Array.isArray(value.issues) ||
    !Array.isArray(value.nodes) ||
    !Array.isArray(value.edges)
  )
    throw new Error('modConflicts.invalidReport');
  for (const issue of value.issues) {
    if (
      !record(issue) ||
      !['error', 'warning'].includes(String(issue.severity)) ||
      typeof issue.code !== 'string' ||
      typeof issue.message !== 'string' ||
      !strings(issue.mods) ||
      !strings(issue.files) ||
      (issue.dependency !== undefined &&
        typeof issue.dependency !== 'string') ||
      (issue.constraint !== undefined && typeof issue.constraint !== 'string')
    )
      throw new Error('modConflicts.invalidReport');
  }
  for (const node of value.nodes) {
    if (
      !record(node) ||
      !['id', 'name', 'version', 'file', 'loader'].every(
        (key) => typeof node[key] === 'string'
      ) ||
      typeof node.embedded !== 'boolean' ||
      typeof node.builtin !== 'boolean'
    )
      throw new Error('modConflicts.invalidReport');
  }
  for (const edge of value.edges) {
    if (
      !record(edge) ||
      !['from', 'to', 'kind', 'constraint'].every(
        (key) => typeof edge[key] === 'string'
      ) ||
      typeof edge.satisfied !== 'boolean' ||
      typeof edge.unknown !== 'boolean'
    )
      throw new Error('modConflicts.invalidReport');
  }
  const report = value as unknown as ModConflictReport;
  const issues = report.issues.map((issue) =>
    issue.severity === 'error' && !fatalModIssueCodes.has(issue.code)
      ? { ...issue, severity: 'warning' as const }
      : issue
  );
  return {
    ...report,
    issues,
    blocking: issues.some(
      (issue) =>
        issue.severity === 'error' && fatalModIssueCodes.has(issue.code)
    ),
  };
}

/** A detector failure must not prevent the game from validating its own files. */
export async function checkModsBeforeLaunch(
  analyze: () => Promise<unknown>,
  instanceId: string
): Promise<ModConflictReport> {
  try {
    return parseModConflictReport(await analyze(), instanceId);
  } catch {
    return {
      instanceId,
      checkedAt: new Date().toISOString(),
      scannedFiles: 0,
      complete: false,
      blocking: false,
      issues: [
        {
          severity: 'warning',
          code: 'inspectionUnavailable',
          message:
            'Mod inspection was unavailable; the loader will validate the game.',
          mods: [],
          files: [],
        },
      ],
      nodes: [],
      edges: [],
    };
  }
}

export function modDependencyStatus(
  edge: ModDependencyEdge
):
  | 'unknown'
  | 'incompatible'
  | 'compatible'
  | 'satisfied'
  | 'missing'
  | 'optional' {
  if (edge.unknown) return 'unknown';
  if (edge.kind === 'breaks' || edge.kind === 'conflicts')
    return edge.satisfied ? 'incompatible' : 'compatible';
  if (!edge.satisfied && (edge.kind === 'optional' || edge.kind === 'suggests'))
    return 'optional';
  return edge.satisfied ? 'satisfied' : 'missing';
}

const issueMessageKeys: Record<string, TranslationKey> = {
  duplicateMod: 'modConflictDuplicate',
  incompatibleMods: 'modConflictIncompatibility',
  overlappingFeatures: 'modConflictOverlap',
  missingDependency: 'modConflictDependency',
  dependencyVersion: 'modConflictVersion',
  recommendedDependency: 'modConflictRecommended',
  loaderMismatch: 'modConflictLoader',
  gameVersionMismatch: 'modConflictGameVersion',
  unreadableMetadata: 'modConflictMetadata',
  unsupportedConstraint: 'modConflictConstraint',
  unverifiedCatalog: 'modConflictCatalog',
  catalogDependency: 'modConflictCatalogDependency',
  catalogConflict: 'modConflictIncompatibility',
  analysisLimit: 'modConflictLimit',
  runtimeUnknown: 'modConflictRuntime',
  inspectionUnavailable: 'modConflictFailed',
  loaderConfiguration: 'modConflictConfiguration',
};

const firstModIssueCodes = new Set([
  'incompatibleMods',
  'catalogConflict',
  'missingDependency',
  'dependencyVersion',
  'recommendedDependency',
  'catalogDependency',
  'unsupportedConstraint',
]);

/** One localized sentence for a detector issue, shared by the panel and the launch prompt. */
export function describeModConflictIssue(
  issue: ModConflictIssue,
  t: Translator
): string {
  return t(issueMessageKeys[issue.code] || 'modConflictGeneric', {
    mods: issue.mods.length
      ? firstModIssueCodes.has(issue.code)
        ? issue.mods[0]
        : issue.mods.join(' + ')
      : issue.files.join(', '),
    dependency: issue.dependency || '',
    constraint: issue.constraint || '',
  });
}

/** Blocking errors first, at most `limit` localized lines, for the launch prompt. */
export function blockingConflictLines(
  report: ModConflictReport,
  t: Translator,
  limit = 4
): string[] {
  const fatal = report.issues.filter(
    (issue) => issue.severity === 'error' && fatalModIssueCodes.has(issue.code)
  );
  const lines = [...new Set(fatal.map((issue) => describeModConflictIssue(issue, t)))];
  const shown = lines.slice(0, limit).map((line) => `• ${line}`);
  if (lines.length > limit) shown.push(`• +${lines.length - limit}`);
  return shown;
}
