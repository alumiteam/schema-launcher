import type {
  CatalogProject,
  CatalogProjectVersion,
  CatalogSearchRequest,
  CatalogSearchResult,
  NativeApp,
} from './native';

import { readBoundedResponse } from './bounded-response';

const endpoint = 'https://api.modrinth.com/v2';
async function request(path: string, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 20000);
  try {
    const response = await fetch(`${endpoint}${path}`, {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`catalog.http.${response.status}`);
    const text = await readBoundedResponse(
      response,
      8 * 1024 * 1024,
      'catalog.response'
    );
    return JSON.parse(text);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

const KNOWN_MOD_LOADERS = new Set([
  'fabric',
  'forge',
  'neoforge',
  'quilt',
  'liteloader',
]);

export function matchesGameVersion(
  versions: readonly string[] | undefined,
  target: string
): boolean {
  const clean = target.trim().toLowerCase();
  if (!clean) return true;
  if (!versions?.length) return false;
  const parts = clean.split('.');
  const majorMinor = parts.length >= 2 ? `${parts[0]}.${parts[1]}` : '';
  return versions.some((entry) => {
    const v = entry.trim().toLowerCase();
    return (
      v === clean ||
      (majorMinor !== '' &&
        (v === `${majorMinor}.x` || v === `${majorMinor}.*`))
    );
  });
}

export function matchesLoader(
  loaders: readonly string[] | undefined,
  target: string
): boolean {
  const clean = target.trim().toLowerCase();
  if (!clean || clean === 'vanilla') return true;
  if (!loaders?.length) return true;
  const known = loaders
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => KNOWN_MOD_LOADERS.has(entry));
  if (!known.length) return true;
  return known.includes(clean);
}
export function parseModrinthProject(raw: unknown): CatalogProject {
  if (
    !record(raw) ||
    typeof (raw.project_id ?? raw.id) !== 'string' ||
    !['mod', 'modpack', 'resourcepack', 'shader'].includes(
      String(raw.project_type)
    ) ||
    typeof raw.title !== 'string' ||
    typeof raw.slug !== 'string'
  )
    throw new Error('catalog.response');
  return {
    id: String(raw.project_id ?? raw.id),
    source: 'modrinth',
    kind: raw.project_type as CatalogProject['kind'],
    title: raw.title,
    slug: raw.slug,
    description: typeof raw.description === 'string' ? raw.description : '',
    body: typeof raw.body === 'string' ? raw.body : '',
    iconURL: typeof raw.icon_url === 'string' ? raw.icon_url : '',
    downloads:
      typeof raw.downloads === 'number' && Number.isFinite(raw.downloads)
        ? Math.max(0, raw.downloads)
        : 0,
    webURL: `https://modrinth.com/${raw.project_type}/${encodeURIComponent(raw.slug)}`,
    screenshots: Array.isArray(raw.gallery)
      ? raw.gallery.flatMap((entry) => {
          if (typeof entry === 'string') return [entry];
          if (!record(entry)) return [];
          const url =
            typeof entry.raw_url === 'string' && entry.raw_url.trim()
              ? entry.raw_url
              : typeof entry.url === 'string'
                ? entry.url
                : '';
          return url ? [url] : [];
        })
      : [],
    gameVersions: strings(
      raw.game_versions ?? (raw.project_id ? raw.versions : [])
    ),
    loaders: strings(raw.loaders),
    categories: strings(raw.categories),
  };
}
export function safeWebURL(value: string | undefined): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
}
export async function searchProjects(
  input: CatalogSearchRequest,
  native?: NativeApp,
  signal?: AbortSignal
): Promise<CatalogSearchResult> {
  if (native) {
    const res = await native.SearchProjects(input);
    if (!input.gameVersion && (!input.loader || input.kind !== 'mod')) {
      return res;
    }
    const projects = (res.projects ?? []).filter(
      (project) =>
        (!input.gameVersion ||
          !project.gameVersions?.length ||
          matchesGameVersion(project.gameVersions, input.gameVersion)) &&
        (input.kind !== 'mod' ||
          !input.loader ||
          matchesLoader(
            [...(project.loaders ?? []), ...(project.categories ?? [])],
            input.loader
          ))
    );
    return { ...res, projects };
  }
  if (input.source !== 'modrinth') throw new Error('catalog.apiKey');
  const facets = [[`project_type:${input.kind}`]];
  if (input.gameVersion) facets.push([`versions:${input.gameVersion}`]);
  if (
    input.kind !== 'resourcepack' &&
    input.kind !== 'shader' &&
    input.loader &&
    input.loader !== 'Vanilla'
  )
    facets.push([`categories:${input.loader.toLowerCase()}`]);
  const params = new URLSearchParams({
    query: input.query,
    facets: JSON.stringify(facets),
    offset: String(input.offset),
    limit: String(input.limit),
    index: input.query ? 'relevance' : 'downloads',
  });
  const raw = await request(`/search?${params}`, signal);
  if (
    !record(raw) ||
    !Array.isArray(raw.hits) ||
    typeof raw.total_hits !== 'number' ||
    !Number.isFinite(raw.total_hits)
  )
    throw new Error('catalog.response');
  const projects = raw.hits
    .map(parseModrinthProject)
    .filter(
      (project) =>
        (!input.gameVersion ||
          matchesGameVersion(project.gameVersions, input.gameVersion)) &&
        (input.kind !== 'mod' ||
          !input.loader ||
          matchesLoader(
            [...(project.loaders ?? []), ...(project.categories ?? [])],
            input.loader
          ))
    );
  return {
    projects,
    total: Math.max(0, raw.total_hits),
    offset: input.offset,
    limit: input.limit,
  };
}
export async function projectDetails(
  source: string,
  id: string,
  native?: NativeApp,
  signal?: AbortSignal
): Promise<CatalogProject> {
  if (native) return native.GetProjectDetails(source, id);
  if (source !== 'modrinth') throw new Error('catalog.apiKey');
  return parseModrinthProject(
    await request(`/project/${encodeURIComponent(id)}`, signal)
  );
}
export async function projectVersions(
  source: string,
  id: string,
  gameVersion: string,
  loader: string,
  native?: NativeApp,
  signal?: AbortSignal
): Promise<CatalogProjectVersion[]> {
  if (native) {
    const builds = await native.GetProjectVersions(
      source,
      id,
      gameVersion,
      loader
    );
    return (builds ?? []).filter(
      (item) =>
        (!gameVersion || matchesGameVersion(item.gameVersions, gameVersion)) &&
        (!loader || matchesLoader(item.loaders, loader))
    );
  }
  if (source !== 'modrinth') throw new Error('catalog.apiKey');
  const params = new URLSearchParams();
  if (gameVersion) params.set('game_versions', JSON.stringify([gameVersion]));
  if (loader && loader !== 'Vanilla')
    params.set('loaders', JSON.stringify([loader.toLowerCase()]));
  const raw = await request(
    `/project/${encodeURIComponent(id)}/version?${params}`,
    signal
  );
  if (!Array.isArray(raw)) throw new Error('catalog.response');
  return raw
    .filter(
      (item: unknown) =>
        !record(item) ||
        !Array.isArray(item.files) ||
        item.files.length > 0
    )
    .map((item: unknown): CatalogProjectVersion => {
      if (
        !record(item) ||
        typeof item.id !== 'string' ||
        item.project_id !== id ||
        typeof item.name !== 'string' ||
        typeof item.version_number !== 'string'
      )
        throw new Error('catalog.response');
      return {
        id: item.id,
        projectId: id,
        source: 'modrinth',
        name: item.name,
        versionNumber: item.version_number,
        gameVersions: strings(item.game_versions),
        loaders: strings(item.loaders),
        published:
          typeof item.date_published === 'string' ? item.date_published : '',
      };
    })
    .filter(
      (item) =>
        (!gameVersion || matchesGameVersion(item.gameVersions, gameVersion)) &&
        (!loader || matchesLoader(item.loaders, loader))
    );
}

/** External project prose is displayed as text; HTML never enters the WebView DOM. */
export function readableProjectBody(body: string): string {
  const doc = new DOMParser().parseFromString(body, 'text/html');
  doc
    .querySelectorAll('script,style,iframe,object')
    .forEach((node) => node.remove());
  doc.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  doc
    .querySelectorAll('p,div,h1,h2,h3,li')
    .forEach((node) => node.append('\n'));
  return (doc.body.textContent ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\]\([^)]*\)/g, '')
    .replace(/^\s*\[[^\]]+\]:\s*\S.*$/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Detects legacy CurseForge avatar thumbnail URLs so saved packs can upgrade to full-size artwork. */
export function isThumbnailCatalogIcon(url?: string): boolean {
  return Boolean(url && /\/avatars\/thumbnails\//i.test(url));
}
