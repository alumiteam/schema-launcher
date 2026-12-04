<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import BlockIcon from './BlockIcon.svelte';
  import { fetchMinecraftCatalog, type CatalogResult } from './catalog';
  import {
    Blocks,
    CalendarDays,
    ExternalLink,
    Info,
    LoaderCircle,
    Newspaper,
    Plus,
    RefreshCw,
    Search,
    Terminal,
    X,
  } from './icons';
  import type { Locale } from './i18n';
  import type { NativeApp } from './native';
  import {
    fetchMojangNewsFeed,
    filterMojangNews,
    formatNewsDate,
    peekMojangNewsCache,
    type MojangNewsItem,
    type NewsCategory,
  } from './news';
  import { createNewsTranslator } from './news.i18n';

  let {
    locale,
    native,
    oncreateinstance,
    onclose,
  }: {
    locale: Locale;
    native?: NativeApp;
    launcherVersion?: string;
    oncreateinstance: (version?: string) => void;
    onbrowsemodpacks?: () => void;
    onopenautotune?: () => void;
    onclose: () => void;
  } = $props();

  let category = $state<NewsCategory>('all');
  let search = $state('');
  let newsItems = $state.raw<MojangNewsItem[]>(peekMojangNewsCache());
  let catalog = $state.raw<Pick<CatalogResult, 'latestRelease' | 'latestSnapshot'> | null>(null);
  let loading = $state(false);
  let feedFailed = $state(false);
  let brokenImages = $state<Record<string, boolean>>({});
  let alive = true;
  const requests = new AbortController();

  const t = $derived(createNewsTranslator(locale));
  const filteredItems = $derived(
    filterMojangNews(newsItems, category, search)
  );
  const featuredItem = $derived(
    !search.trim() ? filteredItems[0] : undefined
  );
  const gridItems = $derived(
    featuredItem ? filteredItems.slice(1) : filteredItems
  );

  async function syncFeed(force = true) {
    if (loading) return;
    loading = true;
    feedFailed = false;
    try {
      const [newsRes, catalogRes] = await Promise.allSettled([
        fetchMojangNewsFeed(force, requests.signal),
        fetchMinecraftCatalog(native, false, requests.signal).then(
          ({ latestRelease, latestSnapshot }) => ({ latestRelease, latestSnapshot })
        ),
      ]);
      if (!alive) return;
      if (newsRes.status === 'fulfilled') {
        newsItems = newsRes.value;
        if (force) brokenImages = {};
      } else if (!newsItems.length) {
        feedFailed = true;
      }
      if (catalogRes.status === 'fulfilled') {
        catalog = catalogRes.value;
      }
    } finally {
      if (alive) {
        loading = false;
      }
    }
  }

  onMount(() => {
    void syncFeed(false);
  });

  onDestroy(() => {
    alive = false;
    requests.abort();
  });

  function badgeLabel(item: MojangNewsItem): string {
    if (item.kind === 'patch') {
      return item.patchType === 'release'
        ? t('badgeRelease')
        : t('badgeSnapshot');
    }
    return /java/i.test(item.category) ? t('badgeJava') : item.category;
  }
</script>

