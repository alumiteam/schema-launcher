/** A passport is a record of observed setups, not a world or mod-file backup. */
export interface AdventurePassportRequest {
  instanceId: string;
  identityId?: string;
  gameDirectory: string;
  gameVersion: string;
  loader: string;
  loaderVersion: string;
}

export interface AdventureChapterRequest extends AdventurePassportRequest {
  note: string;
}

export interface AdventureMod {
  fileName: string;
  displayName: string;
  version: string;
  modId: string;
  enabled: boolean;
  size: number;
  modifiedAt: string;
  contentHash: string;
}

export interface AdventureSnapshot {
  gameVersion: string;
  loader: string;
  loaderVersion: string;
  fingerprint: string;
  mods: AdventureMod[];
}

export interface AdventureChapter {
  id: string;
  note: string;
  createdAt: string;
  snapshot: AdventureSnapshot;
}

export interface AdventureWorld {
  folderName: string;
  name: string;
  modifiedAt: string;
  latestBackupAt: string;
  backupCount: number;
  backupState: 'none' | 'current' | 'stale' | 'unknown';
}

export interface AdventurePassport {
  schemaVersion: 1;
  instanceId: string;
  firstObservedAt: string;
  current: AdventureSnapshot;
  chapters: AdventureChapter[];
  worlds: AdventureWorld[];
  warnings: string[];
  maxChapters: number;
  fingerprintMethod: 'sha256-sampled-v1';
}

export interface AdventureModChange {
  before: AdventureMod;
  after: AdventureMod;
  versionChanged: boolean;
  contentChanged: boolean;
  enabledChanged: boolean;
  fileRenamed: boolean;
}

export interface AdventureComparison {
  gameVersionChanged: boolean;
  loaderChanged: boolean;
  loaderVersionChanged: boolean;
  added: AdventureMod[];
  removed: AdventureMod[];
  changed: AdventureModChange[];
  hasChanges: boolean;
}

export function adventureLoaderName(
  loader: string,
  vanilla = 'Vanilla'
): string {
  const brands: Record<string, string> = {
    vanilla,
    fabric: 'Fabric',
    forge: 'Forge',
    quilt: 'Quilt',
    neoforge: 'NeoForge',
    liteloader: 'LiteLoader',
  };
  return brands[loader.trim().toLowerCase()] ?? loader;
}

function fileIdentity(mod: AdventureMod): string {
  return mod.fileName.replace(/\.disabled$/i, '').toLocaleLowerCase('en-US');
}

function sortedMods<T extends AdventureMod>(mods: T[]): T[] {
  return [...mods].sort((a, b) =>
    `${a.displayName}\0${a.fileName}`.localeCompare(
      `${b.displayName}\0${b.fileName}`
    )
  );
}

/** Pair unique mod IDs first. Ambiguous IDs only pair by their exact jar name. */
export function compareAdventureSnapshots(
  before: AdventureSnapshot,
  after: AdventureSnapshot
): AdventureComparison {
  const oldMods = [...before.mods];
  const newMods = [...after.mods];
  const oldRemaining = new Set(oldMods.map((_, index) => index));
  const newRemaining = new Set(newMods.map((_, index) => index));
  const pairs: [AdventureMod, AdventureMod][] = [];

  function pairUnique(identity: (mod: AdventureMod) => string) {
    const oldKeys = new Map<string, number[]>();
    const newKeys = new Map<string, number[]>();
    for (const index of oldRemaining) {
      const key = identity(oldMods[index]);
      if (key) oldKeys.set(key, [...(oldKeys.get(key) ?? []), index]);
    }
    for (const index of newRemaining) {
      const key = identity(newMods[index]);
      if (key) newKeys.set(key, [...(newKeys.get(key) ?? []), index]);
    }
    for (const [key, oldIndexes] of oldKeys) {
      const newIndexes = newKeys.get(key);
      if (oldIndexes.length !== 1 || newIndexes?.length !== 1) continue;
      const oldIndex = oldIndexes[0],
        newIndex = newIndexes[0];
      pairs.push([oldMods[oldIndex], newMods[newIndex]]);
      oldRemaining.delete(oldIndex);
      newRemaining.delete(newIndex);
    }
  }

  pairUnique((mod) => mod.modId.trim().toLocaleLowerCase('en-US'));
  pairUnique((mod) => mod.fileName);
  pairUnique(fileIdentity);

  const changed: AdventureModChange[] = pairs
    .map(([previous, current]) => ({
      before: previous,
      after: current,
      versionChanged: previous.version !== current.version,
      contentChanged:
        previous.size !== current.size ||
        (!!previous.contentHash &&
          !!current.contentHash &&
          previous.contentHash !== current.contentHash),
      enabledChanged: previous.enabled !== current.enabled,
      fileRenamed: fileIdentity(previous) !== fileIdentity(current),
    }))
    .filter(
      (change) =>
        change.versionChanged ||
        change.contentChanged ||
        change.enabledChanged ||
        change.fileRenamed
    )
    .sort((a, b) => a.after.displayName.localeCompare(b.after.displayName));

  const added = sortedMods([...newRemaining].map((index) => newMods[index]));
  const removed = sortedMods([...oldRemaining].map((index) => oldMods[index]));
  const gameVersionChanged = before.gameVersion !== after.gameVersion;
  const loaderChanged = before.loader !== after.loader;
  const loaderVersionChanged = before.loaderVersion !== after.loaderVersion;
  return {
    gameVersionChanged,
    loaderChanged,
    loaderVersionChanged,
    added,
    removed,
    changed,
    hasChanges:
      gameVersionChanged ||
      loaderChanged ||
      loaderVersionChanged ||
      added.length > 0 ||
      removed.length > 0 ||
      changed.length > 0,
  };
}

export interface AdventureEmblemCell {
  x: number;
  y: number;
  tone: number;
}

/** A deterministic, mirrored pixel seal. It is decoration, never an achievement. */
export function adventureEmblem(fingerprint: string): {
  cells: AdventureEmblemCell[];
  hue: number;
  code: string;
} {
  let seed = 2166136261;
  for (const character of fingerprint) {
    seed = Math.imul(seed ^ character.codePointAt(0)!, 16777619) >>> 0;
  }
  const hue = 110 + (seed % 90);
  const code = fingerprint
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 8)
    .toUpperCase();
  const cells: AdventureEmblemCell[] = [];
  let random = seed || 1;
  function next() {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return (random >>> 0) / 4294967296;
  }
  for (let row = 0; row < 11; row++) {
    for (let column = 0; column < 6; column++) {
      if (next() < 0.43) continue;
      const tone = Math.floor(next() * 3);
      cells.push({ x: 25 + column * 7, y: 21 + row * 7, tone });
      if (column !== 5)
        cells.push({ x: 25 + (10 - column) * 7, y: 21 + row * 7, tone });
    }
  }
  return { cells, hue, code };
}

/** Keep Unicode notes within the backend's rune limit without cutting emoji. */
export function limitAdventureNote(note: string, max = 240): string {
  return [...note].slice(0, Math.max(0, max)).join('');
}
