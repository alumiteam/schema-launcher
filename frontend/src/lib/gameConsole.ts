import type { GameConsoleEntry } from './native';

export const CONSOLE_ENTRY_LIMIT = 2000;
export const CONSOLE_TEXT_BUDGET = 2 * 1024 * 1024;
export const CONSOLE_VISIBLE_LIMIT = 400;

export type ConsolePhase =
  | 'waiting'
  | 'preparing'
  | 'running'
  | 'paused'
  | 'stopping'
  | 'finished'
  | 'error';

/** Describe observed launcher/process state without treating WARN rows as crashes. */
export function consolePhase(state: {
  sessionId: string;
  launching?: boolean;
  activity?: 'idle' | 'installing' | 'launching';
  launchError?: string;
  pollError?: string;
  ready?: boolean;
  running: boolean;
  paused: boolean;
  stopping?: boolean;
  stoppedByUser?: boolean;
  exitCode: number | null;
}): ConsolePhase {
  if (state.launchError || state.pollError) return 'error';
  if (
    state.launching ||
    state.activity === 'installing' ||
    state.activity === 'launching'
  )
    return 'preparing';
  if (!state.sessionId) return 'waiting';
  if (state.ready === false) return 'preparing';
  if ((state.stopping || state.stoppedByUser) && state.running)
    return 'stopping';
  if (!state.running)
    return !state.stoppedByUser &&
      state.exitCode !== null &&
      state.exitCode !== 0
      ? 'error'
      : 'finished';
  return state.paused ? 'paused' : 'running';
}

export function consoleLevelCounts(entries: GameConsoleEntry[]) {
  const counts = { total: entries.length, info: 0, warn: 0, error: 0 };
  for (const entry of entries) counts[entry.level]++;
  return counts;
}

/** Keep a bounded window even after many polling batches or a paused view. */
export function appendConsoleEntries(
  previous: GameConsoleEntry[],
  incoming: GameConsoleEntry[]
): GameConsoleEntry[] {
  if (!incoming.length) return previous;
  const latest = previous[previous.length - 1]?.sequence ?? 0;
  // Select the retained tail before cloning rows or truncating their text.
  // Catch-up batches can contain far more text than the view will keep.
  let accepted: GameConsoleEntry[] | undefined;
  let head = 0;
  let last = latest;
  for (const entry of incoming) {
    if (!Number.isSafeInteger(entry.sequence) || entry.sequence <= last)
      continue;
    accepted ??= [];
    if (accepted.length < CONSOLE_ENTRY_LIMIT) accepted.push(entry);
    else {
      accepted[head] = entry;
      head = (head + 1) % CONSOLE_ENTRY_LIMIT;
    }
    last = entry.sequence;
  }
  if (!accepted) return previous;
  const rows = accepted;
  const total = previous.length + rows.length;
  const rowAt = (index: number) =>
    index < previous.length
      ? previous[index]
      : rows[(head + index - previous.length) % rows.length];
  let first = Math.max(0, total - CONSOLE_ENTRY_LIMIT);
  let bytes = 0;
  for (let index = total - 1; index >= first; index--) {
    const length = rowAt(index).text.length;
    bytes += (index < previous.length ? length : Math.min(length, 16384)) * 2;
    if (bytes > CONSOLE_TEXT_BUDGET) {
      first = index + 1;
      break;
    }
  }
  const next: GameConsoleEntry[] = [];
  for (let index = first; index < total; index++) {
    const row = rowAt(index);
    next.push(
      index < previous.length ? row : { ...row, text: row.text.slice(0, 16384) }
    );
  }
  return next;
}

// Retained rows keep their identity between polls; discarded rows can be collected.
const normalizedConsoleText = new WeakMap<
  GameConsoleEntry,
  { text: string; normalized: string }
>();

function searchableConsoleText(entry: GameConsoleEntry): string {
  const text = entry.text;
  let cached = normalizedConsoleText.get(entry);
  if (!cached || cached.text !== text) {
    cached = { text, normalized: text.toLocaleLowerCase() };
    normalizedConsoleText.set(entry, cached);
  }
  return cached.normalized;
}

export function filterConsoleEntries(
  entries: GameConsoleEntry[],
  query: string,
  level: string
) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle && level === 'all') return entries;
  return entries.filter(
    (entry) =>
      (level === 'all' || entry.level === level) &&
      (!needle || searchableConsoleText(entry).includes(needle))
  );
}
