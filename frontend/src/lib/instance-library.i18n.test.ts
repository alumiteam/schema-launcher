import { describe, expect, it } from 'vitest';
import { locales } from './i18n';
import {
  createLibraryTranslator,
  libraryDictionaries,
  type LibraryTranslationKey,
} from './instance-library.i18n';

describe('instance library translations', () => {
  it('covers the library controls and preserves parameters in all six languages', () => {
    const keys = Object.keys(
      libraryDictionaries.en
    ).sort() as LibraryTranslationKey[];
    for (const locale of locales) {
      const dictionary = libraryDictionaries[locale];
      expect(Object.keys(dictionary).sort()).toEqual(keys);
      for (const key of keys) {
        expect(dictionary[key].trim(), `${locale}.${key}`).not.toBe('');
        expect(
          (dictionary[key].match(/\{\w+\}/g) ?? []).sort(),
          `${locale}.${key}`
        ).toEqual((libraryDictionaries.en[key].match(/\{\w+\}/g) ?? []).sort());
      }
      const t = createLibraryTranslator(locale);
      expect(t('removePrompt', { name: 'Survival $& {count}' })).toContain(
        'Survival $& {count}'
      );
      expect(t('limit', { count: 100 })).toContain('100');
    }
  });
});
