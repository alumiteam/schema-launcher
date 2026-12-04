<script lang="ts">
  import { onMount } from 'svelte';
  import type { PerformanceMode } from './performance';
  let {
    enabled = true,
    wallpaper = '',
    motion = true,
    paused = false,
    embedded = false,
    performanceMode = 'balanced',
  }: {
    enabled?: boolean;
    wallpaper?: string;
    motion?: boolean;
    paused?: boolean;
    embedded?: boolean;
    performanceMode?: PerformanceMode;
  } = $props();
  let hidden = $state(false);
  onMount(() => {
    const visibility = () => {
      hidden = document.hidden;
    };
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  });
</script>

<div
  class="gradient-backdrop"
  class:embedded
  class:quality={performanceMode === 'quality'}
  class:still={!motion || paused || hidden || performanceMode === 'economy'}
  aria-hidden="true"
>
  {#if wallpaper}<img src={wallpaper} alt="" class="wallpaper" />{/if}
  {#if enabled}<div class="color-field"></div>{/if}
  {#if wallpaper || enabled}<div class="gradient-wash"></div>{/if}
</div>

<style>
  .gradient-backdrop {
    position: fixed;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    overflow: hidden;
  }
  .gradient-backdrop.embedded {
    position: absolute;
  }
  .wallpaper {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .color-field {
    --gradient-color: var(--gradient-accent, #e77a59);
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--gradient-color) 7%, var(--page)) 0%,
      var(--page) 68%,
      color-mix(in srgb, var(--text) 3%, var(--page)) 100%
    );
  }
  .gradient-wash {
    position: absolute;
    inset: 0;
    background: rgba(var(--page-rgb), 0.24);
  }
  .wallpaper + .gradient-wash {
    background: rgba(var(--page-rgb), 0.76);
  }
  .still .color-field {
    transition: none;
  }
</style>
