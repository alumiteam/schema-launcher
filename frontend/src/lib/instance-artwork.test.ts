import { describe, expect, it, vi } from 'vitest';
import {
  catalogIconURL,
  clearCatalogArtworkCache,
  loadCatalogArtwork,
  matchLegacyPack,
  normalizeInstanceCatalog,
  projectArtwork,
} from './instance-artwork';
import { createDefaultState, parseConfig, serializeConfig } from './model';
import { saveInstanceWithIcon } from './profile-icons';
import type { CatalogProject } from './native';

const project: CatalogProject = {
  id: 'pack-a',
  source: 'modrinth',
  kind: 'modpack',
  title: 'My Pack',
  slug: 'my-pack',
  description: 'A catalog pack',
  iconURL: 'https://cdn.modrinth.com/data/pack-a/icon.png',
  downloads: 1,
  webURL: 'https://modrinth.com/modpack/my-pack',
};

describe('modpack artwork', () => {
  it('invalidates previews without allowing an older failed load to evict a replacement', async () => {
    const url = 'https://cdn.modrinth.com/data/invalidated/icon.png';
    let reject!: (reason: Error) => void;
    const GetCatalogIcon = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((_, fail) => {
            reject = fail;
          })
      )
      .mockResolvedValue('data:image/png;base64,new');
    const old = loadCatalogArtwork(url, { GetCatalogIcon });
    clearCatalogArtworkCache();
    const current = loadCatalogArtwork(url, { GetCatalogIcon });
    reject(new Error('old network failure'));
    await old;
    expect(await current).toBe('data:image/png;base64,new');
    expect(loadCatalogArtwork(url, { GetCatalogIcon })).toBe(current);
    expect(GetCatalogIcon).toHaveBeenCalledTimes(2);
  });
  it('persists catalog identity and artwork through saves and build edits', () => {
    const state = createDefaultState();
    const item = {
      id: 'pack',
      name: project.title,
      description: project.description,
      version: '1.21',
      loader: 'Fabric' as const,
      catalog: projectArtwork(project),
    };
    state.instances = [item];
    const restored = parseConfig(serializeConfig(state));
    expect(restored.instances[0].catalog).toEqual(item.catalog);
    expect(
      saveInstanceWithIcon(restored, {
        ...restored.instances[0],
        name: 'Renamed Pack',
      }).instances[0].catalog
    ).toEqual(item.catalog);
  });
  it('keeps ordinary builds free of invented catalog metadata', () => {
    const state = createDefaultState();
    state.instances = [
      {
        id: 'plain',
        name: 'Vanilla',
        version: '1.21',
        loader: 'Vanilla',
        description: '',
      },
    ];
    expect(
      parseConfig(serializeConfig(state)).instances[0].catalog
    ).toBeUndefined();
    expect(
      normalizeInstanceCatalog({ source: 'unknown', projectId: 'pack' })
    ).toBeUndefined();
    expect(
      normalizeInstanceCatalog({ source: 'modrinth', projectId: '../pack' })
    ).toBeUndefined();
    expect(
      normalizeInstanceCatalog({ source: ['modrinth'], projectId: 'pack' })
    ).toBeUndefined();
    expect(
      normalizeInstanceCatalog({
        source: { toString: 'modrinth' },
        projectId: 'pack',
      })
    ).toBeUndefined();
  });
  it('rejects remote artwork outside public catalog image hosts', () => {
    for (const address of [
      'http://cdn.modrinth.com/a.png',
      'https://cdn.modrinth.com.attacker.test/a.png',
      'https://user@cdn.modrinth.com/a.png',
      'https://127.0.0.1/a.png',
      'data:image/svg+xml,<svg/>',
      'https://cdn.modrinth.com:444/a.png',
      'file:///a.png',
    ])
      expect(catalogIconURL(address)).toBe('');
    for (const host of [
      'cdn.modrinth.com',
      'media.forgecdn.net',
      'edge.forgecdn.net',
    ])
      expect(catalogIconURL(`https://${host}/icon.png`)).toBe(
        `https://${host}/icon.png`
      );
  });
  it('recovers old pack artwork only from an unambiguous exact title', () => {
    expect(matchLegacyPack(' my PACK ', [project])).toBe(project);
    expect(
      matchLegacyPack('My Pack', [{ ...project, title: 'My Pack Extended' }])
    ).toBeUndefined();
    expect(
      matchLegacyPack('My Pack', [project, { ...project, id: 'other' }])
    ).toBeUndefined();
    expect(
      matchLegacyPack('My Pack', [{ ...project, kind: 'mod' }])
    ).toBeUndefined();
  });
  it('keeps exact title matches ambiguous when another pack has missing or invalid artwork', () => {
    for (const iconURL of ['', 'https://other.example/icon.png']) {
      const other = { ...project, id: 'other', iconURL };
      expect(matchLegacyPack('My Pack', [project, other])).toBeUndefined();
      expect(matchLegacyPack('My Pack', [other, project])).toBeUndefined();
      expect(matchLegacyPack('My Pack', [other])).toBeUndefined();
    }
  });
  it('coalesces native image loads and uses cached data', async () => {
    const url = 'https://cdn.modrinth.com/data/coalesced/icon.png';
    const GetCatalogIcon = vi.fn(async () => 'data:image/png;base64,preview');
    const first = loadCatalogArtwork(url, { GetCatalogIcon });
    expect(loadCatalogArtwork(url, { GetCatalogIcon })).toBe(first);
    expect(await first).toBe('data:image/png;base64,preview');
    expect(GetCatalogIcon).toHaveBeenCalledTimes(1);
  });
  it('falls back to the safe image URL on cache failure and permits a retry', async () => {
    const url = 'https://cdn.modrinth.com/data/retry/icon.png';
    const GetCatalogIcon = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('data:image/png;base64,preview');
    expect(await loadCatalogArtwork(url, { GetCatalogIcon })).toBe(url);
    expect(await loadCatalogArtwork(url, { GetCatalogIcon })).toBe(
      'data:image/png;base64,preview'
    );
    expect(await loadCatalogArtwork(url)).toBe(url);
  });
  it('preserves transparency preferences and the launcher palette independently', () => {
    const state = parseConfig(
      JSON.stringify({
        settings: {
          nativeBackdrop: true,
          theme: 'dark',
          accentColor: '#b866dd',
          glassEnabled: true,
        },
      })
    );
    expect(state.settings).toHaveProperty('nativeBackdrop', true);
    expect(state.settings.theme).toBe('dark');
    expect(state.settings.accentColor).toBe('#b866dd');
    expect(state.settings.glassEnabled).toBe(true);
  });
});
