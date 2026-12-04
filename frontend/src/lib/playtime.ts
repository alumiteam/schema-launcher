import type { Instance, LauncherState } from './model';

export interface PlaySession {
  id: string;
  startedAt: string;
  endedAt?: string;
  durationSeconds: number;
  endedReason?: string;
}

export interface InstancePlaytime {
  totalSeconds: number;
  sessionCount: number;
  lastPlayedAt?: string;
  longestSessionSeconds: number;
  recentSessions: PlaySession[];
  /** Latest start time evicted from history, for rejecting delayed replays. */
  historyCutoffAt?: string;
}

export const PLAYTIME_HISTORY_LIMIT = 8;
const MAX_DATE_MS = 253402300799999;
const MAX_NUMBER = Number.MAX_SAFE_INTEGER;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonnegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_NUMBER, Math.max(0, Math.floor(value)))
    : 0;
}

function validId(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 200
  );
}

function epochDate(value: number): string | undefined {
  if (!Number.isFinite(value) || value < 0 || value > MAX_DATE_MS) return;
  return new Date(Math.floor(value)).toISOString();
}

function isoDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(
      value
    );
  if (!match) return;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return;
  return epochDate(Date.parse(value));
}

function reasonText(value: unknown): string | undefined {
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 100
    ? value
    : undefined;
}

/** Imported totals remain authoritative, while history supplies a minimum. */
export function normalizePlaytime(
  value: unknown
): InstancePlaytime | undefined {
  if (!isRecord(value)) return;
  const sessions = new Map<string, PlaySession>();
  if (Array.isArray(value.recentSessions)) {
    // Bound work for a malformed/imported config as well as the saved history.
    for (const item of value.recentSessions.slice(0, 512)) {
      if (!isRecord(item) || !validId(item.id)) continue;
      const startedAt = isoDate(item.startedAt);
      if (!startedAt) continue;
      const endedAt = isoDate(item.endedAt);
      const endedReason = reasonText(item.endedReason);
      const session: PlaySession = {
        id: item.id,
        startedAt,
        durationSeconds: nonnegativeInteger(item.durationSeconds),
        ...(endedAt && endedAt >= startedAt ? { endedAt } : {}),
        ...(endedAt && endedAt >= startedAt && endedReason
          ? { endedReason }
          : {}),
      };
      const previous = sessions.get(item.id);
      if (previous) {
        session.startedAt =
          previous.startedAt < startedAt ? previous.startedAt : startedAt;
        session.durationSeconds = Math.max(
          previous.durationSeconds,
          session.durationSeconds
        );
        if (
          previous.endedAt &&
          (!session.endedAt || previous.endedAt > session.endedAt)
        ) {
          session.endedAt = previous.endedAt;
          if (previous.endedReason) session.endedReason = previous.endedReason;
        }
      }
      sessions.set(session.id, session);
    }
  }
  const history = [...sessions.values()].sort(
    (a, b) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id)
  );
  const historyTotal = history.reduce(
    (sum, session) => Math.min(MAX_NUMBER, sum + session.durationSeconds),
    0
  );
  const historyLongest = history.reduce(
    (longest, session) => Math.max(longest, session.durationSeconds),
    0
  );
  const providedLastPlayed = isoDate(value.lastPlayedAt);
  const lastPlayedAt =
    history[0]?.startedAt &&
    (!providedLastPlayed || history[0].startedAt > providedLastPlayed)
      ? history[0].startedAt
      : providedLastPlayed;
  const historyCutoffAt = [
    isoDate(value.historyCutoffAt),
    history[PLAYTIME_HISTORY_LIMIT]?.startedAt,
  ]
    .filter((item): item is string => !!item)
    .sort()
    .pop();
  return {
    totalSeconds: Math.max(
      nonnegativeInteger(value.totalSeconds),
      historyTotal
    ),
    sessionCount: Math.max(
      nonnegativeInteger(value.sessionCount),
      history.length
    ),
    longestSessionSeconds: Math.max(
      nonnegativeInteger(value.longestSessionSeconds),
      historyLongest
    ),
    ...(lastPlayedAt ? { lastPlayedAt } : {}),
    recentSessions: history.slice(0, PLAYTIME_HISTORY_LIMIT),
    ...(historyCutoffAt ? { historyCutoffAt } : {}),
  };
}

/**
 * Upsert an absolute process duration. Checkpoints and repeated final events
 * cannot add the same time twice, and profile selection never affects credit.
 */
