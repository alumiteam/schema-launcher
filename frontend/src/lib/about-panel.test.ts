import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import AboutPanel from './AboutPanel.svelte';
import { LAUNCHER_VERSION } from './app-meta';
import { createTranslator, locales } from './i18n';

it('uses the release version from project metadata and localizes About in every language', () => {
  for (const locale of locales) {
    const t = createTranslator(locale);
    const html = render(AboutPanel, { props: { t, native: true } }).body;
    expect(html).toContain(LAUNCHER_VERSION);
    expect(html).toContain(t('aboutServices').replace(/&/g, '&amp;'));
    expect(html).toContain(t('modLoader'));
    expect(html).toContain('Modrinth');
    expect(html).toContain('LiteLoader');
    expect(html).toContain(t('aboutLegalNotice'));
    expect(html).not.toContain('about-preview-note');
  }
});

it('shows only provided navigation actions and distinguishes the browser preview', () => {
  const t = createTranslator('ru');
  const preview = render(AboutPanel, {
    props: {
      t,
      version: '9.8.7',
      onopenadvanced: () => {},
    },
  }).body;
  expect(preview).toContain('9.8.7');
  expect(preview).toContain(t('launchConfiguration'));
  expect(preview).toContain('about-preview-note');
  const plain = render(AboutPanel, { props: { t, native: true } }).body;
  expect(plain).not.toContain('about-shortcuts');
  expect(plain).toContain(t('aboutGithub'));
  expect(plain).toContain('about-links');
});
