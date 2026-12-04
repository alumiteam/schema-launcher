<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import {
    ArrowLeft,
    ArrowRight,
    Download,
    ExternalLink,
    Texture,
    Package,
    LoaderCircle,
    Search,
    Shader,
  } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import OverflowText from './OverflowText.svelte';
  import CatalogConnectionError from './CatalogConnectionError.svelte';
  import ScreenshotLightbox from './ScreenshotLightbox.svelte';
  import { visibleImage } from './image-visibility';
  import {
    matchesGameVersion,
    matchesLoader,
    projectDetails,
    projectVersions,
    readableProjectBody,
    safeWebURL,
    searchProjects,
  } from './mods-api';
  import type {
    CatalogProject,
    CatalogProjectVersion,
    CatalogSource,
    CatalogKind,
    NativeApp,
  } from './native';
  import type { Instance } from './model';
  import type { Translator, TranslationKey, Locale } from './i18n';
  let {
    t,
    locale = 'en',
    native,
    instances,
    activeInstanceId = '',
    busy,
    oninstall,
    initialKind = 'modpack',
    initialSource = 'modrinth',
    slowNetwork = false,
  }: {
    t: Translator;
    locale?: Locale;
    native?: NativeApp;
    instances: Instance[];
    activeInstanceId?: string;
    busy: boolean;
    initialKind?: CatalogKind;
    initialSource?: CatalogSource;
    slowNetwork?: boolean;
    oninstall: (
      project: CatalogProject,
      version: CatalogProjectVersion,
      instanceId: string
    ) => Promise<void>;
  } = $props();
  let source = $state<CatalogSource>('modrinth');
  let kind = $state<CatalogKind>('modpack');
  let query = $state('');
  let submittedQuery = '';
  let failedIcons = $state<Record<string, boolean>>({});
  onMount(() => {
    kind = initialKind;
    source = initialSource;
  });
  $effect(() => {
    if (initialKind) {
      kind = initialKind;
    }
  });
  let targetInstanceId = $state('');
  // API snapshots are replaced as a whole; their individual fields never mutate.
  let items = $state.raw<CatalogProject[]>([]);
  let total = $state(0);
  let offset = $state(0);
  let loading = $state(false);
  let error = $state<TranslationKey | null>(null);
  let selected = $state.raw<CatalogProject | null>(null);
  let screenshotIndex = $state<number | null>(null);
  let versions = $state.raw<CatalogProjectVersion[]>([]);
  let versionId = $state('');
  let detailLoading = $state(false);
  let installing = $state(false);
  let mounted = $state(false);
  let requestId = 0;
  let detailId = 0;
  let controller: AbortController | undefined;
  let detailController: AbortController | undefined;
  const limit = 12;
  const instance = $derived(
    instances.find((item) => item.id === targetInstanceId) ?? instances[0]
  );
  const instanceOptions = $derived(
    instances.map((item) => ({
      value: item.id,
      label: item.name,
      description: `${item.version} · ${item.loader}`,
    }))
  );
  const versionOptions = $derived(
    versions.map((item) => ({
      value: item.id,
      label: item.name || item.versionNumber,
      description: [item.gameVersions.join(', '), item.loaders.join(', ')]
        .filter(Boolean)
        .join(' · '),
    }))
  );
  const installVersion = $derived(
    versions.find((item) => item.id === versionId)
  );
  const gameFilter = $derived(
    kind !== 'modpack' ? (instance?.version ?? '') : ''
  );
  const loaderFilter = $derived(
    kind === 'mod' && instance?.loader && instance.loader !== 'Vanilla'
      ? instance.loader
      : ''
  );
  const canInstall = $derived(
    !!native &&
      !!installVersion &&
      !busy &&
      !installing &&
      !detailLoading &&
      (selected?.kind === 'modpack' ||
        ((selected?.kind === 'resourcepack' || selected?.kind === 'shader') && !!instance?.installation) ||
        (!!instance?.installation && instance.loader !== 'Vanilla'))
  );
  const description = $derived(
    selected?.body
      ? readableProjectBody(selected.body)
      : (selected?.description ?? '')
  );
  const screenshots = $derived([
    ...new Set((selected?.screenshots ?? []).map(safeWebURL).filter(Boolean)),
  ]);
  function projectArtwork(project: CatalogProject) {
    const icon = safeWebURL(project.iconURL);
    if (icon && !failedIcons[icon]) return icon;
    if (project.kind === 'shader' || project.kind === 'resourcepack') {
      const preview = safeWebURL(project.screenshots?.[0]);
      if (preview && !failedIcons[preview]) return preview;
    }
    return '';
  }
  const compactDownloads = $derived(
    new Intl.NumberFormat(locale, { notation: 'compact' })
  );

  onMount(() => {
    targetInstanceId = activeInstanceId;
    mounted = true;
  });
  onDestroy(() => {
    mounted = false;
    requestId++;
    detailId++;
    controller?.abort();
    detailController?.abort();
  });
  $effect(() => {
    if (!instances.some((item) => item.id === targetInstanceId))
      targetInstanceId =
        instances.find((item) => item.id === activeInstanceId)?.id ??
        instances[0]?.id ??
        '';
  });
  $effect(() => {
    const filters = {
      source,
      kind,
      gameVersion: gameFilter,
      loader: loaderFilter,
    };
    if (mounted) {
      untrack(() => {
        back();
        void search(0, filters);
      });
    }
  });
  function errorKey(reason: unknown): TranslationKey {
    const code = String(reason);
    if (/apiKey|integrationMissing|unauthorized|forbidden/i.test(code))
      return 'curseKeyHelp';
    if (/downloadRestricted/i.test(code)) return 'contentRestricted';
    if (/dependencyUnavailable/i.test(code)) return 'contentDependency';
    if (/hash|integrity/i.test(code)) return 'contentIntegrity';
    if (/packInvalid|unsafe|archive|path/i.test(code))
      return 'contentUnsafePack';
    return 'contentError';
  }
  async function search(
    nextOffset = 0,
    filters = { source, kind, gameVersion: gameFilter, loader: loaderFilter }
  ) {
    const id = ++requestId;
    controller?.abort();
    controller = new AbortController();
    loading = true;
    error = null;
    offset = nextOffset;
    if (slowNetwork) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    try {
      const result = await searchProjects(
        { ...filters, query: submittedQuery, offset: nextOffset, limit },
        native,
        controller.signal
      );
      if (!mounted || id !== requestId) return;
      items = result.projects ?? [];
      total = result.total;
    } catch (reason) {
      if (mounted && id === requestId) {
        items = [];
        total = 0;
        error = errorKey(reason);
      }
    } finally {
      if (mounted && id === requestId) loading = false;
    }
  }
  async function showProject(item: CatalogProject) {
    const id = ++detailId;
    detailController?.abort();
    detailController = new AbortController();
    screenshotIndex = null;
    selected = item;
    detailLoading = true;
    error = null;
    versions = [];
    versionId = '';
    try {
      const [details, builds] = await Promise.all([
        projectDetails(item.source, item.id, native, detailController.signal),
        projectVersions(
          item.source,
          item.id,
          gameFilter,
          loaderFilter,
          native,
          detailController.signal
        ),
      ]);
      if (!mounted || id !== detailId) return;
      selected =
        details.screenshots?.length || !item.screenshots?.length
          ? details
          : { ...details, screenshots: item.screenshots };
      const detailCompatible =
        (!details.gameVersions?.length ||
          matchesGameVersion(details.gameVersions, gameFilter)) &&
        (kind !== 'mod' ||
          !details.loaders?.length ||
          matchesLoader(details.loaders, loaderFilter));
      versions = detailCompatible ? (builds ?? []) : [];
      versionId = versions[0]?.id ?? '';
    } catch (reason) {
      if (mounted && id === detailId) error = errorKey(reason);
    } finally {
      if (mounted && id === detailId) detailLoading = false;
    }
  }
  function back() {
    detailId++;
    detailController?.abort();
    screenshotIndex = null;
    selected = null;
    versions = [];
    versionId = '';
    detailLoading = false;
    error = null;
  }
  async function install() {
    if (!selected || !installVersion || !canInstall) return;
    installing = true;
    error = null;
    try {
      await oninstall(
        selected,
        installVersion,
        selected.kind === 'modpack' ? '' : (instance?.id ?? '')
      );
    } catch (reason) {
      if (mounted) error = errorKey(reason);
    } finally {
      if (mounted) installing = false;
    }
  }
