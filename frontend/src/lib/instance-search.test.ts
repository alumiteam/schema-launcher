import { describe, expect, it } from 'vitest';
import { createInstanceSearchIndex } from './instance-search';
import type { Instance } from './model';
import { locales, translateInstanceName } from './i18n';

describe('desktop search index', () => {
  it('preserves the localized search results, order and instance references', () => {
    const instances: Instance[] = [
      {
        id: 'a',
        name: 'Моя Сборка',
        version: '1.21.1',
        loader: 'Fabric',
        description: '',
      },
      {
        id: 'b',
        name: 'Survival',
        version: '1.20.1',
        loader: 'Forge',
        description: '',
      },
    ];
    for (const locale of locales) {
      const index = createInstanceSearchIndex(instances, locale);
      for (const query of [
        'МОЯ',
        'fabric',
        '1.20',
        'survival',
        'missing',
        '',
      ]) {
        const lower = query.toLocaleLowerCase(locale);
        const result = instances.filter((_, i) => index[i].includes(lower));
        const previous = instances.filter((item) =>
          `${translateInstanceName(item, locale)} ${item.version} ${item.loader}`
            .toLocaleLowerCase(locale)
            .includes(lower)
        );
        expect(result).toEqual(previous);
        if (result.length) expect(result[0]).toBe(previous[0]);
      }
    }
  });
});
