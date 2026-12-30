<script lang="ts">
  import { onMount } from 'svelte';
  import {
    ArrowDownToLine,
    Check,
    Info,
    LoaderCircle,
    RotateCcw,
    ArrowRight,
  } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import { createDesktopTranslator } from './instance-desktop.i18n';
  import CatalogConnectionError from './CatalogConnectionError.svelte';
  import BlockIconPicker from './BlockIconPicker.svelte';
  import {
    fetchMinecraftCatalog,
    fetchLoaderVersions,
    fetchSupportedMinecraftVersions,
  } from './catalog';
  import type { InstallerDraft, CatalogResult } from './catalog';
  import type { CatalogSource, LoaderVersion, NativeApp } from './native';
  import Orbit from '@lucide/svelte/icons/orbit';
  import Anvil from '@lucide/svelte/icons/anvil';
  import type { Locale, Translator } from './i18n';
  import type { Instance, Loader } from './model';
  import { LOADERS } from './model';

  let {
    draft = $bindable<InstallerDraft>(),
    t,
    locale = 'en',
    native,
    settings,
    oncreate,
    oncancel,
    oncatalog,
    onimport,
    busy = false,
    error = '',
    existing,
    catalogImage,
  }: {
    draft: InstallerDraft;
    t: Translator;
    locale?: Locale;
    native?: NativeApp;
    settings: { gameDirectory: string; javaPath: string };
    oncreate: (draft: InstallerDraft, install: boolean) => void | Promise<void>;
    oncancel: () => void;
    oncatalog?: (source: CatalogSource) => void;
    onimport?: () => void | Promise<void>;
    busy?: boolean;
    error?: string;
    existing?: Pick<Instance, 'version' | 'loader' | 'loaderVersion'>;
    catalogImage?: string;
  } = $props();

  const d = $derived(createDesktopTranslator(locale));
  const inline = $derived(!!existing);
  const canDownload = $derived(!!native && !inline);
  const sameGame = $derived(
    existing?.version === draft.version && existing?.loader === draft.loader
  );

  // Catalogs are immutable snapshots with thousands of version fields.
  let catalog = $state.raw<CatalogResult | null>(null);
  let catalogLoading = $state(true);
  let catalogError = $state(false);
  let filter = $state<'release' | 'snapshot' | 'all'>('release');
  let loaderVersions = $state.raw<LoaderVersion[]>([]);
  let loaderLoading = $state(false);
  let loaderError = $state(false);
  let localError = $state(false);
  let catalogRequest = 0;
  let loaderRequest = 0;
  let catalogAbort: AbortController | undefined;
  let loaderAbort: AbortController | undefined;
  let mounted = $state(false);
  let supportedGames = $state.raw<string[] | null>(null);
  let supportLoading = $state(false);
  let supportError = $state(false);
  let supportRequest = 0;
  let supportAbort: AbortController | undefined;
  const supportedGameSet = $derived(
    supportedGames === null ? null : new Set(supportedGames)
  );
  const compatibleVersions = $derived(
    catalog?.versions.filter(
      (version) => supportedGameSet === null || supportedGameSet.has(version.id)
    ) ?? []
  );

  const selectedVersion = $derived(
    compatibleVersions.find((version) => version.id === draft.version)
  );
  const filteredVersions = $derived(
    compatibleVersions.filter(
      (version) => filter === 'all' || version.type === filter
    ) ?? []
  );
  const versionOptions = $derived(
    filteredVersions.map((version) => ({
      value: version.id,
      label: version.id,
      description:
        version.id === catalog?.latestRelease
          ? t('latestRelease')
          : version.id === catalog?.latestSnapshot
            ? t('latestSnapshot')
            : `${t(version.type === 'release' ? 'releaseVersion' : version.type === 'snapshot' ? 'snapshotVersion' : 'legacyVersion')} · ${version.releaseTime.slice(0, 10)}`,
    }))
  );
  const visibleVersionOptions = $derived(
    inline &&
      draft.version &&
      !versionOptions.some(({ value }) => value === draft.version)
      ? [{ value: draft.version, label: draft.version }, ...versionOptions]
      : versionOptions
  );
  const loaderOptions = $derived(
    loaderVersions.map((version) => ({
      value: version.version,
      label: `${draft.loader} ${version.version}`,
      ...(version.stable ? { description: t('stableLoader') } : {}),
    }))
  );
  const canCreate = $derived(
    !busy &&
      ((sameGame && (existing?.loaderVersion ?? '') === draft.loaderVersion) ||
        (!!selectedVersion &&
          !catalogLoading &&
          !supportLoading &&
          !supportError &&
          (draft.loader === 'Vanilla' ||
            (!loaderLoading &&
              !loaderError &&
              loaderVersions.some(
                (version) => version.version === draft.loaderVersion
              )))))
  );

  onMount(() => {
    mounted = true;
    void loadCatalog();
    return () => {
      mounted = false;
      catalogRequest++;
      loaderRequest++;
      supportRequest++;
      supportAbort?.abort();
      catalogAbort?.abort();
      loaderAbort?.abort();
    };
  });

  $effect(() => {
    const loader = draft.loader;
    if (mounted) void loadSupport(loader);
  });

  $effect(() => {
    const version = draft.version;
    const loader = draft.loader;
    if (
      mounted &&
      !catalogLoading &&
      selectedVersion &&
      !supportLoading &&
      !supportError
    )
      void loadLoaders(version, loader);
  });

  $effect(() => {
    if (
      !mounted ||
      catalogLoading ||
      supportLoading ||
      supportError ||
      !catalog ||
      sameGame
    )
      return;
    if (!compatibleVersions.some((item) => item.id === draft.version)) {
      const next =
        compatibleVersions.find((item) => item.type === filter) ??
        compatibleVersions[0];
      draft.version = next?.id ?? '';
      draft.loaderVersion = '';
      if (next && filter !== 'all' && next.type !== filter)
        filter =
          next.type === 'snapshot'
            ? 'snapshot'
            : next.type === 'release'
              ? 'release'
              : 'all';
    }
  });

  async function loadSupport(loader: Loader) {
    const revision = ++supportRequest;
    supportAbort?.abort();
    supportAbort = new AbortController();
    const signal = supportAbort.signal;
    supportLoading = true;
    supportError = false;
    supportedGames = loader === 'Vanilla' ? null : [];
    try {
      const result = await fetchSupportedMinecraftVersions(
        loader,
        native,
        signal
      );
      if (mounted && revision === supportRequest) supportedGames = result;
    } catch {
      if (mounted && revision === supportRequest && !signal.aborted)
        supportError = true;
    } finally {
      if (mounted && revision === supportRequest) supportLoading = false;
    }
  }

  async function loadCatalog(force = false) {
    if (force) void loadSupport(draft.loader);
    const request = ++catalogRequest;
    catalogAbort?.abort();
    const controller = new AbortController();
    catalogAbort = controller;
    catalogLoading = true;
    catalogError = false;
    try {
      const result = await fetchMinecraftCatalog(
        native,
        force,
        controller.signal
      );
      if (request !== catalogRequest || !mounted) return;
      catalog = result;
      const current = result.versions.find(
        (version) => version.id === draft.version
      );
      if (!current && !inline) draft.version = result.latestRelease;
      if (current)
        filter =
          current.type === 'snapshot'
            ? 'snapshot'
            : current.type === 'release'
              ? 'release'
              : 'all';
    } catch {
      if (request === catalogRequest && mounted && !controller.signal.aborted)
        catalogError = true;
    } finally {
      if (request === catalogRequest && mounted) catalogLoading = false;
    }
  }

  async function loadLoaders(version: string, loader: Loader) {
    const request = ++loaderRequest;
    loaderAbort?.abort();
    const controller = new AbortController();
    loaderAbort = controller;
    loaderVersions = [];
    loaderError = false;
    localError = false;
    if (loader === 'Vanilla') {
      draft.loaderVersion = '';
      loaderLoading = false;
      return;
    }
    loaderLoading = true;
    try {
      const result = await fetchLoaderVersions(
        version,
        loader,
        native,
        controller.signal
      );
      if (
        request !== loaderRequest ||
        !mounted ||
        draft.version !== version ||
        draft.loader !== loader
      )
        return;
      loaderVersions = result;
      if (
        !sameGame &&
        !result.some((choice) => choice.version === draft.loaderVersion)
      ) {
        draft.loaderVersion =
          result.find((choice) => choice.stable)?.version ??
          result[0]?.version ??
          '';
      }
    } catch {
      if (request === loaderRequest && mounted && !controller.signal.aborted) {
        if (!sameGame) draft.loaderVersion = '';
        loaderError = true;
      }
    } finally {
      if (request === loaderRequest && mounted) loaderLoading = false;
    }
  }

  function selectFilter(next: typeof filter) {
    filter = next;
    if (!catalog || inline) return;
    if (
      !compatibleVersions.some(
        (version) =>
          version.id === draft.version &&
          (next === 'all' || version.type === next)
      )
    ) {
      draft.version =
        compatibleVersions.find(
          (version) => next === 'all' || version.type === next
        )?.id ?? '';
    }
  }

  function create(install: boolean) {
    if (!canCreate || (install && !native)) {
      localError = true;
      return;
    }
    localError = false;
    void oncreate({ ...draft, name: draft.name.trim() }, install);
  }
