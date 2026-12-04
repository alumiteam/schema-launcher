<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    Activity,
    Camera,
    RefreshCw,
    Copy,
    X,
  } from './icons';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type {
    NativeApp,
    ResourceSnapshot,
    ScreenshotItem,
  } from './native';
  import type { createTranslator } from './i18n';
  import { startVisiblePolling, widgetPollInterval } from './performance';
  let {
    widget,
    settings,
    instance,
    native,
    processId,
    running,
    paused = false,
    t,
    onnotify,
  }: {
    widget: 'resources' | 'screenshots';
    settings: Settings;
    instance?: Instance;
    native?: NativeApp;
    processId: number | null;
    running: boolean;
    paused?: boolean;
    t: ReturnType<typeof createTranslator>;
    onnotify: (message: string, error?: boolean) => void;
  } = $props();
  // Poll results are immutable snapshots; avoid deep reactive state per field.
  let resources = $state.raw<ResourceSnapshot | null>(null);
  let history = $state.raw<number[]>([]);
  let screenshots = $state.raw<ScreenshotItem[]>([]);
  let loadingScreenshots = $state(false);
  let galleryError = $state('');
  let imageBusy = $state('');
  let preview = $state.raw<{
    item: ScreenshotItem;
    data: string;
    instanceId: string;
    directory: string;
  } | null>(null);
  let previewDialog = $state<HTMLDialogElement>();
  let alive = true;
  let resourceBusy = false;
  let resourceRefreshQueued = false;
  let galleryRevision = 0;
  let galleryBusy = false;
  let galleryRefreshQueued = false;
  const root = $derived(getInstanceRoot(instance, settings.gameDirectory));
  const screenshotInstance = $derived(
    instance?.installation || instance?.rootDirectory || !settings.mainClass
      ? (instance?.id ?? '')
      : ''
  );
  const graph = $derived(
    history
      .map(
        (v, i) =>
          `${history.length <= 1 ? 0 : (i * 200) / (history.length - 1)},${40 - v * 0.4}`
      )
      .join(' ')
  );
  const statusKey = $derived(
    (
      {
        idle: 'resourceIdle',
        sampling: 'resourceSampling',
        normal: 'resourceNormal',
        pressure: 'resourcePressure',
        unavailable: 'resourceUnavailable',
      } as const
    )[resources?.status ?? 'sampling']
  );
  const percent = (n: number) =>
    `${Math.round(Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0)))}%`;

  async function pollResources() {
    if (!native || !alive || paused || document.hidden) return;
    if (resourceBusy) {
      resourceRefreshQueued = true;
      return;
    }
    resourceBusy = true;
    const pid = processId;
    try {
      const result = await native.GetResourceSnapshot(
        pid ?? 0,
        settings.memoryMB
      );
      if (!alive || paused || document.hidden || processId !== pid) return;
      resources = result;
      history = [
        ...history.slice(-29),
        Math.min(100, Math.max(0, result.cpuPercent)),
      ];
    } catch {
      if (alive && !paused && !document.hidden && processId === pid)
        resources = {
          supported: false,
          cpuPercent: 0,
          systemRAMPercent: 0,
          javaCpuPercent: 0,
          javaResidentMB: 0,
          allocatedMB: settings.memoryMB,
          processAlive: false,
          status: 'unavailable',
          observedAt: '',
        };
    } finally {
      resourceBusy = false;
      if (resourceRefreshQueued) {
        resourceRefreshQueued = false;
        void pollResources();
      }
    }
  }
  async function refreshScreenshots() {
    if (!native || !instance || !alive || paused || document.hidden) return;
    if (galleryBusy) {
      galleryRefreshQueued = true;
      return;
    }
    const revision = ++galleryRevision;
    const id = screenshotInstance;
    const directory = root;
    loadingScreenshots = true;
    galleryBusy = true;
    try {
      const items = await native.GetScreenshots(id, directory);
      if (
        alive &&
        !paused &&
        !document.hidden &&
        revision === galleryRevision
      ) {
        const next = items ?? [];
        if (
          next.length !== screenshots.length ||
          next.some((item, index) => {
            const previous = screenshots[index];
            return (
              item.id !== previous.id ||
              item.takenAt !== previous.takenAt ||
              item.width !== previous.width ||
              item.height !== previous.height ||
              item.thumbnailDataURL !== previous.thumbnailDataURL
            );
          })
        )
          screenshots = next;
        galleryError = '';
      }
    } catch {
      if (alive && revision === galleryRevision)
        galleryError = t('screenshotLoadError');
    } finally {
      galleryBusy = false;
      if (alive) loadingScreenshots = false;
      if (galleryRefreshQueued) {
        galleryRefreshQueued = false;
        void refreshScreenshots();
      }
    }
  }
  async function openScreenshot(item: ScreenshotItem) {
    if (!native || imageBusy) return;
    const id = screenshotInstance;
    const directory = root;
    imageBusy = item.id;
    try {
      const data = await native.ReadScreenshot(id, directory, item.id);
      if (alive && id === screenshotInstance && directory === root)
        preview = { item, data, instanceId: id, directory };
    } catch {
      onnotify(t('screenshotError'), true);
    } finally {
      if (alive) imageBusy = '';
    }
  }
  async function copyScreenshot() {
    if (!native || !preview || imageBusy) return;
    const { item, instanceId, directory } = preview;
    imageBusy = item.id;
    try {
      await native.CopyScreenshot(instanceId, directory, item.id);
      onnotify(t('screenshotCopied'));
    } catch {
      onnotify(t('screenshotError'), true);
    } finally {
      if (alive) imageBusy = '';
    }
  }
  $effect(() => {
    if (preview && previewDialog && !previewDialog.open)
      previewDialog.showModal();
  });
  $effect(() => {
    const key = `${screenshotInstance}:${root}`;
    if (widget === 'screenshots')
      untrack(() => {
        void key;
        galleryRevision++;
        loadingScreenshots = false;
        screenshots = [];
        galleryError = '';
        preview = null;
      });
  });
  $effect(() => {
    const pid = processId;
    const limit = settings.memoryMB;
    if (widget === 'resources')
      untrack(() => {
        void pid;
        void limit;
        resources = null;
        history = [];
      });
  });
  $effect(() => {
    if (!native || paused) return;
    const mode = settings.performanceMode;
    const interval = widgetPollInterval(widget, mode, running);
    let task: () => Promise<void>;
    if (widget === 'resources') {
      void processId;
      void settings.memoryMB;
      task = pollResources;
    } else {
      void screenshotInstance;
      void root;
      task = refreshScreenshots;
    }
    // Give the desktop a frame to settle and avoid waking every integration
    // together when Welcome or another overlay closes.
    const initialDelay = widget === 'resources' ? 300 : 900;
    return untrack(() =>
      startVisiblePolling(task, interval, document, initialDelay)
    );
  });
  onMount(() => {
    alive = true;
    return () => {
      alive = false;
      galleryRevision++;
      previewDialog?.close();
    };
  });
