import type { Locale } from './i18n';
import { crashDictionary } from './crash-analysis.i18n';

export const crashCodes = [
  'memory',
  'native-memory',
  'mod-conflict',
  'missing-dependency',
  'java-version',
  'graphics',
  'unknown',
  'not-crashed',
] as const;
export type CrashCode = (typeof crashCodes)[number];
export type CrashSuggestion =
  | 'allocate-memory'
  | 'close-apps'
  | 'reduce-mods'
  | 'update-mods'
  | 'install-dependency'
  | 'check-java'
  | 'update-drivers'
  | 'disable-shaders'
  | 'review-log';
export interface CrashAnalysis {
  sessionId: string;
  exitCode: number | null;
  stoppedByUser: boolean;
  code: CrashCode;
  confidence: 'high' | 'medium' | 'low';
  mods: string[];
  evidence: string[];
  suggestions: CrashSuggestion[];
  truncated: boolean;
  reportUsed: boolean;
}

const suggestionCodes: CrashSuggestion[] = [
  'allocate-memory',
  'close-apps',
  'reduce-mods',
  'update-mods',
  'install-dependency',
  'check-java',
  'update-drivers',
  'disable-shaders',
  'review-log',
];

export function canAnalyzeCrash(state: {
  sessionId: string;
  running: boolean;
  exitCode: number | null;
  stoppedByUser: boolean;
}): boolean {
  return (
    !!state.sessionId &&
    !state.running &&
    !state.stoppedByUser &&
    state.exitCode !== null &&
    Number.isInteger(state.exitCode) &&
    state.exitCode !== 0
  );
}

// The bridge may be absent in browser previews or return an older contract.
// Validate its shape and session before showing any diagnosis to the player.
export function parseCrashAnalysis(
  value: unknown,
  expectedSessionId: string
): CrashAnalysis | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  if (
    input.sessionId !== expectedSessionId ||
    !expectedSessionId ||
    !crashCodes.includes(input.code as CrashCode) ||
    !['high', 'medium', 'low'].includes(String(input.confidence)) ||
    typeof input.stoppedByUser !== 'boolean' ||
    (input.exitCode !== null &&
      (typeof input.exitCode !== 'number' ||
        !Number.isInteger(input.exitCode))) ||
    !Array.isArray(input.mods) ||
    !Array.isArray(input.evidence) ||
    !Array.isArray(input.suggestions)
  ) {
    return null;
  }
  if (
    input.code !== 'not-crashed' &&
    (input.stoppedByUser || input.exitCode === null || input.exitCode === 0)
  ) {
    return null;
  }
  const mods = [
    ...new Set(
      input.mods
        .filter(
          (id): id is string =>
            typeof id === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(id)
        )
        .slice(0, 6)
    ),
  ];
  // A claim naming a relationship needs at least two explicitly detected mods.
  if (
    ['mod-conflict', 'missing-dependency'].includes(String(input.code)) &&
    mods.length < 2
  ) {
    return null;
  }
  return {
    sessionId: expectedSessionId,
    exitCode: input.exitCode as number | null,
    stoppedByUser: input.stoppedByUser,
    code: input.code as CrashCode,
    confidence: input.confidence as CrashAnalysis['confidence'],
    mods,
    evidence: input.evidence
      .filter((line): line is string => typeof line === 'string')
      .slice(0, 4)
      .map((line) => line.slice(0, 400)),
    suggestions: input.suggestions
      .filter((code): code is CrashSuggestion =>
        suggestionCodes.includes(code as CrashSuggestion)
      )
      .slice(0, 5),
    truncated: input.truncated === true,
    reportUsed: input.reportUsed === true,
  };
}

export function crashSummary(analysis: CrashAnalysis, locale: Locale): string {
  const text = crashDictionary(locale);
  return text.summaries[analysis.code].replace(
    '{mods}',
    analysis.mods.join(', ')
  );
}
