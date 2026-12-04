<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import {
    Map,
    FolderOpen,
    Download,
    RefreshCw,
    Search,
    Trash2,
    LoaderCircle,
    AlertCircle,
    Archive,
    ArchiveRestore,
    ChevronDown,
    CheckCircle2,
  } from './icons';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type { NativeApp, InstanceWorldItem, WorldBackupItem } from './native';
  import type { Translator, Locale, TranslationKey } from './i18n';
  import { createLaunchBackupsTranslator } from './launch-backups.i18n';
  let {
    instance,
    settings,
    native,
    t,
    locale,
    running,
    onnotify,
    onbackupchange,
  }: {
    instance: Instance;
    settings: Settings;
    native?: NativeApp;
    t: Translator;
    locale: Locale;
    running: boolean;
    onnotify: (message: string, error?: boolean) => void;
    onbackupchange?: (enabled: boolean) => void;
  } = $props();
  const targetId = $derived(
    instance.installation || instance.rootDirectory || !settings.mainClass
      ? instance.id
      : ''
  );
  const root = $derived(getInstanceRoot(instance, settings.gameDirectory));
  // Refreshed as complete snapshots, so large galleries need no deep proxies.
  let items = $state.raw<InstanceWorldItem[]>([]);
  let backups = $state.raw<WorldBackupItem[]>([]);
  let query = $state('');
  let loading = $state(false);
  let operation = $state<{
    kind: 'world' | 'backup' | 'restore';
    target: string;
  } | null>(null);
  const busy = $derived(operation !== null);
  let error = $state<TranslationKey | null>(null);
  let backupError = $state<TranslationKey | null>(null);
  let status = $state('');
  let backupsOpen = $state(false);
  let restoredFolder = $state('');
  let removal = $state.raw<InstanceWorldItem | null>(null);
  let confirmation = $state<HTMLDivElement>();
  let revision = 0;
  let contextRevision = 0;
  let activeContext:
    | {
        instanceId: string;
        targetId: string;
        directory: string;
        desktop?: NativeApp;
      }
    | undefined;
  let alive = true;
  const backupSupported = $derived(
    !!native?.ListWorldBackups &&
      !!native?.CreateWorldBackup &&
      !!native?.RestoreWorldBackup &&
      !!native?.OpenWorldBackupsDirectory
  );
  const locked = $derived(running || busy || loading || !native);
  const launchBackupLocked = $derived(
    locked || !native?.CreateLaunchWorldBackups || !onbackupchange
  );
  const backupText = $derived(createLaunchBackupsTranslator(locale));
  const filtered = $derived(
    items.filter((item) =>
      `${item.name} ${item.folderName}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase())
    )
  );
  const shown = $derived(filtered.slice(0, 200));
  const formatter = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  );
  const numberFormatter = $derived(
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  );
  $effect(() => {
    const selectedInstance = instance.id,
      id = targetId,
      directory = root,
      desktop = native;
    untrack(() => {
      contextRevision++;
      activeContext = {
        instanceId: selectedInstance,
        targetId: id,
        directory,
        desktop,
      };
      query = '';
      removal = null;
      items = [];
      backups = [];
      operation = null;
      error = null;
      backupError = null;
      status = '';
      restoredFolder = '';
      backupsOpen = false;
      void refresh(id, directory, desktop);
    });
  });
  $effect(() => {
    if (removal && confirmation) confirmation.focus();
  });
  onDestroy(() => {
    alive = false;
    revision++;
    contextRevision++;
  });
  function errorKey(cause: unknown): TranslationKey {
    const text = String(cause);
    if (text.includes('worlds.running') || text.includes('content.running'))
      return 'managerContentLocked';
    if (text.includes('worlds.collision')) return 'worldExists';
    if (text.includes('worlds.busy')) return 'worldBusy';
    if (text.includes('worldBackups.limit')) return 'worldBackupsLimit';
    if (text.includes('worldBackups.')) return 'worldBackupsError';
    if (text.includes('worlds.limit')) return 'worldLimit';
    if (text.includes('worlds.type') || text.includes('worlds.path'))
      return 'worldInvalid';
    return 'worldError';
  }
  async function refresh(id = targetId, directory = root, desktop = native) {
    const ticket = ++revision;
    const context = contextRevision;
    if (!desktop) {
      loading = false;
      return;
    }
    loading = true;
    try {
      const [worldResult, backupResult] = await Promise.allSettled([
        desktop.ListInstanceWorlds(id, directory),
        desktop.ListWorldBackups
          ? desktop.ListWorldBackups(id, directory)
          : Promise.resolve([] as WorldBackupItem[]),
      ]);
      if (!isCurrent(context) || ticket !== revision) return;
      if (worldResult.status === 'fulfilled') items = worldResult.value;
      else error = errorKey(worldResult.reason);
      if (backupResult.status === 'fulfilled') {
        backups = [...backupResult.value].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        backupError = null;
      } else backupError = errorKey(backupResult.reason);
    } catch (cause) {
      if (isCurrent(context) && ticket === revision) error = errorKey(cause);
    } finally {
      if (isCurrent(context) && ticket === revision) loading = false;
    }
  }
  async function mutate(
    action: (
      desktop: NativeApp,
      id: string,
      directory: string
    ) => Promise<unknown>
  ) {
    if (locked || !native) return;
    const desktop = native,
      id = targetId,
      directory = root,
      context = contextRevision;
    operation = { kind: 'world', target: '' };
    error = null;
    status = '';
    try {
      await action(desktop, id, directory);
    } catch (cause) {
      if (isCurrent(context)) {
        error = errorKey(cause);
        onnotify(t(error), true);
      }
    } finally {
      if (isCurrent(context)) {
        await refresh(id, directory, desktop);
        if (isCurrent(context)) operation = null;
      }
    }
  }
  function isCurrent(context: number) {
    return (
      alive &&
      context === contextRevision &&
      activeContext?.instanceId === instance.id &&
      activeContext.targetId === targetId &&
      activeContext.directory === root &&
      activeContext.desktop === native
    );
  }
  async function createBackup(world: InstanceWorldItem) {
    if (locked || !backupSupported || !native) return;
    const desktop = native,
      id = targetId,
      directory = root,
      context = contextRevision;
    operation = { kind: 'backup', target: world.folderName };
    error = null;
    backupError = null;
    status = '';
    try {
      await desktop.CreateWorldBackup(id, directory, world.folderName);
      if (!isCurrent(context)) return;
      backupsOpen = true;
      status = t('worldBackupCreated', { name: world.name });
      onnotify(status);
      await refresh(id, directory, desktop);
    } catch (cause) {
      if (isCurrent(context)) {
        backupError = errorKey(cause);
        backupsOpen = true;
        onnotify(t(backupError), true);
      }
    } finally {
      if (isCurrent(context)) operation = null;
    }
  }
  async function restoreBackup(backup: WorldBackupItem) {
    if (locked || !backupSupported || !native) return;
    const desktop = native,
      id = targetId,
      directory = root,
      context = contextRevision;
    operation = { kind: 'restore', target: backup.id };
    error = null;
    backupError = null;
    status = '';
    try {
      const folder = await desktop.RestoreWorldBackup(id, directory, backup.id);
      if (!isCurrent(context)) return;
      restoredFolder = folder;
      query = folder;
      status = t('worldBackupRestored', { folder });
      onnotify(status);
      await refresh(id, directory, desktop);
    } catch (cause) {
      if (isCurrent(context)) {
        backupError = errorKey(cause);
        onnotify(t(backupError), true);
      }
    } finally {
      if (isCurrent(context)) operation = null;
    }
  }
  async function openFolder(folderName = '') {
    if (!native || busy) return;
    const desktop = native,
      id = targetId,
      directory = root,
      context = contextRevision;
    try {
      await desktop.OpenInstanceWorldDirectory(id, directory, folderName);
    } catch (cause) {
      if (isCurrent(context)) {
        error = errorKey(cause);
        onnotify(t(error), true);
      }
    }
  }
  async function openBackupsFolder() {
    if (!backupSupported || !native || busy || loading) return;
    const desktop = native,
      id = targetId,
      directory = root,
      context = contextRevision;
    try {
      await desktop.OpenWorldBackupsDirectory(id, directory);
    } catch (cause) {
      if (isCurrent(context)) {
        backupError = errorKey(cause);
        onnotify(t(backupError), true);
      }
    }
  }
  async function removeWorld() {
    if (!removal) return;
    const name = removal.folderName;
    removal = null;
    await mutate((desktop, id, directory) =>
      desktop.RemoveInstanceWorld(id, directory, name)
    );
  }
  function dateLabel(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : formatter.format(date);
  }
  function sizeLabel(bytes: number) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = Math.max(0, bytes);
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit++;
    }
    return `${numberFormatter.format(size)} ${units[unit]}`;
  }
</script>

<section
  class="worlds"
  aria-label={t('managerWorlds')}
  aria-busy={loading || busy}
>
  <div class="worlds-heading">
    <div>
      <h3>{t('managerWorlds')}</h3>
      <p>{t('worldHelp')}</p>
    </div>
    <span class="world-count">{items.length}</span>
  </div>
  {#if native}
    <label
      class="launch-backup-card"
      class:enabled={instance.backupBeforeLaunch === true}
      class:locked={launchBackupLocked}
    >
      <span class="launch-backup-icon"><Archive size={20} /></span>
      <span class="launch-backup-copy">
        <strong>{backupText('title')}</strong>
        <span id="launch-backup-help">{backupText('help')}</span>
      </span>
      <input
        class="launch-backup-toggle"
        type="checkbox"
        role="switch"
        checked={instance.backupBeforeLaunch === true}
        disabled={launchBackupLocked}
        aria-label={backupText('title')}
        aria-describedby="launch-backup-help"
        onchange={(event) => {
          if (!launchBackupLocked)
            onbackupchange?.(event.currentTarget.checked);
        }}
      />
    </label>
  {/if}
  <div class="world-toolbar">
    <label class="world-search"
      ><Search size={16} /><input
        aria-label={t('worldSearch')}
        placeholder={t('worldSearch')}
        bind:value={query}
      /></label
    >
    <button
      class="secondary-button"
      disabled={locked}
      onclick={() =>
        mutate((desktop, id, directory) =>
          desktop.ImportInstanceWorld(id, directory, 'folder')
        )}><FolderOpen size={15} />{t('worldImportFolder')}</button
    >
    <button
      class="secondary-button"
      disabled={locked}
      onclick={() =>
        mutate((desktop, id, directory) =>
          desktop.ImportInstanceWorld(id, directory, 'zip')
        )}><Download size={15} />{t('worldImportZip')}</button
    >
    <button
      class="icon-button"
      disabled={!native || busy}
      aria-label={t('openFolder')}
      title={t('openFolder')}
      onclick={() => openFolder()}><FolderOpen size={17} /></button
    >
    <button
      class="icon-button"
      disabled={!native || busy || loading}
      aria-label={t('worldRefresh')}
      title={t('worldRefresh')}
      onclick={() => {
        error = null;
        void refresh();
      }}><RefreshCw size={17} class={loading ? 'spinning' : ''} /></button
    >
    {#if busy}<LoaderCircle size={18} class="spinning" />{/if}
  </div>
  {#if running}<p class="world-notice">
      <AlertCircle size={15} />{t('managerContentLocked')}
    </p>{/if}
  {#if error}<p class="world-notice error" role="alert">
      <AlertCircle size={15} />{t(error)}
    </p>{/if}
  {#if status}<p class="world-notice success" role="status">
      <CheckCircle2 size={16} />{status}
    </p>{/if}
  {#if operation?.kind === 'backup' || operation?.kind === 'restore'}
    <p class="world-notice" role="status">
      <LoaderCircle size={16} class="spinning" />{t(
        operation.kind === 'backup'
          ? 'worldBackupCreating'
          : 'worldBackupRestoring'
      )}
    </p>
  {/if}
  {#if !native || (!shown.length && !error)}
    <div class="world-empty">
      <Map size={30} /><strong
        >{t(
          !native
            ? 'worldDesktop'
            : loading
              ? 'worldLoading'
              : items.length
                ? 'worldNoMatches'
                : 'worldEmpty'
        )}</strong
      >
      <p>{t('worldEmptyHelp')}</p>
    </div>
  {:else}
    <div class="world-list">
      {#each shown as world (world.folderName)}
        <article
          class="world-card"
          class:restored={world.folderName === restoredFolder}
        >
          <div class="world-icon">
            {#if world.iconDataURL}<img
                src={world.iconDataURL}
                alt=""
                width="48"
                height="48"
                loading="lazy"
              />{:else}<Map size={24} />{/if}
          </div>
          <div class="world-copy">
            <strong>{world.name}</strong><small title={world.folderName}
              >{world.folderName}</small
            ><span>{dateLabel(world.modifiedAt)}</span>
            {#if world.folderName === restoredFolder}
              <span class="restored-label">{t('worldBackupRestoredLabel')}</span
              >
            {/if}
          </div>
          <div class="world-actions">
            <button
              class="secondary-button backup-create"
              disabled={locked || !backupSupported}
              aria-label={`${t('worldBackupCreate')} — ${world.name}`}
              title={t('worldBackupCreate')}
              onclick={() => createBackup(world)}
            >
              {#if operation?.kind === 'backup' && operation.target === world.folderName}
                <LoaderCircle size={15} class="spinning" />
              {:else}<Archive size={15} />{/if}
              {t('worldBackupCreate')}
            </button>
            <button
              class="icon-button"
              disabled={!native || busy}
              aria-label={`${t('openFolder')} — ${world.name}`}
              title={t('openFolder')}
              onclick={() => openFolder(world.folderName)}
              ><FolderOpen size={17} /></button
            >
            <button
              class="icon-button"
              disabled={locked}
              aria-label={`${t('worldRemove')} — ${world.name}`}
              title={t('worldRemove')}
              onclick={() => (removal = world)}><Trash2 size={16} /></button
            >
          </div>
        </article>
      {/each}
    </div>
    {#if filtered.length > shown.length}<p class="world-notice">
        {t('worldFilteredLimit')}
      </p>{/if}
  {/if}
  <details class="backup-shelf" bind:open={backupsOpen}>
    <summary>
      <ArchiveRestore size={18} />
      <strong>{t('worldBackupsTitle')}</strong>
      <span class="world-count">{backups.length}</span>
      <ChevronDown size={16} class="backup-chevron" />
    </summary>
    <div class="backup-body">
      <p>{t('worldBackupsHelp')}</p>
      {#if !backupSupported}
        <p class="world-notice">{t('worldBackupsDesktop')}</p>
      {:else}
        <button
          class="secondary-button backup-folder"
          disabled={busy || loading}
          onclick={openBackupsFolder}
          ><FolderOpen size={15} />{t('worldBackupsOpenFolder')}</button
        >
        {#if backupError}
          <p class="world-notice error" role="alert">
            <AlertCircle size={15} />{t(backupError)}
          </p>
        {/if}
        {#if !backups.length && loading}
          <p class="world-notice">
            <LoaderCircle size={16} class="spinning" />{t(
              'worldBackupsLoading'
            )}
          </p>
        {:else if !backups.length && !backupError}
          <div class="backup-empty">
            <strong>{t('worldBackupsEmpty')}</strong>
            <p>{t('worldBackupsEmptyHelp')}</p>
          </div>
        {:else if backups.length}
          <div class="backup-list">
            {#each backups as backup (backup.id)}
              <article class="backup-card">
                <Archive size={20} />
                <div class="world-copy">
                  <strong>{backup.worldName}</strong>
                  {#if backup.auto}
                    <span class="automatic-backup"
                      >{backupText('automatic')}</span
                    >
                  {/if}
                  <small title={backup.worldFolder}>{backup.worldFolder}</small>
                  <span
                    >{dateLabel(backup.createdAt)} · {sizeLabel(
                      backup.sizeBytes
                    )}</span
                  >
                </div>
                <button
                  class="secondary-button backup-restore"
                  disabled={locked}
                  aria-label={`${t('worldBackupRestore')} — ${backup.worldName}, ${dateLabel(backup.createdAt)}`}
                  onclick={() => restoreBackup(backup)}
                >
                  {#if operation?.kind === 'restore' && operation.target === backup.id}
                    <LoaderCircle size={15} class="spinning" />
                  {:else}<ArchiveRestore size={15} />{/if}
                  {t('worldBackupRestore')}
                </button>
              </article>
            {/each}
          </div>
        {/if}
      {/if}
    </div>
  </details>
  {#if removal}
    <div
      bind:this={confirmation}
      class="world-confirm"
      role="alertdialog"
      aria-modal="false"
      aria-labelledby="world-remove-title"
      tabindex="-1"
      onkeydown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          removal = null;
        }
      }}
    >
      <h3 id="world-remove-title">{t('worldRemoveTitle')}</h3>
      <strong>{removal.name}</strong>
      <p>{t('worldRemoveHelp')}</p>
      <div>
        <button class="secondary-button" onclick={() => (removal = null)}
          >{t('cancel')}</button
        ><button class="primary-button" disabled={locked} onclick={removeWorld}
          ><Trash2 size={15} />{t('worldRemove')}</button
        >
      </div>
    </div>
  {/if}
</section>

<style>
  .worlds {
    display: grid;
    gap: 14px;
    min-width: 0;
    container-type: inline-size;
  }
  .worlds-heading {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 12px;
  }
  .worlds-heading > div {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  h3 {
    margin: 0 0 8px;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.3px;
  }
  p {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
  }
  .world-count {
    padding: 5px 10px;
    background: var(--surface-soft);
    border: 1px solid var(--border-soft);
    border-radius: 8px;
    color: var(--muted);
    font-size: 11px;
    flex-shrink: 0;
  }
  .world-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 12px;
    border: 0;
    border-radius: 24px;
    background: var(--m3-surface-container-high);
  }
  .launch-backup-card {
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr) 52px;
    align-items: center;
    gap: 12px;
    min-width: 0;
    padding: 20px;
    border: 1px solid transparent;
    border-radius: 24px;
    background: var(--m3-surface-container-high);
    cursor: pointer;
  }
  .launch-backup-card.enabled {
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .launch-backup-card.locked {
    cursor: default;
  }
  .launch-backup-icon {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .launch-backup-copy {
    display: grid;
    gap: 5px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .launch-backup-copy strong {
    color: var(--text-soft);
    font-size: 13px;
  }
  .launch-backup-copy > span {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.6;
  }
  .launch-backup-toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  @container (max-width: 360px) {
    .launch-backup-card {
      grid-template-columns: minmax(0, 1fr) 52px;
      gap: 10px;
    }
    .launch-backup-icon {
      display: none;
    }
  }
  .world-search {
    flex: 1 1 180px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 11px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    color: var(--muted);
    min-width: 0;
    max-width: 100%;
  }
  .world-search :global(svg),
  button :global(svg) {
    flex-shrink: 0;
  }
  .world-toolbar .secondary-button,
  .world-actions .secondary-button,
  .backup-folder,
  .backup-restore,
  .world-confirm button {
    max-width: 100%;
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .world-search input {
    min-width: 0;
    width: 100%;
    padding: 11px 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
  .world-list {
    display: grid;
    gap: 10px;
  }
  .world-card {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 20px;
    min-width: 0;
    border: 1px solid transparent;
    border-radius: 24px;
    background: var(--m3-surface-container-high);
  }
  .world-actions {
    grid-column: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .backup-create {
    min-height: 34px;
    padding: 7px 10px;
    font-size: 11px;
  }
  .world-card.restored {
    border-color: var(--accent);
    background: var(--accent-light);
  }
  .world-copy .restored-label {
    color: var(--accent-dark);
    font-weight: 600;
  }
  .world-icon {
    flex: 0 0 48px;
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border-radius: 12px;
    color: var(--accent-dark);
    background: var(--accent-light);
    overflow: hidden;
  }
  .world-icon img {
    object-fit: cover;
    image-rendering: pixelated;
  }
  .world-copy {
    min-width: 0;
    flex: 1;
    display: grid;
    gap: 4px;
    overflow-wrap: anywhere;
  }
  .world-copy strong {
    font-size: 13px;
  }
  .world-copy small,
  .world-copy span {
    font-size: 11px;
    color: var(--muted);
  }
  .world-copy .automatic-backup {
    justify-self: start;
    max-width: 100%;
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--accent-light);
    color: var(--accent-dark);
    font-size: 10px;
    font-weight: 600;
  }
  .world-empty {
    min-height: 220px;
    padding: 24px;
    border: 0;
    border-radius: 24px;
    background: var(--m3-surface-container-high);
    display: grid;
    gap: 12px;
    align-content: center;
    justify-items: center;
    text-align: center;
    color: var(--muted);
  }
  .world-empty strong {
    font-size: 14px;
    color: var(--text-soft);
  }
  .world-empty p {
    max-width: 420px;
  }
  .world-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    background: var(--surface-soft);
    border: 1px solid var(--border-soft);
    border-radius: 11px;
    overflow-wrap: anywhere;
  }
  .world-notice :global(svg) {
    flex-shrink: 0;
  }
  .success {
    color: var(--accent-dark);
    background: var(--accent-light);
    overflow-wrap: anywhere;
  }
  .backup-shelf {
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  .backup-shelf summary {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px;
    color: var(--text-soft);
    cursor: pointer;
    list-style: none;
  }
  .backup-shelf summary::-webkit-details-marker {
    display: none;
  }
  .backup-shelf summary strong {
    flex: 1;
    font-size: 13px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .backup-shelf summary :global(svg) {
    flex-shrink: 0;
    color: var(--accent-dark);
  }
  .backup-shelf[open] summary :global(.backup-chevron) {
    transform: rotate(180deg);
  }
  .backup-body {
    display: grid;
    gap: 12px;
    padding: 0 12px 12px;
    min-width: 0;
  }
  .backup-folder {
    justify-self: start;
    font-size: 11px;
    max-width: 100%;
  }
  .backup-empty {
    display: grid;
    gap: 6px;
    padding: 16px;
    border: 1px dashed var(--border);
    border-radius: 11px;
    text-align: center;
  }
  .backup-empty strong {
    font-size: 12px;
    color: var(--text-soft);
  }
  .backup-list {
    display: grid;
    gap: 8px;
    max-height: 390px;
    overflow-y: auto;
  }
  .backup-card {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    padding: 10px;
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: var(--surface);
  }
  .backup-card > :global(svg) {
    color: var(--accent-dark);
  }
  .backup-restore {
    grid-column: 2;
    justify-self: start;
    padding: 7px 10px;
    min-height: 34px;
    font-size: 11px;
  }
  @container (min-width: 540px) {
    .world-card,
    .backup-card {
      grid-template-columns: 48px minmax(0, 1fr) auto;
    }
    .backup-card {
      grid-template-columns: 24px minmax(0, 1fr) auto;
    }
    .world-actions,
    .backup-restore {
      grid-column: auto;
      max-width: 240px;
    }
  }
  .error {
    color: var(--danger);
  }
  .world-confirm {
    padding: 18px;
    border: 1px solid var(--accent);
    border-radius: 14px;
    background: var(--surface-floating);
  }
  .world-confirm strong {
    overflow-wrap: anywhere;
  }
  .world-confirm p {
    margin-top: 8px;
  }
  .world-confirm > div {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: 8px;
    margin-top: 16px;
  }
  .worlds :global(.spinning) {
    animation: world-spin 1s linear infinite;
  }
  @keyframes world-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .worlds :global(.spinning) {
      animation: none;
    }
  }
</style>
