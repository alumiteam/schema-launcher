import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CATALOG_CACHE_KEY,
  MINECRAFT_MANIFEST_URL,
  LITELOADER_VERSIONS_URL,
  fetchMinecraftCatalog,
  fetchLoaderVersions,
  fetchSupportedMinecraftVersions,
  isLegacyForgeVersion,
  parseFabricLoaders,
  parseMinecraftManifest,
  neoForgeGameVersion,
} from './catalog';
import type { NativeApp } from './native';

const manifest = {
  latest: { release: '1.21.1', snapshot: '24w33a' },
  versions: [
    { id: '24w33a', type: 'snapshot', releaseTime: '2024-08-14T12:00:00Z' },
    { id: '1.21.1', type: 'release', releaseTime: '2024-08-08T12:00:00Z' },
    { id: 'b1.7.3', type: 'old_beta', releaseTime: '2011-07-08T12:00:00Z' },
  ],
};

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('official Minecraft catalog', () => {
  it('normalizes official versions and latest pointers without inventing entries', () => {
    const data = parseMinecraftManifest(manifest);
    expect(data.latestRelease).toBe('1.21.1');
    expect(data.latestSnapshot).toBe('24w33a');
    expect(data.versions.map((version) => version.id)).toEqual([
      '24w33a',
      '1.21.1',
      'b1.7.3',
    ]);
    expect(() =>
      parseMinecraftManifest({ latest: manifest.latest, versions: [] })
    ).toThrow('catalog.invalid');
    expect(() =>
      parseMinecraftManifest({
        ...manifest,
        latest: { release: 'invented', snapshot: '24w33a' },
      })
    ).toThrow('catalog.invalid');
  });

  it('fetches the real manifest URL, caches it and reuses the valid cache', async () => {
    const storage = memoryStorage();
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(manifest)));
    vi.stubGlobal('fetch', fetch);
    const live = await fetchMinecraftCatalog(
      undefined,
      false,
      undefined,
      storage
    );
    expect(live.cached).toBe(false);
    expect(fetch.mock.calls[0][0]).toBe(MINECRAFT_MANIFEST_URL);
    expect(storage.getItem(CATALOG_CACHE_KEY)).not.toBeNull();
    const cached = await fetchMinecraftCatalog(
      undefined,
      false,
      undefined,
      storage
    );
    expect(cached.cached).toBe(true);
    expect(cached.offline).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses a validated saved catalog offline and keeps cancellation distinct', async () => {
    const storage = memoryStorage();
    storage.setItem(
      CATALOG_CACHE_KEY,
      JSON.stringify({ data: parseMinecraftManifest(manifest), savedAt: 0 })
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Network unavailable'))
    );
    const offline = await fetchMinecraftCatalog(
      undefined,
      true,
      undefined,
      storage
    );
    expect(offline.cached).toBe(true);
    expect(offline.offline).toBe(true);
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchMinecraftCatalog(undefined, true, controller.signal, storage)
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reports unavailable catalogs instead of replacing them with a hardcoded list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Network unavailable'))
    );
    await expect(
      fetchMinecraftCatalog(undefined, true, undefined, memoryStorage())
    ).rejects.toThrow();
  });

  it('delegates desktop catalog and compatibility lookups to native desktop', async () => {
    const native: Pick<
      NativeApp,
      'FetchMinecraftVersions' | 'GetLoaderVersions'
    > = {
      FetchMinecraftVersions: vi
        .fn()
        .mockResolvedValue(parseMinecraftManifest(manifest)),
      GetLoaderVersions: vi
        .fn()
        .mockResolvedValue([{ version: '0.16.0', stable: true }]),
    };
    await fetchMinecraftCatalog(native, true);
    expect(native.FetchMinecraftVersions).toHaveBeenCalledWith(true);
    await fetchLoaderVersions('1.21.1', 'Fabric', native);
    expect(native.GetLoaderVersions).toHaveBeenCalledWith('1.21.1', 'Fabric');
  });
});