</script>

<article class="widget advanced-widget">
  <div class="widget-heading">
    <h3>
      {#if widget === 'resources'}<Activity size={17} />{t('resourcesTitle')}
      {:else if widget === 'screenshots'}<Camera size={17} />{t(
          'screenshotsTitle'
        )}
      {/if}
    </h3>
    {#if widget === 'screenshots'}<button
        class="icon-button"
        title={t('refreshScreenshots')}
        aria-label={t('refreshScreenshots')}
        disabled={loadingScreenshots || !native || !instance || paused}
        onclick={refreshScreenshots}
        ><RefreshCw
          size={14}
          class={loadingScreenshots ? 'spin' : ''}
        /></button
      >
    {/if}
  </div>
  {#if !native}<p class="desktop-note">{t('desktopWidget')}</p>{/if}
  {#if widget === 'resources'}
    <dl class="metrics">
      <div>
        <dt>{t('systemCPU')}</dt>
        <dd>{resources?.supported ? percent(resources.cpuPercent) : '—'}</dd>
      </div>
      <div>
        <dt>{t('javaCPU')}</dt>
        <dd>
          {resources?.processAlive ? percent(resources.javaCpuPercent) : '—'}
        </dd>
      </div>
      <div>
        <dt>{t('javaMemory')}</dt>
        <dd>
          {resources?.processAlive
            ? `${Math.round(resources.javaResidentMB)} MB`
            : '—'}
        </dd>
      </div>
      <div>
        <dt>{t('allocatedJava')}</dt>
        <dd>{resources?.allocatedMB ?? settings.memoryMB} MB</dd>
      </div>
    </dl>
    <svg
      class="resource-chart"
      viewBox="0 0 200 40"
      preserveAspectRatio="none"
      aria-hidden="true"><path d="M0 39 H200" /><polyline points={graph} /></svg
    >
    <p
      class="resource-status"
      class:pressure={resources?.status === 'pressure'}
    >
      <span></span>{t(native ? statusKey : 'resourceUnavailable')}
    </p>
    <p class="hint">{t('resourceHint')}</p>
  {:else if widget === 'screenshots'}
    {#if galleryError}<p class="error" role="alert">{galleryError}</p>{/if}
    <div class="screenshot-gallery">
      {#each screenshots.slice(0, 12) as item (item.id)}<button
          aria-label={item.name}
          class="screenshot"
          disabled={!!imageBusy}
          onclick={() => openScreenshot(item)}
          ><img
            src={item.thumbnailDataURL}
            alt={item.name}
            loading="lazy"
          /><span>{item.name}</span></button
        >{:else}<p class="empty">
          {loadingScreenshots ? t('resourceSampling') : t('noScreenshots')}
        </p>{/each}
    </div>
  {/if}
</article>
{#if preview}<dialog
    class="screenshot-dialog"
    bind:this={previewDialog}
    aria-labelledby="screenshot-title"
    oncancel={(e) => {
      e.preventDefault();
      preview = null;
    }}
  >
    <header>
      <div>
        <h2 id="screenshot-title">{preview.item.name}</h2>
        <span>{preview.item.width} × {preview.item.height}</span>
      </div>
      <button
        class="icon-button"
        aria-label={t('closeScreenshot')}
        onclick={() => (preview = null)}><X size={20} /></button
      >
    </header>
    <img class="full-screenshot" src={preview.data} alt={preview.item.name} />
    <footer>
      <button
        disabled={!!imageBusy}
        onclick={copyScreenshot}
        ><Copy size={15} />{t('copyScreenshot')}</button
      >
    </footer>
  </dialog>{/if}

<style>
  .advanced-widget {
    min-width: 0;
    container-type: inline-size;
    container-name: launcher-widget;
  }
  .widget-heading {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
  }
  .widget-heading h3 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 13px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .widget-heading h3 :global(svg) {
    flex-shrink: 0;
  }
  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: transparent;
    border-radius: 16px;
    width: 30px;
    height: 30px;
    color: var(--muted);
    flex: none;
  }
  .icon-button:hover {
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .desktop-note,
  .hint,
  .empty {
    font-size: 13px;
    line-height: 1.7;
    color: var(--muted);
  }
  .desktop-note {
    margin-bottom: 12px;
  }
  .hint {
    margin-top: 10px;
    font-size: 12px;
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .metrics div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    border-radius: var(--m3-shape-medium, 18px);
    background: var(--m3-surface-container);
    border: 1px solid var(--m3-outline-variant);
  }
  .metrics dt {
    font-size: 13px;
    color: var(--muted);
    font-weight: 550;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .metrics dd {
    font-size: 14px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    margin: 0;
    color: var(--text);
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .resource-chart {
    height: 38px;
    width: 100%;
    margin: 14px 0 9px;
    overflow: hidden;
  }
  .resource-chart path {
    stroke: var(--border);
  }
  .resource-chart polyline {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .resource-status {
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 14px;
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--m3-surface-container);
    border: 1px solid var(--m3-outline-variant);
    color: var(--text-soft);
    margin: 10px 0 6px;
  }
  .resource-status span {
    height: 6px;
    width: 6px;
    border-radius: 50%;
    background: #4f7a38;
    flex: none;
  }
  .resource-status.pressure span {
    background: #c77b32;
  }
  .resource-status.pressure {
    color: #c77b32;
  }
  .pressure span {
    background: #c77b32;
  }
  .error {
    color: var(--error-text, #b04640);
    font-size: 13px;
    line-height: 1.5;
    margin-top: 9px;
  }
  .screenshot-gallery {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
  }
  .screenshot-gallery > .empty {
    grid-column: 1/-1;
  }
  .screenshot {
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 16px;
    overflow: hidden;
    background: var(--surface-soft);
    text-align: left;
    min-width: 0;
  }
  .screenshot > img {
    width: 100%;
    height: 90px;
    object-fit: cover;
    display: block;
  }
  .screenshot > span {
    display: block;
    font-size: 12px;
    color: var(--muted);
    padding: 7px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .screenshot:hover {
    border-color: var(--accent);
  }
  .screenshot-dialog {
    width: min(1000px, calc(100vw - 40px));
    max-height: calc(100dvh - 40px);
    padding: 18px;
    border: 1px solid var(--border);
    border-radius: 18px;
    background: var(--surface-floating);
    color: var(--text);
    overflow: auto;
    overscroll-behavior: contain;
  }
  .screenshot-dialog::backdrop {
    background: #0008;
    backdrop-filter: var(--overlay-filter, none);
    -webkit-backdrop-filter: var(--overlay-filter, none);
  }
  .screenshot-dialog header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
    gap: 14px;
  }
  .screenshot-dialog header > div {
    min-width: 0;
  }
  .screenshot-dialog h2 {
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .screenshot-dialog header span {
    font-size: 13px;
    color: var(--muted);
  }
  .full-screenshot {
    display: block;
    max-width: 100%;
    max-height: calc(100dvh - 220px);
    object-fit: contain;
    margin: auto;
    border-radius: 16px;
  }
  .screenshot-dialog footer {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 14px;
  }
  .screenshot-dialog footer button {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 10px 12px;
    border-radius: 16px;
    border: 1px solid var(--border);
    background: var(--surface-soft);
    color: var(--text);
    font-size: 12px;
    text-decoration: none;
    min-width: 0;
    max-width: 100%;
    white-space: normal;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .advanced-widget :global(.spin) {
    animation: widget-spin 1s linear infinite;
  }
  @keyframes widget-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .advanced-widget :global(.spin),
    .screenshot-dialog :global(.spin) {
      animation: none;
    }
  }
  @media (max-width: 500px) {
    .screenshot-gallery {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @container launcher-widget (max-width: 400px) {
    .screenshot-gallery {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @container launcher-widget (max-width: 180px) {
    .screenshot-gallery {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
