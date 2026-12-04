<script lang="ts">
  import type { Account, NativeApp } from './native';
  import {
    getCachedProfileAppearance,
    subscribeProfileAppearance,
  } from './profile-appearance';
  import {
    defaultSteveTexture,
    skinPreviewTexture,
    type ProfileAppearance,
  } from './skins';

  let {
    size = 32,
    account,
    native,
  }: { size?: number; account?: Account; native?: NativeApp } = $props();
  const accountId = $derived(account?.id);
  const accountType = $derived(account?.type);
  let liveAppearance = $state<ProfileAppearance | undefined>(undefined);
  let failedTexture = $state('');

  const activeAppearance = $derived(
    !accountId || accountType === 'offline' || !native
      ? undefined
      : liveAppearance?.accountId === accountId
        ? liveAppearance
        : getCachedProfileAppearance(native, accountId)
  );
  const texture = $derived.by(() => {
    const candidate = skinPreviewTexture(
      activeAppearance?.skinDataUrl ?? '',
      activeAppearance?.skinModel ?? 'classic'
    );
    return candidate === failedTexture ? defaultSteveTexture : candidate;
  });

  $effect(() => {
    const selectedId = accountId;
    const selectedType = accountType;
    const bridge = native;
    if (!selectedId || selectedType === 'offline' || !bridge) {
      liveAppearance = undefined;
      return;
    }
    return subscribeProfileAppearance(bridge, selectedId, (appearance) => {
      liveAppearance = appearance;
    });
  });

  function fallbackTexture() {
    if (texture !== defaultSteveTexture) failedTexture = texture;
  }
</script>

<span class="steve-avatar" style:--avatar-size={`${size}px`} aria-hidden="true">
  <img
    class="face"
    src={texture}
    alt=""
    draggable="false"
    onerror={fallbackTexture}
  />
  <img
    class="hat"
    src={texture}
    alt=""
    draggable="false"
    onerror={fallbackTexture}
  />
</span>

<style>
  .steve-avatar {
    display: inline-block;
    flex: none;
    position: relative;
    width: var(--avatar-size);
    height: var(--avatar-size);
    overflow: hidden;
    border-radius: 3px;
    image-rendering: pixelated;
  }
  .steve-avatar img {
    position: absolute;
    max-width: none;
    width: calc(var(--avatar-size) * 8);
    height: auto;
    top: calc(var(--avatar-size) * -1);
    left: calc(var(--avatar-size) * -1);
  }
  .steve-avatar .hat {
    left: calc(var(--avatar-size) * -5);
  }
</style>
