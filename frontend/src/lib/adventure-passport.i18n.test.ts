import { describe, expect, it } from 'vitest';
import { locales, type TranslationParams } from './i18n';
import {
  adventurePassportDictionaries,
  createAdventurePassportTranslator,
  type AdventurePassportTranslationKey,
} from './adventure-passport.i18n';

describe('adventure passport translations', () => {
  it('covers every message and preserves interpolation parameters in all six languages', () => {
    const keys = Object.keys(
      adventurePassportDictionaries.en
    ).sort() as AdventurePassportTranslationKey[];
    for (const locale of locales) {
      const dictionary = adventurePassportDictionaries[locale];
      expect(Object.keys(dictionary).sort()).toEqual(keys);
      for (const key of keys) {
        expect(dictionary[key].trim(), `${locale}.${key}`).not.toBe('');
        expect(
          (dictionary[key].match(/\{\w+\}/g) ?? []).sort(),
          `${locale}.${key}`
        ).toEqual(
          (adventurePassportDictionaries.en[key].match(/\{\w+\}/g) ?? []).sort()
        );
      }
    }
  });

  it('interpolates dates and counts without replacing text inside the supplied values', () => {
    for (const locale of locales) {
      const t = createAdventurePassportTranslator(locale);
      expect(t('comparedWith', { date: '20 Oct_$& {number}' })).toContain(
        '20 Oct_$& {number}'
      );
      expect(t('comparedWith')).toContain('{date}');
      expect(t('chapter', { number: 0 })).toContain('0');
      expect(t('retention', { count: 24 })).toContain('24');
      const inherited = Object.create({
        date: 'inherited',
      }) as TranslationParams;
      expect(t('comparedWith', inherited)).toContain('{date}');
    }
  });
});
