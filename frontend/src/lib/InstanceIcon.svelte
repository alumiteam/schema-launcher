<script lang="ts">
  import BlockIcon from './BlockIcon.svelte';
  import { getInstanceIcon, type Instance } from './model';
  import { getNativeApp } from './native';
  import { loadCatalogArtwork } from './instance-artwork';
  import { customIconURL } from './custom-instance-icon';
  import { observeIconVisibility } from './icon-visibility';
  let {
    instance,
    size = 48,
    lazy = false,
  }: {
    instance: Instance;
    size?: number;
    lazy?: boolean;
  } = $props();
  let host = $state<HTMLSpanElement>();
  let revealed = $state(false);
  const visible = $derived(!lazy || revealed);
  let catalogSource = $state('');
  const customImage = $derived(customIconURL(instance.iconImage));
  const source = $derived(customImage || catalogSource);
  let failedSource = $state('');
  $effect(() => {
    const element = host;
    if (!lazy) {
      revealed = true;
      return;
    }
    if (!element || revealed) return;
    return observeIconVisibility(element, () => (revealed = true));
  });
  $effect(() => {
    const url =
      !customImage && instance.useCatalogIcon !== false
        ? (instance.catalog?.iconURL ?? '')
        : '';
    const ready = visible;
    let current = true;
    catalogSource = '';
    failedSource = '';
    if (ready && url)
      void loadCatalogArtwork(url, getNativeApp()).then((value) => {
        if (current) catalogSource = value;
      });
    return () => {
      current = false;
    };
  });
</script>

{#if visible}
  {#if source && source !== failedSource}
    {#key source}
      <img
        class="instance-artwork"
        src={source}
        alt=""
        width={size}
        height={size}
        style:width={`${size}px`}
        style:height={`${size}px`}
        decoding="async"
        referrerpolicy="no-referrer"
        draggable="false"
        onerror={(event) =>
          (failedSource = event.currentTarget.getAttribute('src') ?? '')}
      />
    {/key}
  {:else}
    <BlockIcon type={getInstanceIcon(instance)} {size} />
  {/if}
{:else}
  <span
    class="instance-icon-placeholder"
    bind:this={host}
    style:width={`${size}px`}
    style:height={`${size}px`}
    aria-hidden="true"
  ></span>
{/if}

<style>
  .instance-icon-placeholder {
    display: block;
    flex-shrink: 0;
  }
  .instance-artwork {
    display: block;
    object-fit: contain;
    border-radius: 11px;
    flex-shrink: 0;
  }
</style>
