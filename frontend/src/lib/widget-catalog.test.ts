import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { Package } from './icons';
import { createTranslator, locales } from './i18n';
import WidgetCatalog from './WidgetCatalog.svelte';
import { filterWidgetCatalog, type WidgetCatalogItem } from './widget-catalog';

const items: WidgetCatalogItem[] = [
  {
    id: 'timer',
    title: 'Session timer',
    description: 'Pause and resume your countdown',
    tag: 'productivity',
    groupLabel: 'Productivity',
    icon: Package,
  },
  {
    id: 'notes',
    title: 'Заметки',
    description: 'Планы построек и ферм',
    tag: 'productivity',
    groupLabel: 'Продуктивность',
    icon: Package,
  },
  {
    id: 'links',
    title: 'Szybkie łącza',
    description: 'Społeczność i wiki',
    tag: 'utilities',
    groupLabel: 'Utilities',
    icon: Package,
  },
];

describe('widget catalog', () => {
  it('searches names, descriptions and categories with the existing multi-word search', () => {
    expect(
      filterWidgetCatalog(items, [], ' COUNTDOWN pause ', 'all', '').map(
        (item) => item.id
      )
    ).toEqual(['timer']);
    expect(
      filterWidgetCatalog(items, [], 'ферм', 'all', '').map((item) => item.id)
    ).toEqual(['notes']);
    expect(
      filterWidgetCatalog(items, [], 'społecznosc wiki', 'all', '').map(
        (item) => item.id
      )
    ).toEqual(['links']);
    expect(
      filterWidgetCatalog(items, [], 'Utilities', 'all', '').map(
        (item) => item.id
      )
    ).toEqual(['links']);
    expect(filterWidgetCatalog(items, [], 'not a widget', 'all', '')).toEqual(
      []
    );
  });

  it('combines added/available and category filters while preserving order and entries', () => {
    const enabled = ['timer'] as const;
    const catalog = Object.freeze([...items]);
    expect(filterWidgetCatalog(catalog, enabled, '', 'enabled', '')).toEqual([
      items[0],
    ]);
    expect(
      filterWidgetCatalog(catalog, enabled, '', 'available', 'productivity')
    ).toEqual([items[1]]);
    expect(
      filterWidgetCatalog(catalog, enabled, '', 'enabled', 'utilities')
    ).toEqual([]);
    expect(filterWidgetCatalog(catalog, enabled, '', 'all', '')).toEqual(items);
    expect(filterWidgetCatalog(catalog, enabled, '', 'enabled', '')[0]).toBe(
      items[0]
    );
    expect(enabled).toEqual(['timer']);
  });

  it('renders explicit add/hide controls and localized search without changing selected widgets', () => {
    const ontoggle = vi.fn();
    for (const locale of locales) {
      const { body } = render(WidgetCatalog, {
        props: {
          items,
          enabled: ['timer'],
          ontoggle,
          locale,
          t: createTranslator(locale),
        },
      });
      expect(body.match(/data-widget-id=/g)).toHaveLength(3);
      expect(body).toContain('type="search"');
      expect(body).not.toContain('undefined');
    }
    const { body } = render(WidgetCatalog, {
      props: {
        items,
        enabled: ['timer'],
        ontoggle,
        locale: 'en',
        t: createTranslator('en'),
      },
    });
    expect(body).toContain('aria-label="Hide: Session timer"');
    expect(body).toContain('aria-label="Add: Заметки"');
    expect(body).toContain('On desktop');
    expect(body).toContain('Hiding a widget keeps its data');
    expect(ontoggle).not.toHaveBeenCalled();
  });

  it('offers a reset action for an empty catalog', () => {
    const { body } = render(WidgetCatalog, {
      props: {
        items: [],
        enabled: [],
        ontoggle() {},
        locale: 'en',
        t: createTranslator('en'),
      },
    });
    expect(body).toContain('No widgets match these filters.');
    expect(body).toContain('Reset filters');
  });

  it('renders custom widget actions in catalog', () => {
    const ondeletecustom = vi.fn();
    const customItems: WidgetCatalogItem[] = [
      ...items,
      {
        id: 'custom-123',
        title: 'My Custom Widget',
        description: 'Custom note',
        tag: 'myWidgets',
        groupLabel: 'My widgets',
        icon: Package,
      },
    ];
    const { body } = render(WidgetCatalog, {
      props: {
        items: customItems,
        enabled: ['custom-123'],
        ontoggle() {},
        ondeletecustom,
        locale: 'ru',
        t: createTranslator('ru'),
      },
    });
    expect(body).toContain('My Custom Widget');
    expect(body).toContain('catalog-delete-btn');
  });
});
