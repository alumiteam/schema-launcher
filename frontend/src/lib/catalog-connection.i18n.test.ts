import { describe, expect, it } from 'vitest';
import { locales } from './i18n';
import { catalogConnectionText } from './catalog-connection.i18n';

describe('catalog connection messages', () => {
  it('has complete, distinct offline and service failure copy in every language', () => {
    const keys = Object.keys(catalogConnectionText.en).sort();
    expect(Object.keys(catalogConnectionText).sort()).toEqual(
      [...locales].sort()
    );
    for (const locale of locales) {
      const copy = catalogConnectionText[locale];
      expect(Object.keys(copy).sort()).toEqual(keys);
      for (const message of Object.values(copy))
        expect(message.trim()).not.toBe('');
      expect(copy.offlineTitle).not.toBe(copy.unavailableTitle);
      expect(copy.offlineBody).not.toBe(copy.unavailableBody);
    }
  });
});
