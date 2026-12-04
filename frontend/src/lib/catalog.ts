import { readBoundedResponse } from './bounded-response';
import type { Loader } from './model';
import type { BlockIconId } from './block-icons';
import type { LoaderVersion, MinecraftCatalog, NativeApp } from './native';

export const MINECRAFT_MANIFEST_URL =
  'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const FABRIC_META_URL = 'https://meta.fabricmc.net/v2/versions/loader/';
const FORGE_METADATA_URL =
  'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml';
export const LITELOADER_VERSIONS_URL =
  'https://dl.liteloader.com/versions/versions.json';
export const CATALOG_CACHE_KEY = 'schema-launcher-version-catalog-v1';
const CACHE_MAX_AGE = 15 * 60 * 1000;
const LOADER_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+\-]{0,180}$/;
const GAME_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._+\-]{0,180}$/;

function safeIdentifier(value: unknown, game = false): value is string {
  return (
    typeof value === 'string' &&
    (game ? GAME_VERSION_PATTERN : LOADER_VERSION_PATTERN).test(value) &&
    value.trim() === value &&
    !value.endsWith('.')
  );
}

function stableLoader(version: string): boolean {
  return !version.includes('-');
}

function compareIdentifiers(left: string, right: string): number {
  const numeric = /^\d+$/;
  const a = left.split('.'),
    b = right.split('.');
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    let first = a[index],
      second = b[index];
    const firstNumeric = numeric.test(first),
      secondNumeric = numeric.test(second);
    if (firstNumeric && secondNumeric) {
      first = first.replace(/^0+/, '');
      second = second.replace(/^0+/, '');
      if (first.length !== second.length) return first.length - second.length;
    } else if (firstNumeric !== secondNumeric) {
      return firstNumeric ? -1 : 1;
    }
    if (first !== second) return first > second ? 1 : -1;
  }
  return a.length - b.length;
}

/** Use release/prerelease precedence before numeric build revisions. */
function compareLoaderVersions(left: string, right: string): number {
  const [aVersion, aBuild = ''] = left.split('+');
  const [bVersion, bBuild = ''] = right.split('+');
  const aDash = aVersion.indexOf('-'),
    bDash = bVersion.indexOf('-');
  const aCore = aDash === -1 ? aVersion : aVersion.slice(0, aDash);
  const bCore = bDash === -1 ? bVersion : bVersion.slice(0, bDash);
  const core = compareIdentifiers(aCore, bCore);
  if (core) return core;
  const aPre = aDash === -1 ? '' : aVersion.slice(aDash + 1);
  const bPre = bDash === -1 ? '' : bVersion.slice(bDash + 1);
  if (Boolean(aPre) !== Boolean(bPre)) return aPre ? -1 : 1;
  const prerelease = compareIdentifiers(aPre, bPre);
  if (prerelease) return prerelease;
  const build = compareIdentifiers(aBuild, bBuild);
  return build || (left === right ? 0 : left > right ? 1 : -1);
}

type CatalogNative = Pick<
  NativeApp,
  'FetchMinecraftVersions' | 'GetLoaderVersions'
> &
  Partial<Pick<NativeApp, 'GetLoaderMinecraftVersions'>>;
type StorageReader = Pick<Storage, 'getItem' | 'setItem'>;

export interface InstallerDraft {
  name: string;
  icon?: BlockIconId;
  iconImage?: string;
  useCatalogIcon?: boolean;
  version: string;
  loader: Loader;
  loaderVersion: string;
}

