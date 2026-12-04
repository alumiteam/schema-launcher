import { describe, expect, it, vi } from 'vitest';
import {
  appendConsoleEntries,
  CONSOLE_ENTRY_LIMIT,
  CONSOLE_TEXT_BUDGET,
  filterConsoleEntries,
  consolePhase,
  consoleLevelCounts,
} from './gameConsole';
import type { GameConsoleEntry } from './native';

const entry = (
  sequence: number,
  text = 'message',
  level: GameConsoleEntry['level'] = 'info'
): GameConsoleEntry => ({
  sequence,
  text,
  level,
  stream: 'stdout',
  time: '2026-10-05T10:00:00Z',
});

describe('bounded game console', () => {
  it('describes preparation, pause and completion from actual launch/process state', () => {
    const state = {
      sessionId: '',
      running: false,
      paused: false,
      exitCode: null,
    };
    expect(consolePhase(state)).toBe('waiting');
    expect(consolePhase({ ...state, launching: true })).toBe('preparing');
    expect(consolePhase({ ...state, activity: 'installing' })).toBe(
      'preparing'
    );
    expect(consolePhase({ ...state, sessionId: 'active', ready: false })).toBe(
      'preparing'
    );
    const active = {
      ...state,
      sessionId: 'active',
      running: true,
      ready: true,
    };
    expect(consolePhase(active)).toBe('running');
    expect(consolePhase({ ...active, paused: true })).toBe('paused');
    expect(consolePhase({ ...active, stopping: true })).toBe('stopping');
    expect(
      consolePhase({ ...active, running: false, paused: true, exitCode: 0 })
    ).toBe('finished');
    expect(consolePhase({ ...active, running: false, exitCode: 1 })).toBe(
      'error'
    );
    expect(
      consolePhase({
        ...active,
        running: false,
        exitCode: -1,
        stoppedByUser: true,
      })
    ).toBe('finished');
    expect(
      consolePhase({
        ...active,
        running: false,
        exitCode: 1,
        stopping: true,
        stoppedByUser: false,
      })
    ).toBe('error');
    expect(consolePhase({ ...active, launchError: 'Java unavailable' })).toBe(
      'error'
    );
    expect(consolePhase({ ...active, pollError: 'Session missing' })).toBe(
      'error'
    );
  });
  it('counts the retained log levels without declaring a running game crashed', () => {
    expect(
      consoleLevelCounts([
        entry(1),
        entry(2, 'warning', 'warn'),
        entry(3, 'error', 'error'),
        entry(4),
      ])
    ).toEqual({ total: 4, info: 2, warn: 1, error: 1 });
    expect(
      consolePhase({
        sessionId: 'active',
        running: true,
        paused: false,
        exitCode: null,
      })
    ).toBe('running');
  });
  it('preserves row identity when idle polling returns no new output', () => {
    const rows = [entry(1), entry(2)];
    expect(appendConsoleEntries(rows, [])).toBe(rows);
    expect(appendConsoleEntries(rows, [entry(1), entry(2)])).toBe(rows);
    expect(filterConsoleEntries(rows, '  ', 'all')).toBe(rows);
  });
  it('keeps sequence order without duplicating overlapping polling batches', () => {
    const result = appendConsoleEntries(
      [entry(1), entry(2)],
      [entry(2), entry(3), entry(3), entry(4)]
    );
    expect(result.map((row) => row.sequence)).toEqual([1, 2, 3, 4]);
  });
  it('bounds both entries and text after catching up with a long-running game', () => {
    const entries = Array.from({ length: 3000 }, (_, index) =>
      entry(index + 1)
    );
    const countBound = appendConsoleEntries([], entries);
    expect(countBound).toHaveLength(CONSOLE_ENTRY_LIMIT);
    expect(countBound[0].sequence).toBe(1001);
    const textBound = appendConsoleEntries(
      [],
      entries.map((row) => ({ ...row, text: 'a'.repeat(20000) }))
    );
    expect(
      textBound.reduce((bytes, row) => bytes + row.text.length * 2, 0)
    ).toBeLessThanOrEqual(CONSOLE_TEXT_BUDGET);
    expect(textBound[textBound.length - 1]?.sequence).toBe(3000);
  });
  it('does not copy discarded rows while catching up with oversized output', () => {
    const copied = vi.fn();
    const rows = Array.from({ length: 3000 }, (_, index) => ({
      ...entry(index + 1, 'a'.repeat(20000)),
      get allocationProbe() {
        copied();
        return true;
      },
    }));
    const retained = appendConsoleEntries([], rows);
    expect(copied).toHaveBeenCalledTimes(retained.length);
    expect(retained[0].sequence).toBe(3000 - retained.length + 1);
    expect(retained[retained.length - 1]?.sequence).toBe(3000);
    expect(rows[0].text).toHaveLength(20000);
  });
  it('preserves existing row identity and valid sequence order across a full incoming tail', () => {
    const previous = [entry(1), entry(2)];
    const next = appendConsoleEntries(previous, [entry(3), entry(2), entry(4)]);
    expect(next.map((row) => row.sequence)).toEqual([1, 2, 3, 4]);
    expect(next[0]).toBe(previous[0]);
    expect(next[1]).toBe(previous[1]);
    expect(previous).toHaveLength(2);
    const incoming = Array.from(
      { length: CONSOLE_ENTRY_LIMIT * 2 + 3 },
      (_, index) => entry(index + 3)
    );
    const full = appendConsoleEntries(previous, incoming);
    expect(full.map((row) => row.sequence)).toEqual(
      incoming.slice(-CONSOLE_ENTRY_LIMIT).map((row) => row.sequence)
    );
  });
  it('searches all retained rows independently of severity and rendered window', () => {
    const entries = [
      entry(1, 'Minecraft started'),
      entry(2, 'Missing MOD', 'warn'),
      entry(3, 'Critical MOD failure', 'error'),
    ];
    expect(
      filterConsoleEntries(entries, ' mod ', 'all').map((row) => row.sequence)
    ).toEqual([2, 3]);
    expect(
      filterConsoleEntries(entries, 'mod', 'error').map((row) => row.sequence)
    ).toEqual([3]);
  });
  it('normalizes retained text once across typing and polling without caching stale edits', () => {
    const rows = [
      entry(1, 'Minecraft started'),
      entry(2, 'Missing MOD', 'warn'),
    ];
    const lowercase = vi.spyOn(String.prototype, 'toLocaleLowerCase');
    try {
      for (const query of ['m', 'mo', 'mod'])
        filterConsoleEntries(rows, query, 'all');
      // Three queries and two log lines, rather than normalizing both lines per key.
      expect(lowercase).toHaveBeenCalledTimes(5);
      const appended = appendConsoleEntries(rows, [entry(3, 'New MOD')]);
      expect(filterConsoleEntries(appended, 'mod', 'all')).toEqual([
        rows[1],
        appended[2],
      ]);
      expect(lowercase).toHaveBeenCalledTimes(7);
      rows[0].text = 'Renamed MOD';
      expect(filterConsoleEntries(appended, 'renamed', 'all')).toEqual([
        rows[0],
      ]);
      expect(lowercase).toHaveBeenCalledTimes(9);
    } finally {
      lowercase.mockRestore();
    }
  });
  it('drops malformed or stale cursors instead of retaining invalid entries', () => {
    expect(
      appendConsoleEntries(
        [entry(4)],
        [entry(NaN), entry(-1), entry(2), entry(5)]
      )
    ).toEqual([entry(4), entry(5)]);
  });
});
