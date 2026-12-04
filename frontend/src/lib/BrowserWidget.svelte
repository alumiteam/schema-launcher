<script module lang="ts">
  let youtubeClosing = Promise.resolve();
</script>

<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import {
    BookOpen,
    RefreshCw,
    ExternalLink,
    ArrowLeft,
    ArrowRight,
    Search,
    Play,
  } from './icons';
  import House from '@lucide/svelte/icons/house';
  import {
    desktopServiceURL,
    isTauriRuntime,
    openExternalURL,
  } from './desktop-runtime';
  import type { Translator, Locale } from './i18n';

  let {
    youtube = false,
    locale,
    t,
    theme = 'dark',
    floorHidden = false,
    paused = false,
  }: {
    youtube?: boolean;
    locale?: Locale;
    t: Translator;
    theme?: 'light' | 'dark';
    floorHidden?: boolean;
    paused?: boolean;
  } = $props();

  const wikiUrl = $derived(
    locale === 'uk'
      ? 'https://uk.minecraft.wiki'
      : locale === 'es'
        ? 'https://es.minecraft.wiki'
        : locale === 'de'
          ? 'https://de.minecraft.wiki'
          : locale === 'ru'
            ? 'https://ru.minecraft.wiki'
            : 'https://minecraft.wiki'
  );

  let iframeKey = $state(0);
  let isIdle = $state(false);
  let lastActive = $state(Date.now());
  let iframeEl = $state<HTMLIFrameElement>();
  let viewport = $state<HTMLDivElement>();
  let siteFailed = $state(false);
  let youtubeReady = $state(false);
  let overlayBlocked = $state(false);
  let searchQuery = $state('');
  const native = isTauriRuntime();
  const title = $derived(youtube ? 'YouTube' : 'Minecraft Wiki');
  const youtubeUrl = 'https://www.youtube.com/';
  const isSystemDark = $derived(theme === 'dark');

  const frameSrc = $derived(
    desktopServiceURL(
      `/api/browser-proxy?theme=${isSystemDark ? 'dark' : 'light'}&url=${encodeURIComponent(wikiUrl)}`
    )
  );

  const BROWSER_I18N = {
    en: {
      back: 'Back',
      forward: 'Forward',
      home: 'Home page',
      refresh: 'Refresh',
      openExternal: 'Open in system browser',
      searchPlaceholder: 'Search YouTube or paste link',
      loadingYoutube: 'Loading YouTube…',
      idleSuspended: 'Minecraft Wiki paused due to inactivity over 10 min',
      backgroundSuspended:
        'Minecraft Wiki paused in background to save FPS and RAM',
      resume: 'Resume',
    },
    uk: {
      back: 'Назад',
      forward: 'Вперед',
      home: 'Початкова сторінка',
      refresh: 'Оновити',
      openExternal: 'Відкрити в системному браузері',
      searchPlaceholder: 'Пошук на YouTube або посилання',
      loadingYoutube: 'Завантаження YouTube…',
      idleSuspended:
        'Minecraft Wiki призупинено через відсутність активності понад 10 хв',
      backgroundSuspended:
        'Minecraft Wiki призупинено у фоні для економії FPS та пам’яті',
      resume: 'Відновити',
    },
    ru: {
      back: 'Назад',
      forward: 'Вперёд',
      home: 'Начальная страница',
      refresh: 'Обновить',
      openExternal: 'Открыть в браузере',
      searchPlaceholder: 'Поиск в YouTube или ссылка',
      loadingYoutube: 'Загрузка YouTube…',
      idleSuspended:
        'Minecraft Wiki приостановлена из-за неактивности более 10 мин',
      backgroundSuspended:
        'Minecraft Wiki приостановлена в фоне для экономии FPS и памяти',
      resume: 'Возобновить',
    },
    pl: {
      back: 'Wstecz',
      forward: 'Dalej',
      home: 'Strona główna',
      refresh: 'Odśwież',
      openExternal: 'Otwórz w przeglądarce systemowej',
      searchPlaceholder: 'Szukaj w YouTube lub wklej link',
      loadingYoutube: 'Ładowanie YouTube…',
      idleSuspended:
        'Minecraft Wiki wstrzymana z powodu braku aktywności przez ponad 10 min',
      backgroundSuspended:
        'Minecraft Wiki wstrzymana w tle, aby oszczędzać FPS i pamięć RAM',
      resume: 'Wznów',
    },
    de: {
      back: 'Zurück',
      forward: 'Vorwärts',
      home: 'Startseite',
      refresh: 'Aktualisieren',
      openExternal: 'Im Browser öffnen',
      searchPlaceholder: 'Auf YouTube suchen oder Link einfügen',
      loadingYoutube: 'YouTube wird geladen…',
      idleSuspended: 'Minecraft Wiki wegen Inaktivität (> 10 Min.) pausiert',
      backgroundSuspended:
        'Minecraft Wiki im Hintergrund pausiert, um FPS und RAM zu sparen',
      resume: 'Fortsetzen',
    },
    es: {
      back: 'Atrás',
      forward: 'Adelante',
      home: 'Página de inicio',
      refresh: 'Actualizar',
      openExternal: 'Abrir en navegador',
      searchPlaceholder: 'Buscar en YouTube o pegar enlace',
      loadingYoutube: 'Cargando YouTube…',
      idleSuspended:
        'Minecraft Wiki pausada por inactividad durante más de 10 min',
      backgroundSuspended:
        'Minecraft Wiki pausada en segundo plano para ahorrar FPS y RAM',
      resume: 'Reanudar',
    },
  };

  const ui = $derived(BROWSER_I18N[locale ?? 'en'] ?? BROWSER_I18N.en);

  const OVERLAY_SELECTOR =
    ':root[data-theme-transition], dialog[open], .select-popup:popover-open, .desktop-context-menu, .workspace-resizing, .workspace-panel-dragging, .dragging';

  function hasBlockingOverlay() {
    try {
      return !!document.querySelector(OVERLAY_SELECTOR);
    } catch {
      return !!document.querySelector(':root[data-theme-transition], dialog[open], .desktop-context-menu, .workspace-resizing, .workspace-panel-dragging, .dragging');
    }
  }

  function touch() {
    lastActive = Date.now();
    if (isIdle) isIdle = false;
  }

  let syncYoutubePosition: (() => void) | undefined;
  $effect(() => {
    void [theme, paused, floorHidden, iframeKey, siteFailed];
    syncYoutubePosition?.();
  });

  $effect(() => {
    if (!youtube || !native || !viewport) return;
    const target = viewport;
    let frame = 0;
    let previous: string | undefined;
    let work = youtubeClosing;
    let disposed = false;
    let pending = false;
    let needsFollowUp = false;
    let idleClose: ReturnType<typeof setTimeout> | undefined;
    const panel = target.closest('.workspace-column');
    const watchedAnimations = new WeakSet<Animation>();
    const clipParents: Array<{ el: HTMLElement; clipX: boolean; clipY: boolean }> = [];
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clipX = style.overflowX !== 'visible';
      const clipY = style.overflowY !== 'visible';
      if (clipX || clipY) clipParents.push({ el: parent, clipX, clipY });
    }

    function sync() {
      frame = 0;
      if (disposed) return;
      if (pending) {
        needsFollowUp = true;
        return;
      }
      const currentTheme = theme;
      const hasOverlay = hasBlockingOverlay();
      if (overlayBlocked !== hasOverlay) overlayBlocked = hasOverlay;
      const shouldPauseMedia = document.hidden || paused || floorHidden;
      if (shouldPauseMedia && youtubeReady && idleClose === undefined) {
        idleClose = setTimeout(() => {
          idleClose = undefined;
          if (disposed || !(document.hidden || paused || floorHidden)) return;
          previous = undefined;
          youtubeReady = false;
          pending = true;
          work = work.then(() => invoke<void>('youtube_view', { action: 'close' }))
            .catch(() => {})
            .finally(finishSync);
        }, 90_000);
      } else if (!shouldPauseMedia) {
        clearTimeout(idleClose);
        idleClose = undefined;
      }
      let bounds: number[] | null = null;
      let contentBounds: number[] | null = null;
      if (!shouldPauseMedia && !hasOverlay && !siteFailed && !target.closest('.workspace-overview')) {
        for (const animation of panel?.getAnimations() ?? []) {
          if (!watchedAnimations.has(animation)) {
            watchedAnimations.add(animation);
            void animation.finished.then(scheduleSync, scheduleSync);
          }
        }
        const rect = target.getBoundingClientRect();
        const fullLeft = rect.left + target.clientLeft;
        const fullTop = rect.top + target.clientTop;
        const fullWidth = target.clientWidth;
        const fullHeight = target.clientHeight;
        let left = Math.max(0, fullLeft);
        let top = Math.max(0, fullTop);
        let right = Math.min(innerWidth, fullLeft + fullWidth);
        let bottom = Math.min(innerHeight, fullTop + fullHeight);
        for (let i = 0; i < clipParents.length; i++) {
          const { el, clipX, clipY } = clipParents[i];
          const clip = el.getBoundingClientRect();
          if (clipX) {
            left = Math.max(left, clip.left + el.clientLeft);
            right = Math.min(right, clip.left + el.clientLeft + el.clientWidth);
          }
          if (clipY) {
            top = Math.max(top, clip.top + el.clientTop);
            bottom = Math.min(bottom, clip.top + el.clientTop + el.clientHeight);
          }
        }
        left = Math.ceil(left); top = Math.ceil(top);
        right = Math.floor(right); bottom = Math.floor(bottom);
        if (right - left >= 40 && bottom - top >= 40 && fullWidth >= 80 && fullHeight >= 80) {
          bounds = [left, top, right - left, bottom - top];
          contentBounds = [
            Math.round(fullLeft),
            Math.round(fullTop),
            Math.round(fullWidth),
            Math.round(fullHeight),
          ];
        }
      }
      const key = JSON.stringify({
        bounds,
        contentBounds,
        attempt: iframeKey,
        theme: currentTheme,
        pauseMedia: bounds ? false : shouldPauseMedia,
      });
      if (key === previous || (previous === undefined && !bounds)) return;
      previous = key;
      pending = true;
      work = work.then(() => disposed ? undefined : invoke<void>('youtube_view', {
        bounds,
        contentBounds,
        theme: currentTheme,
        pauseMedia: bounds ? false : shouldPauseMedia,
      }))
        .then(() => {
          if (!disposed && bounds) youtubeReady = true;
        })
        .catch(() => { if (!disposed) siteFailed = true; })
        .finally(finishSync);
    }

    function finishSync() {
      pending = false;
      if (needsFollowUp) {
        needsFollowUp = false;
        scheduleSync();
      }
    }

    function scheduleSync() {
      if (disposed || frame) return;
      if (document.hidden) sync();
      else frame = requestAnimationFrame(sync);
    }

    function onVisibilityChange() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      scheduleSync();
    }

    const ro = new ResizeObserver(scheduleSync);
    ro.observe(target);
    for (const { el } of clipParents) ro.observe(el);
    const overlays = 'dialog, .select-popup, .desktop-context-menu';
    const mo = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          if (record.target instanceof Element &&
            record.target.matches(`${overlays}, :root, .instance-desktop, .workspace-strip, .workspace-column, .desktop-floor`)) {
            scheduleSync();
            return;
          }
        } else {
          for (const nodes of [record.addedNodes, record.removedNodes]) {
            for (const node of nodes) {
              if (node instanceof Element && (node.matches(overlays) || node.querySelector(overlays))) {
                scheduleSync();
                return;
              }
            }
          }
        }
      }
    });
    mo.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['class', 'open', 'hidden', 'data-theme-transition'],
    });
    syncYoutubePosition = scheduleSync;
    scheduleSync();
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('toggle', scheduleSync, true);
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('scroll', scheduleSync, { capture: true, passive: true });
    window.addEventListener('pointerdown', scheduleSync, { capture: true, passive: true });
    window.addEventListener('pointerup', scheduleSync, { capture: true, passive: true });
    window.addEventListener('keydown', scheduleSync, { capture: true, passive: true });
    return () => {
      disposed = true;
      syncYoutubePosition = undefined;
      ro.disconnect();
      mo.disconnect();
      clearTimeout(idleClose);
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('toggle', scheduleSync, true);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, { capture: true });
      window.removeEventListener('pointerdown', scheduleSync, { capture: true });
      window.removeEventListener('pointerup', scheduleSync, { capture: true });
      window.removeEventListener('keydown', scheduleSync, { capture: true });
      youtubeClosing = work.then(() => invoke<void>('youtube_view', { action: 'close' })).catch(() => {});
    };
  });

  $effect(() => {
    if (youtube || paused || floorHidden) return;
    const events = ['pointerdown', 'keydown', 'wheel', 'focus'];
    for (const ev of events) {
      window.addEventListener(ev, touch, { passive: true });
    }
    const timer = setInterval(() => {
      // 10 minutes = 600,000 ms
      if (Date.now() - lastActive > 10 * 60 * 1000) {
        isIdle = true;
      }
    }, 15000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, touch);
      }
      clearInterval(timer);
    };
  });

  function navigateYoutube(action: 'back' | 'forward' | 'home' | 'reload' | 'external') {
    if (native) void invoke('youtube_view', { action }).catch(() => {
      if (action === 'external') openExternalURL(youtubeUrl);
    });
    else if (action === 'external') window.open(youtubeUrl, '_blank', 'noreferrer');
  }

  function submitYoutubeSearch(event: SubmitEvent) {
    event.preventDefault();
    const q = searchQuery.trim();
    if (!q || !native || paused || siteFailed) return;
    void invoke('youtube_view', { query: q }).catch(() => {});
  }

  function reload(action: 'home' | 'reload' = 'reload') {
    if (youtube) {
      if (siteFailed) {
        siteFailed = false;
        youtubeReady = false;
        iframeKey++;
        return;
      }
      if (action === 'home') searchQuery = '';
      return navigateYoutube(action);
    }
    iframeKey++;
    touch();
  }

  function goBack() {
    if (youtube) return navigateYoutube('back');
    try {
      iframeEl?.contentWindow?.history.back();
    } catch {
      reload();
    }
  }

  function goForward() {
    if (youtube) return navigateYoutube('forward');
    try {
      iframeEl?.contentWindow?.history.forward();
    } catch {}
  }

  function openExternal() {
    if (youtube) return navigateYoutube('external');
    if (isTauriRuntime()) {
      openExternalURL(wikiUrl);
    } else {
      window.open(wikiUrl, '_blank', 'noreferrer');
    }
  }