</script>

<div class="catalog-browser">
  <div class="catalog-controls">
    <div class="source-tabs material-segments connected" role="group" aria-label={t('contentSource')}>
      {#each ['modrinth', 'curseforge'] as item}<button
          type="button"
          class:selected={source === item}
          aria-pressed={source === item}
          onclick={() => (source = item as CatalogSource)}
          >{item === 'modrinth' ? 'Modrinth' : 'CurseForge'}</button
        >{/each}
    </div>
    {#if kind !== 'modpack'}<div class="target-instance">
        {#if instances.length}
          <span>{t('contentTarget')}</span><CustomSelect
            label={t('contentTarget')}
            value={targetInstanceId}
            options={instanceOptions}
            onchange={(value) => (targetInstanceId = value)}
          />
        {:else}<span>{t('noSelectedInstance')}</span>{/if}
      </div>{/if}
  </div>
  {#if selected}
    {@const artwork = projectArtwork(selected)}
    <button type="button" class="text-button catalog-back" onclick={back}
      ><ArrowLeft size={14} />{t('contentBack')}</button
    >
    <div class="project-detail-heading">
      {#if artwork}<img
          src={artwork}
          alt=""
          referrerpolicy="no-referrer"
          onerror={() => (failedIcons[artwork] = true)}
        />{:else}<span class="project-icon"
          >{#if selected.kind === 'shader'}<Shader size={26} />{:else if selected.kind === 'resourcepack'}<Texture size={26} />{:else}<Package size={28} />{/if}</span
        >{/if}
      <div>
        <h3>{selected.title}</h3>
        <p>{selected.description}</p>
      </div>
    </div>
    {#if detailLoading}<p class="catalog-loading" role="status">
        <LoaderCircle size={15} class="spin" />{t('contentLoading')}
      </p>{/if}
    <div class="project-install">
      <div class="field">
        <span>{t('contentVersion')}</span><CustomSelect
          label={t('contentVersion')}
          bind:value={versionId}
          options={versionOptions}
          disabled={detailLoading || !versions.length}
          searchable={versions.length > 10}
          searchLabel={t('contentVersion')}
          noResultsLabel={t('contentNoVersions')}
        />
      </div>
      <button
        type="button"
        class="primary-button"
        disabled={!canInstall}
        onclick={install}
        >{#if busy}<LoaderCircle size={15} class="spin" />{:else}<Download
            size={15}
          />{/if}{t(busy ? 'contentInstalling' : 'contentInstall')}</button
      >
    </div>
    {#if !detailLoading && !versions.length}<p class="field-help">
        {t('contentNoVersions')}
      </p>{/if}
    <p class="field-help">
      {!native
        ? t('downloadDesktopOnly')
        : kind === 'modpack'
          ? t('contentPackHelp')
          : (kind === 'resourcepack' || kind === 'shader')
            ? !instance?.installation
              ? t('contentNoInstallation')
              : `${instance.name} · ${instance.version}`
            : !instance?.installation || instance.loader === 'Vanilla'
              ? t('contentNoInstallation')
              : `${instance.name} · ${instance.version} · ${instance.loader}`}
    </p>
    {#if screenshots.length}<h4>{t('contentScreenshots')} · {screenshots.length}</h4>
      <div
        class="project-gallery"
        aria-label={t('contentScreenshots')}
      >
        {#each screenshots as url, index (url)}<button
            type="button"
            aria-label={t('screenshotViewerOpen', { index: index + 1 })}
            onmousedown={(event) => {
              if (event.button === 0 && event.detail > 1)
                event.preventDefault();
            }}
            onclick={() => (screenshotIndex = index)}
            ><img
              use:visibleImage={url}
              alt=""
              loading="lazy"
              draggable="false"
              referrerpolicy="no-referrer"
            /><span class="gallery-preview"
              ><Texture size={15} /><span
                >{t('screenshotViewerOpen', { index: index + 1 })}</span
              ></span
            ></button
          >{/each}
      </div>{/if}
    <h4>{t('contentDescription')}</h4>
    <div class="project-prose">{description}</div>
    {#if safeWebURL(selected.webURL)}<a
        class="text-button project-web"
        href={safeWebURL(selected.webURL)}
        target="_blank"
        rel="noreferrer">{t('contentWebsite')}<ExternalLink size={13} /></a
      >{/if}
  {:else}
    <form
      class="catalog-search"
      onsubmit={(event) => {
        event.preventDefault();
        submittedQuery = query.trim();
        void search();
      }}
    >
      <Search size={17} /><input
        bind:value={query}
        aria-label={t('contentSearch')}
        placeholder={t('contentSearch')}
      /><button class="primary-button" type="submit" disabled={loading}
        >{t('contentSearchAction')}</button
      >
    </form>
    <div class="browse-filters">
      <div class="catalog-filters material-segments connected" role="group" aria-label={t('browseContent')}>
        <button
          class:selected={kind === 'modpack'}
          aria-pressed={kind === 'modpack'}
          onclick={() => (kind = 'modpack')}>{t('contentPacks')}</button
        ><button
          class:selected={kind === 'mod'}
          aria-pressed={kind === 'mod'}
          onclick={() => (kind = 'mod')}>{t('contentMods')}</button
        ><button
          class:selected={kind === 'resourcepack'}
          aria-pressed={kind === 'resourcepack'}
          onclick={() => (kind = 'resourcepack')}>{t('contentResourcePacks')}</button
        ><button
          class:selected={kind === 'shader'}
          aria-pressed={kind === 'shader'}
          onclick={() => (kind = 'shader')}>{t('contentShaders')}</button
        >
      </div>
    </div>
    {#if loading}<div class="catalog-loading" role="status">
        <LoaderCircle size={15} class="spin" />{t('contentLoading')}
      </div>
    {:else if error === 'contentError'}
      <CatalogConnectionError {locale} onretry={() => search(offset)} />
    {:else if !items.length && !error}<div class="catalog-empty">
        <Search size={28} />
        <p>{t('contentEmpty')}</p>
      </div>
    {:else}<div class="project-grid">
        {#each items as item (item.id)}
          {@const artwork = projectArtwork(item)}
          <button
            type="button"
            class="project-card"
            onclick={() => showProject(item)}
            >{#if artwork}<img
                src={artwork}
                alt=""
                referrerpolicy="no-referrer"
                onerror={() => (failedIcons[artwork] = true)}
              />{:else}<span class="project-icon"
                >{#if item.kind === 'shader'}<Shader size={24} />{:else if item.kind === 'resourcepack'}<Texture size={24} />{:else}<Package size={26} />{/if}</span
              >{/if}<span class="project-copy"
              ><strong><OverflowText text={item.title} /></strong><span>{item.description}</span
              ><small
                ><Download size={11} />{t('contentDownloads', {
                  count: compactDownloads.format(item.downloads),
                })}</small
              ></span
            ><ArrowRight size={14} /></button
          >{/each}
      </div>{/if}
    {#if error !== 'contentError'}<div class="catalog-pagination">
        <span>{t('contentResults', { count: total })}</span><button
          type="button"
          class="text-button"
          disabled={loading || offset === 0}
          onclick={() => search(Math.max(0, offset - limit))}
          ><ArrowLeft size={13} />{t('contentPrevious')}</button
        ><button
          type="button"
          class="text-button"
          disabled={loading || offset + limit >= total}
          onclick={() => search(offset + limit)}
          >{t('contentNext')}<ArrowRight size={13} /></button
        >
      </div>{/if}
  {/if}
  {#if error && (selected || error !== 'contentError')}<p
      class="form-error"
      role="alert"
    >
      {t(error)}
    </p>{/if}
</div>
{#if selected && screenshotIndex !== null}
  <ScreenshotLightbox
    images={screenshots}
    initialIndex={screenshotIndex}
    title={selected.title}
    {t}
    onclose={() => (screenshotIndex = null)}
  />
{/if}

<style>
  .catalog-browser {
    padding: 22px 26px 27px;
    min-width: 0;
    container-type: inline-size;
  }
  .catalog-controls {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 14px;
    margin-bottom: 16px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  .source-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
  }
  .source-tabs button {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 9px 12px;
    font-size: 11px;
    border-radius: 7px;
    color: var(--muted);
  }
  .source-tabs button.selected {
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .target-instance {
    width: 215px;
    max-width: 100%;
    min-width: 0;
    display: grid;
    gap: 6px;
    font-size: 9px;
    color: var(--muted);
  }
  .catalog-search {
    display: flex;
    gap: 10px;
    align-items: center;
    border: 1px solid var(--border);
    border-radius: 13px;
    padding: 5px 5px 5px 13px;
    background: var(--surface);
    flex-wrap: wrap;
    min-width: 0;
  }
  .catalog-search input {
    flex: 1 1 140px;
    min-width: 0;
    border: 0;
    padding: 9px 0;
    background: transparent;
    font-size: 12px;
    color: var(--text);
    outline-offset: 3px;
  }
  .catalog-search > :global(svg) {
    color: var(--muted);
    flex-shrink: 0;
  }
  .catalog-search .primary-button,
  .project-install .primary-button {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .catalog-search .primary-button {
    margin-left: auto;
  }
  .browse-filters {
    display: flex;
    justify-content: space-between;
    gap: 15px;
    align-items: center;
    margin: 12px 0 16px;
    padding: 9px 11px;
    border: 1px solid var(--border-soft);
    border-radius: 11px;
    background: var(--surface-soft);
  }
  .project-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .project-card {
    display: flex;
    gap: 12px;
    align-items: start;
    border: 1px solid var(--border-soft);
    border-radius: 14px;
    padding: 16px;
    text-align: left;
    background: var(--surface);
    content-visibility: auto;
    contain-intrinsic-size: auto 96px;
    transition:
      background 160ms,
      border-color 160ms;
    min-width: 0;
  }
  @supports not (content-visibility: auto) {
    .project-card {
      contain: layout style paint;
    }
  }
  .project-card:hover {
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .project-card img,
  .project-icon {
    flex-shrink: 0;
    width: 47px;
    height: 47px;
    border-radius: 12px;
    object-fit: cover;
  }
  .project-icon {
    display: grid;
    place-items: center;
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .project-copy {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
    min-width: 0;
    flex: 1;
  }
  .project-copy strong {
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .project-copy > span {
    font-size: 10px;
    line-height: 1.6;
    color: var(--muted);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .project-copy small {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 9px;
    color: var(--muted);
    flex-wrap: wrap;
    overflow-wrap: anywhere;
  }
  .project-card > :global(svg) {
    margin-top: 3px;
    color: var(--muted);
    flex-shrink: 0;
  }
  .catalog-pagination {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 18px;
    margin-top: 16px;
    padding: 11px 12px;
    border: 1px solid var(--border-soft);
    border-radius: 11px;
    background: var(--surface-soft);
    font-size: 10px;
    color: var(--muted);
  }
  .catalog-pagination > span {
    margin-right: auto;
    overflow-wrap: anywhere;
  }
  .catalog-empty {
    min-height: 180px;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 12px;
    color: var(--muted);
    font-size: 11px;
    text-align: center;
    padding: 24px;
    border: 1px solid var(--border-soft);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  .catalog-back {
    margin: 0 0 20px;
  }
  .project-detail-heading {
    display: flex;
    gap: 16px;
    align-items: center;
    margin-bottom: 20px;
    padding: 16px;
    border: 1px solid var(--border-soft);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  .project-detail-heading img {
    width: 62px;
    height: 62px;
    border-radius: 14px;
    object-fit: cover;
    flex-shrink: 0;
  }
  .project-detail-heading > div {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .project-detail-heading h3 {
    font-size: 20px;
    font-weight: 600;
    margin: 0 0 8px;
    letter-spacing: -0.04em;
  }
  .project-detail-heading p {
    font-size: 11px;
    line-height: 1.6;
    color: var(--muted);
    margin: 0;
  }
  .project-install {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 12px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 13px;
    background: var(--surface-soft);
  }
  .project-install .field {
    flex: 1 1 220px;
    min-width: 0;
    margin: 0;
  }
  .project-install .primary-button {
    min-height: 40px;
  }
  .project-install .primary-button :global(svg) {
    flex-shrink: 0;
  }
  .field-help {
    font-size: 10px;
    line-height: 1.7;
    margin: 12px 0 18px;
    color: var(--muted);
  }
  .project-gallery {
    display: flex;
    gap: 9px;
    overflow: auto;
    padding-bottom: 10px;
    margin: 12px 0 22px;
    min-width: 0;
    max-width: 100%;
  }
  .project-gallery button {
    -webkit-user-select: none;
    user-select: none;
    position: relative;
    display: block;
    overflow: hidden;
    flex-shrink: 0;
    padding: 0;
    cursor: pointer;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
  }
  .project-gallery button:hover,
  .project-gallery button:focus-visible {
    border-color: var(--accent);
  }
  .gallery-preview {
    position: absolute;
    inset: auto 0 0;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 10px 12px;
    color: #fff;
    font-size: 10px;
    background: linear-gradient(transparent, #000c);
    opacity: 0;
    transition: opacity 120ms ease;
  }
  .project-gallery button:hover .gallery-preview,
  .project-gallery button:focus-visible .gallery-preview {
    opacity: 1;
  }
  .project-gallery img {
    display: block;
    width: 250px;
    height: 150px;
    object-fit: cover;
    background: var(--surface-soft);
  }
  h4 {
    font-size: 11px;
    margin: 22px 0 12px;
  }
  .project-prose {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 11px;
    line-height: 1.85;
    color: var(--text-soft);
    max-height: 340px;
    overflow: auto;
    padding: 14px 16px;
    border: 1px solid var(--border-soft);
    border-radius: 13px;
    background: var(--surface-soft);
  }
  .project-web {
    display: inline-flex;
    margin-top: 18px;
  }
  @media (max-width: 700px) {
    .catalog-controls,
    .browse-filters {
      align-items: stretch;
      flex-direction: column;
    }
    .target-instance {
      width: 100%;
    }
    .project-grid {
      grid-template-columns: 1fr;
    }
    .catalog-browser {
      padding: 18px;
    }
  }
  @container (max-width: 580px) {
    .catalog-controls,
    .browse-filters {
      align-items: stretch;
      flex-direction: column;
    }
    .target-instance {
      width: 100%;
    }
    .project-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
