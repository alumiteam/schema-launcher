<script lang="ts">
  import { aiApiSettingsText } from './ai-settings.i18n';
  import { onDestroy, onMount } from 'svelte';
  import {
    Sparkles,
    Search,
    Download,
    ExternalLink,
    Check,
    X,
    LoaderCircle,
    Package,
    Texture,
    Shader,
    RotateCcw,
    ChevronDown,
    Cloud,
    Cpu,
  } from './icons';
  import { renderChatMarkdown } from './chat-markdown';
  import {
    ai,
    isExternalApiActive,
    loadModels,
  } from './local-ai.svelte';
  import {
    aiCuratorText,
    curateCatalogWithLocalAi,
    ensureInstalledAiModel,
    getInstalledLocalModelId,
  } from './ai-assistant';
  import AiModelGate from './AiModelGate.svelte';
  import {
    projectDetails,
    projectVersions,
    readableProjectBody,
    safeWebURL,
  } from './mods-api';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type {
    CatalogProject,
    CatalogProjectVersion,
    CatalogSource,
    InstanceContentItem,
    InstanceContentKind,
    NativeApp,
  } from './native';
  import type { Locale } from './i18n';

  let {
    instance,
    settings,
    native,
    kind,
    locale,
    installedItems,
    locked = false,
    oninstalled,
    onclose,
    onnotify,
  }: {
    instance: Instance;
    settings: Settings;
    native?: NativeApp;
    kind: InstanceContentKind;
    locale: Locale;
    installedItems: InstanceContentItem[];
    locked?: boolean;
    oninstalled: () => void;
    onclose: () => void;
    onnotify: (message: string, error?: boolean) => void;
  } = $props();

  const ui = $derived(aiCuratorText(locale, kind));
  const apiCopy = $derived(aiApiSettingsText(locale));
  const compactDownloads = $derived(
    new Intl.NumberFormat(locale, { notation: 'compact' })
  );

  let prompt = $state('');
  let refineDraft = $state('');
  let feedbackHistory = $state<string[]>([]);
  let excludedKeys = $state<string[]>([]);
  let curating = $state(false);
  let explanationHtml = $state('');
  let curatedProjects = $state.raw<CatalogProject[]>([]);
  let sourcesQueried = $state<CatalogSource[]>([]);
  let searchedOnce = $state(false);
  let errorText = $state('');
  let showProviderSetup = $state(false);

  const checkingStatus = $derived(ai.status === null && ai.operation === 'checking');
  const apiActive = $derived(isExternalApiActive());
  const installedModelId = $derived(getInstalledLocalModelId());
  const aiReady = $derived(apiActive || !!installedModelId);
  const activeEngineLabel = $derived(
    apiActive
      ? `API · ${ai.status?.api?.model || 'Custom'}`
      : (ai.status?.models.find((m) => m.id === installedModelId)?.name ?? '')
  );

  let expandedId = $state<string | null>(null);
  let detailLoadingId = $state<string | null>(null);
  let detailProse = $state<Record<string, string>>({});
  let detailVersions = $state<Record<string, CatalogProjectVersion[]>>({});
  let installingIds = $state<Record<string, boolean>>({});
  let installedIds = $state<Record<string, boolean>>({});
  let failedIcons = $state<Record<string, boolean>>({});

  let alive = true;
  let abortController: AbortController | undefined;

  onMount(() => {
    if (!ai.status) {
      void loadModels();
    }
  });

  onDestroy(() => {
    alive = false;
    abortController?.abort();
  });

  async function runCuration(isRefinement = false) {
    const trimmedPrompt = prompt.trim();
    const trimmedRefine = refineDraft.trim();
    if (curating) return;
    if (!isRefinement && !trimmedPrompt) return;
    if (isRefinement && !trimmedRefine) return;

    const modelId = await ensureInstalledAiModel();
    if (!modelId) {
      return;
    }

    if (isRefinement && trimmedRefine) {
      feedbackHistory = [...feedbackHistory, trimmedRefine];
      refineDraft = '';
    } else if (!isRefinement) {
      feedbackHistory = [];
    }

    abortController?.abort();
    abortController = new AbortController();
    curating = true;
    errorText = '';
    expandedId = null;

    try {
      const result = await curateCatalogWithLocalAi({
        prompt: trimmedPrompt,
        feedbackHistory,
        kind,
        instance,
        installedItems,
        excludedKeys,
        locale,
        native,
        signal: abortController.signal,
      });
      if (!alive) return;
      curatedProjects = result.projects;
      sourcesQueried = result.sourcesQueried;
      explanationHtml = result.explanation
        ? renderChatMarkdown(result.explanation)
        : '';
      searchedOnce = true;
    } catch (err) {
      if (!alive) return;
      const msg = String(err);
      if (!msg.includes('ai.modelNotInstalled')) {
        errorText = msg;
      }
    } finally {
      if (alive) curating = false;
    }
  }

  function applyPreset(preset: string) {
    prompt = preset;
    void runCuration(false);
  }

  function dismissProject(project: CatalogProject) {
    excludedKeys = [
      ...excludedKeys,
      project.title,
      project.slug,
      `${project.source}:${project.id}`,
    ];
    curatedProjects = curatedProjects.filter((p) => p.id !== project.id);
    if (expandedId === project.id) expandedId = null;
  }

  async function toggleDetails(project: CatalogProject) {
    if (expandedId === project.id) {
      expandedId = null;
      return;
    }
    expandedId = project.id;
    if (detailProse[project.id] !== undefined) return;

    detailLoadingId = project.id;
    const loaderFilter =
      kind === 'mods' && instance.loader && instance.loader !== 'Vanilla'
        ? instance.loader
        : '';
    try {
      const [details, versions] = await Promise.all([
        projectDetails(project.source, project.id, native),
        projectVersions(
          project.source,
          project.id,
          instance.version,
          loaderFilter,
          native
        ),
      ]);
      if (!alive) return;
      const prose = details.body
        ? readableProjectBody(details.body)
        : details.description || project.description;
      detailProse = { ...detailProse, [project.id]: prose };
      detailVersions = { ...detailVersions, [project.id]: versions };
    } catch {
      if (!alive) return;
      detailProse = {
        ...detailProse,
        [project.id]: project.description,
      };
    } finally {
      if (alive && detailLoadingId === project.id) detailLoadingId = null;
    }
  }

  async function installProject(project: CatalogProject) {
    if (!native || locked || installingIds[project.id] || installedIds[project.id])
      return;
    installingIds = { ...installingIds, [project.id]: true };
    const loaderFilter =
      kind === 'mods' && instance.loader && instance.loader !== 'Vanilla'
        ? instance.loader
        : '';
    try {
      let versions = detailVersions[project.id];
      if (!versions?.length) {
        versions = await projectVersions(
          project.source,
          project.id,
          instance.version,
          loaderFilter,
          native
        );
        if (alive) {
          detailVersions = { ...detailVersions, [project.id]: versions };
        }
      }
      const targetVersion = versions?.[0];
      if (!targetVersion) {
        throw new Error('No compatible build found for this Minecraft version');
      }
      await native.InstallCatalogProject({
        source: project.source,
        projectId: project.id,
        versionId: targetVersion.id,
        kind: project.kind,
        instanceId: instance.id,
        gameDirectory: getInstanceRoot(instance, settings.gameDirectory),
        javaPath: settings.javaPath,
      });
      if (!alive) return;
      installedIds = { ...installedIds, [project.id]: true };
      onnotify(`${project.title} — ${ui.installedBadge}`);
      oninstalled();
    } catch (err) {
      if (alive) onnotify(String(err), true);
    } finally {
      if (alive) {
        installingIds = { ...installingIds, [project.id]: false };
      }
    }
  }