</script>

<form
  class="instance-installer"
  class:inline-installer={inline}
  onsubmit={(event) => {
    event.preventDefault();
    create(canDownload);
  }}
>
  <div class="installer-body">
    {#if oncatalog && !inline}
      <section class="pack-sources" aria-label={d('desktopCatalog')}>
        <h3>{d('desktopCatalog')}</h3>
        <div>
          {#each ['modrinth', 'curseforge'] as source}
            <button type="button" disabled={busy} onclick={() => oncatalog?.(source as CatalogSource)}>
              {#if source === 'modrinth'}<Orbit size={22} />{:else}<Anvil size={22} />{/if}
              {source === 'modrinth' ? 'Modrinth' : 'CurseForge'}<ArrowRight size={16} />
            </button>
          {/each}
          {#if onimport && native}
            <button type="button" disabled={busy} onclick={() => onimport?.()}>
              <ArrowDownToLine size={20} />
              {locale === 'ru'
                ? 'Импорт (.mrpack / .zip)'
                : locale === 'uk'
                  ? 'Імпорт (.mrpack / .zip)'
                  : 'Import (.mrpack / .zip)'}
              <ArrowRight size={16} />
            </button>
          {/if}
        </div>
      </section>
    {/if}
    {#if !inline}<h3 class="manual-title">{t('manualInstance')}</h3>{/if}
    <div class="installer-workspace">
      <section
        class="installer-section installer-identity"
        aria-label={t('instanceName')}
      >
        <label class="field">
          <span class="installer-field-title">
            <span>{t('instanceName')}</span><span class="optional"
              >{t('optional')}</span
            >
          </span>
          <input
            bind:value={draft.name}
            placeholder={`${draft.loader} ${draft.version}`}
            maxlength="60"
            disabled={busy}
          />
        </label>

        <details class="instance-icon-editor">
          <summary>{t('instanceIcon')}</summary>
          <BlockIconPicker
            bind:value={draft.icon}
            bind:image={draft.iconImage}
            bind:useCatalogIcon={draft.useCatalogIcon}
            {catalogImage}
            {t}
            label={t('instanceIcon')}
            disabled={busy}
            compact={true}
          />
        </details>
      </section>
      <section
        class="installer-section installer-version"
        aria-label={t('managerVersion')}
      >
        <div class="catalog-toolbar">
          <div
            class="catalog-filters"
            role="group"
            aria-label={t('versionFilter')}
          >
            {#each ['release', 'snapshot', 'all'] as category}
              <button
                type="button"
                class:selected={filter === category}
                aria-pressed={filter === category}
                disabled={busy || catalogLoading}
                onclick={() => selectFilter(category as typeof filter)}
              >
                {t(
                  category === 'release'
                    ? 'releaseVersions'
                    : category === 'snapshot'
                      ? 'snapshotVersions'
                      : 'allVersions'
                )}
              </button>
            {/each}
          </div>
          <button
            type="button"
            class="catalog-refresh icon-button"
            aria-label={t('refreshCatalog')}
            title={t('refreshCatalog')}
            disabled={busy || catalogLoading}
            onclick={() => loadCatalog(true)}
          >
            <RotateCcw size={14} />
          </button>
        </div>

        <div class="field">
          <span>{t('minecraftVersion')}</span>
          {#if catalogLoading && !catalog}
            <div class="catalog-loading" role="status">
              <LoaderCircle size={16} class="spin" />{t('catalogLoading')}
            </div>
          {:else if catalogError && !catalog}
            <CatalogConnectionError
              {locale}
              {busy}
              compact
              onretry={() => loadCatalog(true)}
            />
          {:else}
            <CustomSelect
              label={t('minecraftVersion')}
              bind:value={draft.version}
              options={visibleVersionOptions}
              disabled={busy ||
                catalogLoading ||
                supportLoading ||
                supportError ||
                !versionOptions.length}
              searchable={true}
              searchLabel={t('searchVersions')}
              noResultsLabel={t('noVersionsFound')}
            />
            <span class="catalog-source" role="status">
              {#if catalogLoading}<LoaderCircle size={11} class="spin" />{t(
                  'catalogLoading'
                )}
              {:else if catalogError}<Info size={11} />{t('catalogFetchFailed')}
              {:else}<Check size={11} />{t(
                  catalog?.offline
                    ? 'catalogOffline'
                    : catalog?.cached
                      ? 'catalogCached'
                      : 'catalogLive'
                )}{/if}
            </span>
          {/if}
        </div>

        <fieldset class="loader-choice">
          <legend>{t('modLoader')}</legend>
          <div class="loader-options">
            {#each LOADERS as loader}
              <button
                type="button"
                class:selected={draft.loader === loader}
                aria-pressed={draft.loader === loader}
                disabled={busy}
                onclick={() => {
                  // A numeric build can exist in multiple loaders. Choose a build
                  // from the newly selected loader instead of carrying it across.
                  if (draft.loader !== loader) draft.loaderVersion = '';
                  draft.loader = loader as Loader;
                }}
              >
                <span>{loader}</span>
                {#if draft.loader === loader}<Check size={12} />{/if}
              </button>
            {/each}
          </div>
          <p class="field-help">
            {t(
              draft.loader === 'Vanilla'
                ? 'vanillaLoaderHelp'
                : draft.loader === 'Fabric'
                  ? 'fabricLoaderHelp'
                  : draft.loader === 'NeoForge'
                    ? 'neoForgeLoaderHelp'
                    : draft.loader === 'Quilt'
                      ? 'quiltLoaderHelp'
                      : draft.loader === 'LiteLoader'
                        ? 'liteLoaderHelp'
                        : 'forgeLoaderHelp'
            )}
          </p>
        </fieldset>

        {#if supportLoading}<p class="catalog-loading" role="status">
            <LoaderCircle size={14} class="spin" />{t('supportLoading')}
          </p>
        {:else if supportError}<div class="catalog-error" role="alert">
            {t('supportFailed')}<button
              class="text-button"
              type="button"
              onclick={() => loadSupport(draft.loader)}
              >{t('retryConfig')}</button
            >
          </div>
        {:else if draft.loader !== 'Vanilla'}<p
            class="catalog-source"
            role="status"
          >
            {t(compatibleVersions.length ? 'compatibleGames' : 'supportEmpty', {
              loader: draft.loader,
            })}
          </p>{/if}

        {#if draft.loader !== 'Vanilla' && !supportLoading && !supportError}
          <div class="field loader-version-field">
            <span>{t('loaderVersion')}</span>
            {#if loaderLoading}
              <div class="catalog-loading" role="status">
                <LoaderCircle size={15} class="spin" />{t('loaderLoading')}
              </div>
            {:else if loaderError}
              <div class="catalog-error" role="alert">
                <p>
                  {t(
                    !native && draft.loader === 'Forge'
                      ? 'forgeBrowserHelp'
                      : 'loaderFetchFailed'
                  )}
                </p>
                <button
                  type="button"
                  class="text-button"
                  onclick={() => loadLoaders(draft.version, draft.loader)}
                  ><RotateCcw size={13} />{t('retryConfig')}</button
                >
              </div>
            {:else if selectedVersion && !loaderVersions.length}
              <p class="loader-unavailable" role="status">
                {t('loaderNotCompatible', {
                  loader: draft.loader,
                  version: draft.version,
                })}
              </p>
            {:else}
              <CustomSelect
                label={t('loaderVersion')}
                bind:value={draft.loaderVersion}
                options={loaderOptions}
                disabled={busy || !loaderOptions.length}
                searchable={loaderOptions.length > 10}
                searchLabel={t('searchLoaderVersions')}
                noResultsLabel={t('noVersionsFound')}
              />
            {/if}
          </div>
        {/if}
      </section>
    </div>
    {#if !inline}<div class="installer-support">
        <div class="info-note installer-note">
          <Info size={15} />
          <p>{t(native ? 'downloadIncludesHelp' : 'downloadDesktopHelp')}</p>
        </div>
        {#if native}
          <div class="installer-location">
            <span>{t('downloadLocation')}</span>
            {#if settings.gameDirectory.trim()}<code
                >{settings.gameDirectory}</code
              >{:else}<span>{t('downloadDefaultLocation')}</span>{/if}
          </div>
          {#if (draft.loader === 'Forge' || draft.loader === 'NeoForge') && !settings.javaPath.trim()}<p
              class="field-help installer-java-help"
            >
              {t('forgeJavaHelp')}
            </p>{/if}
        {/if}
      </div>{/if}
    {#if error || localError}<p class="form-error" role="alert">
        {error || t('chooseCatalogVersion')}
      </p>{/if}
  </div>

  <div class="installer-footer">
    {#if !inline}<button type="button" class="plain-button" onclick={oncancel}
        >{t('cancel')}</button
      >{/if}
    <div>
      {#if canDownload}<button
          type="button"
          class="secondary-button"
          onclick={() => create(false)}
          disabled={!canCreate}>{t('createConfiguration')}</button
        >{/if}
      <button class="primary-button" type="submit" disabled={!canCreate}>
        {#if busy}<LoaderCircle
            size={15}
            class="spin"
          />{:else if canDownload}<ArrowDownToLine size={15} />{:else}<Check
            size={15}
          />{/if}
        {t(
          inline
            ? 'managerSaveConfig'
            : canDownload
              ? 'createAndDownload'
              : 'createConfiguration'
        )}
      </button>
    </div>
  </div>
</form>

<style>
  .instance-installer,
  .installer-body {
    min-width: 0;
  }
  .instance-installer {
    container-type: inline-size;
    background: var(--page);
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }
  .instance-installer.inline-installer {
    background: transparent;
  }
  .installer-body {
    display: grid;
    gap: 20px;
    padding: 24px;
  }
  .instance-installer .installer-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .inline-installer .installer-body {
    padding: 0;
  }
  .instance-icon-editor > summary:not([hidden]) {
    padding: 10px 0;
    color: var(--text-soft);
    cursor: pointer;
    font-size: 12px;
  }
  .instance-icon-editor > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .installer-workspace {
    display: grid;
    gap: 14px;
    min-width: 0;
    align-items: start;
  }
  .installer-section {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    padding: 20px;
    border: 0;
    border-radius: 20px;
    background: var(--m3-surface-container-high);
  }
  .installer-section .field {
    margin: 0;
    gap: 8px;
    font-size: 13px;
  }
  .catalog-toolbar {
    margin: 0;
    gap: 7px;
    align-items: flex-start;
  }
  .catalog-filters {
    gap: 3px;
    padding: 3px;
    border-radius: 9px;
    flex: 1;
  }
  .catalog-filters button {
    flex: 1 1 auto;
    min-width: 0;
    padding: 7px 8px;
    border-radius: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 1.4;
  }
  .catalog-refresh {
    flex: 0 0 40px;
    width: 40px;
    height: 40px;
    border: 1px solid var(--border-soft);
    border-radius: 20px;
  }
  .catalog-source {
    margin: 0;
    font-size: 9px;
    line-height: 1.6;
  }
  .loader-choice {
    min-width: 0;
    padding: 0;
    margin: 0;
    border: 0;
  }
  .loader-choice legend {
    padding: 0;
    margin-bottom: 10px;
    color: var(--text-soft);
    font-size: 13px;
    font-weight: 500;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .loader-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 7px;
  }
  .loader-options button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    min-height: 40px;
    padding: 8px 6px;
    border: 1px solid var(--border);
    border-radius: 20px;
    color: var(--text-soft);
    background: var(--surface-soft);
    font-size: 13px;
    line-height: 1.4;
  }
  .loader-options button.selected {
    color: var(--m3-on-primary-container);
    background: var(--m3-primary-container);
    border-color: transparent;
  }
  .loader-options button :global(svg) {
    flex: none;
  }
  .loader-choice .field-help {
    margin: 10px 0 0;
    font-size: 10px;
    line-height: 1.65;
  }
  .installer-support {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .installer-note {
    margin: 0;
    padding: 12px 14px;
    background: var(--surface-soft);
    border-color: var(--border-soft);
    border-radius: 12px;
  }
  .installer-location {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 5px 10px;
    min-width: 0;
    margin: 0;
    padding-inline: 2px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
  }
  .installer-location code {
    min-width: 0;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .installer-java-help {
    margin: 0;
    font-size: 12px;
    line-height: 1.7;
  }
  .installer-field-title {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
  }
  .installer-field-title .optional {
    position: static;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .installer-body :global(.catalog-loading svg),
  .installer-body :global(.catalog-source svg),
  .installer-body :global(.installer-note svg) {
    flex-shrink: 0;
  }
  .catalog-source,
  .catalog-loading,
  .loader-unavailable,
  .form-error {
    overflow-wrap: anywhere;
  }
  .loader-options button {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .installer-footer,
  .installer-footer > div {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
    max-width: 100%;
  }
  .installer-footer {
    justify-content: space-between;
    padding: 20px 24px;
    background: var(--m3-surface-container-low);
    flex-shrink: 0;
  }
  .installer-footer > div {
    margin-left: auto;
    justify-content: flex-end;
  }
  .inline-installer .installer-footer {
    margin-top: 14px;
    padding: 14px 0 0;
    background: transparent;
  }
  .installer-footer button {
    min-width: 0;
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: 14px;
    line-height: 1.5;
  }
  .installer-footer button :global(svg) {
    flex: none;
  }
  @container (min-width: 620px) {
    .inline-installer .installer-workspace {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    }
    .instance-installer:not(.inline-installer) .installer-identity {
      display: grid; grid-template-columns: 1fr minmax(160px, .6fr); align-items: start;
    }
    .instance-installer:not(.inline-installer) .installer-version {
      display: grid; grid-template-columns: 1fr 1fr; align-items: start;
    }
    .instance-installer:not(.inline-installer) .installer-version .field { grid-column: 1; }
    .instance-installer:not(.inline-installer) .loader-choice { grid-column: 2; grid-row: 1 / span 2; }
  }
  @container (max-width: 400px) {
    .installer-body {
      padding: 14px;
    }
    .inline-installer .installer-body {
      padding: 0;
    }
    .installer-section {
      padding: 14px;
    }
    .installer-footer > div {
      width: 100%;
      align-items: stretch;
    }
    .installer-footer > div > button {
      flex: 1 1 160px;
    }
    .loader-options {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .installer-version {
    display: flex;
    flex-direction: column;
  }
  .pack-sources h3, .manual-title { margin: 0 0 8px; font-size: 16px; font-weight: 500; }
  .manual-title { margin: 0; }
  .pack-sources div { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 8px; }
  .pack-sources button { display: flex; align-items: center; gap: 12px; padding: 12px 16px; min-height: 52px; color: var(--m3-on-secondary-container); background: var(--m3-secondary-container); border: 0; border-radius: var(--m3-shape-small); font: inherit; cursor: pointer; }
  .pack-sources button :global(svg:last-child) { margin-inline-start: auto; }
  .pack-sources button:hover { background: color-mix(in srgb, var(--m3-secondary-container) 92%, var(--text)); }
  .pack-sources button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
