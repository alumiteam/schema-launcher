import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import CatalogConnectionError from './CatalogConnectionError.svelte';

afterEach(() => vi.unstubAllGlobals());

const props = { locale: 'ru' as const, onretry() {} };

describe('catalog connection error rendering', () => {
  it.each([
    [false, 'Кажется, мы вне сети', 'Не удалось открыть каталог'],
    [true, 'Не удалось открыть каталог', 'Кажется, мы вне сети'],
    [undefined, 'Не удалось открыть каталог', 'Кажется, мы вне сети'],
  ])(
    'chooses the correct message when online is %s',
    (online, title, other) => {
      vi.stubGlobal(
        'navigator',
        online === undefined ? undefined : { onLine: online }
      );
      const { body } = render(CatalogConnectionError, { props });
      expect(body).toContain(title);
      expect(body).not.toContain(other);
    }
  );

  it('renders local decorative art, an enabled retry button and the library hint', () => {
    const { body } = render(CatalogConnectionError, { props });
    const art = body.match(/<img\b[^>]*>/)?.[0];
    expect(art).toContain('catalog-offline.png');
    expect(art).toContain('alt=""');
    expect(art).not.toMatch(/https?:\/\//);
    const button = body.match(/<button\b[^>]*>/)?.[0];
    expect(button).toContain('type="button"');
    expect(button).not.toMatch(/\bdisabled\b/);
    expect(body).toContain('Попробовать снова');
    expect(body).toContain('Твои установленные сборки остаются в библиотеке.');
  });

  it('disables retry while busy and omits the library hint in compact mode', () => {
    const { body } = render(CatalogConnectionError, {
      props: { ...props, busy: true, compact: true },
    });
    expect(body.match(/<button\b[^>]*>/)?.[0]).toMatch(/\bdisabled\b/);
    expect(body).not.toContain(
      'Твои установленные сборки остаются в библиотеке.'
    );
  });
});