export type CatalogResult = MinecraftCatalog & { offline?: boolean };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function previewStorage(): StorageReader | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Only official manifest data supplies choices; a saved user configuration is not a catalog. */
export function parseMinecraftManifest(raw: unknown): MinecraftCatalog {
  if (!record(raw) || !record(raw.latest) || !Array.isArray(raw.versions))
    throw new Error('catalog.invalid');
  const seen = new Set<string>();
  const versions: MinecraftCatalog['versions'] = [];
  for (const version of raw.versions) {
    if (
      !record(version) ||
      typeof version.id !== 'string' ||
      !version.id.trim() ||
      seen.has(version.id) ||
      !['release', 'snapshot', 'old_beta', 'old_alpha'].includes(
        version.type as string
      ) ||
      typeof version.releaseTime !== 'string'
    )
      continue;
    seen.add(version.id);
    versions.push({
      id: version.id,
      type: version.type as MinecraftCatalog['versions'][number]['type'],
      releaseTime: version.releaseTime,
      ...(typeof version.url === 'string' ? { url: version.url } : {}),
    });
  }
  if (
    !versions.length ||
    typeof raw.latest.release !== 'string' ||
    typeof raw.latest.snapshot !== 'string' ||
    !seen.has(raw.latest.release) ||
    !seen.has(raw.latest.snapshot)
  )
    throw new Error('catalog.invalid');
  return {
    latestRelease: raw.latest.release,
    latestSnapshot: raw.latest.snapshot,
    versions,
    cached: false,
  };
}

function readCache(
  storage: StorageReader | null
): { data: MinecraftCatalog; savedAt: number } | null {
  try {
    const json = storage?.getItem(CATALOG_CACHE_KEY);
    if (!json) return null;
    const cached: unknown = JSON.parse(json);
    if (
      !record(cached) ||
      !record(cached.data) ||
      typeof cached.savedAt !== 'number'
    )
      return null;
    // Reuse the same validation for cached and freshly received manifests.
    const data = parseMinecraftManifest({
      latest: {
        release: cached.data.latestRelease,
        snapshot: cached.data.latestSnapshot,
      },
      versions: cached.data.versions,
    });
    return { data: { ...data, cached: true }, savedAt: cached.savedAt };
  } catch {
    return null;
  }
}

