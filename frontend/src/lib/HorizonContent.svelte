<script lang="ts">
  import { untrack } from 'svelte';
  import { Download, FolderOpen, RefreshCw } from './icons';
  import { createContentTranslator, contentErrorKey, type ContentTranslationKey } from './content.i18n';
  import { createHorizonTranslator } from './horizon.i18n';
  import { createTranslator, type Locale } from './i18n';
  import { formatHorizonBytes, type HorizonContentFile } from './horizon';
  import type { InstanceContentKind, NativeApp, ScreenshotItem } from './native';
  import ScreenshotLightbox from './ScreenshotLightbox.svelte';

  const kinds = ['mods', 'resourcepacks', 'shaderpacks', 'screenshots'] as const;
  const extensions = { mods: '.hmod', resourcepacks: '.zip', shaderpacks: '.zip, .hshader' };

  let { locale, native, gameDir, locked, kind = $bindable('mods') }: {
    locale: Locale;
    native?: NativeApp;
    gameDir: string;
    locked: boolean;
    kind?: (typeof kinds)[number];
  } = $props();
  let files = $state.raw<HorizonContentFile[]>([]);
  let screenshots = $state.raw<ScreenshotItem[]>([]);
  let image = $state<{ name: string; url: string }>();
  let loading = $state(false);
  let busy = $state(false);
  let error = $state<ContentTranslationKey>();
  let revision = 0;

  const ct = $derived(createContentTranslator(locale));
  const ht = $derived(createHorizonTranslator(locale));
  const t = $derived(createTranslator(locale));

  $effect(() => {
    const dir = gameDir;
    const category = kind;
    const desktop = native;
    return untrack(() => {
      files = [];
      screenshots = [];
      image = undefined;
      error = undefined;
      loading = false;
      void refresh(desktop, dir, category);
      return () => { revision++; };
    });
  });

  async function refresh(desktop = native, dir = gameDir, category = kind) {
    if (!desktop || !dir) return;
    const ticket = ++revision;
    loading = true;
    error = undefined;
    try {
      if (category === 'screenshots') {
        const result = await desktop.GetScreenshots('', dir);
        if (ticket === revision) screenshots = result;
      } else {
        const result = await desktop.ListHorizonContent(dir, category);
        if (ticket === revision) files = result;
      }
    } catch {
      if (ticket === revision) error = 'readError';
    } finally {
      if (ticket === revision) loading = false;
    }
  }

  async function mutate(file?: HorizonContentFile) {
    if (!native || !gameDir || busy || locked || kind === 'screenshots') return;
    const ticket = revision;
    busy = true;
    error = undefined;
    try {
      if (file) await native.SetHorizonContentStored(gameDir, kind, file.name, !file.stored);
      else await native.ImportHorizonContent(gameDir, kind);
      if (ticket === revision) await refresh();
    } catch (cause) {
      if (ticket === revision) error = contentErrorKey(cause);
    } finally {
      busy = false;
    }
  }

  async function openFolder(category: InstanceContentKind) {
    if (!native || !gameDir) return;
    const ticket = revision;
    try {
      await native.OpenHorizonFolder(gameDir, category);
    } catch (cause) {
      if (ticket === revision) error = contentErrorKey(cause);
    }
  }

  async function showScreenshot(item: ScreenshotItem) {
    if (!native || !gameDir || busy) return;
    const ticket = revision;
    busy = true;
    try {
      const url = await native.ReadScreenshot('', gameDir, item.id);
      if (ticket === revision) image = { name: item.name, url };
    } catch {
      if (ticket === revision) error = 'readError';
    } finally {
      busy = false;
    }
  }
</script>

