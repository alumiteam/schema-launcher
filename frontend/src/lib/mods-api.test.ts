import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isThumbnailCatalogIcon,
  matchesGameVersion,
  matchesLoader,
  parseModrinthProject,
  projectDetails,
  projectVersions,
  safeWebURL,
  searchProjects,
} from './mods-api';
import type { CatalogSearchRequest, NativeApp } from './native';

const input: CatalogSearchRequest = {
  source: 'modrinth',
  kind: 'mod',
  query: 'Sodium',
  gameVersion: '1.21.1',
  loader: 'Fabric',
  offset: 12,
  limit: 12,
};
const rawProject = {
  project_id: 'AABB1122',
  project_type: 'mod',
  title: 'Sodium',
  slug: 'sodium',
  description: 'Fast rendering',
  versions: ['1.21.1'],
  categories: ['fabric', 'optimization'],
  downloads: 100,
  gallery: ['https://cdn.modrinth.com/shot.png'],
};
afterEach(() => vi.unstubAllGlobals());

describe('catalog browser API', () => {
  it('sends search, compatibility and pagination to Modrinth and parses hits', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            hits: [rawProject],
            total_hits: 55,
            offset: 12,
            limit: 12,
          })
        )
      );
    vi.stubGlobal('fetch', fetch);
    const result = await searchProjects(input);
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.pathname).toBe('/v2/search');
    expect(url.searchParams.get('query')).toBe('Sodium');
    expect(JSON.parse(url.searchParams.get('facets')!)).toEqual([
      ['project_type:mod'],
      ['versions:1.21.1'],
      ['categories:fabric'],
    ]);
    expect(url.searchParams.get('offset')).toBe('12');
    expect(result).toMatchObject({
      total: 55,
      offset: 12,
      limit: 12,
      projects: [{ id: 'AABB1122', gameVersions: ['1.21.1'] }],
    });
  });

  it('delegates CurseForge requests to the native backend without passing an API key to fetch', async () => {
    const native = {
      SearchProjects: vi
        .fn()
        .mockResolvedValue({ projects: [], total: 0, offset: 0, limit: 12 }),
    } as unknown as NativeApp;
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await searchProjects({ ...input, source: 'curseforge' }, native);
    expect(native.SearchProjects).toHaveBeenCalledWith({
      ...input,
      source: 'curseforge',
    });
    expect(fetch).not.toHaveBeenCalled();
    await expect(
      searchProjects({ ...input, source: 'curseforge' })
    ).rejects.toThrow('catalog.apiKey');
  });

  it('does not confuse detailed project version IDs with Minecraft versions', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              ...rawProject,
              project_id: undefined,
              id: 'AABB1122',
              versions: ['versionID'],
              game_versions: ['1.21.1'],
              gallery: [
                {
                  url: 'https://cdn.modrinth.com/shot_350.webp',
                  raw_url: 'https://cdn.modrinth.com/shot.png',
                },
                { url: 'https://cdn.modrinth.com/fallback.png', raw_url: '  ' },
                null,
              ],
            })
          )
        )
    );
    expect(await projectDetails('modrinth', 'AABB1122')).toMatchObject({
      gameVersions: ['1.21.1'],
      screenshots: [
        'https://cdn.modrinth.com/shot.png',
        'https://cdn.modrinth.com/fallback.png',
      ],
    });
    expect(
      parseModrinthProject({
        ...rawProject,
        project_id: undefined,
        id: 'AABB1122',
        versions: ['versionID'],
      }).gameVersions
    ).toEqual([]);
    expect(
      parseModrinthProject({
        ...rawProject,
        project_type: 'resourcepack',
      }).kind
    ).toBe('resourcepack');
    expect(
      parseModrinthProject({
        ...rawProject,
        project_type: 'shader',
      }).kind
    ).toBe('shader');
  });

  it('rejects mismatched project versions and malformed catalog responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify([
              {
                id: 'build',
                project_id: 'another',
                name: 'Release',
                version_number: '1',
              },
            ])
          )
        )
    );
    await expect(
      projectVersions('modrinth', 'AABB1122', '1.21.1', 'Fabric')
    ).rejects.toThrow('catalog.response');
    expect(() => parseModrinthProject(null)).toThrow('catalog.response');
    expect(() =>
      parseModrinthProject({ ...rawProject, project_type: 'unknown' })
    ).toThrow('catalog.response');
  });

  it('keeps aborted and failed requests distinct', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 429 }));
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();
    controller.abort();
    await expect(
      searchProjects(input, undefined, controller.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
    await expect(searchProjects(input)).rejects.toThrow('catalog.http.429');
  });

  it('accepts only HTTPS links without embedded credentials', () => {
    expect(safeWebURL('https://modrinth.com/mod/sodium')).toBe(
      'https://modrinth.com/mod/sodium'
    );
    for (const url of [
      'javascript:alert(1)',
      'file:///C:/secret',
      'https://key:secret@example.com/',
      '//example.com/',
    ])
      expect(safeWebURL(url)).toBe('');
  });

  it('detects legacy CurseForge thumbnail avatar URLs', () => {
    expect(
      isThumbnailCatalogIcon(
        'https://media.forgecdn.net/avatars/thumbnails/123/456/logo.png'
      )
    ).toBe(true);
    expect(
      isThumbnailCatalogIcon(
        'https://media.forgecdn.net/avatars/123/456/logo.png'
      )
    ).toBe(false);
    expect(isThumbnailCatalogIcon(undefined)).toBe(false);
  });

  it('strictly verifies gameVersion and loader compatibility across search and versions', async () => {
    expect(matchesGameVersion(['1.21.1', '1.21.4'], '1.21.1')).toBe(true);
    expect(matchesGameVersion(['1.20.1'], '1.21.1')).toBe(false);
    expect(matchesLoader(['fabric', 'quilt'], 'Fabric')).toBe(true);
    expect(matchesLoader(['forge'], 'Fabric')).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              hits: [
                rawProject,
                {
                  ...rawProject,
                  project_id: 'WRONG_VER',
                  versions: ['1.20.1'],
                },
                {
                  ...rawProject,
                  project_id: 'WRONG_LOADER',
                  categories: ['forge'],
                },
              ],
              total_hits: 3,
              offset: 0,
              limit: 12,
            })
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify([
              {
                id: 'v-good',
                project_id: 'AABB1122',
                name: 'Good',
                version_number: '1.0.0',
                game_versions: ['1.21.1'],
                loaders: ['fabric'],
                files: [
                  {
                    filename: 'sodium.jar',
                    url: 'https://cdn.modrinth.com/sodium.jar',
                    size: 1000,
                    primary: true,
                    hashes: { sha1: 'abc', sha512: 'def' },
                  },
                ],
              },
              {
                id: 'v-bad-ver',
                project_id: 'AABB1122',
                name: 'Bad Ver',
                version_number: '0.9.0',
                game_versions: ['1.20.1'],
                loaders: ['fabric'],
                files: [
                  {
                    filename: 'sodium-old.jar',
                    url: 'https://cdn.modrinth.com/sodium-old.jar',
                    size: 1000,
                    primary: true,
                  },
                ],
              },
              {
                id: 'v-empty-files',
                project_id: 'AABB1122',
                name: 'No Files',
                version_number: '1.0.1',
                game_versions: ['1.21.1'],
                loaders: ['fabric'],
                files: [],
              },
            ])
          )
        )
    );

    const searchResult = await searchProjects(input);
    expect(searchResult.projects.map((p) => p.id)).toEqual(['AABB1122']);

    const versionsResult = await projectVersions(
      'modrinth',
      'AABB1122',
      '1.21.1',
      'Fabric'
    );
    expect(versionsResult.map((v) => v.id)).toEqual(['v-good']);
  });
});
