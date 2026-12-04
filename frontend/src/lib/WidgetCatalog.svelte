<script lang="ts">
  import { Search, X, Plus, Check, Info, Trash2 } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import type { Locale, Translator } from './i18n';
  import type { WidgetId } from './model';
  import { widgetCatalogText } from './widget-catalog.i18n';
  import {
    filterWidgetCatalog,
    type WidgetCatalogItem,
    type WidgetCatalogFilter,
  } from './widget-catalog';

  let {
    items,
    enabled,
    ontoggle,
    ondeletecustom,
    locale,
    t,
  }: {
    items: WidgetCatalogItem[];
    enabled: WidgetId[];
    ontoggle: (id: WidgetId) => void;
    ondeletecustom?: (id: string) => void;
    locale: Locale;
    t: Translator;
  } = $props();
  let query = $state('');
  let filter = $state<WidgetCatalogFilter>('all');
  let category = $state('');

  const u = $derived(widgetCatalogText(locale));
  const categories = $derived([
    { value: '', label: u('allCategories') },
    ...(['productivity', 'utilities', 'information'] as const).map((key) => ({
      value: key,
      label: t(key),
    })),
    { value: 'myWidgets', label: u('myWidgets') },
  ]);
  const visible = $derived(
    filterWidgetCatalog(items, enabled, query, filter, category)
  );
  const counts = $derived({
    all: items.length,
    enabled: enabled.length,
    available: items.length - enabled.length,
  });
</script>

<section class="widget-catalog" aria-label={t('pluginsTitle')}>
  <div class="widget-catalog-toolbar">
    <label class="catalog-search"
      ><Search size={17} aria-hidden="true" />
      <input
        type="search"
        bind:value={query}
        maxlength="120"
        aria-label={u('search')}
        placeholder={u('placeholder')}
      />
      {#if query}<button
          type="button"
          class="icon-button"
          aria-label={u('clear')}
          onclick={() => (query = '')}><X size={15} /></button
        >{/if}
    </label>
    <div class="catalog-category">
      <CustomSelect
        label={u('category')}
        value={category}
        options={categories}
        onchange={(value) => (category = value)}
      />
    </div>
  </div>
  <div class="catalog-filter-row">
    <div class="widget-catalog-filters material-segments connected" role="group" aria-label={u('enabled')}>
      {#each ['all', 'enabled', 'available'] as key}
        {@const value = key as WidgetCatalogFilter}
        <button
          type="button"
          class:active={filter === value}
          aria-pressed={filter === value}
          onclick={() => (filter = value)}
          >{u(value)}<span>{counts[value]}</span></button
        >
      {/each}
    </div>
    <span class="catalog-count" role="status"
      >{u('found')}: {visible.length}</span
    >
  </div>
  <div class="catalog-results">
    {#each visible as item (item.id)}
      {@const active = enabled.includes(item.id)}
      <article
        class="widget-catalog-card"
        class:active
        data-widget-id={item.id}
      >
        <span class="catalog-icon"
          ><item.icon size={22} strokeWidth={1.8} aria-hidden="true" /></span
        >
        <div class="catalog-copy">
          <h3>{item.title}</h3>
          <p>{item.description}</p>
          <span class="catalog-category-label">{item.groupLabel}</span>
        </div>
        <div class="catalog-row-actions">
          {#if item.id.startsWith('custom-') && ondeletecustom}
            <button
              type="button"
              class="icon-button catalog-delete-btn"
              aria-label={u('deleteWidget') + ': ' + item.title}
              onclick={() => ondeletecustom(item.id)}
              ><Trash2 size={16} /></button
            >
          {/if}
          <button
            type="button"
            class="catalog-toggle"
            class:added={active}
            aria-pressed={active}
            aria-label={u(active ? 'hide' : 'add') + ': ' + item.title}
            onclick={() => ontoggle(item.id)}
          >
            {#if active}<Check size={18} />{:else}<Plus size={18} />{/if}
            <span>{u(active ? 'hide' : 'add')}</span>
          </button>
        </div>
      </article>
    {:else}
      <div class="catalog-empty">
        <Search size={28} />
        <p>{u('empty')}</p>
        <button
          type="button"
          class="secondary-button"
          onclick={() => {
            query = '';
            category = '';
            filter = 'all';
          }}>{u('reset')}</button
        >
      </div>
    {/each}
  </div>
  <p class="catalog-help">
    <Info size={15} aria-hidden="true" /><span>{u('help')}</span>
  </p>
</section>

<style>
  .widget-catalog {
    display: flex;
    flex-direction: column;
    gap: 20px;
    height: min(68vh, 640px);
    min-height: 0;
  }
  .widget-catalog-toolbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 180px;
    gap: 12px;
    flex-shrink: 0;
  }
  .catalog-search {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    height: 48px;
    padding: 0 16px;
    border-radius: 24px;
    background: var(--surface-soft);
    color: var(--muted);
  }
  .catalog-search:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .catalog-search input {
    width: 100%;
    min-width: 0;
    flex: 1;
    background: transparent;
    border: 0;
    outline: none;
    font-size: 14px;
    color: var(--text);
  }
  .catalog-filter-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }
  .widget-catalog-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .widget-catalog-filters button {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 6px 14px;
    border-radius: 18px;
    color: var(--text-soft);
    font-size: 12px;
  }
  .widget-catalog-filters button.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .widget-catalog-filters button span {
    opacity: 0.7;
    font-variant-numeric: tabular-nums;
  }
  .catalog-count {
    color: var(--muted);
    font-size: 12px;
  }
  .catalog-results {
    overflow-y: auto;
    min-height: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-right: 6px;
  }
  .widget-catalog-card {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) auto;
    align-items: center;
    gap: 16px;
    padding: 18px 12px;
    border-radius: 20px;
    background: transparent;
  }
  .widget-catalog-card:hover {
    background: var(--surface-soft);
  }
  .catalog-icon {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: 16px;
    background: var(--surface-soft);
    color: var(--accent-dark);
  }
  .widget-catalog-card.active .catalog-icon {
    background: var(--m3-primary-container);
  }
  .catalog-copy {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  h3 {
    margin: 0 0 4px;
    color: var(--text);
    font-size: 16px;
    line-height: 1.5;
    font-weight: 500;
  }
  .catalog-copy p {
    margin: 0;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.5;
  }
  .catalog-category-label {
    display: block;
    margin-top: 4px;
    color: var(--muted);
    font-size: 11px;
  }
  .catalog-row-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .catalog-toggle {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 100px;
    min-height: 40px;
    padding: 8px 16px;
    border-radius: 20px;
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    font-size: 13px;
  }
  .catalog-toggle.added {
    background: transparent;
    color: var(--text-soft);
  }
  .catalog-empty {
    display: grid;
    justify-items: center;
    gap: 16px;
    padding: 48px 24px;
    text-align: center;
    color: var(--muted);
  }
  .catalog-help {
    display: flex;
    gap: 10px;
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .catalog-help :global(svg) {
    flex-shrink: 0;
    margin-top: 2px;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  @media (max-width: 560px) {
    .widget-catalog-toolbar {
      grid-template-columns: 1fr;
    }
    .catalog-toggle {
      min-width: 40px;
      padding: 10px;
    }
    .catalog-toggle span {
      display: none;
    }
    .widget-catalog-card {
      gap: 12px;
      padding-inline: 4px;
    }
  }
</style>
