import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import HorizonMode from './HorizonMode.svelte';
import { createDefaultHorizonPreferences } from './horizon';
import { createHorizonTranslator } from './horizon.i18n';
import { locales } from './i18n';
import type { Account } from './native';

function renderHorizon(locale: (typeof locales)[number], account: Account | null) {
  return render(HorizonMode, {
    props: {
      locale,
      preferences: createDefaultHorizonPreferences(),
      schemaMcDir: '',
      account,
      onUpdatePreferences: () => {},
      onBack: () => {},
      onOpenAccounts: () => {},
    },
  }).body;
}

const microsoft: Account = {
  id: 'ms-1',
  type: 'microsoft',
  username: 'Steve',
  uuid: '00000000-0000-0000-0000-000000000000',
};
const offline: Account = { ...microsoft, id: 'off-1', type: 'offline' };

it('hides the Java Edition license notice once a Microsoft account is signed in', () => {
  for (const locale of locales) {
    const ht = createHorizonTranslator(locale);
    const html = renderHorizon(locale, microsoft);
    expect(html).not.toContain('hz-license');
    expect(html).not.toContain('horizon-license-heading');
    expect(html).not.toContain(ht('licenseTitle'));
    expect(html).not.toContain(ht('licenseHint'));
  }
});

it('keeps the license notice for offline sessions and when no account is selected', () => {
  for (const locale of locales) {
    const ht = createHorizonTranslator(locale);
    for (const account of [offline, null]) {
      const html = renderHorizon(locale, account);
      expect(html).toContain('hz-license');
      expect(html).toContain('horizon-license-heading');
      expect(html).toContain(ht('licenseTitle'));
    }
  }
});
