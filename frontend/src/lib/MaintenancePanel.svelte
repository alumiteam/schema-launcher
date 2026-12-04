<script lang="ts">
  import { onMount } from 'svelte';
  import { Archive, RotateCcw, Trash2 } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import { parseConfig } from './model';
  import { contentSize } from './instance-content';
  import { maintenanceText } from './maintenance.i18n';
  import { clearCatalogArtworkCache } from './instance-artwork';
  import type { Locale } from './i18n';
  import type { ImageCacheInfo, SettingsBackup, NativeApp } from './native';

  let {
    native,
    locale,
    locked = false,
    getconfig,
    onrestore,
  }: {
    native?: Pick<
      NativeApp,
      | 'ListSettingsBackups'
      | 'CreateSettingsBackup'
      | 'ReadSettingsBackup'
      | 'DeleteSettingsBackup'
      | 'GetImageCacheInfo'
      | 'ClearImageCache'
    >;
    locale: Locale;
    locked?: boolean;
    getconfig: () => string;
    onrestore: (json: string) => Promise<void>;
  } = $props();
  const m = $derived(maintenanceText(locale));
  const dates = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' })
  );
  let backups = $state.raw<SettingsBackup[]>([]);
  let cache = $state<ImageCacheInfo | null>(null);
  let selected = $state('');
  let working = $state(false);
  let failed = $state(false);
  let message = $state('');
  let review = $state<{ json: string; builds: number } | null>(null);
  let confirmDelete = $state(false);
  const choices = $derived(
    backups.map((item) => ({
      value: item.id,
      label: dates.format(new Date(item.createdAt)),
      description: contentSize(item.bytes),
    }))
  );
  const selectedLabel = $derived(
    choices.find((item) => item.value === selected)?.label ?? ''
  );
  $effect(() => {
    selected;
    confirmDelete = false;
    review = null;
  });
  async function refresh() {
    if (!native) return;
    [backups, cache] = await Promise.all([
      native.ListSettingsBackups(),
      native.GetImageCacheInfo(),
    ]);
    if (!backups.some((item) => item.id === selected))
      selected = backups[0]?.id ?? '';
  }
  async function perform(action: () => Promise<void>) {
    if (working || !native) return;
    working = true;
    failed = false;
    message = '';
    try {
      await action();
    } catch {
      failed = true;
    } finally {
      working = false;
    }
  }
  onMount(() => {
    void perform(refresh);
  });
  async function create() {
    await native!.CreateSettingsBackup(getconfig());
    await refresh();
    message = m('created');
  }
  async function preview() {
    if (locked || !selected) return;
    confirmDelete = false;
    const json = await native!.ReadSettingsBackup(selected);
    review = { json, builds: parseConfig(json).instances.length };
  }
  async function restore() {
    if (locked || !review) return;
    await native!.CreateSettingsBackup(getconfig());
    await onrestore(review.json);
    review = null;
  }
  async function removeSnapshot() {
    if (!selected) return;
    await native!.DeleteSettingsBackup(selected);
    confirmDelete = false;
    review = null;
    await refresh();
    message = m('deleted');
  }
  async function clear() {
    await native!.ClearImageCache();
    clearCatalogArtworkCache();
    await refresh();
    message = m('cleared');
  }
</script>

