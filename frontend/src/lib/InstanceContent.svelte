<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { listenDesktopEvent } from './desktop-runtime';
  import ModConflicts from './ModConflicts.svelte';
  import ContentIcon from './ContentIcon.svelte';
  import AiContentCurator from './AiContentCurator.svelte';
  import { aiCuratorText } from './ai-assistant';
  import {
    parseModConflictReport,
    type ModConflictReport,
  } from './mod-conflicts';
  import {
    Download,
    FolderOpen,
    RefreshCw,
    Search,
    Trash2,
    LoaderCircle,
    FileArchive,
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    ArrowUpCircle,
    Check,
    X,
    RotateCcw,
    Sparkles,
  } from './icons';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type {
    InstanceContentItem,
    InstanceContentKind,
    NativeApp,
    ModUpdateProgress,
    ModUpdateResult,
    ContentTrashItem,
  } from './native';
  import type { Locale } from './i18n';
  import {
    createContentTranslator,
    contentErrorKey,
    type ContentTranslationKey,
    modUpdateErrorKey,
  } from './content.i18n';
  import {
    CONTENT_PAGE_SIZE,
    contentSize,
    createContentSearchIndex,
    filterInstanceContent,
  } from './instance-content';

  let {
    instance,
    settings,
    native,
    running,
    kind,
    locale,
    onnotify,
    onbrowsemods,
    onmodreport,
  }: {
    instance: Instance;
    settings: Settings;
    native?: NativeApp;
    running: boolean;
    kind: InstanceContentKind;
    locale: Locale;
    onnotify: (message: string, error?: boolean) => void;
    onbrowsemods?: (kind?: InstanceContentKind) => void;
    onmodreport?: (report: ModConflictReport) => void;
  } = $props();

  const t = $derived(createContentTranslator(locale));
  const aiText = $derived(aiCuratorText(locale, kind));
  let showAiCurator = $state(false);
  const targetId = $derived(
    instance.installation || instance.rootDirectory || !settings.mainClass
      ? instance.id
      : ''
  );
  const root = $derived(getInstanceRoot(instance, settings.gameDirectory));
  // Disk scans and reports are immutable snapshots, not individually editable rows.
  let items = $state.raw<InstanceContentItem[]>([]);
  let loading = $state(false);
  let conflictReport = $state.raw<ModConflictReport | null>(null);
  let checkingConflicts = $state(false);
  let conflictFailed = $state(false);
  let busy = $state(false);
  let updating = $state(false);
  let updateProgress = $state.raw<ModUpdateProgress | null>(null);
  let updateResult = $state.raw<ModUpdateResult | null>(null);
  let stopUpdateEvents: (() => void) | undefined;
  let error = $state<ContentTranslationKey | null>(null);
  let query = $state('');
  let page = $state(0);
  let showTrash = $state(false);
  let trashItems = $state.raw<ContentTrashItem[]>([]);
  let loadingTrash = $state(false);
  let clearingTrash = $state(false);
  let confirmClearTrash = $state(false);
  let selected = $state.raw<string[]>([]);
  let removal = $state.raw<InstanceContentItem[]>([]);
  let confirmation = $state<HTMLDivElement>();
  let revision = 0;
  let alive = true;
  const searchIndex = $derived(createContentSearchIndex(items));
  const filtered = $derived(filterInstanceContent(items, query, searchIndex));
  const pageCount = $derived(
    Math.max(1, Math.ceil(filtered.length / CONTENT_PAGE_SIZE))
  );
  const currentPage = $derived(Math.min(page, pageCount - 1));
  const visible = $derived(
    filtered.slice(
      currentPage * CONTENT_PAGE_SIZE,
      (currentPage + 1) * CONTENT_PAGE_SIZE
    )
  );
  const selectedNames = $derived(new Set(selected));
  const selectedItems = $derived(
    items.filter((item) => selectedNames.has(item.fileName))
  );
  const locked = $derived(
    (kind === 'mods' ? running : false) || busy || updating || loading || !native
  );
  const trashTotalSize = $derived(
    trashItems.reduce((acc, item) => acc + item.size, 0)
  );
  const browseLabelKey = $derived<ContentTranslationKey>(
    kind === 'resourcepacks'
      ? 'browseResourcepacks'
      : kind === 'shaderpacks'
        ? 'browseShaderpacks'
        : 'browse'
  );
  const allOnPage = $derived(
    visible.length > 0 &&
      visible.every((item) => selectedNames.has(item.fileName))
  );

  $effect(() => {
    const id = targetId,
      directory = root,
      category = kind,
      desktop = native;
    untrack(() => {
      items = [];
      selected = [];
      removal = [];
      query = '';
      page = 0;
      error = null;
      updateResult = null;
      conflictReport = null;
      checkingConflicts = false;
      conflictFailed = false;
      void refresh(id, directory, category, desktop);
    });
  });

  $effect(() => {
    if (removal.length && confirmation) confirmation.focus();
  });

  onDestroy(() => {
    alive = false;
    revision++;
    stopUpdateEvents?.();
    stopUpdateEvents = undefined;
  });

  async function refresh(
    id = targetId,
    directory = root,
    category = kind,
    desktop = native
  ) {
    const ticket = ++revision;
    if (!desktop) {
      loading = false;
      return;
    }
    loading = true;
    try {
      const list = await desktop.ListInstanceContent(id, directory, category);
      if (
        !alive ||
        ticket !== revision ||
        id !== targetId ||
        directory !== root ||
        category !== kind
      )
        return;
      items = list;
      void loadTrash();
      const availableNames = new Set(list.map((item) => item.fileName));
      selected = selected.filter((name) => availableNames.has(name));
      if (category === 'mods') {
        checkingConflicts = true;
        conflictFailed = false;
        try {
          const report = parseModConflictReport(
            await desktop.AnalyzeModConflicts(id, directory),
            id
          );
          if (
            alive &&
            ticket === revision &&
            id === targetId &&
            directory === root &&
            category === kind
          ) {
            conflictReport = report;
            onmodreport?.(report);
          }
        } catch {
          if (alive && ticket === revision) {
            conflictReport = null;
            conflictFailed = true;
          }
        } finally {
          if (alive && ticket === revision) checkingConflicts = false;
        }
      }
    } catch (cause) {
      if (
        alive &&
        ticket === revision &&
        id === targetId &&
        directory === root &&
        category === kind
      )
        error = contentErrorKey(cause);
    } finally {
      if (alive && ticket === revision) loading = false;
    }
  }

  function selectItem(name: string, enabled: boolean) {
    selected = enabled
      ? [...new Set([...selected, name])]
      : selected.filter((value) => value !== name);
  }

  function selectPage(enabled: boolean) {
    const pageNames = new Set(visible.map((item) => item.fileName));
    selected = enabled
      ? [...new Set([...selected, ...pageNames])]
      : selected.filter((value) => !pageNames.has(value));
  }

  async function mutate(
    operation: (
      desktop: NativeApp,
      id: string,
      directory: string,
      category: InstanceContentKind
    ) => Promise<unknown>
  ) {
    if (locked || !native) return;
    const desktop = native,
      id = targetId,
      directory = root,
      category = kind;
    busy = true;
    error = null;
    try {
      await operation(desktop, id, directory, category);
    } catch (cause) {
      if (alive && id === targetId && directory === root && category === kind) {
        error = contentErrorKey(cause);
        onnotify(t(error), true);
      }
    } finally {
      if (alive) {
        if (id === targetId && directory === root && category === kind)
          await refresh(id, directory, category, desktop);
        busy = false;
      }
    }
  }

  async function toggle(list: InstanceContentItem[], enabled: boolean) {
    const names = list
      .filter((item) => item.enabled !== enabled)
      .map((item) => item.fileName);
    await mutate(async (desktop, id, directory, category) => {
      for (const name of names)
        await desktop.SetInstanceContentEnabled(
          id,
          directory,
          category,
          name,
          enabled
        );
    });
  }

  async function removeConfirmed() {
    const names = removal.map((item) => item.fileName);
    removal = [];
    await mutate(async (desktop, id, directory, category) => {
      for (const name of names)
        await desktop.RemoveInstanceContent(id, directory, category, name);
    });
    void loadTrash();
  }

  async function loadTrash() {
    if (!native?.ListContentTrash) return;
    loadingTrash = true;
    try {
      trashItems = await native.ListContentTrash(targetId, root);
    } catch {
      trashItems = [];
    } finally {
      loadingTrash = false;
    }
  }

  async function emptyTrash() {
    if (!native?.ClearContentTrash || clearingTrash) return;
    clearingTrash = true;
    try {
      await native.ClearContentTrash(targetId, root);
      trashItems = [];
      confirmClearTrash = false;
      onnotify(t('trashCleared'));
    } catch (err) {
      onnotify(t(contentErrorKey(err)), true);
    } finally {
      clearingTrash = false;
    }
  }

  async function restoreItem(item: ContentTrashItem) {
    if (!native?.RestoreContentTrashItem || busy) return;
    busy = true;
    try {
      await native.RestoreContentTrashItem(
        targetId,
        root,
        item.batch,
        item.fileName
      );
      onnotify(t('trashRestored'));
      void refresh();
      void loadTrash();
    } catch (err) {
      onnotify(t(contentErrorKey(err)), true);
    } finally {
      busy = false;
    }
  }

  function formatTrashDate(raw: string): string {
    try {
      const date = new Date(raw);
      return date.toLocaleDateString(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function trashKindKey(kind: string): ContentTranslationKey {
    if (kind === 'resourcepacks') return 'trashKindResourcepacks';
    if (kind === 'shaderpacks') return 'trashKindShaderpacks';
    return 'trashKindMods';
  }

  async function openFolder() {
    if (!native || busy) return;
    try {
      await native.OpenInstanceContentDirectory(targetId, root, kind);
    } catch (cause) {
      if (alive) {
        error = contentErrorKey(cause);
        onnotify(t(error), true);
      }
    }
  }

  async function updateMods() {
    if (locked || !native || kind !== 'mods') return;
    const desktop = native,
      id = targetId,
      directory = root;
    updating = true;
    error = null;
    updateResult = null;
    updateProgress = {
      instanceId: id,
      phase: 'checking',
      completed: 0,
      total: items.length,
      file: '',
    };
    stopUpdateEvents?.();
    stopUpdateEvents = listenDesktopEvent<ModUpdateProgress>(
      'mods:update',
      (progress) => {
        if (
          alive &&
          updating &&
          progress?.instanceId === id &&
          id === targetId &&
          directory === root &&
          kind === 'mods'
        )
          updateProgress = progress;
      }
    );
    try {
      const result = await desktop.UpdateInstanceMods(id, directory);
      if (alive && id === targetId && directory === root && kind === 'mods') {
        updateResult = result;
        onnotify(
          t('updateSummary', {
            updated: result.updated,
            current: result.current,
            unmatched: result.unmatched,
            failed: result.failed,
          }),
          result.failed > 0
        );
      }
    } catch (cause) {
      if (alive && id === targetId && directory === root && kind === 'mods') {
        error = modUpdateErrorKey(cause);
        onnotify(t(error), true);
      }
    } finally {
      stopUpdateEvents?.();
      stopUpdateEvents = undefined;
      if (alive) {
        updating = false;
        updateProgress = null;
        if (id === targetId && directory === root && kind === 'mods')
          await refresh(id, directory, 'mods', desktop);
      }
    }
  }

  async function cancelUpdate() {
    if (!native || !updating) return;
    try {
      await native.CancelInstanceModUpdate(targetId);
    } catch {
      if (alive) onnotify(t('updateError'), true);
    }
  }
</script>

<section
  class="instance-content"
  class:economy={settings.performanceMode === 'economy'}
  aria-label={t(kind)}
  aria-busy={loading || busy || updating}
>
  <div class="content-toolbar">
    <label class="content-search"
      ><Search size={16} /><input
        aria-label={t('search')}
        placeholder={t('search')}
        bind:value={query}
        oninput={() => (page = 0)}
      /></label
    >
    <button
      class="secondary-button"
      disabled={locked}
      onclick={() =>
        mutate((desktop, id, directory, category) =>
          desktop.ImportInstanceContent(id, directory, category)
        )}><Download size={16} />{t('import')}</button
    >
    {#if onbrowsemods}<button
        class="secondary-button"
        disabled={(kind === 'mods' && running) || busy || updating}
        onclick={() => onbrowsemods?.(kind)}><Search size={16} />{t(browseLabelKey)}</button
      >{/if}
    {#if !settings.disableAiFeatures}
      <button
        type="button"
        class="secondary-button ai-curator-trigger"
        class:active={showAiCurator}
        aria-pressed={showAiCurator}
        disabled={(kind === 'mods' && (running || instance.loader === 'Vanilla')) || busy || updating}
        onclick={() => (showAiCurator = !showAiCurator)}
      >
        <Sparkles size={16} />{aiText.buttonLabel}
      </button>
    {/if}
    {#if kind === 'mods'}
      <button
        class="secondary-button content-update-button"
        disabled={locked || items.length === 0 || instance.loader === 'Vanilla'}
        onclick={updateMods}
      >
        <ArrowUpCircle size={16} />{t('updateMods')}
      </button>
    {/if}
    <button
      class="icon-button"
      title={t('folder')}
      aria-label={t('folder')}
      disabled={!native || busy || updating}
      onclick={openFolder}><FolderOpen size={18} /></button
    >
    <button
      class="icon-button trash-button"
      class:has-items={trashItems.length > 0}
      title={t('trashTitle')}
      aria-label={t('trashTitle')}
      disabled={!native || busy || updating}
      onclick={() => {
        showTrash = !showTrash;
        if (showTrash) void loadTrash();
      }}><Trash2 size={17} />{#if trashItems.length > 0}<span class="trash-badge">{trashItems.length}</span>{/if}</button
    >
    <button
      class="icon-button"
      title={t('refresh')}
      aria-label={t('refresh')}
      disabled={!native || busy || updating || loading}
      onclick={() => {
        error = null;
        void refresh();
        void loadTrash();
      }}><RefreshCw size={17} class={loading ? 'spinning' : ''} /></button
    >
    {#if busy}<LoaderCircle size={18} class="spinning" />{/if}
  </div>
  {#if showAiCurator && !settings.disableAiFeatures}
    <AiContentCurator
      {instance}
      {settings}
      {native}
      {kind}
      {locale}
      installedItems={items}
      {locked}
      oninstalled={() => void refresh()}
      onclose={() => (showAiCurator = false)}
      {onnotify}
    />
  {/if}
  {#if showTrash}
    <div class="content-trash-panel" role="region" aria-label={t('trashTitle')}>
      <div class="content-trash-header">
        <div class="content-trash-title">
          <Trash2 size={18} />
          <strong>{t('trashTitle')}</strong>
          <span class="content-trash-count">
            {t('trashItemsCount', { count: trashItems.length })}
            {#if trashTotalSize > 0} · {contentSize(trashTotalSize)}{/if}
          </span>
        </div>
        <div class="content-trash-actions">
          {#if trashItems.length > 0}
            <button
              class="secondary-button danger-button"
              disabled={locked || clearingTrash}
              onclick={() => (confirmClearTrash = true)}
            >
              <Trash2 size={15} />{t('trashClear')}
            </button>
          {/if}
          <button
            class="icon-button"
            title={t('cancel')}
            aria-label={t('cancel')}
            onclick={() => {
              showTrash = false;
              confirmClearTrash = false;
            }}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {#if loadingTrash}
        <div class="content-empty">
          <LoaderCircle size={22} class="spinning" />
          <p>{t('loading')}</p>
        </div>
      {:else if trashItems.length === 0}
        <div class="content-empty">
          <Trash2 size={28} />
          <p>{t('trashEmpty')}</p>
          <span class="content-hint">{t('trashEmptyHint')}</span>
        </div>
      {:else}
        <div class="content-trash-list">
          {#each trashItems as item (item.id)}
            <div class="content-trash-item">
              <div class="content-trash-item-info">
                <span class="content-trash-kind-badge">{t(trashKindKey(item.kind))}</span>
                <strong class="content-trash-filename" title={item.fileName}>{item.fileName}</strong>
                <span class="content-trash-size">{contentSize(item.size)}</span>
                {#if item.deletedAt}
                  <span class="content-trash-date">{formatTrashDate(item.deletedAt)}</span>
                {/if}
              </div>
              <button
                class="secondary-button compact-button"
                disabled={locked || busy}
                title={t('trashRestore')}
                onclick={() => restoreItem(item)}
              >
                <RotateCcw size={14} />{t('trashRestore')}
              </button>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
  {#if confirmClearTrash}
    <div
      class="content-confirm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="trash-clear-title"
      tabindex="-1"
      onkeydown={(event) => {
        if (event.key === 'Escape') confirmClearTrash = false;
      }}
    >
      <h3 id="trash-clear-title">{t('trashClear')}</h3>
      <p>{t('trashClearConfirm')}</p>
      <div>
        <button
          class="secondary-button"
          onclick={() => (confirmClearTrash = false)}
        >
          {t('cancel')}
        </button>
        <button
          class="primary-button danger-button"
          disabled={clearingTrash}
          onclick={emptyTrash}
        >
          <Trash2 size={15} />{t('trashClear')}
        </button>
      </div>
    </div>
  {/if}
  <p class="content-hint">{t(kind === 'mods' ? 'modsHint' : 'packsHint')}</p>
  {#if kind === 'mods' && native}<ModConflicts
      report={conflictReport}
      {locale}
      checking={checkingConflicts || loading}
      failed={conflictFailed}
      onrefresh={() => {
        if (!busy && !updating && !loading) void refresh();
      }}
    />{/if}
  {#if kind === 'resourcepacks'}<p class="content-hint">
      {t('resourceHint')}
    </p>{:else if kind === 'shaderpacks'}<p class="content-hint">
      {t('shaderHint')}
    </p>{:else if instance.loader === 'Vanilla'}<p class="content-hint">
      {t('vanillaHint')}
    </p>{/if}
  {#if kind === 'mods' && running}<p class="content-notice">
      <AlertCircle size={16} />{t('running')}
    </p>{/if}
  {#if error}<p class="content-notice content-error" role="alert">
      <AlertCircle size={16} />{t(error)}
    </p>{/if}
  {#if updating && updateProgress}
    <div class="content-update-progress" role="status">
      <div>
        <LoaderCircle size={16} class="spinning" /><strong
          >{t(
            updateProgress.phase === 'downloading'
              ? 'updateDownloading'
              : updateProgress.phase === 'installing'
                ? 'updateInstalling'
                : 'updateChecking'
          )}</strong
        ><span>{updateProgress.completed} / {updateProgress.total}</span><button
          class="icon-button"
          title={t('cancel')}
          aria-label={t('cancel')}
          onclick={cancelUpdate}><X size={16} /></button
        >
      </div>
      {#if updateProgress.file}<small>{updateProgress.file}</small>{/if}
      <progress
        max={Math.max(1, updateProgress.total)}
        value={updateProgress.completed}
        aria-label={t('updateMods')}
      ></progress>
    </div>
  {/if}
  {#if updateResult}
    <div class="content-update-result" role="status">
      <p>
        <Check size={16} />{t('updateSummary', {
          updated: updateResult.updated,
          current: updateResult.current,
          unmatched: updateResult.unmatched,
          failed: updateResult.failed,
        })}
      </p>
      {#if updateResult.added > 0}<p class="content-hint">
          {t('updateAdded', { count: updateResult.added })}
        </p>{/if}
      {#if updateResult.cancelled > 0}<p class="content-hint">
          {t('updateCancelledSummary', { count: updateResult.cancelled })}
        </p>{/if}
      {#if updateResult.updated > 0}<p class="content-hint">
          {t('updateBackupHint')}
        </p>{/if}
      {#if updateResult.unmatched > 0}<p class="content-hint">
          {t('updateUnmatchedHint')}
        </p>{/if}
      <details>
        <summary>{t('updateDetails')}</summary>
        <ul>
          {#each updateResult.items as result, index (`${index}:${result.fileName}`)}
            <li class:content-error={result.status === 'error'}>
              <div>
                <strong>{result.name}</strong><span
                  >{t(
                    result.status === 'updated'
                      ? 'updateUpdated'
                      : result.status === 'current'
                        ? 'updateCurrent'
                        : result.status === 'unmatched'
                          ? 'updateUnmatched'
                          : result.status === 'cancelled'
                            ? 'updateCancelled'
                            : 'updateFailed'
                  )}</span
                >
              </div>
              {#if result.status === 'updated'}<small
                  >{result.fromVersion} → {result.toVersion}</small
                >{:else if result.status === 'error'}<small
                  >{t(
                    modUpdateErrorKey(`[${result.errorCode ?? 'mods.update'}]`)
                  )}</small
                >{/if}
            </li>
          {/each}
        </ul>
      </details>
    </div>
  {/if}

  {#if !native}
    <div class="content-empty">
      <FolderOpen size={28} />
      <p>{t('desktop')}</p>
    </div>
  {:else if loading && items.length === 0}
    <div class="content-empty">
      <LoaderCircle size={25} class="spinning" />
      <p>{t('loading')}</p>
    </div>
  {:else}
    {#if selectedItems.length > 0}
      <div class="content-selection">
        <span>{t('selected', { count: selectedItems.length })}</span><button
          class="secondary-button"
          disabled={locked}
          onclick={() => toggle(selectedItems, true)}>{t('enable')}</button
        ><button
          class="secondary-button"
          disabled={locked}
          onclick={() => toggle(selectedItems, false)}>{t('disable')}</button
        ><button
          class="secondary-button"
          disabled={locked}
          onclick={() => (removal = [...selectedItems])}
          ><Trash2 size={15} />{t('remove')}</button
        >
      </div>
    {/if}
    {#if filtered.length === 0}
      <div class="content-empty">
        <FileArchive size={28} />
        <p>{t(items.length ? 'noMatches' : 'empty')}</p>
      </div>
    {:else}
      <div class="content-table-scroll">
        <table class="content-table">
          <thead
            ><tr
              ><th class="content-select"
                ><input
                  type="checkbox"
                  aria-label={t('selectPage')}
                  checked={allOnPage}
                  onchange={(event) => selectPage(event.currentTarget.checked)}
                /></th
              ><th>{t('name')}</th><th class="content-size-column"
                >{t('size')}</th
              ><th class="content-enabled-column">{t('enabled')}</th><th
                class="content-action-column"
              ></th></tr
            ></thead
          >
          <tbody
            >{#each visible as item (item.fileName)}
              <tr class:disabled-content={!item.enabled}>
                <td
                  ><input
                    type="checkbox"
                    aria-label={t('select', { name: item.displayName })}
                    checked={selectedNames.has(item.fileName)}
                    onchange={(event) =>
                      selectItem(item.fileName, event.currentTarget.checked)}
                  /></td
                >
                <td
                  ><div class="content-name">
                    <ContentIcon {item} {kind} {native} instanceId={targetId} gameDirectory={root} />
                    <div>
                      <strong
                        >{item.displayName}{#if item.version}<span
                            class="content-version">{item.version}</span
                          >{/if}</strong
                      ><small title={item.fileName}>{item.fileName}</small>
                      {#if item.description}<small
                          class="content-description"
                          title={item.description}>{item.description}</small
                        >{/if}
                    </div>
                  </div></td
                >
                <td class="content-size"
                  >{item.directory
                    ? t('packFolder')
                    : contentSize(item.size)}</td
                >
                <td
                  ><label class="content-enabled"
                    ><input
                      type="checkbox"
                      role="switch"
                      disabled={locked}
                      checked={item.enabled}
                      aria-label={`${t(item.enabled ? 'disable' : 'enable')} ${item.displayName}`}
                      onchange={(event) =>
                        toggle([item], event.currentTarget.checked)}
                    /><span>{t(item.enabled ? 'enabled' : 'disabled')}</span
                    ></label
                  ></td
                >
                <td
                  ><button
                    class="icon-button"
                    disabled={locked}
                    title={t('remove')}
                    aria-label={`${t('remove')} ${item.displayName}`}
                    onclick={() => (removal = [item])}
                    ><Trash2 size={15} /></button
                  ></td
                >
              </tr>
            {/each}</tbody
          >
        </table>
      </div>
      <div class="content-bottom">
        <span>{t('total', { count: filtered.length })}</span
        >{#if pageCount > 1}<div class="content-pagination">
            <button
              class="icon-button"
              disabled={currentPage === 0}
              aria-label={t('previous')}
              onclick={() => (page = currentPage - 1)}
              ><ChevronLeft size={16} /></button
            ><span
              >{t('page', { page: currentPage + 1, total: pageCount })}</span
            ><button
              class="icon-button"
              disabled={currentPage === pageCount - 1}
              aria-label={t('next')}
              onclick={() => (page = currentPage + 1)}
              ><ChevronRight size={16} /></button
            >
          </div>{/if}
      </div>
    {/if}
  {/if}

  {#if removal.length > 0}
    <div
      bind:this={confirmation}
      class="content-confirm"
      role="alertdialog"
      aria-modal="false"
      aria-labelledby="content-remove-title"
      tabindex="-1"
      onkeydown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          removal = [];
        }
      }}
    >
      <h3 id="content-remove-title">{t('removeTitle')}</h3>
      <p>
        {removal
          .slice(0, 4)
          .map((item) => item.displayName)
          .join(', ')}{removal.length > 4 ? ` + ${removal.length - 4}` : ''}
      </p>
      <p class="content-hint">{t('removeHint')}</p>
      <div>
        <button class="secondary-button" onclick={() => (removal = [])}
          >{t('cancel')}</button
        ><button
          class="primary-button"
          disabled={locked}
          onclick={removeConfirmed}><Trash2 size={15} />{t('remove')}</button
        >
      </div>
    </div>
  {/if}
</section>

<style>
  .instance-content {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .content-toolbar {
    display: flex;
    gap: 12px;
    align-items: center;
    flex-wrap: wrap;
    padding: 12px;
    border: 0;
    border-radius: 24px;
    background: var(--m3-surface-container-high);
  }
  .content-search {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 1 1 255px;
    min-width: min(100%, 245px);
    color: var(--muted);
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 24px;
    background: var(--m3-surface-container-highest);
    min-width: 0;
    max-width: 100%;
  }
  .content-search :global(svg),
  .content-notice :global(svg),
  .content-toolbar button :global(svg),
  .content-confirm button :global(svg) {
    flex-shrink: 0;
  }
  .content-toolbar .secondary-button,
  .content-selection .secondary-button,
  .content-confirm button {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .content-search input {
    border: 0;
    box-shadow: none;
    background: transparent;
    min-width: 0;
    width: 100%;
    padding: 10px 0;
  }
  .content-hint {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
    margin: 0;
  }
  .content-notice {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0;
    font-size: 13px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-soft);
    overflow-wrap: anywhere;
  }
  .content-error {
    color: var(--danger, #ed9191);
  }
  .content-empty {
    display: grid;
    place-items: center;
    text-align: center;
    color: var(--muted);
    min-height: 240px;
    align-content: center;
    padding: 24px;
    gap: 12px;
    border: 0;
    border-radius: 24px;
    background: var(--m3-surface-container-high);
  }
  .content-empty p {
    margin: 0;
    max-width: 420px;
    line-height: 1.5;
  }
  .content-selection {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    font-size: 12px;
    padding: 8px 10px;
    border: 1px solid var(--border-soft);
    border-radius: 20px;
    background: var(--surface-soft);
  }
  .content-selection > span {
    margin-right: auto;
  }
  .content-table-scroll {
    max-height: 420px;
    overflow: auto;
    border: 0;
    border-radius: 20px;
    background: var(--m3-surface-container-low);
    contain: layout style paint;
  }
  .content-table {
    width: 100%;
    min-width: 560px;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 13px;
  }
  .content-table th {
    font-size: 11px;
    color: var(--muted);
    font-weight: 600;
    text-align: left;
    background: var(--surface-soft);
    position: sticky;
    top: 0;
    z-index: 1;
    overflow-wrap: anywhere;
  }
  .content-table th,
  .content-table td {
    padding: 10px 12px;
    border-bottom: 1px solid var(--border-soft);
  }
  .content-table tbody tr:last-child td {
    border-bottom: 0;
  }
  .content-table tbody tr:hover {
    background: var(--accent-light);
  }
  .content-select {
    width: 36px;
  }
  .content-size-column {
    width: 76px;
  }
  .content-enabled-column {
    width: 156px;
  }
  .content-action-column {
    width: 48px;
  }
  .content-table input[type='checkbox']:not([role='switch']) {
    width: 15px;
    height: 15px;
    padding: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .content-name {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .content-name > div {
    min-width: 0;
  }
  .content-name > :global(svg) {
    flex-shrink: 0;
    color: var(--muted);
  }
  .content-description {
    display: -webkit-box !important;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    max-width: 420px;
  }
  .content-update-progress,
  .content-update-result {
    border: 1px solid var(--border);
    background: var(--surface-soft);
    border-radius: 12px;
    padding: 12px;
    font-size: 12px;
  }
  .content-update-progress > div,
  .content-update-result > p,
  .content-update-result li > div {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
  }
  .content-update-progress > div > span {
    color: var(--muted);
    margin-left: auto;
  }
  .content-update-progress small {
    display: block;
    margin-top: 8px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .content-update-progress progress {
    width: 100%;
    height: 5px;
    accent-color: var(--accent);
    margin-top: 10px;
  }
  .content-update-result > .content-hint {
    margin-top: 8px;
  }
  .content-update-result details {
    margin-top: 10px;
  }
  .content-update-result summary {
    cursor: pointer;
    color: var(--accent-dark);
  }
  .content-update-result ul {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    max-height: 200px;
    overflow: auto;
  }
  .content-update-result li {
    padding: 8px 0;
    border-bottom: 1px solid var(--border);
    overflow-wrap: anywhere;
  }
  .content-update-result li span {
    color: var(--muted);
    margin-left: auto;
  }
  .content-update-result li small {
    display: block;
    margin-top: 4px;
  }
  .content-name strong {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 13px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .content-name small {
    display: block;
    color: var(--muted);
    font-size: 11px;
    margin-top: 4px;
    overflow-wrap: anywhere;
  }
  .content-version {
    color: var(--muted);
    font-size: 11px;
    font-weight: 400;
  }
  .content-size {
    white-space: nowrap;
    color: var(--muted);
    font-size: 11px;
  }
  .content-enabled {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 7px;
    min-width: 0;
    font-size: 11px;
    white-space: normal;
  }
  .content-enabled input {
    flex-shrink: 0;
  }
  .content-enabled span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .disabled-content .content-name {
    opacity: 0.65;
  }
  .content-bottom {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
    justify-content: space-between;
    color: var(--muted);
    font-size: 11px;
  }
  .content-pagination {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    padding: 3px;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    background: var(--surface-soft);
  }
  .content-confirm {
    padding: 18px;
    border: 1px solid var(--accent);
    border-radius: 14px;
    background: var(--surface-floating);
  }
  .content-confirm h3 {
    margin: 0 0 10px;
    font-size: 15px;
  }
  .content-confirm > p {
    overflow-wrap: anywhere;
  }
  .content-confirm > div {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }
  .content-trash-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  .content-trash-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border);
  }
  .content-trash-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }
  .content-trash-count {
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
  }
  .content-trash-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
  .content-trash-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 280px;
    overflow-y: auto;
    padding-right: 4px;
  }
  .content-trash-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    transition: background 0.15s ease;
  }
  .content-trash-item:hover {
    background: var(--surface-floating);
  }
  .content-trash-item-info {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
    flex-wrap: wrap;
  }
  .content-trash-kind-badge {
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--surface-soft);
    border: 1px solid var(--border-soft);
    font-size: 11px;
    font-weight: 600;
    color: var(--text-soft);
    white-space: nowrap;
  }
  .content-trash-filename {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 320px;
  }
  .content-trash-size {
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }
  .content-trash-date {
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
    margin-left: auto;
  }
  .compact-button {
    padding: 4px 10px;
    font-size: 12px;
    gap: 5px;
    flex-shrink: 0;
  }
  .danger-button {
    color: var(--danger);
  }
  .danger-button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
  }
  .trash-button {
    position: relative;
  }
  .trash-badge {
    position: absolute;
    top: -4px;
    right: -4px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background: var(--danger);
    color: var(--surface);
    font-size: 10px;
    font-weight: 700;
    line-height: 16px;
    text-align: center;
    pointer-events: none;
  }
  .instance-content :global(.spinning) {
    animation: content-spin 1s linear infinite;
  }
  .instance-content.economy :global(.spinning) {
    animation: none;
  }
  @keyframes content-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (max-width: 620px) {
    .content-table th,
    .content-table td {
      padding: 9px 8px;
    }
    .content-enabled span {
      display: none;
    }
    .content-enabled-column {
      width: 80px;
    }
    .content-toolbar > button {
      font-size: 11px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .instance-content :global(.spinning) {
      animation: none;
    }
  }
</style>
