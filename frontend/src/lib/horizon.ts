export interface HorizonWorldEntry {
  folderName: string;
  name: string;
  modifiedAt: string;
}

export interface HorizonInstalledBuild {
  id: string;
  label: string;
  mcVersion: string;
  javaMajor: number;
  prepared: boolean;
}

export interface HorizonReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
}

export interface HorizonReleaseInfo {
  buildId: string;
  tag: string;
  title: string;
  nightly: boolean;
  publishedAt: string;
  commitSha: string;
  htmlUrl: string;
  asset: HorizonReleaseAsset;
}

export interface HorizonStatus {
  gameDir: string;
  resourcesDir: string;
  minecraftDir: string;
  minecraftHasVersion: boolean;
  installedBuilds: HorizonInstalledBuild[];
  worlds: HorizonWorldEntry[];
  running: boolean;
  pid?: number;
  activeAction: string;
  platformAssetName: string;
  logs: string[];
}

export interface HorizonContentFile {
  name: string;
  stored: boolean;
  size: number;
}

export interface HorizonLaunchRequest {
  buildId: string;
  gameDir: string;
  quickPlay: string;
  fullscreen: boolean;
  accountId: string;
  username: string;
}

export interface HorizonPrepareRequest {
  buildId: string;
  minecraftDir: string;
  schemaMcDir: string;
  accountId: string;
  username: string;
}

export interface HorizonPrepareProgress {
  message: string;
  fraction?: number;
}

export interface HorizonLogEvent {
  line: string;
  stream: string;
}

export interface HorizonExitEvent {
  action: string;
  exitCode: number;
  stoppedByUser: boolean;
}

export interface HorizonPreferences {
  selectedBuildId: string;
  gameDir: string;
  mcDir: string;
  quickPlay: string;
  fullscreen: boolean;
}

export function createDefaultHorizonPreferences(): HorizonPreferences {
  return {
    selectedBuildId: '',
    gameDir: '',
    mcDir: '',
    quickPlay: '',
    fullscreen: false,
  };
}

export function normalizeHorizonPreferences(raw: unknown): HorizonPreferences {
  const defaults = createDefaultHorizonPreferences();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const obj = raw as Record<string, unknown>;
  const legacyQuick =
    typeof obj.server === 'string' && obj.server.trim()
      ? obj.server.trim()
      : typeof obj.world === 'string'
        ? obj.world.trim()
        : '';
  return {
    selectedBuildId:
      typeof obj.selectedBuildId === 'string'
        ? obj.selectedBuildId.trim()
        : typeof obj.version === 'string'
          ? obj.version.trim()
          : '',
    gameDir:
      typeof obj.gameDir === 'string'
        ? obj.gameDir.trim()
        : typeof obj.homeDir === 'string'
          ? obj.homeDir.trim()
          : '',
    mcDir: typeof obj.mcDir === 'string' ? obj.mcDir.trim() : '',
    quickPlay:
      typeof obj.quickPlay === 'string' ? obj.quickPlay.trim() : legacyQuick,
    fullscreen: obj.fullscreen === true,
  };
}

export function formatHorizonBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatHorizonDate(iso: string): string {
  const trimmed = iso.trim();
  if (!trimmed) return '';
  const datePart = trimmed.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : trimmed;
}

export function createHorizonReleaseCache() {
  let cached: { releases: HorizonReleaseInfo[]; expires: number } | undefined;
  let pending: Promise<HorizonReleaseInfo[]> | undefined;

  return (fetch: () => Promise<HorizonReleaseInfo[]>, refresh = false) => {
    if (pending) return pending;
    if (!refresh && cached && Date.now() < cached.expires)
      return Promise.resolve(cached.releases);

    pending = fetch()
      .then((releases) => {
        cached = { releases, expires: Date.now() + 5 * 60_000 };
        return releases;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}