<div class="maintenance-panel" aria-busy={working}>
  <section class="maintenance-card">
    <h4><Archive size={16} />{m('snapshots')}</h4>
    <p>{m('snapshotHint')}</p>
    <div class="actions">
      <button
        type="button"
        class="secondary-button"
        disabled={!native || working}
        onclick={() => perform(create)}>{m('create')}</button
      >
      <button
        type="button"
        class="refresh-button"
        disabled={!native || working}
        title={m('refresh')}
        aria-label={m('refresh')}
        onclick={() => perform(refresh)}><RotateCcw size={15} /></button
      >
    </div>
    {#if choices.length}<div class="restore-row">
        <CustomSelect
          bind:value={selected}
          options={choices}
          label={m('choose')}
          disabled={working}
        />
        <button
          type="button"
          class="secondary-button"
          disabled={working || locked}
          onclick={() => perform(preview)}>{m('restore')}</button
        >
        <button
          type="button"
          class="delete-snapshot-button"
          disabled={working || !selected}
          title={m('delete')}
          aria-label={m('delete')}
          onclick={() => {
            review = null;
            confirmDelete = !confirmDelete;
          }}><Trash2 size={15} aria-hidden="true" /></button
        >
      </div>
    {:else if native && !working}<p class="muted">{m('empty')}</p>{/if}
    {#if locked}<p class="muted">{m('busy')}</p>{/if}
    {#if confirmDelete && selected}<div
        class="restore-review danger-review"
        role="group"
        aria-label={m('deleteConfirm')}
      >
        <strong>{m('deleteConfirm')}</strong>
        <p>{m('deleteHint')}</p>
        {#if selectedLabel}<span class="snapshot-meta">{selectedLabel}</span>{/if}
        <div class="actions">
          <button
            type="button"
            class="danger-button"
            disabled={working}
            onclick={() => perform(removeSnapshot)}>{m('delete')}</button
          ><button
            type="button"
            class="secondary-button"
            disabled={working}
            onclick={() => (confirmDelete = false)}>{m('cancel')}</button
          >
        </div>
      </div>{/if}
    {#if review}<div
        class="restore-review"
        role="group"
        aria-label={m('review')}
      >
        <strong>{m('review')}</strong>
        <p>{m('restoreHint')}</p>
        <span>{m('builds')}: {review.builds}</span>
        <div class="actions">
          <button
            type="button"
            class="primary-button"
            disabled={working || locked}
            onclick={() => perform(restore)}>{m('apply')}</button
          ><button
            type="button"
            class="secondary-button"
            disabled={working}
            onclick={() => (review = null)}>{m('cancel')}</button
          >
        </div>
      </div>{/if}
  </section>
  <section class="maintenance-card">
    <h4><Trash2 size={16} />{m('cache')}</h4>
    <p>{m('cacheHint')}</p>
    <div class="cache-summary">
      <strong>{cache ? contentSize(cache.bytes) : '—'}</strong><span
        >{m('files')}: {cache?.files ?? '—'}</span
      >
    </div>
    <button
      type="button"
      class="secondary-button"
      disabled={!native || working || !cache?.files}
      onclick={() => perform(clear)}>{m('clear')}</button
    >
  </section>
  {#if !native}<p class="muted">{m('desktop')}</p>{/if}
  {#if failed}<p class="result error" role="alert">
      {m('error')}
    </p>{:else if message}<p class="result" role="status">{message}</p>{/if}
</div>

<style>
  .maintenance-panel {
    display: grid;
    gap: 12px;
    margin: 0 0 22px;
  }
  .maintenance-card {
    min-width: 0;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  h4 {
    display: flex;
    align-items: center;
    gap: 9px;
    margin: 0 0 9px;
    color: var(--text);
    font-size: 13px;
  }
  p {
    color: var(--text-soft);
    font-size: 11px;
    line-height: 1.65;
    margin: 0 0 13px;
  }
  .actions,
  .restore-row,
  .cache-summary {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .restore-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    margin-top: 12px;
    gap: 8px;
  }
  .refresh-button,
  .delete-snapshot-button {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: calc(10px * var(--ui-corner-factor, 1));
    border: 1px solid var(--border);
    color: var(--text-soft);
    background: var(--surface);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }
  .refresh-button:hover:not(:disabled) {
    color: var(--text);
    background: var(--surface-soft);
  }
  .delete-snapshot-button:hover:not(:disabled) {
    color: var(--danger);
    border-color: var(--danger-border, color-mix(in srgb, var(--danger) 40%, transparent));
    background: color-mix(in srgb, var(--danger) 10%, transparent);
  }
  .refresh-button:focus-visible,
  .delete-snapshot-button:focus-visible,
  .danger-button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .danger-review {
    border-color: var(--danger-border, color-mix(in srgb, var(--danger) 40%, transparent));
  }
  .snapshot-meta {
    display: inline-block;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .danger-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    padding: 0 16px;
    border: 1px solid var(--danger-border, color-mix(in srgb, var(--danger) 45%, transparent));
    border-radius: calc(18px * var(--ui-corner-factor, 1));
    background: color-mix(in srgb, var(--danger) 16%, transparent);
    color: var(--danger);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease;
  }
  .danger-button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--danger) 24%, transparent);
  }
  .danger-button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .restore-review {
    padding: 14px;
    margin-top: 14px;
    border-radius: 12px;
    border: 1px solid var(--accent-border);
    background: var(--surface);
    font-size: 11px;
  }
  .restore-review strong {
    color: var(--text);
    font-size: 12px;
  }
  .restore-review p {
    margin-top: 8px;
  }
  .restore-review .actions {
    margin-top: 12px;
  }
  .cache-summary {
    margin-bottom: 12px;
    color: var(--text-soft);
    font-size: 11px;
  }
  .cache-summary strong {
    color: var(--text);
    font-size: 19px;
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
    margin: 10px 0 0;
  }
  .result {
    margin: 0;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
  }
  .error {
    color: var(--danger);
    border-color: var(--danger-border);
  }
  @media (max-width: 580px) {
    .restore-row {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
