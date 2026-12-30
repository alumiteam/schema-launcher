<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, TriangleAlert, X } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import { fetchMinecraftCatalog } from './catalog';
  import { LOADERS, getInstanceRoot, type Instance, type Loader, type Settings } from './model';
  import type { InstallRequest, ModpackTransferReport, NativeApp } from './native';
  import type { Locale, Translator } from './i18n';
  import { transferText } from './modpack-transfer.i18n';

  let { instance, settings, native, locale, t, busy, onapply }: {
    instance: Instance;
    settings: Settings;
    native: NativeApp;
    locale: Locale;
    t: Translator;
    busy: boolean;
    onapply: (request: InstallRequest, token: string) => Promise<void>;
  } = $props();

  let version = $state('');
  let loader = $state<Loader>('Vanilla');
  let versions = $state<string[]>([]);
  let loading = $state(false);
  let checking = $state(false);
  let error = $state('');
  let preview = $state<{ request: InstallRequest; report: ModpackTransferReport }>();
  let exportFormat = $state<'mrpack' | 'curseforge' | 'schema'>('mrpack');
  let exporting = $state(false);
  let exportMessage = $state('');
  let exportError = $state('');

  const exportCopy = $derived(
    locale === 'uk'
      ? {
          title: 'Експорт збірки',
          help: 'Зберегти поточну збірку у форматі Modrinth, CurseForge або звичайного архіву Schema.',
          button: 'Експортувати',
          busy: 'Експорт…',
          done: 'Збережено:',
          failed: 'Не вдалося експортувати збірку.',
          schema: 'Schema (.zip)',
        }
      : locale === 'ru'
        ? {
            title: 'Экспорт сборки',
            help: 'Сохранить текущую сборку в формате Modrinth, CurseForge или обычного архива Schema.',
            button: 'Экспортировать',
            busy: 'Экспорт…',
            done: 'Сохранено:',
            failed: 'Не удалось экспортировать сборку.',
            schema: 'Schema (.zip)',
          }
        : {
            title: 'Export modpack',
            help: 'Save this instance as a Modrinth pack, CurseForge pack, or a plain Schema archive.',
            button: 'Export',
            busy: 'Exporting…',
            done: 'Saved:',
            failed: 'Could not export the instance.',
            schema: 'Schema (.zip)',
          }
  );

  async function runExport() {
    if (exporting || busy) return;
    exporting = true;
    exportMessage = '';
    exportError = '';
    try {
      const savedPath = await native.ExportModpackArchive(
        instance.id,
        instance.name,
        instance.version,
        instance.loader,
        instance.loaderVersion ?? '',
        getInstanceRoot(instance, settings.gameDirectory),
        exportFormat
      );
      if (savedPath) exportMessage = `${exportCopy.done} ${savedPath}`;
    } catch {
      exportError = exportCopy.failed;
    } finally {
      exporting = false;
    }
  }
  const versionOptions = $derived(versions.map((value) => ({ value, label: value })));
  const loaderOptions = LOADERS.map((value) => ({ value, label: value }));
  const id = $props.id();
  const label = $derived(transferText(locale));
  const mods = $derived(preview?.report.mods ?? []);
  const transferable = $derived(mods.filter((mod) => mod.targetFile));
  const limited = $derived(transferable.filter((mod) => mod.status !== 'ready' || mod.disabled).length);
  const skipped = $derived(mods.length - transferable.length);
  const orderedMods = $derived([...mods].sort((left, right) => modPriority(left) - modPriority(right)));

  function modPriority(mod: ModpackTransferReport['mods'][number]) {
    if (!mod.targetFile) return 0;
    return mod.status === 'ready' && !mod.disabled ? 2 : 1;
  }

  async function loadVersions(force = false) {
    loading = true;
    error = '';
    try {
      const catalog = await fetchMinecraftCatalog(native, force);
      versions = catalog.versions.map((entry) => entry.id);
      if (!versions.length) error = label('versionsError');
    } catch {
      error = label('versionsError');
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    loader = instance.loader;
    void loadVersions();
  });

  async function check() {
    if (!version || loading || checking || busy) return;
    checking = true;
    preview = undefined;
    error = '';
    const request: InstallRequest = {
      instanceId: crypto.randomUUID(),
      version,
      loader,
      loaderVersion: '',
      gameDirectory: getInstanceRoot(instance, settings.gameDirectory),
      javaPath: settings.javaPath.trim(),
    };
    try {
      const report = await native.PreviewModpackTransfer(instance.id, request);
      preview = { request, report };
    } catch (reason) {
      error = label(String(reason).startsWith('[transfer.noLoader]') ? 'noLoader' : 'checkError');
    } finally {
      checking = false;
    }
  }
