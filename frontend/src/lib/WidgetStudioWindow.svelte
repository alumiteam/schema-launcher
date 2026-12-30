<script lang="ts">
  import { onMount } from 'svelte';
  import { listenDesktopEvent } from './desktop-runtime';
  import { createTranslator, isLocale, type Locale } from './i18n';
  import { normalizeWindowControlStyle } from './interface-appearance';
  import { getNativeApp } from './native';
  import { sanitizeColor, themeVariables } from './theme';
  import WidgetStudio from './WidgetStudio.svelte';
  import { STUDIO_I18N } from './widget-studio.i18n';
  import WindowTitlebar from './WindowTitlebar.svelte';

  interface StudioInitPayload {
    locale?: string;
    theme?: string;
    accentColor?: string;
    windowControlStyle?: string;
    title?: string;
  }

  function initialPayload(): StudioInitPayload {
    const win = window as Window & {
      __SCHEMA_STUDIO_INIT__?: StudioInitPayload;
    };
    return win.__SCHEMA_STUDIO_INIT__ ?? {};
  }

  const init = initialPayload();
  let locale = $state<Locale>(isLocale(init.locale) ? init.locale : 'en');
  let theme = $state<'light' | 'dark'>(
    init.theme === 'dark' ? 'dark' : 'light'
  );
  let accentColor = $state<string>(
    sanitizeColor(init.accentColor ?? '#b55342')
  );
  let controlStyle = $state(normalizeWindowControlStyle(init.windowControlStyle));

  const t = $derived(createTranslator(locale));
  const themeStyle = $derived(themeVariables({ theme, accentColor }));

  $effect(() => {
    document.documentElement.lang = locale;
  });

  onMount(() => {
    if (init.title) {
      document.title = init.title;
    }
    const unlisten = listenDesktopEvent<StudioInitPayload>(
      'widget-studio:appearance',
      (payload) => {
        if (payload.locale && isLocale(payload.locale)) {
          locale = payload.locale;
        }
        if (payload.theme === 'light' || payload.theme === 'dark') {
          theme = payload.theme;
        }
        if (payload.accentColor) {
          accentColor = sanitizeColor(payload.accentColor);
        }
        controlStyle = normalizeWindowControlStyle(payload.windowControlStyle);
        if (payload.title) {
          document.title = payload.title;
        }
      }
    );
    return () => {
      unlisten?.();
    };
  });

  async function handleAddWidget(payload: { title: string; content: string }) {
    const native = getNativeApp();
    if (!native) {
      throw new Error('Native launcher runtime unavailable');
    }
    await native.AddWidgetFromStudio(payload.title, payload.content);
  }
</script>

<div
  class="app-shell studio-app-shell"
  class:dark-theme={theme === 'dark'}
  class:light-theme={theme !== 'dark'}
  data-theme={theme}
  style={themeStyle}
>
  <WindowTitlebar {t} {controlStyle} title="Schema" closeLabel={STUDIO_I18N[locale].close} />
  <main class="studio-window-main">
    <WidgetStudio
      {locale}
      {theme}
      {accentColor}
      isStandaloneWindow={true}
      onaddwidget={handleAddWidget}
    />
  </main>
</div>

<style>
  .studio-app-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    background: var(--page);
  }
  .studio-window-main {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
