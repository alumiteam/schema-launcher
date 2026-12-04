<script lang="ts">
  import { aiApiSettingsText } from './ai-settings.i18n';
  import { Check, Cloud, Cpu, Download, LoaderCircle, X } from './icons';
  import type { Locale } from './i18n';
  import {
    getHardwareModelCatalog,
    type AiModelId,
  } from './ai-assistant';
  import { chatError } from './local-ai.i18n';
  import {
    ai,
    changeInstallation,
    selectModel,
    stopOperation,
  } from './local-ai.svelte';
  import AiApiConfigForm from './AiApiConfigForm.svelte';

  let {
    locale,
    promptText,
    downloadLabel,
    installingLabel,
    compact = false,
    onready,
  }: {
    locale: Locale;
    promptText: string;
    downloadLabel: string;
    installingLabel: string;
    compact?: boolean;
    onready?: () => void;
  } = $props();

  const hwCatalog = $derived(getHardwareModelCatalog(locale));
  const apiCopy = $derived(aiApiSettingsText(locale));
  let tab = $state<'local' | 'api'>('local');

  async function installModel(id: AiModelId) {
    const ok = await changeInstallation(id, 'download');
    if (ok) {
      onready?.();
    }
  }

  function useModel(id: AiModelId) {
    selectModel(id);
    onready?.();
  }
</script>

<div class="ai-setup-gate" class:compact>
  <div class="ai-setup-top">
    <p class="ai-setup-prompt">
      {tab === 'local' ? promptText : apiCopy.sectionHelp}
    </p>
    <div class="ai-setup-tabs" role="tablist" aria-label={apiCopy.sectionTitle}>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'local'}
        class:active={tab === 'local'}
        onclick={() => (tab = 'local')}
      >
        <Cpu size={14} aria-hidden="true" />
        <span>{apiCopy.modeLocal}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'api'}
        class:active={tab === 'api'}
        onclick={() => (tab = 'api')}
      >
        <Cloud size={14} aria-hidden="true" />
        <span>{apiCopy.modeApi}</span>
      </button>
    </div>
  </div>

  {#if tab === 'local'}
    <div class="ai-hw-grid">
      {#each hwCatalog.models as m (m.id)}
        {@const isDownloading = ai.operation === 'download' && ai.workingModel === m.id}
        {@const pct =
          ai.progress && ai.progress.total > 0
            ? Math.round((ai.progress.bytes / ai.progress.total) * 100)
            : null}
        <article class="ai-hw-card" class:recommended={m.recommended}>
          <header class="ai-hw-card-head">
            <h5>{m.tierLabel}</h5>
            {#if m.recommended}
              <span class="ai-hw-pill">
                {apiCopy.recommendedShort} · {hwCatalog.totalRamGb} {hwCatalog.gbUnit}
              </span>
            {/if}
          </header>

          <div class="ai-hw-card-specs">
            <span class="ai-hw-model-name">{m.name}</span>
            <span class="ai-hw-model-meta">{m.sizeLabel} · {m.ramLabel}</span>
          </div>

          <footer class="ai-hw-card-footer">
            {#if isDownloading}
              <div class="ai-hw-progress-row">
                <progress
                  aria-label={`${downloadLabel} ${m.name}`}
                  value={ai.progress?.bytes ?? 0}
                  max={ai.progress?.total || 1}
                ></progress>
                <div class="ai-hw-progress-meta">
                  <span>
                    <LoaderCircle size={13} class="spinning" />
                    {pct !== null ? `${pct}%` : installingLabel}
                  </span>
                  <button
                    type="button"
                    class="ai-hw-cancel"
                    title={apiCopy.cancelBtn}
                    aria-label={apiCopy.cancelBtn}
                    onclick={stopOperation}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            {:else if m.installed}
              <button
                type="button"
                class="secondary-button ai-hw-action-btn"
                onclick={() => useModel(m.id)}
              >
                <Check size={14} aria-hidden="true" />
                <span>{apiCopy.installedLabel}</span>
              </button>
            {:else}
              <button
                type="button"
                class={m.recommended
                  ? 'primary-button ai-hw-action-btn'
                  : 'secondary-button ai-hw-action-btn'}
                disabled={!!ai.operation}
                onclick={() => installModel(m.id)}
              >
                <Download size={14} aria-hidden="true" />
                <span>{downloadLabel}</span>
              </button>
            {/if}
          </footer>
        </article>
      {/each}
    </div>
    {#if ai.error}
      <p class="ai-setup-error" role="alert">{chatError(locale, ai.error)}</p>
    {/if}
  {:else}
    <AiApiConfigForm
      {locale}
      showModeToggle={false}
      forceApiMode={true}
      compact={true}
      onsaved={() => onready?.()}
    />
  {/if}
</div>

<style>
  .ai-setup-gate {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: calc(18px * var(--ui-corner-factor, 1));
    background: var(--surface);
    min-width: 0;
  }

  .ai-setup-gate.compact {
    padding: 12px 14px;
    border-radius: calc(14px * var(--ui-corner-factor, 1));
  }

  .ai-setup-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
  }

  .ai-setup-prompt {
    margin: 0;
    flex: 1 1 240px;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-soft);
  }

  .compact .ai-setup-prompt {
    font-size: 12.5px;
  }

  .ai-setup-tabs {
    display: inline-flex;
    align-items: center;
    padding: 4px;
    gap: 4px;
    border-radius: 999px;
    background: var(--surface-soft);
    flex-shrink: 0;
  }

  .ai-setup-tabs button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .ai-setup-tabs button:hover:not(.active) {
    color: var(--text);
    background: color-mix(in srgb, var(--text) 6%, transparent);
  }

  .ai-setup-tabs button.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }

  .ai-setup-tabs button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .ai-hw-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
    align-items: stretch;
  }

  .ai-hw-card {
    container-type: inline-size;
    display: grid;
    grid-template-rows: auto 1fr auto;
    gap: 12px;
    padding: 16px;
    border-radius: calc(14px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    min-width: 0;
  }

  .compact .ai-hw-card {
    padding: 12px;
    gap: 10px;
  }

  .ai-hw-card.recommended {
    background: color-mix(
      in srgb,
      var(--m3-primary-container) 24%,
      var(--surface-soft)
    );
    border-color: color-mix(in srgb, var(--accent) 42%, transparent);
  }

  .ai-hw-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .ai-hw-card-head h5 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .ai-hw-pill {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    font-size: 11px;
    font-weight: 500;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }

  .ai-hw-card-specs {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .ai-hw-model-name {
    font-size: 13px;
    font-weight: 500;
    color: var(--text);
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .ai-hw-model-meta {
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  .ai-hw-card-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .ai-hw-action-btn {
    width: 100%;
    min-height: 36px;
    justify-content: center;
    gap: 6px;
    font-size: 12.5px;
    border-radius: calc(10px * var(--ui-corner-factor, 1));
  }

  .ai-hw-progress-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ai-hw-progress-row progress {
    width: 100%;
    height: 6px;
    accent-color: var(--accent);
  }

  .ai-hw-progress-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--accent-dark);
    font-variant-numeric: tabular-nums;
  }

  .ai-hw-progress-meta span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .ai-hw-cancel {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .ai-hw-cancel:hover {
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 12%, transparent);
  }

  .ai-setup-error {
    margin: 0;
    font-size: 12px;
    color: var(--danger);
  }
</style>