</script>

<div class="transfer">
  <h3>{label('title')}</h3>
  <p>{label('intro')}</p>
  <form onsubmit={(event) => { event.preventDefault(); void check(); }}>
    <div class="field">
      <label for={id + '-version'}>{t('minecraftVersion')}</label>
      <CustomSelect
        id={id + '-version'}
        label={t('minecraftVersion')}
        placeholder={label('choose')}
        bind:value={version}
        options={versionOptions}
        disabled={loading || checking || busy}
        onchange={() => (preview = undefined)}
        searchable
        searchLabel={t('searchVersions')}
        noResultsLabel={t('noVersionsFound')}
      />
    </div>
    <div class="field">
      <label for={id + '-loader'}>{t('modLoader')}</label>
      <CustomSelect
        id={id + '-loader'}
        label={t('modLoader')}
        value={loader}
        options={loaderOptions}
        disabled={loading || checking || busy}
        onchange={(value) => { loader = value as Loader; preview = undefined; }}
      />
    </div>
    <button class="secondary-button" type="submit" disabled={!version || loading || checking || busy}>
      {label(checking ? 'checking' : 'check')}
    </button>
  </form>
  {#if loading}<p role="status">{label('loading')}</p>{/if}
  {#if error}
    <p class="transfer-alert" role="alert">
      <TriangleAlert size={16} aria-hidden="true" />{error}
    </p>
  {/if}
  {#if !loading && !versions.length}
    <button class="secondary-button" onclick={() => loadVersions(true)}>{label('retry')}</button>
  {/if}
  {#if preview}
    <div class="report">
      <h4>{instance.version} · {instance.loader} → {preview.request.version} · {preview.request.loader}</h4>
      <div class="report-summary" aria-live="polite">
        <span><Check size={16} aria-hidden="true" /><b>{transferable.length}</b> {label('willMove')}</span>
        {#if limited}
          <span class="warning"><TriangleAlert size={16} aria-hidden="true" /><b>{limited}</b> {label('limited')}</span>
        {/if}
        {#if skipped}
          <span class="skipped"><X size={16} aria-hidden="true" /><b>{skipped}</b> {label('skipped')}</span>
        {/if}
      </div>
      {#if !mods.length}
        <p>{label('empty')}</p>
      {:else}
        <ul aria-label={label('report')}>
          {#each orderedMods as mod (mod.file)}
            <li class:skipped={!mod.targetFile} class:warning={modPriority(mod) === 1}>
              {#if !mod.targetFile}<X size={16} aria-hidden="true" />
              {:else if modPriority(mod) === 1}<TriangleAlert size={16} aria-hidden="true" />
              {:else}<Check size={16} aria-hidden="true" />{/if}
              <div class="mod-details">
                <strong>{mod.file}</strong>
                {#if mod.targetFile}<span>{mod.targetFile}{#if mod.version} · {mod.version}{/if}</span>{/if}
              </div>
              <div class="mod-status">
                <strong>{mod.status === 'ready' && mod.disabled ? label('disabled') : label(mod.status)}</strong>
                {#if mod.reason}<span>{mod.reason}</span>{/if}
                {#if mod.status !== 'ready' && mod.disabled && mod.targetFile}<span>{label('disabled')}</span>{/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      <p>{label('scope')}</p>
      <button class="primary-button" disabled={busy} onclick={() => preview && onapply(preview.request, preview.report.token)}>
        {label(busy ? 'creating' : 'create')}
      </button>
    </div>
  {/if}

  <section class="export-card" aria-label={exportCopy.title}>
    <h3>{exportCopy.title}</h3>
    <p>{exportCopy.help}</p>
    <div class="export-controls">
      <div class="material-segments connected" role="group" aria-label={exportCopy.title}>
        <button
          type="button"
          aria-pressed={exportFormat === 'mrpack'}
          onclick={() => (exportFormat = 'mrpack')}
        >Modrinth (.mrpack)</button>
        <button
          type="button"
          aria-pressed={exportFormat === 'curseforge'}
          onclick={() => (exportFormat = 'curseforge')}
        >CurseForge (.zip)</button>
        <button
          type="button"
          aria-pressed={exportFormat === 'schema'}
          onclick={() => (exportFormat = 'schema')}
        >{exportCopy.schema}</button>
      </div>
      <button
        type="button"
        class="secondary-button"
        disabled={exporting || busy}
        onclick={() => void runExport()}
      >
        {exporting ? exportCopy.busy : exportCopy.button}
      </button>
    </div>
    {#if exportMessage}<p class="export-status" role="status">{exportMessage}</p>{/if}
    {#if exportError}<p class="transfer-alert" role="alert"><TriangleAlert size={16} aria-hidden="true" />{exportError}</p>{/if}
  </section>
</div>

<style>
  .transfer, .report { display: grid; gap: 12px; }
  .transfer h3, .transfer h4, .transfer p { margin: 0; }
  .transfer p, .transfer span { color: var(--muted); }
  .transfer strong { color: var(--text); font-weight: 600; }
  form { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; }
  .transfer .field { display: grid; gap: 8px; margin: 0; min-width: min(176px, 100%); }
  form > button { max-width: 100%; white-space: normal; }
  label { color: var(--muted); }
  .report { padding: 16px; border-radius: 16px; background: var(--surface-soft); }
  .report h4 { overflow-wrap: anywhere; font-weight: 600; }
  .report > button, .transfer > button { justify-self: start; }
  .transfer .transfer-alert, .report-summary { display: flex; flex-wrap: wrap; gap: 8px; }
  .transfer .transfer-alert, .report-summary span { align-items: center; }
  .transfer .transfer-alert {
    padding: 12px;
    border-radius: 12px;
    background: var(--danger-surface);
    color: var(--danger);
    font-weight: 500;
  }
  .report-summary span {
    display: inline-flex;
    gap: 8px;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .transfer .warning { --status-color: var(--warning); }
  .transfer .skipped { --status-color: var(--danger); }
  .report-summary :is(.warning, .skipped) {
    border-color: color-mix(in srgb, var(--status-color) 30%, transparent);
    background: color-mix(in srgb, var(--status-color) 10%, transparent);
    color: var(--status-color);
  }
  ul { list-style: none; margin: 0; padding: 0; border-block: 1px solid var(--border); }
  li {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) minmax(0, .8fr);
    align-items: start;
    gap: 12px;
    padding: 12px 8px;
    color: var(--status-color, var(--muted));
    overflow-wrap: anywhere;
  }
  li + li { border-top: 1px solid var(--border); }
  .mod-details, .mod-status { display: grid; gap: 4px; }
  li .mod-status strong { color: var(--status-color, var(--text-soft)); }
  li span { font-size: .875rem; }
  .export-card {
    display: grid;
    gap: 12px;
    margin-top: 8px;
    padding: 20px;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
  }
  .export-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  .export-status {
    font-size: 12px;
    color: var(--text-soft);
    overflow-wrap: anywhere;
  }
  @media (max-width: 760px) {
    li { grid-template-columns: 16px minmax(0, 1fr); }
    .mod-status { grid-column: 2; }
  }
</style>
