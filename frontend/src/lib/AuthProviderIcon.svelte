<script lang="ts">
  import { UserRound } from './icons';
  import type { Account } from './native';

  let { provider, size = 20 }: { provider: Account['type']; size?: number } =
    $props();
  const source = $derived(
    provider === 'microsoft' ? '/auth/microsoft.svg' : '/auth/elyby.png'
  );
</script>

<span
  class="auth-provider-icon"
  class:pixel-logo={provider === 'elyby'}
  style:width={`${size}px`}
  style:height={`${size}px`}
  aria-hidden="true"
>
  {#if provider === 'offline'}
    <UserRound {size} strokeWidth={1.8} aria-hidden="true" />
  {:else}
    <img src={source} alt="" width={size} height={size} draggable="false" />
  {/if}
</span>

<style>
  .auth-provider-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    vertical-align: middle;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .pixel-logo img {
    image-rendering: pixelated;
  }
</style>