export function recordPlaySession(
  state: LauncherState,
  instanceId: string,
  sessionId: string,
  startedAtEpochMs: number,
  elapsedSeconds: number,
  endedAtEpochMs?: number,
  reason?: string,
  isNewSession = false
): LauncherState {
  const instanceIndex = state.instances.findIndex(
    (instance) => instance.id === instanceId
  );
  const startedAt = epochDate(startedAtEpochMs);
  if (
    instanceIndex < 0 ||
    !validId(sessionId) ||
    !startedAt ||
    !Number.isFinite(elapsedSeconds) ||
    elapsedSeconds < 0 ||
    (endedAtEpochMs !== undefined && !epochDate(endedAtEpochMs))
  )
    return state;
  const instance = state.instances[instanceIndex];
  const stats = normalizePlaytime(instance.playtime) ?? {
    totalSeconds: 0,
    sessionCount: 0,
    longestSessionSeconds: 0,
    recentSessions: [],
  };
  const previous = stats.recentSessions.find(
    (session) => session.id === sessionId
  );
  if (previous?.endedAt) return state;
  // Only a successful new backend launch may bypass the replay boundary when
  // the system clock moves backwards. Later checkpoints must find its record.
  const oldest = stats.recentSessions[stats.recentSessions.length - 1];
  const cutoff = [
    stats.historyCutoffAt,
    stats.recentSessions.length >= PLAYTIME_HISTORY_LIMIT
      ? oldest?.startedAt
      : undefined,
  ]
    .filter((item): item is string => !!item)
    .sort()
    .pop();
  if (!previous && !isNewSession && cutoff && startedAt <= cutoff) return state;
  const durationSeconds = Math.max(
    previous?.durationSeconds ?? 0,
    nonnegativeInteger(elapsedSeconds)
  );
  const endedAt =
    endedAtEpochMs === undefined
      ? undefined
      : epochDate(Math.max(startedAtEpochMs, endedAtEpochMs));
  const endedReason = endedAt ? reasonText(reason) : undefined;
  const session: PlaySession = {
    id: sessionId,
    startedAt: previous?.startedAt ?? startedAt,
    durationSeconds,
    ...(endedAt ? { endedAt } : {}),
    ...(endedReason ? { endedReason } : {}),
  };
  if (previous && previous.durationSeconds === durationSeconds && !endedAt)
    return state;
  const remaining = stats.recentSessions.filter(
    (item) => item.id !== sessionId
  );
  const recentSessions = [session, ...remaining]
    // Retain a newly launched game even if its wall-clock start sorts before
    // every old session. Otherwise its very next checkpoint would be a replay.
    .slice(0, PLAYTIME_HISTORY_LIMIT)
    .sort(
      (a, b) =>
        b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id)
    );
  const historyCutoffAt = [
    stats.historyCutoffAt,
    ...remaining
      .filter((item) => !recentSessions.some((kept) => kept.id === item.id))
      .map((item) => item.startedAt),
  ]
    .filter((item): item is string => !!item)
    .sort()
    .pop();
  const playtime: InstancePlaytime = {
    totalSeconds: Math.min(
      MAX_NUMBER,
      stats.totalSeconds + (durationSeconds - (previous?.durationSeconds ?? 0))
    ),
    sessionCount: Math.min(MAX_NUMBER, stats.sessionCount + (previous ? 0 : 1)),
    longestSessionSeconds: Math.max(
      stats.longestSessionSeconds,
      durationSeconds
    ),
    lastPlayedAt:
      stats.lastPlayedAt && stats.lastPlayedAt > session.startedAt
        ? stats.lastPlayedAt
        : session.startedAt,
    recentSessions,
    ...(historyCutoffAt ? { historyCutoffAt } : {}),
  };
  return {
    ...state,
    instances: state.instances.map((item, index) =>
      index === instanceIndex ? { ...item, playtime } : item
    ),
  };
}

/**
 * Display a duration for an already recorded, active session. Durable launch,
 * checkpoint and exit updates still use recordPlaySession's full validation.
 * A visible clock tick only copies this instance and its bounded history.
 */
export function previewPlaySession(
  instance: Instance,
  sessionId: string,
  elapsedSeconds: number
): Instance {
  const stats = instance.playtime;
  const previous = stats?.recentSessions.find(
    (session) => session.id === sessionId
  );
  if (
    !stats ||
    !previous ||
    previous.endedAt ||
    !Number.isFinite(elapsedSeconds) ||
    elapsedSeconds < 0
  )
    return instance;
  const durationSeconds = Math.max(
    previous.durationSeconds,
    nonnegativeInteger(elapsedSeconds)
  );
  if (durationSeconds === previous.durationSeconds) return instance;
  return {
    ...instance,
    playtime: {
      ...stats,
      totalSeconds: Math.min(
        MAX_NUMBER,
        stats.totalSeconds + (durationSeconds - previous.durationSeconds)
      ),
      longestSessionSeconds: Math.max(
        stats.longestSessionSeconds,
        durationSeconds
      ),
      recentSessions: stats.recentSessions.map((session) =>
        session === previous ? { ...session, durationSeconds } : session
      ),
    },
  };
}

type PlaytimeUnit = 'hour' | 'minute' | 'second';
const UNIT_FORMATTER_LOCALE_LIMIT = 8;
const unitFormatters = new Map<
  string,
  Partial<Record<PlaytimeUnit, Intl.NumberFormat>>
>();

function playtimeUnitFormatters(locale: string) {
  let formatters = unitFormatters.get(locale);
  if (formatters) {
    // Keep all UI languages warm across switches, without retaining every
    // regional locale supplied by callers indefinitely.
    unitFormatters.delete(locale);
  } else {
    formatters = {};
    if (unitFormatters.size >= UNIT_FORMATTER_LOCALE_LIMIT) {
      const oldestLocale = unitFormatters.keys().next().value;
      if (oldestLocale !== undefined) unitFormatters.delete(oldestLocale);
    }
  }
  unitFormatters.set(locale, formatters);
  return formatters;
}

export function formatPlaytime(seconds: number, locale = 'en'): string {
  const duration = nonnegativeInteger(seconds);
  const formatters = playtimeUnitFormatters(locale);
  const unit = (value: number, name: PlaytimeUnit) => {
    const formatter = (formatters[name] ??= new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: name,
      unitDisplay: 'short',
    }));
    return formatter.format(value);
  };
  if (duration < 60) return unit(duration, 'second');
  const hours = Math.floor(duration / 3600);
  const minutes = Math.floor((duration % 3600) / 60);
  return [
    hours > 0 ? unit(hours, 'hour') : '',
    minutes > 0 ? unit(minutes, 'minute') : '',
  ]
    .filter(Boolean)
    .join(' ');
}
