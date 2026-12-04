<script lang="ts">
  import { aiApiSettingsText } from './ai-settings.i18n';
  import { onDestroy, onMount } from 'svelte';
  import {
    Sparkles,
    LoaderCircle,
    RefreshCw,
    X,
    MessageSquare,
    Cloud,
    Cpu,
  } from './icons';
  import { renderChatMarkdown } from './chat-markdown';
  import { ai, isExternalApiActive, loadModels } from './local-ai.svelte';
  import {
    aiConsoleText,
    diagnoseConsoleWithLocalAi,
    ensureInstalledAiModel,
    getInstalledLocalModelId,
  } from './ai-assistant';
  import AiModelGate from './AiModelGate.svelte';
  import type { GameConsoleEntry } from './native';
  import type { Locale } from './i18n';

  let {
    entries,
    title = '',
    launchError = '',
    exitCode = null,
    phase = 'waiting',
    locale = 'en',
    onclose,
  }: {
    entries: readonly GameConsoleEntry[];
    title?: string;
    launchError?: string;
    exitCode?: number | null;
    phase?: string;
    locale?: Locale;
    onclose: () => void;
  } = $props();

  const ui = $derived(aiConsoleText(locale));
  const apiCopy = $derived(aiApiSettingsText(locale));
  const hasDiagnosticInput = $derived(
    entries.length > 0 || !!launchError.trim() || exitCode !== null
  );
  const checkingStatus = $derived(ai.status === null && ai.operation === 'checking');
  const apiActive = $derived(isExternalApiActive());
  const installedModelId = $derived(getInstalledLocalModelId());
  const aiReady = $derived(apiActive || !!installedModelId);
  const activeEngineLabel = $derived(
    apiActive
      ? `API · ${ai.status?.api?.model || 'Custom'}`
      : (ai.status?.models.find((m) => m.id === installedModelId)?.name ?? '')
  );

  let analyzing = $state(false);
  let analysisRaw = $state('');
  let analysisHtml = $state('');
  let followUp = $state('');
  let errorText = $state('');
  let showProviderSetup = $state(false);
  let autoDiagnosed = $state(false);
  let alive = true;

  onMount(() => {
    if (!ai.status) {
      void loadModels();
    }
  });

  $effect(() => {
    if (aiReady && hasDiagnosticInput && !autoDiagnosed && !analyzing && !showProviderSetup) {
      autoDiagnosed = true;
      void runDiagnosis(false);
    }
  });

  onDestroy(() => {
    alive = false;
  });

  async function runDiagnosis(isFollowUp = false) {
    if (analyzing) return;
    if (isFollowUp && !followUp.trim()) return;
    const modelId = await ensureInstalledAiModel();
    if (!modelId) {
      return;
    }
    analyzing = true;
    errorText = '';
    const question = isFollowUp ? followUp.trim() : '';
    if (isFollowUp) followUp = '';

    try {
      const reply = await diagnoseConsoleWithLocalAi({
        entries,
        title,
        launchError,
        exitCode,
        phase,
        followUpQuestion: question || undefined,
        previousAnalysis: isFollowUp ? analysisRaw : undefined,
        locale,
      });
      if (!alive) return;
      analysisRaw = reply;
      analysisHtml = renderChatMarkdown(reply);
    } catch (err) {
      if (!alive) return;
      const msg = String(err);
      if (!msg.includes('ai.modelNotInstalled')) {
        errorText = msg;
      }
    } finally {
      if (alive) analyzing = false;
    }
  }
</script>