describe('compatible Fabric versions', () => {
  it('keeps official order/stability, removes duplicates and handles incompatibility', () => {
    expect(
      parseFabricLoaders([
        { loader: { version: '0.16.0', stable: true } },
        { loader: { version: '0.15.11', stable: false } },
        { loader: { version: '0.16.0', stable: true } },
      ])
    ).toEqual([
      { version: '0.16.0', stable: true },
      { version: '0.15.11', stable: false },
    ]);
    expect(parseFabricLoaders([])).toEqual([]);
    expect(() => parseFabricLoaders([{ loader: { version: null } }])).toThrow(
      'loader.invalid'
    );
    expect(() =>
      parseFabricLoaders([
        { loader: { version: '0.16.0' } },
        { loader: { version: '../escape' } },
      ])
    ).toThrow('loader.invalid');
  });

  it('encodes Minecraft version identifiers when querying Fabric Meta', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify([{ loader: { version: '0.16.0', stable: true } }])
        )
      );
    vi.stubGlobal('fetch', fetch);
    await fetchLoaderVersions('1.21 Pre-Release 1', 'Fabric');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://meta.fabricmc.net/v2/versions/loader/1.21%20Pre-Release%201'
    );
  });
});

describe('supported Forge versions', () => {
  it('matches the desktop support boundary without requesting legacy metadata', async () => {
    expect(isLegacyForgeVersion('1.12.2')).toBe(true);
    expect(isLegacyForgeVersion('1.13')).toBe(false);
    expect(isLegacyForgeVersion('1.21.1')).toBe(false);
    expect(isLegacyForgeVersion('26.1')).toBe(false);
    expect(isLegacyForgeVersion('24w33a')).toBe(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await fetchLoaderVersions('1.12.2', 'Forge')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('LiteLoader official catalog', () => {
  const snapshot = {
    version: '1.12.2-SNAPSHOT',
    build: '1.12.2-SNAPSHOT-r4CC2BB0-b4-4',
    timestamp: '1511880271',
  };
  const catalog = {
    versions: {
      '1.12.2': {
        snapshots: {
          libraries: [{ name: 'net.minecraft:launchwrapper:1.12' }],
          'com.mumfrey:liteloader': {
            hash: snapshot,
            latest: snapshot,
          },
        },
      },
      '1.10.2': {
        artefacts: {
          'com.mumfrey:liteloader': {
            latest: { version: '1.10.2', timestamp: '1479473570' },
          },
        },
        snapshots: {
          'com.mumfrey:liteloader': {
            latest: {
              version: '1.10.2-SNAPSHOT',
              build: '1.10.2-SNAPSHOT-rE85C8AE-b11-11',
              timestamp: '1485987183',
            },
          },
        },
      },
      '1.7.10': {
        artefacts: {
          'com.mumfrey:liteloader': {
            old: { version: '1.7.10_03', timestamp: '1407687918' },
            latest: { version: '1.7.10_04', timestamp: '1414368553' },
          },
        },
      },
      '1.21.1': { dev: {} },
    },
  };

  it('filters supported games and distinguishes snapshot builds from releases', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response(JSON.stringify(catalog)))
      );
    vi.stubGlobal('fetch', fetch);
    expect(await fetchSupportedMinecraftVersions('LiteLoader')).toEqual([
      '1.12.2',
      '1.10.2',
      '1.7.10',
    ]);
    expect(await fetchLoaderVersions('1.12.2', 'LiteLoader')).toEqual([
      { version: snapshot.build, stable: false },
    ]);
    expect(await fetchLoaderVersions('1.10.2', 'LiteLoader')).toEqual([
      { version: '1.10.2', stable: true },
      { version: '1.10.2-SNAPSHOT-rE85C8AE-b11-11', stable: false },
    ]);
    expect(await fetchLoaderVersions('1.7.10', 'LiteLoader')).toEqual([
      { version: '1.7.10_04', stable: true },
      { version: '1.7.10_03', stable: true },
    ]);
    expect(await fetchLoaderVersions('1.21.1', 'LiteLoader')).toEqual([]);
    expect(
      fetch.mock.calls.every(([url]) => url === LITELOADER_VERSIONS_URL)
    ).toBe(true);
  });

  it.each([
    null,
    { versions: [] },
    { versions: { '../escape': {} } },
    { versions: { '1.12.2': { snapshots: [] } } },
    { versions: { '1.12.2': { snapshots: { 'com.mumfrey:liteloader': [] } } } },
    {
      versions: {
        '1.12.2': {
          snapshots: {
            'com.mumfrey:liteloader': {
              latest: { ...snapshot, build: '../escape' },
            },
          },
        },
      },
    },
  ])('rejects invalid or unsafe LiteLoader metadata %j', async (data) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(new Response(JSON.stringify(data)))
        )
    );
    await expect(fetchLoaderVersions('1.12.2', 'LiteLoader')).rejects.toThrow(
      'loader.invalid'
    );
    await expect(fetchSupportedMinecraftVersions('LiteLoader')).rejects.toThrow(
      'loader.invalid'
    );
  });

  it.each(['invalid', '-1', -1, 1.5, null, true])(
    'rejects a present invalid LiteLoader timestamp %j',
    async (timestamp) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              versions: {
                '1.12.2': {
                  snapshots: {
                    'com.mumfrey:liteloader': {
                      latest: { ...snapshot, timestamp },
                    },
                  },
                },
              },
            })
          )
        )
      );
      await expect(fetchLoaderVersions('1.12.2', 'LiteLoader')).rejects.toThrow(
        'loader.invalid'
      );
    }
  );

  it('delegates LiteLoader build and game lookups to the desktop backend', async () => {
    const native = {
      FetchMinecraftVersions: vi.fn(),
      GetLoaderVersions: vi
        .fn()
        .mockResolvedValue([{ version: snapshot.build, stable: false }]),
      GetLoaderMinecraftVersions: vi.fn().mockResolvedValue(['1.12.2']),
    };
    expect(await fetchSupportedMinecraftVersions('LiteLoader', native)).toEqual(
      ['1.12.2']
    );
    expect(await fetchLoaderVersions('1.12.2', 'LiteLoader', native)).toEqual([
      { version: snapshot.build, stable: false },
    ]);
    expect(native.GetLoaderMinecraftVersions).toHaveBeenCalledWith(
      'LiteLoader'
    );
    expect(native.GetLoaderVersions).toHaveBeenCalledWith(
      '1.12.2',
      'LiteLoader'
    );
  });
});

