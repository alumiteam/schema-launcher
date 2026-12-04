<script lang="ts">
  import { onMount } from 'svelte';
  import {
    closeDesktopWindow,
    getDesktopPlatform,
    minimizeDesktopWindow,
    toggleMaximizeDesktopWindow,
  } from './desktop-runtime';
  import { Copy, Square } from './icons';
  import MaterialSymbol from './icons/MaterialSymbol.svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import HorizonLogo from './HorizonLogo.svelte';
  import type { Translator } from './i18n';
  import type { WindowControlStyle } from './interface-appearance';
  import { windowTitlebar } from './window-titlebar';

  let { t, horizon = false, title, closeLabel, controlStyle = 'material', preview = false }: {
    t: Translator;
    horizon?: boolean;
    title?: string;
    closeLabel?: string;
    controlStyle?: WindowControlStyle;
    preview?: boolean;
  } = $props();
  let desktop = $state(false);
  let maximized = $state(false);
  const actions = {
    minimize: minimizeDesktopWindow,
    maximize: toggleMaximizeDesktopWindow,
    close: closeDesktopWindow,
  };
  const labels = $derived({
    minimize: t('windowMinimize'),
    maximize: t('windowMaximizeRestore'),
    close: closeLabel ?? t('windowClose'),
  });
  const icons = $derived({
    minimize: 'remove',
    maximize: maximized ? 'close_fullscreen' : 'open_in_full',
    close: 'close',
  } as const);
  const order = $derived(
    controlStyle === 'macos'
      ? (['close', 'minimize', 'maximize'] as const)
      : (['minimize', 'maximize', 'close'] as const)
  );
  async function updateMaximized() {
    if (desktop) maximized = await getCurrentWindow().isMaximized().catch(() => false);
  }
  onMount(() => {
    if (preview) return;
    void getDesktopPlatform().then((platform) => {
      desktop = platform !== 'web';
      void updateMaximized();
    });
  });
</script>

<svelte:window onresize={preview ? undefined : updateMaximized} />

{#snippet controlIcon(control: keyof typeof actions)}
  {#if control === 'maximize' && controlStyle === 'windows'}
    {#if maximized}
      <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
    {:else}
      <Square size={12} strokeWidth={1.8} aria-hidden="true" />
    {/if}
  {:else}
    <MaterialSymbol name={icons[control]} size={controlStyle === 'macos' ? 9 : 16} />
  {/if}
{/snippet}

{#snippet controls()}
  <span class="window-controls">
    {#each order as control (control)}
      {#if preview}
        <span class="window-control" data-control={control}>
          {@render controlIcon(control)}
        </span>
      {:else}
        <button
          type="button"
          class="window-control"
          data-control={control}
          aria-label={labels[control]}
          title={labels[control]}
          onclick={actions[control]}
        >
          {@render controlIcon(control)}
        </button>
      {/if}
    {/each}
  </span>
{/snippet}

{#if preview}
  <span class="window-titlebar-preview" data-control-style={controlStyle} aria-hidden="true">
    <img src="/branding/schema-map-32.png" width="14" height="14" alt="" />
    {@render controls()}
  </span>
{:else if desktop}
  <div class="window-titlebar-space" class:horizon-bar={horizon}>
    <div
      class="window-titlebar"
      class:horizon-bar={horizon}
      data-control-style={controlStyle}
      popover="manual"
      use:windowTitlebar
    >
      <button
        type="button"
        class="window-drag-region"
        data-tauri-drag-region
        tabindex="-1"
        aria-label={t('windowMaximizeRestore')}
        ondblclick={toggleMaximizeDesktopWindow}
      >
        {#if horizon}
          <span class="horizon-window-label" aria-hidden="true">
            <HorizonLogo size={18} /> Horizon
          </span>
        {:else}
          <span class="window-caption" aria-hidden="true">
            <img src="/branding/schema-map-32.png" width="18" height="18" alt="" />
            {title ?? ''}
          </span>
        {/if}
      </button>
      {@render controls()}
    </div>
  </div>
{/if}

<style>
  .window-titlebar-space {
    height: 38px;
    flex-shrink: 0;
  }
  .window-titlebar {
    position: fixed;
    inset: 0 0 auto;
    width: 100%;
    margin: 0;
    display: flex;
    height: 34px;
    flex-shrink: 0;
    padding: 0 6px 0 12px;
    color: var(--text-soft);
    background: var(--win-header);
    border: 0;

    border-radius: 0;
    overflow: visible;
    user-select: none;
  }
  .window-drag-region {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: flex-start;
    min-width: 0;
    gap: 8px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--text);
    font-size: 11px;
    line-height: 1;
    cursor: default;
  }
  .window-controls {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .window-caption {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    pointer-events: none;
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
  }
  .window-control {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--m3-surface-container);
    color: var(--text-soft);
  }
  button.window-control:hover {
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  button.window-control[data-control='close']:hover {
    background: #c42b3a;
    color: #fff;
  }
  button.window-control:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: -2px;
  }
  .window-titlebar-space.horizon-bar,
  .window-titlebar.horizon-bar {
    height: 36px;
  }
  .window-titlebar.horizon-bar {
    padding: 0 0 0 clamp(12px, 3vw, 40px);
    background: var(--win-header);
  }
  .horizon-window-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    pointer-events: none;
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
  }
  .horizon-bar .window-controls { padding-inline-end: 4px; }
  [data-control-style='macos'] .window-controls {
    gap: 0;
  }
  [data-control-style='macos'] .window-control {
    width: 22px;
    height: 28px;
    border-radius: 6px;
    background: transparent;
    box-shadow: none;
    color: #251d19;
  }
  [data-control-style='macos'] .window-control::before {
    content: '';
    grid-area: 1 / 1;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--control-fill);
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 14%);
  }
  [data-control-style='macos'] [data-control='close'] {
    --control-fill: #f36b63;
  }
  [data-control-style='macos'] [data-control='minimize'] {
    --control-fill: #f5bd4f;
  }
  [data-control-style='macos'] [data-control='maximize'] {
    --control-fill: #60c874;
  }
  [data-control-style='macos'] .window-controls button.window-control:hover {
    background: transparent;
    color: #251d19;
  }
  [data-control-style='macos'] .window-control :global(svg) {
    grid-area: 1 / 1;
    opacity: 0;
  }
  [data-control-style='macos'] .window-controls:is(:hover, :focus-within) .window-control :global(svg) {
    opacity: 1;
  }
  [data-control-style='macos'] button.window-control:active::before {
    background: color-mix(in srgb, var(--control-fill), black 15%);
  }
  .window-titlebar[data-control-style='windows'] {
    padding-inline-end: 0;
  }
  [data-control-style='windows'] .window-controls {
    gap: 0;
    padding: 0;
  }
  [data-control-style='windows'] .window-control {
    width: 44px;
    height: 100%;
    border-radius: 0;
    background: transparent;
  }
  [data-control-style='windows'] button.window-control:hover {
    background: var(--m3-surface-container-high);
    color: var(--text);
  }
  [data-control-style='windows'] button.window-control[data-control='close']:hover {
    background: #c42b3a;
    color: #fff;
  }
  .window-titlebar-preview {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    height: 28px;
    padding-inline: 6px 4px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--win-header);
  }
  .window-titlebar-preview img {
    flex: none;
  }
  .window-titlebar-preview .window-control {
    width: 18px;
    height: 18px;
  }
  .window-titlebar-preview .window-control :global(svg) {
    max-width: 11px;
    max-height: 11px;
  }
</style>
