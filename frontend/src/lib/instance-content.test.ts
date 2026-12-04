import { describe, expect, it } from 'vitest';
import {
  createContentSearchIndex,
  filterInstanceContent,
  contentSize,
} from './instance-content';
import {
  contentErrorKey,
  contentTranslations,
  createContentTranslator,
  modUpdateErrorKey,
} from './content.i18n';
import type { InstanceContentItem } from './native';

const items: InstanceContentItem[] = [
  {
    fileName: 'sodium-0.6.jar',
    displayName: 'Sodium',
    version: '0.6',
    size: 2048,
    enabled: true,
    modifiedAt: '',
    directory: false,
    iconDataURL: '',
    description: 'Fast renderer',
    modId: 'caffeine.sodium',
  },
  {
    fileName: 'локальні.zip.disabled',
    displayName: 'Текстури',
    version: '',
    size: 200,
    enabled: false,
    modifiedAt: '',
    directory: false,
    iconDataURL: '',
    description: '',
    modId: '',
  },
];

describe('local instance content', () => {
  it('finds names, filenames and versions without changing item identity', () => {
    expect(filterInstanceContent(items, ' SODIUM ')).toEqual([items[0]]);
    expect(filterInstanceContent(items, '0.6')).toEqual([items[0]]);
    expect(filterInstanceContent(items, 'CAFFEINE')).toEqual([items[0]]);
    expect(filterInstanceContent(items, 'renderer')).toEqual([items[0]]);
    expect(filterInstanceContent(items, 'ЛОКАЛЬНІ')).toEqual([items[1]]);
    expect(filterInstanceContent(items, 'missing')).toEqual([]);
    expect(items).toHaveLength(2);
  });
  it('reuses normalized descriptions while typing and rebuilds after a refresh', () => {
    let descriptionReads = 0;
    const content = [
      {
        ...items[0],
        get description() {
          descriptionReads++;
          return 'Fast renderer';
        },
      },
      items[1],
    ];
    const index = createContentSearchIndex(content);
    for (const query of [' SODIUM ', '0.6', 'CAFFEINE', 'renderer']) {
      const result = filterInstanceContent(content, query, index);
      expect(result).toEqual([content[0]]);
      expect(result[0]).toBe(content[0]);
    }
    expect(filterInstanceContent(content, 'ЛОКАЛЬНІ', index)).toEqual([
      content[1],
    ]);
    expect(filterInstanceContent(content, 'missing', index)).toEqual([]);
    expect(filterInstanceContent(content, '  ', index)).toBe(content);
    expect(descriptionReads).toBe(1);

    const refreshed = [{ ...items[0], description: 'New description' }];
    const refreshedIndex = createContentSearchIndex(refreshed);
    expect(
      filterInstanceContent(refreshed, 'renderer', refreshedIndex)
    ).toEqual([]);
    expect(filterInstanceContent(refreshed, 'new', refreshedIndex)[0]).toBe(
      refreshed[0]
    );
  });
  it('provides complete localized labels and safe coded errors', () => {
    for (const labels of Object.values(contentTranslations))
      expect(labels).toHaveLength(4);
    expect(createContentTranslator('uk')('selected', { count: 3 })).toBe(
      'Вибрано: 3'
    );
    expect(createContentTranslator('uk')('browse')).toBe('Знайти моди');
    expect(createContentTranslator('uk')('browseResourcepacks')).toBe('Знайти текстур-паки');
    expect(createContentTranslator('uk')('browseShaderpacks')).toBe('Знайти шейдери');
    expect(createContentTranslator('ru')('browseResourcepacks')).toBe('Найти текстур-паки');
    expect(createContentTranslator('ru')('browseShaderpacks')).toBe('Найти шейдеры');
    expect(createContentTranslator('en')('browseResourcepacks')).toBe('Find resource packs');
    expect(createContentTranslator('en')('browseShaderpacks')).toBe('Find shaders');
    expect(contentErrorKey(new Error('[content.running] backend detail'))).toBe(
      'running'
    );
    expect(contentErrorKey('[content.collision] private path')).toBe(
      'collisionError'
    );
    expect(contentErrorKey('[native.unavailable]')).toBe('desktop');
    expect(contentErrorKey('<unsafe arbitrary message>')).toBe('writeError');
  });
  it('formats file sizes without loading their contents', () => {
    expect(contentSize(512)).toBe('512 B');
    expect(contentSize(2048)).toBe('2.0 KB');
    expect(contentSize(1572864)).toBe('1.5 MB');
  });
  it('explains update failures without displaying backend paths or raw messages', () => {
    expect(modUpdateErrorKey('[catalog.checksum] private file')).toBe(
      'updateChecksum'
    );
    expect(modUpdateErrorKey('[catalog.apiKeyMissing]')).toBe('updateKeyError');
    expect(modUpdateErrorKey('[catalog.dependencyConflict]')).toBe(
      'updateDependencies'
    );
    expect(modUpdateErrorKey('[content.running]')).toBe('running');
    expect(modUpdateErrorKey('[mods.notInstalled]')).toBe('updateNotInstalled');
    expect(modUpdateErrorKey('<arbitrary raw error>')).toBe('updateError');
    expect(
      createContentTranslator('uk')('updateSummary', {
        updated: 2,
        current: 4,
        unmatched: 1,
        failed: 0,
      })
    ).toContain('Оновлено: 2');
  });
});
