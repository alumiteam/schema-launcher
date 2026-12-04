<script lang="ts">
  import { MINECRAFT_ITEMS } from './minecraft-assets';
  let { id, size = 32 }: { id: string; size?: number } = $props();
  const art = $derived(MINECRAFT_ITEMS[id] ?? MINECRAFT_ITEMS.grass_block);
</script>

{#if art.image}
  <img
    class="minecraft-icon"
    src={art.image}
    alt=""
    width={size}
    height={size}
    decoding="async"
    draggable="false"
  />
{:else}
  <svg
    class="minecraft-icon"
    width={size}
    height={size}
    viewBox="0 0 40 44"
    aria-hidden="true"
    focusable="false"
  >
    <image
      href={art.top}
      width="16"
      height="16"
      preserveAspectRatio="xMidYMin slice"
      transform="matrix(1.125 .625 -1.125 .625 20 2)"
    />
    <image
      href={art.side}
      width="16"
      height="16"
      preserveAspectRatio="xMidYMin slice"
      transform="matrix(1.125 .625 0 1.25 2 12)"
    />
    <polygon points="2,12 20,22 20,42 2,32" fill="black" opacity=".2" />
    <image
      href={art.front}
      width="16"
      height="16"
      preserveAspectRatio="xMidYMin slice"
      transform="matrix(1.125 -.625 0 1.25 20 22)"
    />
    <polygon points="20,22 38,12 38,32 20,42" fill="black" opacity=".08" />
  </svg>
{/if}

<style>
  .minecraft-icon {
    display: block;
    flex-shrink: 0;
    object-fit: contain;
    image-rendering: pixelated;
  }
</style>