</script>

<article class="widget wiki-widget">
  <div class="wiki-header">
    <div class="wiki-actions">
      <button
        type="button"
        class="browser-btn"
        title={ui.back}
        aria-label={ui.back}
        disabled={!native || (youtube && (siteFailed || paused))}
        onclick={goBack}
      >
        <ArrowLeft size={14} />
      </button>
      <button
        type="button"
        class="browser-btn"
        title={ui.forward}
        aria-label={ui.forward}
        disabled={!native || (youtube && (siteFailed || paused))}
        onclick={goForward}
      >
        <ArrowRight size={14} />
      </button>
      <button
        type="button"
        class="browser-btn"
        title={ui.home}
        aria-label={ui.home}
        disabled={!native || (youtube && (siteFailed || paused))}
        onclick={() => reload('home')}
      >
        <House size={16} />
      </button>
      <button
        type="button"
        class="browser-btn"
        title={ui.refresh}
        aria-label={ui.refresh}
        disabled={!native || (youtube && paused)}
        onclick={() => reload()}
      >
        <RefreshCw size={14} />
      </button>
    </div>
    {#if youtube && native}
      <form class="yt-search" onsubmit={submitYoutubeSearch}>
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          bind:value={searchQuery}
          placeholder={ui.searchPlaceholder}
          aria-label={ui.searchPlaceholder}
          disabled={siteFailed || paused}
          maxlength="300"
        />
      </form>
    {/if}
    <div class="wiki-external">
      <button
        type="button"
        class="browser-btn"
        title={ui.openExternal}
        aria-label={ui.openExternal}
        onclick={openExternal}
      >
        <ExternalLink size={14} />
      </button>
    </div>
  </div>

  <div class="wiki-viewport" bind:this={viewport}>
    {#if youtube}
      {#if !native || siteFailed}
        <div class="wiki-standby">
          <Play size={28} />
          <button class="widget-action" type="button" onclick={openExternal}>{ui.openExternal}</button>
        </div>
      {:else if paused || floorHidden}
        <div class="wiki-standby">
          <Play size={28} />
          <p>{t('youtubeWidgetPaused')}</p>
        </div>
      {:else if !youtubeReady && !overlayBlocked}
        <div class="wiki-standby">
          <Play size={28} />
          <p role="status">{ui.loadingYoutube}</p>
        </div>
      {/if}
    {:else if paused || floorHidden || isIdle}
      <div class="wiki-standby browser-standby">
        <BookOpen size={36} />
        <p>
          {isIdle ? ui.idleSuspended : ui.backgroundSuspended}
        </p>
        {#if isIdle && !paused && !floorHidden}<button
          type="button"
          class="widget-action"
          onclick={() => {
            touch();
          }}
        >
          {ui.resume}
        </button>{/if}
      </div>
    {:else if !native}
      <div class="wiki-standby">
        <BookOpen size={28} />
        <button class="widget-action" type="button" onclick={openExternal}>{ui.openExternal}</button>
      </div>
    {:else}
      {#key iframeKey}
        <iframe
          bind:this={iframeEl}
          src={frameSrc}
          {title}
          loading="lazy"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
          class="wiki-frame"
        ></iframe>
      {/key}
    {/if}
  </div>
</article>

<style>
  .wiki-widget {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    box-sizing: border-box;
    container-type: inline-size;
    padding: 8px 12px 12px;
    gap: 8px;
    contain: content;
  }
  .wiki-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    min-height: 32px;
  }
  .wiki-actions,
  .wiki-external {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }
  .browser-btn {
    width: 36px;
    height: 36px;
    padding: 0;
    background: transparent;
    border: 0;
    cursor: pointer;
    border-radius: var(--m3-shape-full);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color 150ms,
      color 150ms;
  }
  .browser-btn:hover:not(:disabled) {
    background: var(--surface-soft);
    color: var(--text);
  }
  .browser-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .browser-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .yt-search {
    flex: 1;
    min-width: 0;
    height: 36px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-radius: var(--m3-shape-full);
    background: var(--surface-soft);
    border: 1px solid var(--m3-outline-variant, var(--border));
    color: var(--muted);
    transition: border-color 150ms;
  }
  .yt-search:focus-within {
    border-color: var(--accent);
    color: var(--text);
  }
  .yt-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 12px;
  }
  .yt-search input::placeholder {
    color: var(--muted);
  }
  .yt-search :global(svg) {
    flex-shrink: 0;
  }
  .wiki-viewport {
    flex: 1 1 0;
    min-height: 100px;
    border-radius: 12px;
    overflow: hidden;
    background: var(--surface-soft, #1e1e1e);
    border: 1px solid var(--m3-outline-variant, rgba(255, 255, 255, 0.1));
    position: relative;
  }
  .wiki-frame {
    width: 100%;
    height: 100%;
    border: none;
    display: block;
    background: var(--surface-soft, #1e1e1e);
  }
  .wiki-standby {
    position: absolute;
    inset: 0;
    background: var(--surface-soft, #1e1e1e);
    color: var(--muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 20px;
    text-align: center;
    font-size: 12px;
  }
  .wiki-standby p {
    margin: 0;
  }
  .widget-action {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    font-size: 12px;
    font-weight: 500;
    border-radius: var(--m3-shape-full);
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    border: 0;
    cursor: pointer;
    transition: opacity 150ms;
  }
  .widget-action:hover {
    opacity: 0.9;
  }
  @container (max-width: 400px) {
    .wiki-header { flex-wrap: wrap; gap: 4px 8px; }
    .yt-search { order: 1; flex-basis: 100%; }
    .wiki-external { margin-inline-start: auto; }
  }
</style>
