import { describe, expect, it } from 'vitest';
import { locales } from './i18n';
import {
  filterMojangNews,
  parseMojangNewsFeed,
  resolveMojangImageUrl,
  stripHtmlToSummary,
} from './news';
import {
  createNewsTranslator,
  newsDictionaries,
  type NewsTranslationKey,
} from './news.i18n';

describe('Mojang live news feed and translations', () => {
  it('covers every message and preserves interpolation parameters across all six locales', () => {
    const keys = Object.keys(newsDictionaries.en).sort() as NewsTranslationKey[];
    for (const locale of locales) {
      expect(Object.keys(newsDictionaries[locale]).sort()).toEqual(keys);
      for (const key of keys) {
        const message = newsDictionaries[locale][key];
        expect(message.trim(), `${locale}.${key}`).not.toBe('');
        expect(
          (message.match(/\{\w+\}/g) ?? []).sort(),
          `${locale}.${key}`
        ).toEqual((newsDictionaries.en[key].match(/\{\w+\}/g) ?? []).sort());
      }
    }
  });

  it('parses Mojang news and Java patch notes with resolved image URLs across tabs', () => {
    const items = parseMojangNewsFeed(
      {
        entries: [
          {
            id: 'news-1',
            title: 'Play Wilderness Bound',
            category: 'Minecraft: Java Edition',
            date: '2026-09-15',
            text: 'Explore the new game drop!',
            readMoreLink:
              'https://www.minecraft.net/article/play-wilderness-bound',
            newsPageImage: {
              url: '/v2/images/MinecraftWildernessBoundLauncher772x350.png',
            },
          },
        ],
      },
      {
        entries: [
          {
            id: 'patch-1',
            title: 'Minecraft 1.21.5',
            version: '1.21.5',
            type: 'release',
            date: '2026-09-20T12:00:00Z',
            body: '<p>Fixed bugs and <strong>improved</strong> performance.</p>',
            image: {
              url: '/v2/images/1.21.5.jpg',
            },
          },
        ],
      }
    );

    expect(items).toHaveLength(2);
    expect(items[0]?.id).toBe('patch:patch-1');
    expect(items[0]?.imageUrl).toBe(
      'https://launchercontent.mojang.com/v2/images/1.21.5.jpg'
    );
    expect(items[0]?.summary).toBe('Fixed bugs and improved performance.');
    expect(items[1]?.imageUrl).toBe(
      'https://launchercontent.mojang.com/v2/images/MinecraftWildernessBoundLauncher772x350.png'
    );

    expect(filterMojangNews(items, 'minecraft')).toHaveLength(1);
    expect(filterMojangNews(items, 'patches')).toHaveLength(1);
    expect(filterMojangNews(items, 'all', 'Wilderness')).toHaveLength(1);

    expect(resolveMojangImageUrl('https://evil.example.com/a.png')).toBe('');
    expect(stripHtmlToSummary('<h1>Hello</h1><p>World &amp; friends</p>')).toBe(
      'Hello World & friends'
    );

    const t = createNewsTranslator('ru');
    expect(t('tabPatches')).toBe('Патчноуты Java');
  });
});
