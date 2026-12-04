import type { WidgetId } from './model';
import type { Package } from './icons';
import { filterSelectOptionIndexes } from './select';

export interface WidgetCatalogItem {
  id: WidgetId;
  title: string;
  description: string;
  tag: string;
  groupLabel: string;
  icon: typeof Package;
}
export type WidgetCatalogFilter = 'all' | 'enabled' | 'available';

export function filterWidgetCatalog(
  items: readonly WidgetCatalogItem[],
  enabled: readonly WidgetId[],
  query: string,
  filter: WidgetCatalogFilter,
  category: string
): WidgetCatalogItem[] {
  const options = items.map((item) => ({
    value: item.id,
    label: item.title,
    description: `${item.description} ${item.groupLabel}`,
  }));
  return filterSelectOptionIndexes(options, query)
    .map((index) => items[index])
    .filter(
      (item) =>
        (!category || item.tag === category) &&
        (filter === 'all' ||
          (filter === 'enabled'
            ? enabled.includes(item.id)
            : !enabled.includes(item.id)))
    );
}