<section class="ai-console-panel" aria-label={ui.title}>
  <header class="ai-console-header">
    <div class="ai-console-title">
      <span class="ai-console-badge"><Sparkles size={15} /></span>
      <div>
        <h4>{ui.title}</h4>
        <p>{ui.subtitle}</p>
      </div>
    </div>
    <div class="ai-console-head-actions">
      {#if aiReady && activeEngineLabel}
        <button
          type="button"
          class="console-toggle"
          class:active={showProviderSetup}
          aria-pressed={showProviderSetup}
          title={apiCopy.settingsBtn}
          onclick={() => (showProviderSetup = !showProviderSetup)}
        >
          {#if apiActive}
            <Cloud size={13} aria-hidden="true" />
          {:else}
            <Cpu size={13} aria-hidden="true" />
          {/if}
          <span>{activeEngineLabel}</span>
        </button>
      {/if}
      {#if aiReady && hasDiagnosticInput && !showProviderSetup}
        <button
          type="button"
          class="console-toggle"
          disabled={analyzing}
          onclick={() => runDiagnosis(false)}
        >
          <RefreshCw size={13} class={analyzing ? 'spin' : ''} />
          <span>{analysisHtml ? ui.reanalyzeBtn : ui.analyzeBtn}</span>
        </button>
      {/if}
      <button
        type="button"
        class="console-icon-button"
        aria-label="Close"
        onclick={onclose}
      >
        <X size={15} />
      </button>
    </div>
  </header>

  {#if checkingStatus}
    <div class="ai-console-loading" role="status">
      <LoaderCircle size={15} class="spin" />
      <span>{ui.installingModel}</span>
    </div>
  {:else if !aiReady || showProviderSetup}
    <AiModelGate
      {locale}
      compact={true}
      promptText={ui.needModel}
      downloadLabel={ui.downloadBtn}
      installingLabel={ui.installingModel}
      onready={() => {
        showProviderSetup = false;
        if (hasDiagnosticInput && !analysisHtml) {
          autoDiagnosed = true;
          void runDiagnosis(false);
        }
      }}
    />
  {:else if !hasDiagnosticInput}
    <p class="ai-console-empty">{ui.emptyLog}</p>
  {:else}
    {#if analyzing}
      <div class="ai-console-loading" role="status">
        <LoaderCircle size={16} class="spin" />
        <span>{ui.analyzing}</span>
      </div>
    {:else if errorText}
      <p class="ai-console-error" role="alert">{errorText}</p>
    {:else if analysisHtml}
      <div class="ai-console-result">
        {@html analysisHtml}
      </div>
    {/if}

    <form
      class="ai-console-followup"
      onsubmit={(event) => {
        event.preventDefault();
        void runDiagnosis(true);
      }}
    >
      <label class="ai-console-input">
        <MessageSquare size={14} />
        <input
          type="text"
          bind:value={followUp}
          placeholder={ui.askPlaceholder}
          aria-label={ui.askPlaceholder}
          disabled={analyzing}
        />
      </label>
      <button
        type="submit"
        class="console-toggle active"
        disabled={analyzing || !followUp.trim()}
      >
        <Sparkles size={13} />
        <span>{ui.askBtn}</span>
      </button>
    </form>
  {/if}
</section>

<style>
  .ai-console-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: var(--m3-surface-container-high, var(--surface-soft));
    color: var(--text);
    font-family: var(--font-sans, 'Roboto', 'Segoe UI', system-ui, sans-serif);
  }

  .ai-console-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .ai-console-title {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
  }

  .ai-console-badge {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border-radius: calc(10px * var(--ui-corner-factor, 1));
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }

  .ai-console-title h4 {
    margin: 0 0 2px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .ai-console-title p {
    margin: 0;
    font-size: 11.5px;
    color: var(--muted);
    line-height: 1.45;
  }

  .ai-console-head-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    flex-shrink: 0;
  }

  .ai-console-loading {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-radius: calc(14px * var(--ui-corner-factor, 1));
    background: var(--surface);
    font-size: 12.5px;
    color: var(--accent-dark);
  }

  .ai-console-empty,
  .ai-console-error {
    margin: 0;
    padding: 10px 14px;
    border-radius: calc(14px * var(--ui-corner-factor, 1));
    background: var(--surface);
    font-size: 12px;
    color: var(--muted);
  }

  .ai-console-error {
    color: var(--danger);
  }

  .ai-console-result {
    padding: 12px 14px;
    border-radius: calc(14px * var(--ui-corner-factor, 1));
    background: var(--surface);
    font-size: 12.5px;
    line-height: 1.55;
    max-height: 220px;
    overflow-y: auto;
  }

  .ai-console-result :global(p) {
    margin: 0 0 6px;
  }

  .ai-console-result :global(p:last-child) {
    margin-bottom: 0;
  }

  .ai-console-result :global(ul),
  .ai-console-result :global(ol) {
    margin: 4px 0 8px;
    padding-left: 18px;
  }

  .ai-console-followup {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .ai-console-input {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
  }

  .ai-console-input input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-size: 12px;
    padding: 0;
  }
</style>
