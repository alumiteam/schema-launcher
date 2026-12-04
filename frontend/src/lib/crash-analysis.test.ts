import { describe, expect, it } from 'vitest';
import {
  canAnalyzeCrash,
  crashSummary,
  parseCrashAnalysis,
  type CrashAnalysis,
} from './crash-analysis';
import { crashDictionary } from './crash-analysis.i18n';

const analysis = (overrides: Partial<CrashAnalysis> = {}): CrashAnalysis => ({
  sessionId: 'session-1',
  exitCode: 1,
  stoppedByUser: false,
  code: 'memory',
  confidence: 'high',
  mods: [],
  evidence: ['java.lang.OutOfMemoryError: Java heap space'],
  suggestions: ['allocate-memory'],
  truncated: false,
  reportUsed: false,
  ...overrides,
});

describe('local crash analysis', () => {
  it('offers analysis only after an unexpected nonzero exit', () => {
    const state = {
      sessionId: 'session-1',
      running: false,
      exitCode: 1,
      stoppedByUser: false,
    };
    expect(canAnalyzeCrash(state)).toBe(true);
    expect(canAnalyzeCrash({ ...state, running: true })).toBe(false);
    expect(
      canAnalyzeCrash({ ...state, stoppedByUser: true, exitCode: -1 })
    ).toBe(false);
    expect(canAnalyzeCrash({ ...state, sessionId: '' })).toBe(false);
    expect(canAnalyzeCrash({ ...state, exitCode: 0 })).toBe(false);
    expect(canAnalyzeCrash({ ...state, exitCode: null })).toBe(false);
    expect(canAnalyzeCrash({ ...state, exitCode: NaN })).toBe(false);
  });

  it('rejects stale sessions, invalid contracts and unsupported claims', () => {
    expect(parseCrashAnalysis(analysis(), 'session-1')).toEqual(analysis());
    expect(parseCrashAnalysis(analysis(), 'session-2')).toBeNull();
    expect(parseCrashAnalysis(null, 'session-1')).toBeNull();
    expect(
      parseCrashAnalysis({ ...analysis(), code: 'ai-guess' }, 'session-1')
    ).toBeNull();
    expect(
      parseCrashAnalysis(analysis({ exitCode: 0 }), 'session-1')
    ).toBeNull();
    expect(
      parseCrashAnalysis(analysis({ stoppedByUser: true }), 'session-1')
    ).toBeNull();
    expect(
      parseCrashAnalysis(
        analysis({ code: 'mod-conflict', mods: ['sodium'] }),
        'session-1'
      )
    ).toBeNull();
    expect(
      parseCrashAnalysis(
        analysis({ code: 'mod-conflict', mods: ['sodium', 'sodium'] }),
        'session-1'
      )
    ).toBeNull();
    expect(
      parseCrashAnalysis({ ...analysis(), mods: null }, 'session-1')
    ).toBeNull();
  });

  it('bounds native content and allows only recognized suggestion codes', () => {
    const response = {
      ...analysis(),
      mods: ['valid_mod', '../private', '<script>', 'valid_mod'],
      evidence: Array.from({ length: 8 }, () => 'x'.repeat(1000)),
      suggestions: ['allocate-memory', 'run-arbitrary-command'],
    };
    const parsed = parseCrashAnalysis(response, 'session-1');
    expect(parsed?.mods).toEqual(['valid_mod']);
    expect(parsed?.evidence).toHaveLength(4);
    expect(parsed?.evidence[0]).toHaveLength(400);
    expect(parsed?.suggestions).toEqual(['allocate-memory']);
  });

  it('explains memory, conflicts and uncertainty in all six locales', () => {
    for (const locale of ['en', 'ru', 'uk', 'es', 'pl', 'de'] as const) {
      expect(crashSummary(analysis(), locale)).toContain('OutOfMemoryError');
      const conflict = crashSummary(
        analysis({ code: 'mod-conflict', mods: ['sodium', 'indium'] }),
        locale
      );
      expect(conflict).toContain('sodium, indium');
      expect(conflict).not.toContain('{mods}');
      expect(
        crashSummary(analysis({ code: 'unknown', confidence: 'low' }), locale)
      ).toBeTruthy();
      expect(crashDictionary(locale).suggestions['close-apps']).toBeTruthy();
    }
  });
});
