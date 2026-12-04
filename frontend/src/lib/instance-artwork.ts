import type { CatalogProject, CatalogSource, NativeApp } from './native';

export interface InstanceCatalog {
  source: CatalogSource;
  projectId: string;
  iconURL: string;
}

/** Catalog artwork is limited to the two catalogs' public image CDNs. */
export function catalogIconURL(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      ['cdn.modrinth.com', 'media.forgecdn.net', 'edge.forgecdn.net'].includes(
        url.hostname
      )
      ? url.href
      : '';
  } catch {
    return '';
  }
}

export function normalizeInstanceCatalog(
  value: unknown
): InstanceCatalog | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined;
  const entry = value as Record<string, unknown>;
  if (
    typeof entry.source !== 'string' ||
    !['modrinth', 'curseforge'].includes(entry.source) ||
    typeof entry.projectId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(entry.projectId)
  )
    return undefined;
  return {
    source: entry.source as CatalogSource,
    projectId: entry.projectId,
    iconURL: catalogIconURL(entry.iconURL),
  };
}

export function projectArtwork(project: CatalogProject): InstanceCatalog {
  return {
    source: project.source,
    projectId: project.id,
    iconURL: catalogIconURL(project.iconURL),
  };
}

/** Old installs did not save project IDs; recover only an unambiguous exact title. */
export function matchLegacyPack(
  name: string,
  projects: CatalogProject[]
): CatalogProject | undefined {
  const title = name.normalize('NFKC').trim().toLocaleLowerCase();
  const matches = projects.filter(
    (project) =>
      project.kind === 'modpack' &&
      project.title.normalize('NFKC').trim().toLocaleLowerCase() === title
  );
  return matches.length === 1 && catalogIconURL(matches[0].iconURL)
    ? matches[0]
    : undefined;
}

const previews = new Map<string, Promise<string>>();
export function clearCatalogArtworkCache() {
  previews.clear();
}
export function loadCatalogArtwork(
  url: string,
  native?: Pick<NativeApp, 'GetCatalogIcon'>
): Promise<string> {
  const address = catalogIconURL(url);
  if (!address) return Promise.resolve('');
  if (!native?.GetCatalogIcon) return Promise.resolve(address);
  const existing = previews.get(address);
  if (existing) return existing;
  const pending = native.GetCatalogIcon(address).catch(() => {
    if (previews.get(address) === pending) previews.delete(address);
    // Artwork can still render if the native cache cannot decode this format.
    return address;
  });
  previews.set(address, pending);
  if (previews.size > 128) previews.delete(previews.keys().next().value!);
  return pending;
}
