import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { createTranslator, locales } from './i18n';
import { createDefaultState, parseConfig, serializeConfig } from './model';
import {
  desktopColumnOrder,
  desktopColumnWidth,
} from './instance-desktop-layout';
import {
  normalizeUtilityWidgets,
  normalizeWidgetImage,
  normalizeWidgetBrowser,
  normalizeCustomWidgets,
  customWidgetURL,
  getWidgetImage,
  getWidgetBrowser,
  getCustomWidgets,
  timerRemaining,
  widgetLinkURL,
} from './utility-widgets';
import UtilityWidget from './UtilityWidget.svelte';
import ImageWidget from './ImageWidget.svelte';
import BrowserWidget from './BrowserWidget.svelte';
import CustomWidget from './CustomWidget.svelte';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saved utility widgets', () => {
  it('preserves legacy task text and completion when saving an older config', () => {
    const tasks = [
      { id: 'a', text: 'Collect wood', done: true },
      { id: 'b', text: 'Build a house', done: false },
    ];
    const oldConfig = JSON.stringify({ settings: {}, widgetData: { tasks } });
    expect(parseConfig(serializeConfig(parseConfig(oldConfig))).widgetData.tasks)
      .toEqual(tasks);
  });

  it('loads the visible Wiki automatically and unloads it on hidden floors or while paused', () => {
    const props = { t: createTranslator('en'), locale: 'en' as const };
    const preview = render(BrowserWidget, { props }).body;
    expect(preview).not.toContain('<iframe');
    expect(preview).toContain('Open in system browser');
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: { convertFileSrc: () => 'http://schema.localhost/' },
    });
    expect(render(BrowserWidget, { props }).body).toContain('<iframe');
    for (const state of [{ paused: true }, { floorHidden: true }]) {
      const { body } = render(BrowserWidget, {
        props: { ...props, ...state },
      });
      expect(body).not.toContain('<iframe');
    }
  });
  it('round-trips YouTube and offers a browser fallback on the web', () => {
    const state = createDefaultState();
    state.widgets = ['youtube', 'browser'];
    expect(parseConfig(serializeConfig(state)).widgets).toEqual(state.widgets);
    const { body } = render(BrowserWidget, {
      props: { youtube: true, t: createTranslator('en'), locale: 'en' },
    });
    expect(body).toContain('Open in system browser');
    expect(body).not.toContain('<iframe');
  });
  it('round-trips both widgets and their data in the desktop configuration', () => {
    const state = createDefaultState();
    state.widgets = ['timer', 'links'];
    state.widgetData = {
      timer: { minutes: 5, remaining: 300, endsAt: Date.now() + 300000 },
      links: [{ id: 'wiki', label: 'Wiki', url: 'https://example.org/wiki' }],
    };
    const restored = parseConfig(serializeConfig(state));
    expect(restored.widgets).toEqual(state.widgets);
    expect(restored.widgetData).toEqual(state.widgetData);
    expect(desktopColumnOrder(['links', 'library'], restored.widgets)).toEqual([
      'links',
      'library',
      'timer',
    ]);
    for (const id of restored.widgets)
      expect(desktopColumnWidth(id, undefined)).toBeGreaterThanOrEqual(280);
    expect(parseConfig('{"settings":{}}').widgetData).toEqual(
      normalizeUtilityWidgets(null)
    );
  });

  it('uses the deadline after hidden time or restart and retains a paused timer', () => {
    const timer = { minutes: 5, remaining: 300, endsAt: 400000 };
    expect(timerRemaining(timer, 100000)).toBe(300);
    expect(timerRemaining(timer, 221200)).toBe(179);
    expect(timerRemaining(timer, 500000)).toBe(0);
    expect(
      timerRemaining({ ...timer, endsAt: null, remaining: 79 }, 500000)
    ).toBe(79);
  });

  it('rejects executable links, credentials and malformed or excessive saved data', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000000);
    for (const url of [
      'javascript:alert(1)',
      'file:///C:/secret',
      'data:text/html,test',
      '//example.org',
      'https://user:pass@example.org',
      'https://example.org/\nsecret',
    ])
      expect(widgetLinkURL(url)).toBeNull();
    expect(widgetLinkURL(' https://example.org/wiki ')).toBe(
      'https://example.org/wiki'
    );
    expect(widgetLinkURL('http://localhost:8080/')).toBe(
      'http://localhost:8080/'
    );
    const data = normalizeUtilityWidgets({
      timer: { minutes: -4, remaining: Infinity, endsAt: 999999999999999 },
      links: [
        { id: 'bad', label: 'Bad', url: 'javascript:alert(1)' },
        { id: 'good', label: ' Wiki ', url: 'https://example.org' },
      ],
    });
    expect(data.timer).toEqual({ minutes: 25, remaining: 1500, endsAt: null });
    expect(data.links).toEqual([
      { id: 'good', label: 'Wiki', url: 'https://example.org/' },
    ]);
    const many = normalizeUtilityWidgets({
      links: Array.from({ length: 20 }, (_, i) => ({
        id: `link-${i}`,
        label: 'x'.repeat(80),
        url: 'https://example.org',
      })),
    });
    expect(many.links).toHaveLength(12);
    expect(many.links[0].label).toHaveLength(60);
  });

  it('renders localized timer controls and safe external links', () => {
    const data = normalizeUtilityWidgets({
      links: [{ id: 'wiki', label: 'Wiki', url: 'https://example.org/' }],
    });
    for (const locale of locales)
      for (const widget of ['timer', 'links'] as const) {
        const body = render(UtilityWidget, {
          props: { widget, data, locale, t: createTranslator(locale) },
        }).body;
        expect(body).not.toContain('undefined');
        if (widget === 'timer') expect(body).toContain('25:00');
        else {
          expect(body).toContain('href="https://example.org/"');
          expect(body).toContain('rel="noreferrer"');
          expect(body).toMatch(/<small[^>]*>example\.org<\/small>/);
          expect(body).toMatch(/<details[^>]*><summary/);
        }
      }
  });

  it('normalizes and validates image, browser and custom widgets', () => {
    const img = normalizeWidgetImage({
      url: 'https://example.org/art.gif',
      fit: 'contain',
      caption: ' Cool GIF ',
      linkUrl: 'javascript:alert(1)',
    });
    expect(img.url).toBe('https://example.org/art.gif');
    expect(img.fit).toBe('contain');
    expect(img.caption).toBe('Cool GIF');
    expect(img.linkUrl).toBe('');

    const localData = normalizeWidgetImage({
      url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    });
    expect(localData.url.startsWith('data:image/gif;base64,')).toBe(true);

    const browser = normalizeWidgetBrowser({
      url: 'https://modrinth.com/mod/sodium',
    });
    expect(browser.url).toBe('https://modrinth.com/mod/sodium');

    const custom = normalizeCustomWidgets([
      { id: 'c1', title: ' My Notes ', type: 'note', content: 'hello' },
      {
        id: 'c2',
        title: ' Embed ',
        type: 'embed',
        content: 'https://example.org',
      },
      {
        id: 'c3',
        title: ' HTML Widget ',
        type: 'html',
        content: '<h1>Hi</h1>',
      },
      {
        id: 'c4',
        title: ' XAML Widget ',
        type: 'schema',
        content: '<Widget title="Test"><Text text="Hello" /></Widget>',
      },
      { id: 'bad!id', title: 'Bad', type: 'note', content: 'bad' },
    ]);
    expect(custom).toHaveLength(4);
    expect(custom[0].id).toBe('c1');
    expect(custom[0].title).toBe('My Notes');
    expect(custom[3].type).toBe('schema');
    expect(custom[3].title).toBe('XAML Widget');
    expect(custom[1].type).toBe('embed');
    expect(custom[2].type).toBe('html');

    const data = normalizeUtilityWidgets({
      image: img,
      browser,
      customWidgets: custom,
    });
    expect(getWidgetImage(data).url).toBe('https://example.org/art.gif');
    expect(getWidgetBrowser(data).url).toBe('https://modrinth.com/mod/sodium');
    expect(getCustomWidgets(data)).toHaveLength(4);
  });

  it('renders image and browser widgets and respects paused standby mode', () => {
    const t = createTranslator('ru');
    const data = normalizeUtilityWidgets({
      image: {
        url: 'https://example.org/minecraft.gif',
        fit: 'cover',
        caption: 'Анимированный GIF',
        linkUrl: 'https://example.org',
      },
      browser: {
        url: 'https://modrinth.com',
        homeUrl: 'https://modrinth.com',
      },
      customWidgets: [
        {
          id: 'cw-1',
          title: 'Памятка',
          type: 'note',
          content: 'Заметка игрока',
        },
      ],
    });

    // Render active image widget
    const { body: imgActive } = render(ImageWidget, {
      props: { data, t, paused: false, floorHidden: false },
    });
    expect(imgActive).toContain('src="https://example.org/minecraft.gif"');
    expect(imgActive).toContain('Анимированный GIF');

    // Render paused/background image widget - saves CPU by pausing active rendering
    const { body: imgPaused } = render(ImageWidget, {
      props: { data, t, paused: true, floorHidden: false },
    });
    expect(imgPaused).toContain('image-standby');
    expect(imgPaused).not.toContain('src="https://example.org/minecraft.gif"');

    // Render browser widget in standby
    const { body: browserStandby } = render(BrowserWidget, {
      props: { t, paused: true, floorHidden: false },
    });
    expect(browserStandby).toContain('browser-standby');

    // Render custom widget
    const { body: customBody } = render(CustomWidget, {
      props: { widgetId: 'cw-1', data, paused: false, floorHidden: false },
    });
    expect(customBody).toContain('Памятка');
    expect(customBody).toContain('Заметка игрока');

    // Render sandboxed HTML custom widget
    const htmlData = normalizeUtilityWidgets({
      customWidgets: [
        {
          id: 'cw-html',
          title: 'Sandboxed',
          type: 'html',
          content: '<h1>Sandbox Test</h1>',
        },
      ],
    });
    const { body: htmlBody } = render(CustomWidget, {
      props: {
        widgetId: 'cw-html',
        data: htmlData,
        paused: false,
        floorHidden: false,
      },
    });
    expect(htmlBody).toContain('custom-sandbox-frame');
    expect(htmlBody).toContain('sandbox=""');
    expect(htmlBody).toContain('Content-Security-Policy');
    expect(htmlBody).not.toContain('allow-scripts');
    expect(customWidgetURL('file:///private/photo.png', true)).toBe('');
    expect(customWidgetURL('http://tauri.localhost')).toBe('');
    expect(customWidgetURL('https://example.org/widget')).toBe('https://example.org/widget');

    // Render Schema XAML custom widget without any iframe
    const schemaData = normalizeUtilityWidgets({
      customWidgets: [
        {
          id: 'cw-schema',
          title: 'XAML Monitor',
          type: 'schema',
          content: `<Widget title="XAML Monitor"><Stack spacing="6"><Text variant="title" text="Ready" /><Badge tone="success" text="OK" /></Stack></Widget>`,
        },
      ],
    });
    const { body: schemaBody } = render(CustomWidget, {
      props: {
        widgetId: 'cw-schema',
        data: schemaData,
        paused: false,
        floorHidden: false,
      },
    });
    expect(schemaBody).toContain('custom-schema-body');
    expect(schemaBody).toContain('Ready');
    expect(schemaBody).not.toContain('<iframe');
  });
});