<section aria-labelledby="horizon-content-title">
  <h2 id="horizon-content-title">{ht('navContent')}</h2>
  <div class="categories" role="group" aria-label={ht('navContent')}>
    {#each kinds as category}
      <button type="button" aria-pressed={kind === category} onclick={() => (kind = category)}>
        {category === 'screenshots' ? t('screenshotsTitle') : ct(category)}
      </button>
    {/each}
  </div>
  <div class="actions">
    {#if kind !== 'screenshots'}
      {@const category = kind}
      <button type="button" class="import" disabled={!gameDir || locked || busy || loading} onclick={() => void mutate()}>
        <Download size={16} /> {ct('import')}
      </button>
      <button type="button" disabled={!gameDir || busy} onclick={() => void openFolder(category)}>
        <FolderOpen size={16} /> {ct('folder')}
      </button>
    {/if}
    <button type="button" disabled={!gameDir || loading || busy} onclick={() => void refresh()}>
      <RefreshCw size={16} /> {ct('refresh')}
    </button>
  </div>
  {#if kind !== 'screenshots'}
    <p><span class="formats">{extensions[kind]}</span> · {ht('configureContentInGame')}</p>
    {#if locked}<p>{ht('stopToEdit')}</p>{/if}
  {/if}
  {#if error}
    <p class="error" role="alert">
      {error === 'typeError' || error === 'limitError' ? ht('invalidContent') : ct(error)}
    </p>
  {/if}
  {#if !native}
    <p>{ct('desktop')}</p>
  {:else if !gameDir || loading}
    <p role="status">{ct('loading')}</p>
  {:else if kind === 'screenshots'}
    {#if screenshots.length === 0 && !error}
      <p>{t('screenshotViewerEmpty')}</p>
    {:else}
      <div class="shots">
        {#each screenshots as item (item.id)}
          <button type="button" disabled={busy} onclick={() => void showScreenshot(item)}>
            <img src={item.thumbnailDataURL} alt="" loading="lazy" decoding="async" />
            <span>{item.name}</span>
          </button>
        {/each}
      </div>
    {/if}
  {:else if files.length === 0}
    {#if !error}<p>{ct('empty')}</p>{/if}
  {:else}
    <ul>
      {#each files as file (`${file.name}:${file.stored}`)}
        <li>
          <div class="name">
            <strong title={file.name}>{file.name}</strong>
            <span>{file.stored ? ht('contentStored') : ht('installed')} · {formatHorizonBytes(file.size)}</span>
          </div>
          <button type="button" disabled={locked || busy} onclick={() => void mutate(file)}>
            {file.stored ? ct('trashRestore') : ht('storeContent')}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if image}
  <ScreenshotLightbox images={[image.url]} title={image.name} {t} onclose={() => (image = undefined)} />
{/if}

<style>
  h2 {
    margin: 0 0 16px;
    font-size: 24px;
    font-weight: 600;
  }
  .categories, .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .categories {
    border-bottom: 1px solid var(--hz-rule);
    padding-bottom: 12px;
    margin-bottom: 20px;
  }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--hz-stroke);
    border-radius: 8px;
    background: var(--hz-control);
    color: var(--hz-ink);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  button:hover:not(:disabled), button[aria-pressed='true'] {
    background: var(--hz-control-hi);
  }
  button[aria-pressed='true'] {
    border-color: var(--hz-accent-hi);
  }
  button:focus-visible {
    outline: 2px solid var(--hz-accent-hi);
    outline-offset: 2px;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  button.import {
    background: var(--hz-accent);
    color: var(--accent-contrast, white);
  }
  button.import:hover:not(:disabled) {
    background: var(--hz-accent-hover);
  }
  p, .name span {
    color: var(--hz-ink-soft);
    font-size: 13px;
  }
  p {
    margin: 12px 0;
  }
  p.error {
    color: var(--hz-danger);
  }
  .formats, .name span {
    font-variant-numeric: tabular-nums;
  }
  ul {
    margin: 16px 0 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--hz-rule);
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--hz-rule);
  }
  .name {
    display: grid;
    min-width: 0;
    gap: 4px;
    font-size: 14px;
  }
  .name strong, .shots span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
  }
  .shots {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
    gap: 12px;
    margin-top: 16px;
  }
  .shots button {
    min-width: 0;
    display: grid;
    padding: 0 0 8px;
    overflow: hidden;
  }
  .shots img {
    width: 100%;
    aspect-ratio: 16 / 9;
    object-fit: cover;
  }
  .shots span {
    padding: 0 8px;
  }
</style>
