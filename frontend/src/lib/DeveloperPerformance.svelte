<script lang="ts">
  import { onMount } from 'svelte';
  import type { Translator, TranslationKey } from './i18n';
  import { GripVertical } from './icons';
  import { draggableMonitor } from './draggable-monitor';
  import {
    createDeveloperPerformanceMonitor,
    type DeveloperPerformanceSnapshot,
  } from './developer-performance';

  let {
    t,
    intervalMS,
    paused = false,
    configStatus,
  }: {
    t: Translator;
    intervalMS: number;
    paused?: boolean;
    configStatus: string;
  } = $props();

  let snapshot = $state<DeveloperPerformanceSnapshot>({
    longTasksSupported: false,
    longTaskCount: 0,
    maxLongTaskMS: 0,
    heapUsedBytes: null,
    heapLimitBytes: null,
    paused: true,
  });
  let monitor = $state<ReturnType<typeof createDeveloperPerformanceMonitor>>();
  const configLabels: Record<string, TranslationKey> = {
    loading: 'loadingConfig',
    saving: 'savingConfig',
    saved: 'configSaved',
    error: 'configSaveFailed',
  };

  onMount(() => {
    const current = createDeveloperPerformanceMonitor((value) => {
      snapshot = value;
    });
    monitor = current;
    return () => current.destroy();
  });
  $effect(() => {
    monitor?.configure(intervalMS, paused);
  });

  function heapMB(bytes: number) {
    return (bytes / (1024 * 1024)).toFixed(1);
  }
</script>

<aside
  use:draggableMonitor
  class="performance-monitor"
  class:paused={snapshot.paused}
  aria-label={t('developerMonitorTitle')}
>
  <button
    type="button"
    class="monitor-heading"
    data-monitor-drag-handle
    aria-label={t('developerMonitorMove')}
    title={t('developerMonitorMove')}
  >
    <GripVertical class="drag-grip" size={14} strokeWidth={1.7} aria-hidden="true" />
    <strong>{t('developerMonitorTitle')}</strong>
    {#if snapshot.paused}<span>{t('developerMonitorPaused')}</span>{/if}
  </button>
  <dl>
    <div>
      <dt>{t('developerMonitorLongTasks')}</dt>
      <dd>{snapshot.longTasksSupported ? snapshot.longTaskCount : '—'}</dd>
    </div>
    <div>
      <dt>{t('developerMonitorLongest')}</dt>
      <dd>
        {snapshot.longTasksSupported
          ? `${Math.round(snapshot.maxLongTaskMS)} ms`
          : '—'}
      </dd>
    </div>
    <div>
      <dt>{t('developerMonitorHeap')}</dt>
      <dd>
        {#if snapshot.heapUsedBytes !== null}{heapMB(
            snapshot.heapUsedBytes
          )}{#if snapshot.heapLimitBytes !== null}
            / {heapMB(snapshot.heapLimitBytes)}{/if} MiB{:else}{t(
            'developerMonitorUnavailable'
          )}{/if}
      </dd>
    </div>
  </dl>
  <p>{t('developerMonitorLocal')}</p>
  {#if configLabels[configStatus]}<p class="config-status">
      {t(configLabels[configStatus])}
    </p>{/if}
</aside>

<style>
  .performance-monitor {
    position: fixed;
    right: 18px;
    bottom: 18px;
    z-index: 70;
    width: min(290px, calc(100vw - 16px));
    max-height: calc(100dvh - 16px);
    overflow-y: auto;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 4px 18px #0002;
    contain: layout style paint;
    font-size: 10px;
  }
  .monitor-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 26px;
    padding: 0;
    text-align: left;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .monitor-heading:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
    border-radius: 3px;
  }
  .performance-monitor:global(.dragging) .monitor-heading {
    cursor: grabbing;
  }
  .monitor-heading :global(.drag-grip) {
    flex-shrink: 0;
    color: var(--muted);
  }
  .monitor-heading span {
    margin-left: auto;
    white-space: nowrap;
  }
  strong {
    font-size: 11px;
    font-weight: 600;
  }
  .monitor-heading span,
  dt,
  p {
    color: var(--muted);
  }
  dl {
    display: grid;
    gap: 7px;
    margin: 11px 0;
  }
  dl > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  dd {
    margin: 0;
    font-family: ui-monospace, 'Cascadia Code', monospace;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  p {
    margin: 7px 0 0;
    line-height: 1.5;
  }
  .config-status {
    color: var(--accent-dark);
  }
  .paused {
    opacity: 0.8;
  }
</style>