async function remoteText(url: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 20000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('catalog.unavailable');
    return await readBoundedResponse(response, 8 * 1024 * 1024, 'catalog.invalid');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

export async function fetchMinecraftCatalog(
  native?: CatalogNative,
  force = false,
  signal?: AbortSignal,
  storage: StorageReader | null = previewStorage()
): Promise<CatalogResult> {
  if (native) return native.FetchMinecraftVersions(force);
  const cache = readCache(storage);
  if (!force && cache && Date.now() - cache.savedAt < CACHE_MAX_AGE)
    return cache.data;
  try {
    const data = parseMinecraftManifest(
      JSON.parse(await remoteText(MINECRAFT_MANIFEST_URL, signal))
    );
    try {
      storage?.setItem(
        CATALOG_CACHE_KEY,
        JSON.stringify({ data, savedAt: Date.now() })
      );
    } catch {
      /* A disabled preview cache must not hide the live catalog. */
    }
    return data;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (cache) return { ...cache.data, offline: true };
    throw error;
  }
}

export function parseFabricLoaders(raw: unknown): LoaderVersion[] {
  if (!Array.isArray(raw)) throw new Error('loader.invalid');
  const seen = new Set<string>();
  const versions = raw.flatMap((entry) => {
    if (
      !record(entry) ||
      !record(entry.loader) ||
      !safeIdentifier(entry.loader.version)
    )
      throw new Error('loader.invalid');
    if (seen.has(entry.loader.version)) return [];
    seen.add(entry.loader.version);
    return [
      { version: entry.loader.version, stable: entry.loader.stable === true },
    ];
  });
  if (raw.length && !versions.length) throw new Error('loader.invalid');
  return versions;
}

export function parseForgeLoaders(
  xml: string,
  gameVersion: string
): LoaderVersion[] {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (
    document.querySelector('parsererror') ||
    !document.querySelector('metadata > versioning > versions')
  )
    throw new Error('loader.invalid');
  const prefix = `${gameVersion}-`;
  const versions = new Set<string>();
  for (const node of document.querySelectorAll(
    'metadata > versioning > versions > version'
  )) {
    const fullVersion = node.textContent?.trim() ?? '';
    if (fullVersion.startsWith(prefix)) {
      const version = fullVersion.slice(prefix.length);
      if (!safeIdentifier(version)) throw new Error('loader.invalid');
      versions.add(version);
    }
  }
  // Forge metadata is ascending; compare components rather than string ordering.
  return [...versions]
    .sort((a, b) => compareLoaderVersions(b, a))
    .map((version) => ({ version, stable: false }));
}

function parseLiteLoaderCatalog(raw: unknown): Map<string, LoaderVersion[]> {
  if (!record(raw) || !record(raw.versions)) throw new Error('loader.invalid');
  const catalog = new Map<string, LoaderVersion[]>();
  for (const [game, data] of Object.entries(raw.versions)) {
    if (!safeIdentifier(game, true) || !record(data))
      throw new Error('loader.invalid');
    const builds = new Map<string, LoaderVersion & { timestamp: number }>();
    for (const stream of ['artefacts', 'snapshots'] as const) {
      const group = data[stream];
      if (group === undefined) continue;
      if (!record(group)) throw new Error('loader.invalid');
      const artifacts = group['com.mumfrey:liteloader'];
      if (!record(artifacts)) throw new Error('loader.invalid');
      // The alias can use a canonical filename different from older entries.
      const entries = [
        ...(artifacts.latest === undefined ? [] : [artifacts.latest]),
        ...Object.entries(artifacts)
          .filter(([key]) => key !== 'latest')
          .map(([, value]) => value),
      ];
      for (const entry of entries) {
        if (
          !record(entry) ||
          !safeIdentifier(entry.version) ||
          (entry.build !== undefined && !safeIdentifier(entry.build))
        )
          throw new Error('loader.invalid');
        const version = (entry.build ?? entry.version) as string;
        const timestamp =
          entry.timestamp === undefined
            ? 0
            : typeof entry.timestamp === 'number'
              ? entry.timestamp
              : typeof entry.timestamp === 'string' &&
                  /^\d+$/.test(entry.timestamp)
                ? Number(entry.timestamp)
                : NaN;
        if (!Number.isSafeInteger(timestamp) || timestamp < 0)
          throw new Error('loader.invalid');
        if (builds.has(version)) continue;
        builds.set(version, {
          version,
          stable: stream === 'artefacts',
          timestamp,
        });
      }
    }
    if (builds.size)
      catalog.set(
        game,
        [...builds.values()]
          .sort(
            (a, b) =>
              Number(b.stable) - Number(a.stable) ||
              b.timestamp - a.timestamp ||
              compareLoaderVersions(b.version, a.version)
          )
          .map(({ version, stable }) => ({ version, stable }))
      );
  }
  return catalog;
}

async function liteLoaderCatalog(
  signal?: AbortSignal
): Promise<Map<string, LoaderVersion[]>> {
  return parseLiteLoaderCatalog(
    JSON.parse(await remoteText(LITELOADER_VERSIONS_URL, signal))
  );
}

export async function fetchLoaderVersions(
  gameVersion: string,
  loader: Loader,
  native?: CatalogNative,
  signal?: AbortSignal
): Promise<LoaderVersion[]> {
  if (loader === 'Vanilla') return [];
  if (!safeIdentifier(gameVersion, true)) throw new Error('loader.invalid');
  if (loader === 'Forge' && isLegacyForgeVersion(gameVersion)) return [];
  if (native) return native.GetLoaderVersions(gameVersion, loader);
  if (loader === 'LiteLoader')
    return (await liteLoaderCatalog(signal)).get(gameVersion) ?? [];
  if (loader === 'Quilt') {
    const versions = parseFabricLoaders(
      JSON.parse(
        await remoteText(
          `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(gameVersion)}`,
          signal
        )
      )
    );
    return versions
      .map((item) => ({ ...item, stable: stableLoader(item.version) }))
      .sort((a, b) => compareLoaderVersions(b.version, a.version));
  }
  if (loader === 'NeoForge') {
    const versions = await neoForgeCatalog(gameVersion === '1.20.1', signal);
    return [...new Set(versions)]
      .filter((version) => neoForgeGameVersion(version) === gameVersion)
      .map((version) => {
        const build =
          gameVersion === '1.20.1' ? version.slice('1.20.1-'.length) : version;
        return { version: build, stable: stableLoader(build) };
      })
      .sort((a, b) => compareLoaderVersions(b.version, a.version));
  }
  if (loader === 'Fabric') {
    return parseFabricLoaders(
      JSON.parse(
        await remoteText(
          `${FABRIC_META_URL}${encodeURIComponent(gameVersion)}`,
          signal
        )
      )
    );
  }
  return parseForgeLoaders(
    await remoteText(FORGE_METADATA_URL, signal),
    gameVersion
  );
}

export function neoForgeGameVersion(build: string): string {
  if (!safeIdentifier(build)) return '';
  if (build.startsWith('1.20.1-'))
    return safeIdentifier(build.slice('1.20.1-'.length)) ? '1.20.1' : '';
  const special = /^0\.(\d+w\d+[A-Za-z]+)\.\d+(?:-[A-Za-z0-9.]+)?$/.exec(build);
  if (special) return special[1];
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([A-Za-z0-9.]+))?(?:\+([A-Za-z0-9.\-]+))?$/.exec(
      build
    );
  if (!match) return '';
  const [, major, minor, patch, fourth, , tag] = match;
  let game = '';
  if (Number(major) >= 26 && fourth !== undefined) {
    game = `${Number(major)}.${Number(minor)}${Number(patch) ? `.${Number(patch)}` : ''}`;
  } else if (
    Number(major) >= 20 &&
    Number(major) < 26 &&
    fourth === undefined
  ) {
    if (Number(major) === 20 && Number(minor) < 2) return '';
    game = `1.${Number(major)}${Number(minor) ? `.${Number(minor)}` : ''}`;
  } else return '';
  if (tag) {
    if (Number(major) < 26 || !/^(snapshot|pre|rc)-\d+$/.test(tag)) return '';
    game += `-${tag}`;
  }
  return game;
}