<div class="news-panel">
  <div class="news-topbar">
    <nav class="news-tabs material-segments" aria-label={t('title')}>
      <button
        type="button"
        class:active={category === 'all'}
        aria-pressed={category === 'all'}
        onclick={() => (category = 'all')}
        ><Newspaper size={15} />{t('tabAll')}</button
      >
      <button
        type="button"
        class:active={category === 'minecraft'}
        aria-pressed={category === 'minecraft'}
        onclick={() => (category = 'minecraft')}
        ><Blocks size={15} />{t('tabMinecraft')}</button
      >
      <button
        type="button"
        class:active={category === 'patches'}
        aria-pressed={category === 'patches'}
        onclick={() => (category = 'patches')}
        ><Terminal size={15} />{t('tabPatches')}</button
      >
    </nav>

    <div class="news-search-group">
      <search class="news-search">
        <Search size={14} />
        <input
          type="search"
          bind:value={search}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
        />
        {#if search}
          <button
            type="button"
            class="clear-search"
            aria-label={t('clearSearch')}
            onclick={() => (search = '')}><X size={13} /></button
          >
        {/if}
      </search>

      <button
        type="button"
        class="refresh-btn"
        disabled={loading}
        onclick={() => void syncFeed(true)}
        title={t(loading ? 'refreshingFeed' : 'refreshFeed')}
        aria-label={t(loading ? 'refreshingFeed' : 'refreshFeed')}
        ><RefreshCw size={14} class={loading ? 'spin' : ''} /></button
      >
    </div>
  </div>

  <div class="news-content">
    {#if catalog && !search.trim()}
      <section class="version-strip" aria-label="Minecraft Java">
        <button
          type="button"
          class="version-chip primary-chip"
          onclick={() => oncreateinstance(catalog?.latestRelease)}
        >
          <BlockIcon type="grass" size={24} />
          <div class="chip-copy">
            <span>{t('latestRelease')}</span>
            <strong>Minecraft {catalog.latestRelease}</strong>
          </div>
          <span class="chip-cta"><Plus size={14} />{t('createFromVersion')}</span>
        </button>

        <button
          type="button"
          class="version-chip"
          onclick={() => oncreateinstance(catalog?.latestSnapshot)}
        >
          <BlockIcon type="experiment" size={24} />
          <div class="chip-copy">
            <span>{t('latestSnapshot')}</span>
            <strong>Minecraft {catalog.latestSnapshot}</strong>
          </div>
          <span class="chip-cta"><Plus size={14} />{t('createFromVersion')}</span>
        </button>
      </section>
    {/if}

    {#if loading && newsItems.length === 0}
      <div class="news-status-card" role="status">
        <LoaderCircle size={18} class="spin" />
        <span>{t('loadingFeed')}</span>
      </div>
    {:else if feedFailed && newsItems.length === 0}
      <div class="news-status-card error" role="alert">
        <Info size={18} />
        <span>{t('feedError')}</span>
        <button
          type="button"
          class="secondary"
          onclick={() => void syncFeed(true)}
          ><RefreshCw size={14} />{t('retryFeed')}</button
        >
      </div>
    {:else if filteredItems.length === 0}
      <div class="news-empty">
        <p>{t('emptySearch')}</p>
      </div>
    {:else}
      {#if featuredItem}
        <article class="featured-card" class:without-cover={!featuredItem.imageUrl || brokenImages[featuredItem.id]}>
          <div class="featured-media">
            {#if featuredItem.imageUrl && !brokenImages[featuredItem.id]}
              <img
                src={featuredItem.imageUrl}
                alt={featuredItem.title}
                loading="eager"
                decoding="async"
                referrerpolicy="no-referrer"
                onerror={() =>
                  (brokenImages = {
                    ...brokenImages,
                    [featuredItem.id]: true,
                  })}
              />
            {:else}
              <div class="media-fallback">
                <BlockIcon type={featuredItem.blockIcon} size={56} />
              </div>
            {/if}
          </div>
          <div class="featured-body">
            <div class="card-meta">
              <span class="news-badge">{badgeLabel(featuredItem)}</span>
              {#if featuredItem.date}
                <span class="news-date"
                  ><CalendarDays size={13} />{formatNewsDate(
                    featuredItem.date,
                    locale
                  )}</span
                >
              {/if}
            </div>
            <h3>{featuredItem.title}</h3>
            {#if featuredItem.summary}
              <p>{featuredItem.summary}</p>
            {/if}
            <div class="card-actions">
              {#if featuredItem.version}
                <button
                  type="button"
                  class="primary"
                  onclick={() => oncreateinstance(featuredItem.version)}
                  ><Plus size={14} />{t('createFromVersion')} · {featuredItem.version}</button
                >
              {/if}
              <a
                class={featuredItem.version ? 'secondary' : 'primary'}
                href={featuredItem.readMoreUrl}
                target="_blank"
                rel="noreferrer"
                >{t(
                  featuredItem.kind === 'patch' ? 'viewChangelog' : 'readArticle'
                )}<ExternalLink size={13} /></a
              >
            </div>
          </div>
        </article>
      {/if}

      <div class="news-grid">
        {#each gridItems as item (item.id)}
          <article class="news-card">
            <div class="news-card-media">
              {#if item.imageUrl && !brokenImages[item.id]}
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  onerror={() =>
                    (brokenImages = { ...brokenImages, [item.id]: true })}
                />
              {:else}
                <div class="media-fallback">
                  <BlockIcon type={item.blockIcon} size={44} />
                </div>
              {/if}
            </div>

            <div class="news-card-body">
              <div class="card-meta">
                <span class="news-badge" class:patch={item.kind === 'patch'}
                  >{badgeLabel(item)}</span
                >
                {#if item.date}
                  <span class="news-date"
                    ><CalendarDays size={13} />{formatNewsDate(
                      item.date,
                      locale
                    )}</span
                  >
                {/if}
              </div>
              <h3>{item.title}</h3>
              {#if item.summary}
                <p class="news-summary">{item.summary}</p>
              {/if}
              <div class="card-actions">
                {#if item.version}
                  <button
                    type="button"
                    class="primary"
                    onclick={() => oncreateinstance(item.version)}
                    ><Plus size={14} />{item.version}</button
                  >
                {/if}
                <a
                  class="secondary"
                  href={item.readMoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  >{t(
                    item.kind === 'patch' ? 'viewChangelog' : 'readArticle'
                  )}<ExternalLink size={13} /></a
                >
              </div>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </div>

  <footer class="news-footer">
    <div class="news-footer-links">
      <a
        class="text-button"
        href="https://www.minecraft.net/en-us/articles"
        target="_blank"
        rel="noreferrer">{t('minecraftNewsPortal')}<ExternalLink size={13} /></a
      >
      <a
        class="text-button"
        href="https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs"
        target="_blank"
        rel="noreferrer">{t('officialChangelog')}<ExternalLink size={13} /></a
      >
    </div>
    <button type="button" class="secondary" onclick={onclose}
      >{t('close')}</button
    >
  </footer>
</div>

<style>
  .news-panel {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .news-topbar {
    flex-shrink: 0;
    padding: 12px 24px;
    border-bottom: 1px solid var(--win-border-soft, var(--border-soft));
    background: var(--win-header, var(--surface-floating-soft));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .news-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--win-border, var(--border));
    border-radius: 999px;
    background: var(--win-surface-soft, var(--surface-soft));
    flex-wrap: wrap;
    flex-wrap: balance;
    min-width: 0;
  }
  .news-tabs button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--motion-fast) var(--motion-ease),
      border-color var(--motion-fast) var(--motion-ease),
      color var(--motion-fast) var(--motion-ease);
  }
  .news-tabs button:hover {
    color: var(--text);
    background: var(--win-surface-soft);
  }
  .news-tabs button.active {
    color: var(--accent-dark);
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    border-color: color-mix(in srgb, var(--accent) 42%, transparent);
  }
  .news-search-group {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 280px;
    max-width: 460px;
    min-width: 0;
  }
  .news-search {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 auto;
    min-width: 0;
    padding: 0 12px;
    height: 38px;
    border: 1px solid var(--win-border, var(--border));
    border-radius: 999px;
    background: var(--win-surface-soft, var(--surface));
    color: var(--muted);
  }
  .news-search:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .news-search input {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 2px;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    font-family: inherit;
  }
  .news-search input::-webkit-search-cancel-button {
    -webkit-appearance: none;
  }
  .clear-search {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .clear-search:hover {
    color: var(--text);
    background: var(--win-surface-soft);
  }
  .refresh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    border: 1px solid var(--win-border, var(--border));
    border-radius: 999px;
    background: var(--win-surface-soft, var(--surface));
    color: var(--text-soft);
    cursor: pointer;
    transition:
      border-color var(--motion-fast) var(--motion-ease),
      color var(--motion-fast) var(--motion-ease);
  }
  .refresh-btn:hover:not(:disabled) {
    border-color: var(--accent-border);
    color: var(--accent-dark);
  }
  .refresh-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .news-content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    padding: 16px 24px 20px;
    background: transparent;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .news-content > * {
    flex: none;
  }
  .version-strip {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .version-chip {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    min-height: 52px;
    border: 1px solid var(--win-border, var(--border));
    border-radius: 14px;
    background: var(--win-surface-soft, var(--surface));
    color: var(--text);
    font-family: inherit;
    text-align: left;
    min-width: 0;
    cursor: pointer;
    transition:
      border-color var(--motion-fast) var(--motion-ease),
      background-color var(--motion-fast) var(--motion-ease);
  }
  .version-chip.primary-chip {
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
    border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
  }
  .version-chip:hover {
    border-color: var(--accent-border);
  }
  .chip-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .chip-copy span {
    font-size: 11px;
    font-weight: 500;
    color: var(--muted);
  }
  .chip-copy strong {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .chip-cta {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    background: var(--accent-light);
    color: var(--accent-dark);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .featured-card {
    display: grid;
    grid-template-columns: 1.05fr 1fr;
    border: 1px solid var(--win-border, var(--border));
    border-radius: 16px;
    background: var(--win-surface-soft, var(--surface));
    overflow: hidden;
  }
  .featured-media {
    min-height: 220px;
    background: var(--surface-soft);
    overflow: hidden;
  }
  .featured-card.without-cover {
    grid-template-columns: clamp(60px, 16%, 104px) minmax(0, 1fr);
  }
  .without-cover .featured-media {
    min-height: 0;
    padding-inline-start: 12px;
  }
  .featured-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .featured-body {
    padding: 20px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 12px;
    min-width: 0;
  }
  .card-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .news-badge {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: var(--surface-soft);
    color: var(--text-soft);
    border: 1px solid var(--border-soft);
  }
  .news-badge.patch {
    background: var(--accent-light);
    color: var(--accent-dark);
    border-color: var(--accent-border);
  }
  .news-date {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--muted);
  }
  .featured-body h3 {
    margin: 0;
    font-size: 17px;
    line-height: 1.38;
    font-weight: 650;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .featured-body p {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-soft);
    display: -webkit-box;
    line-clamp: 4;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .news-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .news-card {
    display: grid;
    grid-template-columns: clamp(76px, 20%, 144px) minmax(0, 1fr);
    align-items: start;
    gap: 16px;
    padding: 12px;
    overflow: hidden;
    min-width: 0;
    content-visibility: auto;
    contain-intrinsic-size: auto 148px;
  }
  .news-card-media {
    aspect-ratio: 4 / 3;
    background: var(--surface-soft);
    border-radius: var(--m3-shape-medium);
    overflow: hidden;
  }
  .news-card-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .media-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-soft);
  }
  .news-card-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
    min-width: 0;
  }
  .news-card-body h3 {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    font-weight: 600;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .news-summary {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--text-soft);
    flex: 1;
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .card-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 4px;
  }
  .news-status-card,
  .news-empty {
    padding: 36px 20px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
    flex-wrap: wrap;
  }
  .news-status-card.error {
    color: var(--danger);
    border-color: var(--danger-border);
    background: var(--danger-surface);
  }
  .news-footer {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 24px;
    border-top: 1px solid var(--win-border-soft, var(--border-soft));
    background: var(--win-header, var(--surface-floating-soft));
  }
  .news-footer-links {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
  }
  .primary,
  .secondary,
  .text-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 13px;
    line-height: 1.4;
    border-radius: 20px;
    min-height: 40px;
    padding: 8px 16px;
    font-family: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .primary {
    background: var(--accent);
    color: var(--accent-contrast, #fff);
    border: 1px solid var(--accent-dark);
  }
  .primary:hover:not(:disabled) {
    background: var(--accent-dark);
  }
  .secondary {
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
  }
  .secondary:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .text-button {
    padding: 4px 2px;
    min-height: 0;
    border: 0;
    background: transparent;
    color: var(--text-soft);
  }
  .text-button:hover {
    color: var(--accent-dark);
  }
  @media (max-width: 720px) {
    .version-strip,
    .featured-card,
    .news-grid {
      grid-template-columns: 1fr;
    }
    .news-search-group {
      flex: 1 1 100%;
      max-width: none;
    }
  }
</style>
