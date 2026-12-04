<script lang="ts">
  import { Package, Texture, Shader } from './icons';
  import { observeIconVisibility } from './icon-visibility';
  import type {
    InstanceContentItem,
    InstanceContentKind,
    NativeApp,
  } from './native';

  let {
    item,
    kind,
    instanceId,
    gameDirectory,
    native,
  }: {
    item: InstanceContentItem;
    kind: InstanceContentKind;
    instanceId: string;
    gameDirectory: string;
    native?: NativeApp;
  } = $props();
  let host = $state<HTMLSpanElement>();
  let visible = $state(false);
  let resolved = $state('');
  let failed = $state(false);
  const source = $derived(item.iconDataURL || resolved);
  const Fallback = $derived(
    kind === 'mods' ? Package : kind === 'resourcepacks' ? Texture : Shader
  );

  $effect(() => {
    if (
      !host ||
      item.iconDataURL ||
      !native?.GetInstanceContentIcon
    )
      return;
    return observeIconVisibility(host, () => (visible = true));
  });
  $effect(() => {
    const { fileName: file } = item;
    // A replaced file can keep the same name.
    void item.modifiedAt;
    const id = instanceId;
    const directory = gameDirectory;
    const category = kind;
    const desktop = native;
    resolved = '';
    if (
      !visible ||
      item.iconDataURL ||
      !desktop?.GetInstanceContentIcon
    )
      return;
    let current = true;
    void desktop
      .GetInstanceContentIcon(id, directory, category, file)
      .then((icon) => {
        if (current) resolved = icon;
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  });
  $effect(() => {
    if (source) failed = false;
  });
</script>

<span class="content-icon-well" bind:this={host}>
  {#if source && !failed}
    <img
      src={source}
      alt=""
      loading="lazy"
      decoding="async"
      width="40"
      height="40"
      onerror={() => (failed = true)}
    />
  {:else}
    <Fallback size={22} />
  {/if}
</span>

<style>
  .content-icon-well {
    display: grid;
    place-items: center;
    flex: 0 0 40px;
    width: 40px;
    height: 40px;
    border: 1px solid var(--border);
    border-radius: 6px;
    color: var(--text-soft);
    background: var(--surface-soft);
    overflow: hidden;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
</style>
