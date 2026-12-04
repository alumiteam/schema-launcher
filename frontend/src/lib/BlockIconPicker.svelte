<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Check } from './icons';
  import BlockIcon from './BlockIcon.svelte';
  import InstanceIcon from './InstanceIcon.svelte';
  import { customIconURL, importInstanceIcon } from './custom-instance-icon';
  import { catalogIconURL } from './instance-artwork';
  import { BLOCK_ICONS, type BlockIconId } from './block-icons';
  import type { Translator } from './i18n';

  let {
    value = $bindable<BlockIconId>(),
    t,
    label,
    disabled = false,
    compact = false,
    image = $bindable<string | undefined>(),
    useCatalogIcon = $bindable<boolean | undefined>(),
    catalogImage,
  }: {
    value?: BlockIconId;
    t: Translator;
    label?: string;
    disabled?: boolean;
    compact?: boolean;
    image?: string;
    useCatalogIcon?: boolean;
    catalogImage?: string;
  } = $props();
  const selectedIcon = $derived(
    BLOCK_ICONS.find((icon) => icon.id === value) ?? BLOCK_ICONS[0]
  );
  const catalogURL = $derived(catalogIconURL(catalogImage));
  const custom = $derived(customIconURL(image));
  const catalogSelected = $derived(
    !custom && !!catalogURL && useCatalogIcon !== false
  );
  let importing = $state(false);
  let imageError = $state(false);
  let importRequest = 0;
  onDestroy(() => {
    importRequest++;
  });
  async function upload(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const request = ++importRequest;
    importing = true;
    imageError = false;
    try {
      const result = await importInstanceIcon(file);
      if (request !== importRequest) return;
      image = result;
      useCatalogIcon = false;
    } catch {
      if (request === importRequest) imageError = true;
    } finally {
      if (request === importRequest) importing = false;
    }
  }
</script>

<fieldset
  class="block-icon-picker"
  class:compact-picker={compact}
  disabled={disabled || importing}
>
  <legend>{label ?? t('profileIcon')}</legend>
  <div class="selected-icon-preview" aria-live="polite" aria-atomic="true">
    <InstanceIcon
      instance={{
        id: 'preview',
        name: '',
        description: '',
        version: '',
        loader: 'Vanilla',
        icon: selectedIcon.id,
        iconImage: image,
        useCatalogIcon,
        ...(catalogURL
          ? {
              catalog: {
                source: 'modrinth',
                projectId: 'preview',
                iconURL: catalogURL,
              },
            }
          : {}),
      }}
      size={compact ? 32 : 40}
    />
    <span
      >{t(
        custom
          ? 'customInstanceIcon'
          : catalogSelected
            ? 'catalogInstanceIcon'
            : selectedIcon.labelKey
      )}</span
    >
  </div>
  <div class="image-actions">
    <label class="image-upload">
      {t('uploadInstanceIcon')}{importing ? '…' : ''}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onchange={upload}
      />
    </label>
    {#if custom}<button
        type="button"
        class="image-action"
        onclick={() => {
          image = undefined;
          useCatalogIcon = false;
          imageError = false;
        }}>{t('removeInstanceImage')}</button
      >{/if}
  </div>
  <p class="image-hint">{t('instanceImageHint')}</p>
  {#if imageError}<p class="image-error" role="alert">
      {t('instanceImageError')}
    </p>{/if}
  <div class="icon-grid">
    {#if catalogURL}<button
        type="button"
        class="catalog-icon-choice"
        class:selected={catalogSelected}
        title={t('catalogInstanceIcon')}
        aria-label={t('catalogInstanceIcon')}
        aria-pressed={catalogSelected}
        onclick={() => {
          image = undefined;
          useCatalogIcon = true;
          imageError = false;
        }}
      >
        <InstanceIcon
          instance={{
            id: 'catalog-preview',
            name: '',
            description: '',
            version: '',
            loader: 'Vanilla',
            icon: selectedIcon.id,
            catalog: {
              source: 'modrinth',
              projectId: 'preview',
              iconURL: catalogURL,
            },
          }}
          size={compact ? 32 : 36}
        />
        {#if catalogSelected}<span class="selection-mark" aria-hidden="true"
            ><Check size={10} strokeWidth={3} /></span
          >{/if}
      </button>{/if}
    {#each BLOCK_ICONS as icon (icon.id)}
      <button
        type="button"
        class:selected={!custom &&
          !catalogSelected &&
          selectedIcon.id === icon.id}
        title={t(icon.labelKey)}
        aria-label={t(icon.labelKey)}
        aria-pressed={!custom &&
          !catalogSelected &&
          selectedIcon.id === icon.id}
        onclick={() => {
          value = icon.id;
          image = undefined;
          useCatalogIcon = false;
          imageError = false;
        }}
      >
        <BlockIcon type={icon.id} size={compact ? 32 : 36} />
        {#if !custom && !catalogSelected && selectedIcon.id === icon.id}
          <span class="selection-mark" aria-hidden="true"
            ><Check size={10} strokeWidth={3} /></span
          >
        {/if}
      </button>
    {/each}
  </div>
</fieldset>

<style>
  .image-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .image-upload,
  .image-action {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: auto;
    height: auto;
    flex: initial;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-soft);
    color: var(--text);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }
  .image-upload:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .image-upload input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .image-hint,
  .image-error {
    font-size: 10px;
    line-height: 1.5;
    margin: 8px 0 12px;
    color: var(--text-soft);
  }
  .image-error {
    color: var(--danger, #b64b4b);
  }
  .block-icon-picker {
    min-width: 0;
    margin: 0 0 20px;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: 10px;
    padding: 0;
    color: var(--text-soft);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.4;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .icon-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .selected-icon-preview {
    display: flex;
    align-items: center;
    gap: 11px;
    margin-bottom: 12px;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
    color: var(--text);
    font-size: 12px;
    font-weight: 600;
  }
  .selected-icon-preview > :global(.block-icon) {
    flex: none;
  }
  .selected-icon-preview > span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  button {
    position: relative;
    display: grid;
    place-items: center;
    flex: 0 0 48px;
    width: 48px;
    height: 48px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
    transition:
      border-color 140ms ease,
      background-color 140ms ease;
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
  }
  button.selected {
    border-color: var(--accent);
    background: var(--accent-light);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .block-icon-picker:disabled button {
    cursor: default;
    opacity: 0.55;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .selection-mark {
    position: absolute;
    right: -3px;
    bottom: -3px;
    display: grid;
    place-items: center;
    width: 17px;
    height: 17px;
    border: 2px solid var(--surface, var(--surface-soft));
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-contrast);
  }
  .compact-picker {
    margin: 0;
  }
  .compact-picker .selected-icon-preview {
    gap: 9px;
    padding: 8px 10px;
    font-size: 11px;
  }
  .compact-picker .icon-grid {
    gap: 6px;
  }
  .compact-picker .icon-grid button {
    flex-basis: 44px;
    width: 44px;
    height: 44px;
    border-radius: 11px;
  }
  @media (prefers-reduced-motion: reduce) {
    button {
      transition: none;
    }
  }
</style>
