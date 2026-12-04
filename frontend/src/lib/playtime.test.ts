import { createLegacyWorkspace } from './test-fixtures';
import { describe, expect, it, vi } from 'vitest';
import { parseConfig, serializeConfig } from './model';
import {
  PLAYTIME_HISTORY_LIMIT,
  formatPlaytime,
  normalizePlaytime,
  previewPlaySession,
  recordPlaySession,
} from './playtime';

const start = Date.parse('2026-10-08T12:00:00.000Z');
const firstInstance = 'vanilla-1-21';

describe('live playtime preview', () => {
  it('matches durable totals and milestones without modifying the saved workspace', () => {
    let state = recordPlaySession(
      createLegacyWorkspace(),
      firstInstance,
      'old',
      start,
      120,
      start + 120_000
    );
    state = recordPlaySession(
      state,
      firstInstance,
      'active',
      start + 200_000,
      10
    );
    const original = state.instances[0];
    const stats = original.playtime!;
    const previousHistory = stats.recentSessions;
    const preview = previewPlaySession(original, 'active', 3600);
    const recorded = recordPlaySession(
      state,
      firstInstance,
      'active',
      start + 200_000,
      3600
    );
    expect(preview).toEqual(recorded.instances[0]);
    expect(preview.playtime?.totalSeconds).toBe(3720);
    expect(preview.playtime?.longestSessionSeconds).toBe(3600);
    expect(preview.playtime?.sessionCount).toBe(2);
    expect(
      preview.playtime?.recentSessions.find((session) => session.id === 'old')
    ).toBe(previousHistory.find((session) => session.id === 'old'));
    expect(original.playtime).toBe(stats);
    expect(stats.totalSeconds).toBe(130);
    expect(stats.recentSessions).toBe(previousHistory);
  });

  it('uses the latest checkpoint as its base and never counts preview time twice', () => {
    let state = recordPlaySession(
      createLegacyWorkspace(),
      firstInstance,
      'active',
      start,
      0
    );
    const first = previewPlaySession(state.instances[0], 'active', 14);
    expect(first.playtime?.totalSeconds).toBe(14);
    state = recordPlaySession(state, firstInstance, 'active', start, 15);
    const next = previewPlaySession(state.instances[0], 'active', 16);
    expect(next.playtime?.totalSeconds).toBe(16);
    expect(next.playtime?.sessionCount).toBe(1);
    expect(previewPlaySession(next, 'active', 16)).toBe(next);
    expect(previewPlaySession(next, 'active', 5)).toBe(next);
  });

  it('ignores missing, finished and invalid sessions rather than changing history', () => {
    const empty = createLegacyWorkspace().instances[0];
    expect(previewPlaySession(empty, 'missing', 10)).toBe(empty);
    const state = recordPlaySession(
      createLegacyWorkspace(),
      firstInstance,
      'active',
      start,
      20
    );
    const instance = state.instances[0];
    for (const invalid of [NaN, Infinity, -1])
      expect(previewPlaySession(instance, 'active', invalid)).toBe(instance);
    expect(previewPlaySession(instance, 'missing', 30)).toBe(instance);
    const finished = recordPlaySession(
      state,
      firstInstance,
      'active',
      start,
      20,
      start + 20_000
    ).instances[0];
    expect(previewPlaySession(finished, 'active', 100)).toBe(finished);
  });

  it('keeps imported all-time totals saturated at the same bound as recording', () => {
    const state = recordPlaySession(
      createLegacyWorkspace(),
      firstInstance,
      'active',
      start,
      20
    );
    const instance = state.instances[0];
    instance.playtime!.totalSeconds = Number.MAX_SAFE_INTEGER - 1;
    expect(previewPlaySession(instance, 'active', 100).playtime).toEqual(
      recordPlaySession(state, firstInstance, 'active', start, 100).instances[0]
        .playtime
    );
    expect(
      previewPlaySession(instance, 'active', 100).playtime?.totalSeconds
    ).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('playtime recording', () => {
  it('checkpoints absolute durations once and finalizes a session idempotently', () => {
    const original = createLegacyWorkspace();
    let state = recordPlaySession(original, firstInstance, 'game-1', start, 0);
    expect(state.instances[0].playtime?.sessionCount).toBe(1);
    state = recordPlaySession(state, firstInstance, 'game-1', start, 40);
    expect(recordPlaySession(state, firstInstance, 'game-1', start, 40)).toBe(
      state
    );
    state = recordPlaySession(
      state,
      firstInstance,
      'game-1',
      start,
      100,
      start + 100_000,
      'exited'
    );
    expect(state.instances[0].playtime).toEqual({
      totalSeconds: 100,
      sessionCount: 1,
      longestSessionSeconds: 100,
      lastPlayedAt: '2026-10-08T12:00:00.000Z',
      recentSessions: [
        {
          id: 'game-1',
          startedAt: '2026-10-08T12:00:00.000Z',
          endedAt: '2026-10-08T12:01:40.000Z',
          durationSeconds: 100,
          endedReason: 'exited',
        },
      ],
    });
    expect(
      recordPlaySession(
        state,
        firstInstance,
        'game-1',
        start,
        100,
        start + 100_000,
        'exited'
      )
    ).toBe(state);
    expect(recordPlaySession(state, firstInstance, 'game-1', start, 130)).toBe(
      state
    );
    expect(original.instances[0].playtime).toBeUndefined();
  });

  it('credits the launched instance after switching to another profile', () => {
    let state = createLegacyWorkspace();
    state = recordPlaySession(state, firstInstance, 'game-1', start, 20);
    state.activeProfileId = 'modded-profile';
    state = recordPlaySession(
      state,
      firstInstance,
      'game-1',
      start,
      90,
      start + 90_000
    );
    expect(state.instances[0].playtime?.totalSeconds).toBe(90);
    expect(state.instances[1].playtime).toBeUndefined();
    expect(state.activeProfileId).toBe('modded-profile');
  });

  it('does not lose checkpointed seconds when the clock or elapsed time goes backwards', () => {
    let state = recordPlaySession(
      createLegacyWorkspace(),
      firstInstance,
      'game-1',
      start,
      120
    );
    expect(recordPlaySession(state, firstInstance, 'game-1', start, 10)).toBe(
      state
    );
    state = recordPlaySession(
      state,
      firstInstance,
      'game-1',
      start,
      10,
      start - 1_000,
      'stopped'
    );
    expect(state.instances[0].playtime?.totalSeconds).toBe(120);
    expect(state.instances[0].playtime?.recentSessions[0].endedAt).toBe(
      '2026-10-08T12:00:00.000Z'
    );
  });

  it('retains all-time totals and longest session while bounding history and ignoring evicted replays', () => {
    let state = createLegacyWorkspace();
    for (let index = 0; index < 11; index++) {
      const launchedAt = start + index * 3_600_000;
      state = recordPlaySession(
        state,
        firstInstance,
        `game-${index}`,
        launchedAt,
        100 - index,
        launchedAt + 100_000
      );
    }
    const stats = state.instances[0].playtime!;
    expect(stats.totalSeconds).toBe(1045);
    expect(stats.sessionCount).toBe(11);
    expect(stats.longestSessionSeconds).toBe(100);
    expect(stats.recentSessions).toHaveLength(PLAYTIME_HISTORY_LIMIT);
    expect(stats.recentSessions[0].id).toBe('game-10');
    expect(stats.recentSessions[stats.recentSessions.length - 1]?.id).toBe(
      'game-3'
    );
    expect(
      recordPlaySession(
        state,
        firstInstance,
        'game-0',
        start,
        100,
        start + 100_000
      )
    ).toBe(state);
    expect(parseConfig(serializeConfig(state)).instances[0].playtime).toEqual(
      stats
    );
  });

  it('continues the same checkpoint after saving and reopening without counting a new session', () => {
    let state = recordPlaySession(
      createLegacyWorkspace(),
      firstInstance,
      'game-1',
      start,
      75
    );
    state = parseConfig(serializeConfig(state));
    state = recordPlaySession(
      state,
      firstInstance,
      'game-1',
      start,
      125,
      start + 125_000
    );
    expect(state.instances[0].playtime?.totalSeconds).toBe(125);
    expect(state.instances[0].playtime?.sessionCount).toBe(1);
  });

  it('admits a real new launch after the clock moves backwards while rejecting older replays', () => {
    let state = createLegacyWorkspace();
    for (let index = 0; index < PLAYTIME_HISTORY_LIMIT; index++) {
      const launchedAt = start + index * 3_600_000;
      state = recordPlaySession(
        state,
        firstInstance,
        `game-${index}`,
        launchedAt,
        60,
        launchedAt + 60_000
      );
    }
    const newStart = start - 3_600_000;
    state = recordPlaySession(
      state,
      firstInstance,
      'clock-backward-game',
      newStart,
      0,
      undefined,
      undefined,
      true
    );
    expect(state.instances[0].playtime?.sessionCount).toBe(9);
    expect(
      state.instances[0].playtime?.recentSessions.some(
        (session) => session.id === 'clock-backward-game'
      )
    ).toBe(true);
    state = parseConfig(serializeConfig(state));
    state = recordPlaySession(
      state,
      firstInstance,
      'clock-backward-game',
      newStart,
      90,
      newStart + 90_000
    );
    expect(state.instances[0].playtime?.totalSeconds).toBe(570);
    expect(state.instances[0].playtime?.sessionCount).toBe(9);
    expect(state.instances[0].playtime?.recentSessions).toHaveLength(8);
    expect(
      recordPlaySession(
        state,
        firstInstance,
        'game-0',
        start,
        60,
        start + 60_000
      )
    ).toBe(state);
    expect(
      recordPlaySession(
        state,
        firstInstance,
        'clock-backward-game',
        newStart,
        90,
        newStart + 90_000
      )
    ).toBe(state);
    expect(
      recordPlaySession(
        state,
        firstInstance,
        'delayed-older-event',
        newStart - 1_000,
        60,
        newStart + 60_000
      )
    ).toBe(state);
  });

  it.each([
    ['missing-instance', 'game', start, 1, undefined],
    [firstInstance, '', start, 1, undefined],
    [firstInstance, 'game', NaN, 1, undefined],
    [firstInstance, 'game', -1, 1, undefined],
    [firstInstance, 'game', start, Infinity, undefined],
    [firstInstance, 'game', start, -1, undefined],
    [firstInstance, 'game', start, 1, NaN],
  ] as const)(
    'ignores malformed session data (%s, %s, %s, %s, %s)',
    (instanceId, sessionId, startedAt, elapsed, endedAt) => {
      const state = createLegacyWorkspace();
      expect(
        recordPlaySession(
          state,
          instanceId,
          sessionId,
          startedAt,
          elapsed,
          endedAt
        )
      ).toBe(state);
    }
  );
});

describe('playtime configuration normalization', () => {
  it('keeps older instance records exactly unchanged when no statistics exist', () => {
    const state = createLegacyWorkspace();
    expect(parseConfig(serializeConfig(state))).toEqual(state);
    expect(normalizePlaytime(undefined)).toBeUndefined();
    expect(normalizePlaytime(null)).toBeUndefined();
    expect(normalizePlaytime([])).toBeUndefined();
    expect(normalizePlaytime('100')).toBeUndefined();
  });

  it('repairs malformed numbers and dates without losing the instance', () => {
    const state = createLegacyWorkspace();
    const imported = {
      ...state,
      instances: state.instances.map((instance, index) =>
        index === 0
          ? {
              ...instance,
              playtime: {
                totalSeconds: '400',
                sessionCount: -4,
                longestSessionSeconds: null,
                lastPlayedAt: 'yesterday',
                recentSessions: [
                  null,
                  {
                    id: 'impossible-day',
                    startedAt: '2026-02-30T12:00:00Z',
                    durationSeconds: 900,
                  },
                  {
                    id: '',
                    startedAt: '2026-10-08T12:00:00Z',
                    durationSeconds: 900,
                  },
                  {
                    id: 'valid',
                    startedAt: '2026-10-08T12:00:00Z',
                    endedAt: 'broken',
                    durationSeconds: 15.8,
                    endedReason: 'crashed',
                  },
                  {
                    id: 'invalid-duration',
                    startedAt: '2026-10-07T12:00:00Z',
                    durationSeconds: -8,
                  },
                ],
              },
            }
          : instance
      ),
    };
    const normalized = parseConfig(JSON.stringify(imported));
    expect(normalized.instances[0].playtime).toEqual({
      totalSeconds: 15,
      sessionCount: 2,
      longestSessionSeconds: 15,
      lastPlayedAt: '2026-10-08T12:00:00.000Z',
      recentSessions: [
        {
          id: 'valid',
          startedAt: '2026-10-08T12:00:00.000Z',
          durationSeconds: 15,
        },
        {
          id: 'invalid-duration',
          startedAt: '2026-10-07T12:00:00.000Z',
          durationSeconds: 0,
        },
      ],
    });
    expect(normalized.profiles).toEqual(state.profiles);
  });

  it('normalizes non-finite values and oversized counters to safe integers', () => {
    expect(
      normalizePlaytime({
        totalSeconds: Infinity,
        sessionCount: Number.MAX_VALUE,
        longestSessionSeconds: NaN,
        lastPlayedAt: '99999-01-01T00:00:00Z',
      })
    ).toEqual({
      totalSeconds: 0,
      sessionCount: Number.MAX_SAFE_INTEGER,
      longestSessionSeconds: 0,
      recentSessions: [],
    });
  });

  it('deduplicates imported checkpoints and bounds history while preserving their totals', () => {
    const recentSessions = Array.from({ length: 12 }, (_, index) => ({
      id: `game-${index}`,
      startedAt: new Date(start + index * 3_600_000).toISOString(),
      durationSeconds: 10,
    }));
    const stats = normalizePlaytime({
      recentSessions: [
        ...recentSessions,
        {
          ...recentSessions[0],
          durationSeconds: 20,
          endedAt: '2026-10-08T12:01:00Z',
        },
      ],
    })!;
    expect(stats.totalSeconds).toBe(130);
    expect(stats.sessionCount).toBe(12);
    expect(stats.longestSessionSeconds).toBe(20);
    expect(stats.recentSessions).toHaveLength(8);
    expect(stats.recentSessions[0].id).toBe('game-11');
    expect(normalizePlaytime(stats)).toEqual(stats);
  });
});

describe('playtime formatting', () => {
  it('formats seconds, minutes and hours with localized units', () => {
    expect(formatPlaytime(0, 'en')).toBe('0 sec');
    expect(formatPlaytime(59.9, 'en')).toBe('59 sec');
    expect(formatPlaytime(119, 'en')).toBe('1 min');
    expect(formatPlaytime(3600, 'en')).toBe('1 hr');
    expect(formatPlaytime(3661, 'en')).toBe('1 hr 1 min');
    expect(formatPlaytime(3661, 'ru')).toBe('1 ч 1 мин');
    expect(formatPlaytime(-1, 'en')).toBe('0 sec');
    expect(formatPlaytime(NaN, 'en')).toBe('0 sec');
  });

  it('reuses unit formatters across instance lists and revisited UI languages', async () => {
    vi.resetModules();
    const { formatPlaytime: format } = await import('./playtime');
    const locales = ['en', 'ru', 'uk', 'es', 'pl', 'de'];
    const NumberFormat = Intl.NumberFormat;
    const expected = locales.map((locale) => {
      const unit = (value: number, name: 'hour' | 'minute' | 'second') =>
        new NumberFormat(locale, {
          style: 'unit',
          unit: name,
          unitDisplay: 'short',
        }).format(value);
      return [
        unit(0, 'second'),
        unit(1, 'minute'),
        `${unit(1, 'hour')} ${unit(1, 'minute')}`,
      ];
    });
    const constructors = vi
      .spyOn(Intl, 'NumberFormat')
      .mockImplementation(function (locale, options) {
        return new NumberFormat(locale, options);
      });
    try {
      for (let revisit = 0; revisit < 3; revisit++) {
        for (const [index, locale] of locales.entries()) {
          for (let instance = 0; instance < 20; instance++) {
            expect([
              format(0, locale),
              format(61, locale),
              format(3661, locale),
            ]).toEqual(expected[index]);
          }
        }
      }
      expect(constructors).toHaveBeenCalledTimes(locales.length * 3);
      expect(format(3661)).toBe(expected[0][2]);
      expect(constructors).toHaveBeenCalledTimes(locales.length * 3);
    } finally {
      constructors.mockRestore();
    }
  });

  it('bounds cached locales while retaining recently used formatters', async () => {
    vi.resetModules();
    const { formatPlaytime: format } = await import('./playtime');
    const NumberFormat = Intl.NumberFormat;
    const constructors = vi
      .spyOn(Intl, 'NumberFormat')
      .mockImplementation(function (locale, options) {
        return new NumberFormat(locale, options);
      });
    try {
      for (const locale of ['en', 'ru', 'uk', 'es', 'pl', 'de', 'fr', 'it']) {
        format(0, locale);
      }
      expect(constructors).toHaveBeenCalledTimes(8);
      format(0, 'en');
      format(0, 'pt');
      format(0, 'en');
      expect(constructors).toHaveBeenCalledTimes(9);
      format(0, 'ru');
      expect(constructors).toHaveBeenCalledTimes(10);
    } finally {
      constructors.mockRestore();
    }
  });
});
