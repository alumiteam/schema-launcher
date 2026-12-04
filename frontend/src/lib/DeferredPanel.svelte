<script lang="ts" generics="T">
  import { untrack, type Snippet } from 'svelte';
  import { LoaderCircle } from './icons';
  import type { Translator } from './i18n';
  import type { PanelLoader } from './panel-loader';
  import { observeIconVisibility } from './icon-visibility';

  let {
    load,
    children,
    t,
    lazy = false,
    enabled = true,
  }: {
    load: PanelLoader<T>;
    children: Snippet<[T]>;
    t: Translator;
    lazy?: boolean;
    enabled?: boolean;
  } = $props();

  let loaded = $state(
    untrack(() => (!lazy && enabled && typeof load?.peek === 'function' ? load.peek() : undefined))
  );
  let host = $state<HTMLDivElement>();
  let revealed = $state(false);
  let failed = $state(false);
  let retry = $state(0);

  $effect(() => {
    if (lazy && !revealed && host && enabled)
      return observeIconVisibility(host, () => {
        revealed = true;
      });
  });

  $effect(() => {
    if (!enabled || (lazy && !revealed)) return;
    const loader = load;
    void retry;
    if (typeof loader !== 'function' || typeof loader.peek !== 'function') {
      failed = true;
      return;
    }
    let current = true;
    const cached = loader.peek();
    loaded = cached;
    failed = false;
    if (cached) return;
    void loader()
      .then((module) => {
        if (current) loaded = module;
      })
      .catch(() => {
        if (current) failed = true;
      });
    return () => {
      current = false;
    };
  });
</script>

{#if loaded}
  {@render children(loaded.default)}
{:else}
  <div class="deferred-panel" bind:this={host} role="status" aria-live="polite">
    {#if failed}
      <p>{t('interfaceLoadFailed')}</p>
      <button type="button" class="secondary-button" onclick={() => retry++}>
        {t('retryConfig')}
      </button>
    {:else if enabled && (!lazy || revealed)}
      <LoaderCircle size={20} class="spin" aria-hidden="true" />
      <p>{t('interfaceLoading')}</p>
    {/if}
  </div>
{/if}

<style>
  .deferred-panel {
    min-height: 180px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--muted);
  }
  .deferred-panel p {
    margin: 0;
  }
</style>