describe('NeoForge compatibility mapping', () => {
  it.each([
    ['1.20.1-47.1.106', '1.20.1'],
    ['20.2.86', '1.20.2'],
    ['21.0.167', '1.21'],
    ['21.11.5-beta', '1.21.11'],
    ['26.1.0.10-beta', '26.1'],
    ['26.1.2.94', '26.1.2'],
    ['26.1.0.0-alpha.1+snapshot-1', '26.1-snapshot-1'],
    ['26.1.0.0-alpha.15+pre-3', '26.1-pre-3'],
    ['0.25w14craftmine.3-beta', '25w14craftmine'],
  ])('maps official build %s to its game version %s', (build, game) => {
    expect(neoForgeGameVersion(build)).toBe(game);
  });

  it.each([
    '../escape',
    '20.1.8',
    '26.1.10',
    '21.1.0.10',
    '26.1.0.0-alpha.1+unknown',
    '21.1.220+snapshot-1',
    '1.20.1-',
    'not-a-version',
  ])('does not assign an ambiguous build %s to a release', (build) => {
    expect(neoForgeGameVersion(build)).toBe('');
  });

  it('shows only compatible modern builds and keeps prereleases distinguishable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              versions: [
                '21.1.9',
                '21.1.220-beta',
                '21.0.167',
                '21.1.219',
                '26.1.0.10-beta',
                '26.1.0.0-alpha.1+snapshot-1',
              ],
            })
          )
        )
      )
    );
    expect(await fetchLoaderVersions('1.21.1', 'NeoForge')).toEqual([
      { version: '21.1.220-beta', stable: false },
      { version: '21.1.219', stable: true },
      { version: '21.1.9', stable: true },
    ]);
    expect(await fetchLoaderVersions('26.1-snapshot-1', 'NeoForge')).toEqual([
      { version: '26.1.0.0-alpha.1+snapshot-1', stable: false },
    ]);
    expect(await fetchLoaderVersions('1.19.4', 'NeoForge')).toEqual([]);
  });

  it('uses the separate legacy artifact for 1.20.1 and normalizes selected loader builds', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          versions: ['1.20.1-47.1.106', '1.20.1-47.1.9', '1.20.2-48.0.1'],
        })
      )
    );
    vi.stubGlobal('fetch', fetch);
    expect(await fetchLoaderVersions('1.20.1', 'NeoForge')).toEqual([
      { version: '47.1.106', stable: true },
      { version: '47.1.9', stable: true },
    ]);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://maven.neoforged.net/api/maven/versions/releases/net%2Fneoforged%2Fforge'
    );
  });

  it('combines current and legacy supported games without exposing unknown snapshot tags', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              versions: url.endsWith('%2Fforge')
                ? ['1.20.1-47.1.106']
                : [
                    '21.1.219',
                    '26.1.0.0-alpha.1+snapshot-1',
                    '26.1.0.0-alpha.1+unknown',
                    '21.1.220',
                  ],
            })
          )
        )
      )
    );
    expect(await fetchSupportedMinecraftVersions('NeoForge')).toEqual([
      '1.21.1',
      '26.1-snapshot-1',
      '1.20.1',
    ]);
  });

  it.each([
    null,
    { versions: null },
    { versions: ['21.1.219', '../escape'] },
    { versions: ['21.1.219', null] },
  ])('rejects malformed NeoForge metadata %j', async (data) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(new Response(JSON.stringify(data)))
        )
    );
    await expect(fetchLoaderVersions('1.21.1', 'NeoForge')).rejects.toThrow(
      'loader.invalid'
    );
    await expect(fetchSupportedMinecraftVersions('NeoForge')).rejects.toThrow(
      'loader.invalid'
    );
  });
});

