import { describe, expect, it } from 'vitest';
import { locales } from './i18n';
import {
  createLaunchBackupsTranslator,
  launchBackupsDictionaries,
  type LaunchBackupsTranslationKey,
} from './launch-backups.i18n';

describe('launch world backup translations', () => {
  it('covers all six languages and preserves backup counts', () => {
    const keys = Object.keys(
      launchBackupsDictionaries.en
    ).sort() as LaunchBackupsTranslationKey[];
    for (const locale of locales) {
      const dictionary = launchBackupsDictionaries[locale];
      expect(Object.keys(dictionary).sort()).toEqual(keys);
      for (const key of keys) {
        expect(dictionary[key].trim(), `${locale}.${key}`).not.toBe('');
        expect(
          (dictionary[key].match(/\{\w+\}/g) ?? []).sort(),
          `${locale}.${key}`
        ).toEqual(
          (launchBackupsDictionaries.en[key].match(/\{\w+\}/g) ?? []).sort()
        );
      }
      const t = createLaunchBackupsTranslator(locale);
      expect(t('help')).toContain('3');
      expect(t('help')).toContain('Minecraft');
      expect(t('error')).toContain('Minecraft');
      expect(t('complete', { count: 0 })).toContain('0');
      expect(t('complete', { count: 12 })).toContain('12');
    }
  });
});
