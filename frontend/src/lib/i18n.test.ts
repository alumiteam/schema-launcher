import { createLegacyWorkspace } from './test-fixtures';
import { describe, expect, it } from 'vitest';
import {
  createTranslator,
  dictionaries,
  languageNames,
  locales,
  translateInstanceName,
  translateInstanceDescription,
} from './i18n';
import { createDefaultState, parseConfig, serializeConfig } from './model';
import { contentDictionaries, createContentTranslator } from './content.i18n';
import {
  desktopDictionaries,
  createDesktopTranslator,
} from './instance-desktop.i18n';
import { crashDictionary } from './crash-analysis.i18n';

describe('six-language interface', () => {
  it('has complete dictionaries with identical interpolation parameters', () => {
    const keys = Object.keys(dictionaries.en).sort();
    expect(locales).toEqual(['en', 'ru', 'uk', 'es', 'pl', 'de']);
    for (const locale of locales) {
      expect(Object.keys(dictionaries[locale]).sort()).toEqual(keys);
      expect(languageNames[locale]).toBeTruthy();
      for (const key of keys as Array<keyof typeof dictionaries.en>) {
        const message = dictionaries[locale][key];
        expect(message.trim(), `${locale}.${key}`).not.toBe('');
        expect(
          (message.match(/\{\w+\}/g) ?? []).sort(),
          `${locale}.${key}`
        ).toEqual((dictionaries.en[key].match(/\{\w+\}/g) ?? []).sort());
      }
    }
  });

  it('covers separate content, desktop and crash dictionaries in every language', () => {
    const flatten = (value: object, prefix = ''): Record<string, string> =>
      Object.fromEntries(
        Object.entries(value).flatMap(([key, message]) => {
          const name = `${prefix}${key}`;
          return typeof message === 'string'
            ? [[name, message]]
            : Object.entries(flatten(message, `${name}.`));
        })
      );
    const catalogs = [
      contentDictionaries,
      desktopDictionaries,
      Object.fromEntries(
        locales.map((locale) => [locale, flatten(crashDictionary(locale))])
      ),
    ];
    for (const catalog of catalogs) {
      const english = catalog.en;
      const keys = Object.keys(english).sort();
      for (const locale of locales) {
        expect(Object.keys(catalog[locale]).sort()).toEqual(keys);
        for (const key of keys) {
          const message = (catalog[locale] as Record<string, string>)[key];
          expect(message.trim(), `${locale}.${key}`).not.toBe('');
          expect(
            (message.match(/\{\w+\}/g) ?? []).sort(),
            `${locale}.${key}`
          ).toEqual(
            (
              (english as Record<string, string>)[key].match(/\{\w+\}/g) ?? []
            ).sort()
          );
        }
      }
    }
    expect(createContentTranslator('pl')('select', { name: 'My mod' })).toBe(
      'Wybierz My mod'
    );
    expect(createDesktopTranslator('de')('desktopCount', { count: 3 })).toBe(
      'Instanzen: 3'
    );
    expect(crashDictionary('pl').analyze).toBe('Wyjaśnij awarię');
    expect(crashDictionary('de').title).toBe('Absturzanalyse');
  });

  it('preserves additional languages through configuration round-trips', () => {
    for (const locale of ['pl', 'de'] as const) {
      const state = createDefaultState();
      state.settings.locale = locale;
      expect(parseConfig(serializeConfig(state)).settings.locale).toBe(locale);
    }
    expect(
      parseConfig('{"settings":{"locale":"unknown"}}').settings.locale
    ).toBe('en');
  });

  it('localizes ready, running, process exit and dynamic widget counts', () => {
    expect(createTranslator('en')('readyToLaunch')).toBe('Ready to launch');
    expect(createTranslator('ru')('readyToLaunch')).toBe('Готов к запуску');
    expect(createTranslator('uk')('readyToLaunch')).toBe('Готовий до запуску');
    expect(createTranslator('es')('readyToLaunch')).toBe('Listo para iniciar');
    for (const locale of locales) {
      const t = createTranslator(locale);
      expect(t('minecraftExited', { code: 42 })).toContain('42');
      expect(t('minecraftStarted', { pid: 123 })).toContain('123');
      expect(t('widgetsSelected', { count: 3 })).toContain('3');
      expect(t('minecraftRunning')).toContain('Minecraft');
      expect(
        t('instanceAdded', { instance: 'my_$&', profile: 'Alex {home}' })
      ).toContain('my_$&');
      expect(
        t('instanceAdded', { instance: 'my_$&', profile: 'Alex {home}' })
      ).toContain('Alex {home}');
      expect(t('launchProfile', { name: 'My world' })).toContain('My world');
    }
  });

  it('translates built-in names without modifying canonical configuration', () => {
    const state = createLegacyWorkspace();
    const original = structuredClone(state);
    expect(translateInstanceName(state.instances[2], 'ru')).toBe(
      'Тестовая версия 24w14a'
    );
    expect(translateInstanceDescription(state.instances[0], 'es')).toBe(
      'Minecraft, tal como lo conoces.'
    );
    expect(translateInstanceName(state.instances[0], 'ru')).toBe(
      'Vanilla 1.21'
    );
    expect(state).toEqual(original);
  });

  it('preserves custom instance names and descriptions', () => {
    const state = createLegacyWorkspace();
    const customInstance = {
      ...state.instances[2],
      name: 'Unchanged custom name',
      description: 'Custom description',
    };
    for (const locale of locales) {
      expect(translateInstanceName(customInstance, locale)).toBe(
        'Unchanged custom name'
      );
      expect(translateInstanceDescription(customInstance, locale)).toBe(
        'Custom description'
      );
    }
  });
});
