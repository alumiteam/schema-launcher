import type { InstanceContentItem } from './native';

export const CONTENT_PAGE_SIZE = 100;

/** Normalize long mod descriptions only when the content list changes. */
export function createContentSearchIndex(
  items: InstanceContentItem[]
): string[] {
  return items.map((item) =>
    `${item.displayName}\n${item.fileName}\n${item.version}\n${item.modId ?? ''}\n${item.description ?? ''}`.toLocaleLowerCase()
  );
}

export function filterInstanceContent(
  items: InstanceContentItem[],
  query: string,
  searchIndex?: readonly string[]
) {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return items;
  const index = searchIndex ?? createContentSearchIndex(items);
  return items.filter((_, position) => index[position].includes(search));
}

export function contentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