async function neoForgeCatalog(
  legacy: boolean,
  signal?: AbortSignal
): Promise<string[]> {
  const raw: unknown = JSON.parse(
    await remoteText(
      `https://maven.neoforged.net/api/maven/versions/releases/net%2Fneoforged%2F${legacy ? 'forge' : 'neoforge'}`,
      signal
    )
  );
  if (!record(raw) || !Array.isArray(raw.versions))
    throw new Error('loader.invalid');
  if (raw.versions.some((value) => !safeIdentifier(value)))
    throw new Error('loader.invalid');
  return raw.versions as string[];
}

export async function fetchSupportedMinecraftVersions(
  loader: Loader,
  native?: CatalogNative,
  signal?: AbortSignal
): Promise<string[] | null> {
  if (loader === 'Vanilla') return null;
  if (native?.GetLoaderMinecraftVersions)
    return native.GetLoaderMinecraftVersions(loader);
  if (loader === 'LiteLoader')
    return [...(await liteLoaderCatalog(signal)).keys()];
  if (loader === 'Fabric' || loader === 'Quilt') {
    const raw: unknown = JSON.parse(
      await remoteText(
        loader === 'Fabric'
          ? 'https://meta.fabricmc.net/v2/versions/game'
          : 'https://meta.quiltmc.org/v3/versions/game',
        signal
      )
    );
    if (!Array.isArray(raw)) throw new Error('loader.invalid');
    const games = raw.map((entry) => {
      if (!record(entry) || !safeIdentifier(entry.version, true))
        throw new Error('loader.invalid');
      return entry.version;
    });
    return [...new Set(games)];
  }
  if (loader === 'NeoForge') {
    const [current, legacy] = await Promise.all([
      neoForgeCatalog(false, signal),
      neoForgeCatalog(true, signal),
    ]);
    return [
      ...new Set(
        [...current, ...legacy].map(neoForgeGameVersion).filter(Boolean)
      ),
    ];
  }
  const xml = new DOMParser().parseFromString(
    await remoteText(FORGE_METADATA_URL, signal),
    'application/xml'
  );
  if (
    xml.querySelector('parsererror') ||
    !xml.querySelector('metadata > versioning > versions')
  )
    throw new Error('loader.invalid');
  return [
    ...new Set(
      [...xml.querySelectorAll('metadata > versioning > versions > version')]
        .map((node) => node.textContent?.split('-')[0] ?? '')
        .filter(
          (game) => /^\d+(\.\d+)*$/.test(game) && !isLegacyForgeVersion(game)
        )
    ),
  ];
}

/** Match the desktop installer's support boundary before requesting Maven data. */
export function isLegacyForgeVersion(gameVersion: string): boolean {
  const [major, minor] = gameVersion.split('.');
  return major === '1' && /^[+-]?\d+$/.test(minor ?? '') && Number(minor) < 13;
}
