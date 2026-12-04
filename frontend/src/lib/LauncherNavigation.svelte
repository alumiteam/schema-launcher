<script lang="ts">
  import { LoaderCircle } from './icons';
  import MaterialSymbol from './icons/MaterialSymbol.svelte';
  import type { MaterialSymbolName } from './icons/material-symbols';

  interface Entry {
    id: string;
    title: string;
    icon: MaterialSymbolName;
    open: () => void;
    preload?: () => void;
  }

  let {
    entries,
    active,
    label,
    searchLabel,
    searchTitle,
    blocked,
    compact,
    iconsOnly,
    loadingSearch,
    onSearch,
    preloadSearch,
  }: {
    entries: Entry[];
    active: string;
    label: string;
    searchLabel: string;
    searchTitle: string;
    blocked: boolean;
    compact: boolean;
    iconsOnly: boolean;
    loadingSearch: boolean;
    onSearch: () => void;
    preloadSearch: () => void;
  } = $props();
</script>

<nav
  aria-label={label}
  class="material-navigation"
  class:compact
  class:icons-only={iconsOnly}
  inert={blocked}
>
  {#each entries as entry (entry.id)}
    <button
      type="button"
      class:active={active === entry.id}
      aria-current={active === entry.id ? 'page' : undefined}
      aria-label={entry.title}
      title={entry.title}
      onpointerenter={entry.preload}
      onfocus={entry.preload}
      onclick={entry.open}
    >
      <span class="indicator"><MaterialSymbol name={entry.icon} /></span>
      {#if !iconsOnly}<span class="rail-label">{entry.title}</span>{/if}
    </button>
  {/each}
  <button
    type="button"
    class="navigation-search"
    title={searchTitle}
    aria-label={searchLabel}
    aria-keyshortcuts="Control+k Meta+k"
    aria-busy={loadingSearch}
    onpointerenter={preloadSearch}
    onfocus={preloadSearch}
    onclick={onSearch}
  >
    <span class="indicator">
      {#if loadingSearch}<LoaderCircle class="spin" size={24} />{:else}<MaterialSymbol name="manage_search" />{/if}
    </span>
    {#if !iconsOnly}<span class="rail-label">{searchLabel}</span>{/if}
  </button>
</nav>

<style>
  .material-navigation {
    position: absolute;
    z-index: 5;
    inset-block: 16px;
    inset-inline-start: var(--nav-inset);
    width: var(--nav-width);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 4px;
    overflow: auto;
    scrollbar-width: none;
  }
  :global(.app-shell:has(.window-titlebar-space)) .material-navigation {
    inset-block-start: 54px;
  }
  :global(.app-shell[data-navigation-side='right']) .material-navigation {
    inset-inline-start: auto;
    inset-inline-end: var(--nav-inset);
  }
  button {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    gap: 4px;
    width: 100%;
    min-height: 64px;
    padding: 4px 0;
    border: 0;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: calc(12px + var(--ui-text-offset, 0px));
    font-weight: 500;
    line-height: 1.33;
    text-align: center;
    overflow-wrap: normal;
    cursor: pointer;
  }
  .rail-label {
    max-width: 100%;
    overflow-wrap: anywhere;
    text-wrap: balance;
  }
  .indicator {
    display: grid;
    place-items: center;
    width: min(56px, 100%);
    height: 32px;
    border-radius: var(--m3-shape-full);
    transition: background-color var(--motion-fast), color var(--motion-fast);
  }
  button:hover .indicator {
    background: var(--surface-soft);
    color: var(--text);
  }
  button.active .indicator {
    background: var(--m3-secondary-container);
    color: var(--m3-on-secondary-container);
  }
  button.active .rail-label { color: var(--text); }
  button:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: -2px;
  }
  .navigation-search { margin-block-start: 0; }
  .compact button {
    min-height: 48px;
    padding-block: 2px;
  }
  .icons-only button {
    width: 100%;
    height: 44px;
    min-height: 44px;
    padding: 0;
    justify-content: center;
  }
</style>