</script>

<section class="ai-curator-panel" aria-label={ui.title}>
  <header class="ai-curator-header">
    <div class="ai-curator-title">
      <span class="ai-curator-badge"><Sparkles size={16} /></span>
      <div>
        <h4>{ui.title}</h4>
        <p>{ui.subtitle}</p>
      </div>
    </div>
    <div class="ai-curator-head-actions">
      {#if aiReady && activeEngineLabel}
        <button
          type="button"
          class="ai-engine-pill"
          class:active={showProviderSetup}
          aria-pressed={showProviderSetup}
          title={apiCopy.settingsBtn}
          onclick={() => (showProviderSetup = !showProviderSetup)}
        >
          {#if apiActive}
            <Cloud size={13} aria-hidden="true" />
          {:else}
            <Cpu size={13} aria-hidden="true" />
          {/if}
          <span>{activeEngineLabel}</span>
        </button>
      {/if}
      <button
        type="button"
        class="icon-button"
        aria-label="Close"
        onclick={onclose}
      >
        <X size={16} />
      </button>
    </div>
  </header>

  {#if checkingStatus}
    <div class="ai-curator-loading" role="status">
      <LoaderCircle size={16} class="spinning" />
      <span>{ui.installingModel}</span>
    </div>
  {:else if !aiReady || showProviderSetup}
    <AiModelGate
      {locale}
      promptText={ui.needModel}
      downloadLabel={ui.downloadBtn}
      installingLabel={ui.installingModel}
      onready={() => (showProviderSetup = false)}
    />
  {:else}
    <form
      class="ai-curator-search"
      onsubmit={(event) => {
        event.preventDefault();
        void runCuration(false);
      }}
    >
      <label class="content-search ai-prompt-input">
        <Sparkles size={15} />
        <input
          type="text"
          bind:value={prompt}
          placeholder={ui.placeholder}
          aria-label={ui.placeholder}
          disabled={curating}
        />
      </label>
      <button
        type="submit"
        class="primary-button"
        disabled={curating || !prompt.trim()}
      >
        {#if curating}
          <LoaderCircle size={15} class="spinning" />
        {:else}
          <Search size={15} />
        {/if}
        {ui.findBtn}
      </button>
    </form>

    <div class="ai-preset-chips">
      {#each ui.presets as preset}
        <button
          type="button"
          class="ai-preset-chip"
          disabled={curating}
          onclick={() => applyPreset(preset)}
        >
          {preset}
        </button>
      {/each}
    </div>

    {#if curating}
      <div class="ai-curator-loading" role="status">
        <LoaderCircle size={18} class="spinning" />
        <span>{ui.searching}</span>
      </div>
    {:else if errorText}
      <p class="content-notice content-error" role="alert">{errorText}</p>
    {:else if searchedOnce}
      {#if curatedProjects.length === 0}
        <div class="ai-curator-empty">
          <p>{ui.noResults}</p>
        </div>
      {:else}
        <div class="ai-curated-menu">
          {#if explanationHtml}
            <div class="ai-explanation-card">
              <div class="ai-sources-strip">
                <span>Minecraft {instance.version} · {instance.loader}</span>
                {#each sourcesQueried as src}
                  <span class="source-pill">
                    {src === 'curseforge' ? 'CurseForge' : 'Modrinth'}
                  </span>
                {/each}
              </div>
              <div class="ai-markdown-body">
                {@html explanationHtml}
              </div>
            </div>
          {/if}

          <div class="ai-projects-grid">
            {#each curatedProjects as project, index (`${project.source}:${project.id}`)}
              {@const isExpanded = expandedId === project.id}
              {@const isInstalling = !!installingIds[project.id]}
              {@const isInstalled = !!installedIds[project.id]}
              {@const iconUrl = safeWebURL(project.iconURL)}
              {@const webUrl = safeWebURL(project.webURL)}
              <article class="ai-project-card" class:installed={isInstalled}>
                <div class="ai-project-top">
                  {#if iconUrl && !failedIcons[project.id]}
                    <img
                      src={iconUrl}
                      alt=""
                      width="44"
                      height="44"
                      referrerpolicy="no-referrer"
                      onerror={() => {
                        failedIcons = { ...failedIcons, [project.id]: true };
                      }}
                    />
                  {:else}
                    <span class="ai-project-fallback">
                      {#if kind === 'shaderpacks'}
                        <Shader size={22} />
                      {:else if kind === 'resourcepacks'}
                        <Texture size={22} />
                      {:else}
                        <Package size={22} />
                      {/if}
                    </span>
                  {/if}

                  <div class="ai-project-head">
                    <div class="ai-project-title-row">
                      <span class="ai-rank-tag">#{index + 1}</span>
                      <strong>{project.title}</strong>
                      <span class="ai-source-badge">
                        {project.source === 'curseforge'
                          ? 'CurseForge'
                          : 'Modrinth'}
                      </span>
                    </div>
                    <div class="ai-project-meta">
                      <span>{compactDownloads.format(project.downloads)} DL</span>
                      {#if project.categories?.length}
                        <span>· {project.categories.slice(0, 3).join(', ')}</span>
                      {/if}
                    </div>
                  </div>

                  <button
                    type="button"
                    class="icon-button ai-dismiss-btn"
                    title={ui.dismissTip}
                    aria-label={ui.dismissTip}
                    onclick={() => dismissProject(project)}
                  >
                    <X size={14} />
                  </button>
                </div>

                <p class="ai-project-desc">{project.description}</p>

                {#if isExpanded}
                  <div class="ai-project-details">
                    {#if detailLoadingId === project.id}
                      <p class="ai-detail-loading">
                        <LoaderCircle size={14} class="spinning" />
                      </p>
                    {:else}
                      {#if detailVersions[project.id]?.[0]}
                        <div class="ai-version-pill">
                          {detailVersions[project.id][0].name ||
                            detailVersions[project.id][0].versionNumber}
                          · {instance.version}
                        </div>
                      {/if}
                      {#if detailProse[project.id]}
                        <div class="ai-detail-prose">
                          {detailProse[project.id].slice(0, 700)}{detailProse[
                            project.id
                          ].length > 700
                            ? '…'
                            : ''}
                        </div>
                      {/if}
                    {/if}
                  </div>
                {/if}

                <div class="ai-project-actions">
                  <button
                    type="button"
                    class="secondary-button compact-button"
                    onclick={() => toggleDetails(project)}
                  >
                    <ChevronDown size={14} />
                    {isExpanded ? ui.hideDetailsBtn : ui.detailsBtn}
                  </button>

                  {#if webUrl}
                    <a
                      class="secondary-button compact-button"
                      href={webUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={ui.openWeb}
                    >
                      <ExternalLink size={13} />
                    </a>
                  {/if}

                  <button
                    type="button"
                    class={isInstalled
                      ? 'secondary-button compact-button'
                      : 'primary-button compact-button'}
                    disabled={locked || isInstalling || isInstalled || !native}
                    onclick={() => installProject(project)}
                  >
                    {#if isInstalled}
                      <Check size={14} />{ui.installedBadge}
                    {:else if isInstalling}
                      <LoaderCircle size={14} class="spinning" />{ui.installingBtn}
                    {:else}
                      <Download size={14} />{ui.installBtn}
                    {/if}
                  </button>
                </div>
              </article>
            {/each}
          </div>

          <form
            class="ai-refine-bar"
            onsubmit={(event) => {
              event.preventDefault();
              void runCuration(true);
            }}
          >
            <label class="content-search ai-refine-input">
              <RotateCcw size={14} />
              <input
                type="text"
                bind:value={refineDraft}
                placeholder={ui.refinePlaceholder}
                aria-label={ui.refinePlaceholder}
                disabled={curating}
              />
            </label>
            <button
              type="submit"
              class="secondary-button"
              disabled={curating || !refineDraft.trim()}
            >
              <Sparkles size={14} />{ui.refineBtn}
            </button>
          </form>
        </div>
      {/if}
    {/if}
  {/if}
</section>

<style>
  .ai-curator-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: calc(24px * var(--ui-corner-factor, 1));
    background: var(--m3-surface-container-high, var(--surface-soft));
    min-width: 0;
  }

  .ai-curator-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .ai-curator-title {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-width: 0;
  }

  .ai-curator-badge {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }

  .ai-curator-title h4 {
    margin: 0 0 2px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }

  .ai-curator-title p {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
    line-height: 1.45;
  }

  .ai-curator-head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .ai-engine-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 210px;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-soft);
    font: inherit;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .ai-engine-pill span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ai-engine-pill:hover,
  .ai-engine-pill.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    border-color: transparent;
  }

  .ai-engine-pill:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .ai-curator-search,
  .ai-refine-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ai-prompt-input,
  .ai-refine-input {
    flex: 1 1 260px;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 42px;
    padding: 0 14px;
    border-radius: calc(22px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--muted);
  }

  .ai-prompt-input input,
  .ai-refine-input input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    padding: 8px 0;
  }

  .ai-preset-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .ai-preset-chip {
    height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .ai-preset-chip:hover:not(:disabled) {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }

  .ai-curator-loading,
  .ai-curator-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 20px;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--text-soft);
    font-size: 13px;
  }

  .ai-curated-menu {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ai-explanation-card {
    padding: 14px 16px;
    border-radius: calc(18px * var(--ui-corner-factor, 1));
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ai-sources-strip {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
  }

  .source-pill {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    font-weight: 600;
  }

  .ai-markdown-body {
    font-size: 13px;
    line-height: 1.55;
    color: var(--text);
  }

  .ai-markdown-body :global(p) {
    margin: 0 0 6px;
  }

  .ai-markdown-body :global(p:last-child) {
    margin-bottom: 0;
  }

  .ai-markdown-body :global(ul),
  .ai-markdown-body :global(ol) {
    margin: 4px 0 8px;
    padding-left: 20px;
  }

  .ai-projects-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
    gap: 10px;
  }

  .ai-project-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: calc(18px * var(--ui-corner-factor, 1));
    background: var(--surface);
    min-width: 0;
  }

  .ai-project-card.installed {
    background: color-mix(
      in srgb,
      var(--m3-primary-container) 28%,
      var(--surface)
    );
  }

  .ai-project-top {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
  }

  .ai-project-top img,
  .ai-project-fallback {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    object-fit: cover;
  }

  .ai-project-fallback {
    display: grid;
    place-items: center;
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }

  .ai-project-head {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .ai-project-title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .ai-rank-tag {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent-dark);
  }

  .ai-project-title-row strong {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
    overflow-wrap: anywhere;
  }

  .ai-source-badge {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-soft);
    color: var(--text-soft);
  }

  .ai-project-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    font-size: 11px;
    color: var(--muted);
  }

  .ai-dismiss-btn {
    width: 28px;
    height: 28px;
    min-width: 28px;
    min-height: 28px;
    flex-shrink: 0;
    color: var(--muted);
  }

  .ai-project-desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-soft);
    flex: 1;
  }

  .ai-project-details {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
    font-size: 12px;
    color: var(--text-soft);
  }

  .ai-version-pill {
    font-size: 11px;
    font-weight: 600;
    color: var(--accent-dark);
  }

  .ai-detail-prose {
    max-height: 130px;
    overflow-y: auto;
    white-space: pre-wrap;
    line-height: 1.5;
  }

  .ai-project-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: auto;
  }

  .ai-project-actions :global(.compact-button) {
    min-height: 32px;
    padding: 5px 12px;
    font-size: 12px;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .ai-project-actions > button:last-child {
    margin-left: auto;
  }
</style>