describe('Quilt compatibility and loader catalogs', () => {
  it('queries Quilt Meta and derives stability from its loader build labels', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify([
            { loader: { version: '0.29.2', stable: false } },
            { loader: { version: '0.30.0-beta.1', stable: true } },
          ])
        )
      );
    vi.stubGlobal('fetch', fetch);
    expect(await fetchLoaderVersions('1.21.1', 'Quilt')).toEqual([
      { version: '0.30.0-beta.1', stable: false },
      { version: '0.29.2', stable: true },
    ]);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://meta.quiltmc.org/v3/versions/loader/1.21.1'
    );
  });

  it('orders release candidates after beta builds and sorts numeric prerelease revisions', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify([
              { loader: { version: '0.30.1-beta.9' } },
              { loader: { version: '0.30.1-alpha.20' } },
              { loader: { version: '0.30.1-rc.1' } },
              { loader: { version: '0.30.1-beta.10' } },
              { loader: { version: '0.30.1' } },
            ])
          )
        )
    );
    expect(
      (await fetchLoaderVersions('1.21.1', 'Quilt')).map((item) => item.version)
    ).toEqual([
      '0.30.1',
      '0.30.1-rc.1',
      '0.30.1-beta.10',
      '0.30.1-beta.9',
      '0.30.1-alpha.20',
    ]);
  });

  it('deduplicates supported games and preserves historical Minecraft IDs', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify([
              { version: '1.21.1' },
              { version: '1.14 Pre-Release 5' },
              { version: '1.21.1' },
            ])
          )
        )
    );
    expect(await fetchSupportedMinecraftVersions('Quilt')).toEqual([
      '1.21.1',
      '1.14 Pre-Release 5',
    ]);
  });

  it.each([null, [{ version: '../escape' }], [{ version: '1.21.1' }, {}]])(
    'rejects malformed game catalogs %j',
    async (data) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockImplementation(() =>
            Promise.resolve(new Response(JSON.stringify(data)))
          )
      );
      await expect(fetchSupportedMinecraftVersions('Quilt')).rejects.toThrow(
        'loader.invalid'
      );
    }
  );

  it('uses native support catalogs and treats Vanilla as the unfiltered official catalog', async () => {
    const native = {
      FetchMinecraftVersions: vi.fn(),
      GetLoaderVersions: vi.fn(),
      GetLoaderMinecraftVersions: vi.fn().mockResolvedValue(['1.21.1']),
    };
    expect(await fetchSupportedMinecraftVersions('Quilt', native)).toEqual([
      '1.21.1',
    ]);
    expect(native.GetLoaderMinecraftVersions).toHaveBeenCalledWith('Quilt');
    expect(await fetchSupportedMinecraftVersions('Vanilla', native)).toBeNull();
    expect(native.GetLoaderMinecraftVersions).toHaveBeenCalledTimes(1);
  });
});
