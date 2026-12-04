import { describe, expect, it } from 'vitest';
import {
  adventureEmblem,
  adventureLoaderName,
  compareAdventureSnapshots,
  limitAdventureNote,
  type AdventureMod,
  type AdventureSnapshot,
} from './adventure-passport';

const mod = (overrides: Partial<AdventureMod> = {}): AdventureMod => ({
  fileName: 'sodium-1.jar',
  displayName: 'Sodium',
  version: '1',
  modId: 'sodium',
  enabled: true,
  size: 200,
  modifiedAt: '2026-10-13T10:00:00Z',
  contentHash: 'hash-1',
  ...overrides,
});
const snapshot = (
  mods: AdventureMod[],
  overrides: Partial<AdventureSnapshot> = {}
): AdventureSnapshot => ({
  gameVersion: '1.21.1',
  loader: 'Fabric',
  loaderVersion: '0.16.0',
  fingerprint: 'abc',
  mods,
  ...overrides,
});

describe('adventure passport comparisons', () => {
  it('matches versioned jar replacements by stable mod ID', () => {
    const result = compareAdventureSnapshots(
      snapshot([mod()]),
      snapshot([
        mod({ fileName: 'sodium-2.jar', version: '2', contentHash: 'hash-2' }),
      ])
    );
    expect(result.added).toEqual([]);
    expect(result.removed).toEqual([]);
    expect(result.changed).toHaveLength(1);
    expect(result.changed[0]).toMatchObject({
      versionChanged: true,
      contentChanged: true,
      fileRenamed: true,
    });
  });

  it('recognizes disabled jars as a state change rather than a removed mod', () => {
    const result = compareAdventureSnapshots(
      snapshot([mod({ modId: '' })]),
      snapshot([
        mod({ modId: '', fileName: 'sodium-1.jar.disabled', enabled: false }),
      ])
    );
    expect(result.added).toEqual([]);
    expect(result.removed).toEqual([]);
    expect(result.changed).toHaveLength(1);
    expect(result.changed[0]).toMatchObject({
      enabledChanged: true,
      contentChanged: false,
      fileRenamed: false,
    });
  });

  it('does not invent pairing for duplicated mod IDs', () => {
    const before = snapshot([
      mod({ fileName: 'a.jar' }),
      mod({ fileName: 'b.jar' }),
    ]);
    const after = snapshot([
      mod({ fileName: 'b.jar' }),
      mod({ fileName: 'c.jar' }),
    ]);
    const result = compareAdventureSnapshots(before, after);
    expect(result.added.map((item) => item.fileName)).toEqual(['c.jar']);
    expect(result.removed.map((item) => item.fileName)).toEqual(['a.jar']);
    expect(result.changed).toEqual([]);
  });

  it('keeps duplicate enabled and disabled jar inventories unchanged', () => {
    const original = snapshot([
      mod(),
      mod({ fileName: 'sodium-1.jar.disabled', enabled: false }),
    ]);
    const result = compareAdventureSnapshots(
      original,
      structuredClone(original)
    );
    expect(result.hasChanges).toBe(false);
    expect(result.added).toEqual([]);
    expect(result.removed).toEqual([]);
  });

  it('detects a file size difference when a sampled hash is unavailable', () => {
    const result = compareAdventureSnapshots(
      snapshot([mod({ contentHash: '' })]),
      snapshot([mod({ contentHash: '', size: 900 })])
    );
    expect(result.changed[0].contentChanged).toBe(true);
  });

  it('ignores filesystem timestamps and display labels when content is unchanged', () => {
    const result = compareAdventureSnapshots(
      snapshot([mod()]),
      snapshot([
        mod({
          modifiedAt: '2026-10-14T12:00:00Z',
          displayName: 'A friendly mod',
        }),
      ])
    );
    expect(result.hasChanges).toBe(false);
  });

  it('reports changed files even if a mod keeps the same version', () => {
    const result = compareAdventureSnapshots(
      snapshot([mod()]),
      snapshot([mod({ contentHash: 'different' })], {
        gameVersion: '1.21.2',
        loaderVersion: '0.17.0',
      })
    );
    expect(result.hasChanges).toBe(true);
    expect(result.changed[0].contentChanged).toBe(true);
    expect(result.changed[0].versionChanged).toBe(false);
    expect(result.gameVersionChanged).toBe(true);
    expect(result.loaderVersionChanged).toBe(true);
  });

  it('does not modify snapshots while sorting added and removed mods', () => {
    const before = snapshot([
      mod({ modId: 'z', displayName: 'Zulu', fileName: 'z.jar' }),
      mod({ modId: 'a', displayName: 'Alpha', fileName: 'a.jar' }),
    ]);
    const copy = structuredClone(before);
    const result = compareAdventureSnapshots(before, snapshot([]));
    expect(result.removed.map((item) => item.displayName)).toEqual([
      'Alpha',
      'Zulu',
    ]);
    expect(before).toEqual(copy);
  });
});

describe('adventure passport identity and notes', () => {
  it('preserves loader brands and localizes Vanilla consistently', () => {
    expect(
      ['fabric', 'forge', 'quilt', 'neoforge', 'liteloader'].map((loader) =>
        adventureLoaderName(loader)
      )
    ).toEqual(['Fabric', 'Forge', 'Quilt', 'NeoForge', 'LiteLoader']);
    expect(adventureLoaderName('Vanilla', 'Без модов')).toBe('Без модов');
    expect(adventureLoaderName('custom-loader')).toBe('custom-loader');
  });

  it('creates a stable mirrored seal from the same fingerprint', () => {
    const result = adventureEmblem('abc0123def456');
    expect(adventureEmblem('abc0123def456')).toEqual(result);
    expect(result.code).toBe('ABC0123D');
    expect(result.cells.length).toBeGreaterThan(0);
    for (const cell of result.cells) {
      expect(result.cells).toContainEqual({ ...cell, x: 120 - cell.x });
      expect(cell.tone).toBeGreaterThanOrEqual(0);
      expect(cell.tone).toBeLessThan(3);
    }
    expect(adventureEmblem('different').cells).not.toEqual(result.cells);
  });

  it('limits notes by Unicode code points, retaining complete emoji', () => {
    expect(limitAdventureNote('a😀б🙂', 3)).toBe('a😀б');
    expect([...limitAdventureNote('😀'.repeat(300))]).toHaveLength(240);
    expect(limitAdventureNote('hello', 0)).toBe('');
  });
});
