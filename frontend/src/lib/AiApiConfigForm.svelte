<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Check,
    Cloud,
    Cpu,
    Eye,
    EyeOff,
    KeyRound,
    LoaderCircle,
    Trash2,
  } from './icons';
  import type { Locale } from './i18n';
  import { aiApiSettingsText } from './ai-settings.i18n';
  import { chatError } from './local-ai.i18n';
  import {
    ai,
    AI_API_PRESETS,
    loadModels,
    saveAiApiConfig,
    testAiApiConnection,
    type AiApiPresetId,
  } from './local-ai.svelte';

  let nextFieldUid = 0;

  let {
    locale,
    showModeToggle = true,
    forceApiMode = false,
    compact = false,
    onsaved,
  }: {
    locale: Locale;
    showModeToggle?: boolean;
    forceApiMode?: boolean;
    compact?: boolean;
    onsaved?: () => void;
  } = $props();

  const uid = `ai-api-${++nextFieldUid}-${Math.random().toString(36).slice(2, 6)}`;
  const copy = $derived(aiApiSettingsText(locale));

  let mode = $state<'local' | 'api'>('local');
  let preset = $state<AiApiPresetId>('openai');
  let baseUrl = $state('https://api.openai.com/v1');
  let model = $state('gpt-4o-mini');
  let apiKeyInput = $state('');
  let clearStoredKey = $state(false);
  let showKey = $state(false);
  let hydrated = $state(false);

  let saving = $state(false);
  let testing = $state(false);
  let statusMsg = $state('');
  let statusError = $state('');

  const activeApi = $derived(ai.status?.api);
  const currentPresetInfo = $derived(
    AI_API_PRESETS.find((p) => p.id === preset) ?? AI_API_PRESETS[0]
  );
  const hasSavedKey = $derived(!!activeApi?.hasKey && !clearStoredKey);
  const effectiveMode = $derived(forceApiMode ? 'api' : mode);

  function hydrateFromStatus() {
    const api = ai.status?.api;
    if (!api) return;
    mode = forceApiMode ? 'api' : api.mode;
    preset = api.preset;
    baseUrl = api.baseUrl || currentPresetInfo.baseUrl;
    model = api.model || currentPresetInfo.model;
    clearStoredKey = false;
    hydrated = true;
  }

  onMount(async () => {
    if (!ai.status) {
      await loadModels();
    }
    hydrateFromStatus();
  });

  $effect(() => {
    if (!hydrated && ai.status?.api) {
      hydrateFromStatus();
    }
  });

  function applyPreset(id: AiApiPresetId) {
    preset = id;
    const found = AI_API_PRESETS.find((p) => p.id === id);
    if (found && id !== 'custom') {
      baseUrl = found.baseUrl;
      model = found.model;
    }
    statusMsg = '';
    statusError = '';
  }

  async function switchMode(next: 'local' | 'api') {
    mode = next;
    statusMsg = '';
    statusError = '';
    if (next === 'local' && activeApi?.mode === 'api') {
      saving = true;
      try {
        await saveAiApiConfig({
          mode: 'local',
          preset,
          baseUrl,
          model,
        });
        statusMsg = copy.savedOk;
        onsaved?.();
      } catch (err) {
        statusError = chatError(locale, String(err));
      } finally {
        saving = false;
      }
    }
  }

  async function handleSave() {
    if (saving || testing) return;
    saving = true;
    statusMsg = '';
    statusError = '';
    try {
      const apiKeyParam = clearStoredKey
        ? ''
        : apiKeyInput.trim()
          ? apiKeyInput.trim()
          : undefined;
      await saveAiApiConfig({
        mode: effectiveMode,
        preset,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        apiKey: apiKeyParam,
      });
      apiKeyInput = '';
      clearStoredKey = false;
      statusMsg = copy.savedOk;
      onsaved?.();
    } catch (err) {
      statusError = chatError(locale, String(err));
    } finally {
      saving = false;
    }
  }

  async function handleTest() {
    if (saving || testing) return;
    testing = true;
    statusMsg = '';
    statusError = '';
    try {
      const ms = await testAiApiConnection({
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        apiKey: clearStoredKey ? '' : apiKeyInput.trim() || undefined,
      });
      statusMsg = `${copy.testOk} · ${ms} ${copy.msUnit}`;
    } catch (err) {
      statusError = chatError(locale, String(err));
    } finally {
      testing = false;
    }
  }
</script>

<div class="ai-api-config" class:compact>
  {#if showModeToggle}
    <div class="ai-mode-segments" role="radiogroup" aria-label={copy.sectionTitle}>
      <button
        type="button"
        role="radio"
        aria-checked={effectiveMode === 'local'}
        class:active={effectiveMode === 'local'}
        disabled={saving}
        onclick={() => switchMode('local')}
      >
        <Cpu size={15} aria-hidden="true" />
        <span>{copy.modeLocal}</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={effectiveMode === 'api'}
        class:active={effectiveMode === 'api'}
        disabled={saving}
        onclick={() => switchMode('api')}
      >
        <Cloud size={15} aria-hidden="true" />
        <span>{copy.modeApi}</span>
      </button>
    </div>
  {/if}

  {#if effectiveMode === 'api'}
    <div class="ai-api-fields">
      <div class="ai-preset-row" role="group" aria-label={copy.presetsLabel}>
        {#each AI_API_PRESETS as item (item.id)}
          <button
            type="button"
            class="ai-preset-pill"
            class:selected={preset === item.id}
            aria-pressed={preset === item.id}
            onclick={() => applyPreset(item.id)}
          >
            {item.label}
          </button>
        {/each}
      </div>

      <div class="ai-api-grid">
        <div class="ai-field">
          <label for={`${uid}-url`}>{copy.baseUrlLabel}</label>
          <input
            id={`${uid}-url`}
            type="url"
            bind:value={baseUrl}
            placeholder={copy.baseUrlPlaceholder}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            oninput={() => {
              statusError = '';
            }}
          />
        </div>

        <div class="ai-field">
          <label for={`${uid}-model`}>{copy.modelLabel}</label>
          <input
            id={`${uid}-model`}
            type="text"
            bind:value={model}
            placeholder={copy.modelPlaceholder}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            oninput={() => {
              statusError = '';
            }}
          />
        </div>
      </div>

      <div class="ai-field">
        <div class="ai-field-head">
          <label for={`${uid}-key`}>{copy.apiKeyLabel}</label>
          {#if hasSavedKey}
            <span class="ai-key-status">
              <KeyRound size={12} aria-hidden="true" />
              <span>{copy.apiKeySaved} ({activeApi?.keyHint})</span>
              <button
                type="button"
                class="ai-clear-key"
                title={copy.apiKeyClear}
                onclick={() => {
                  clearStoredKey = true;
                  apiKeyInput = '';
                  statusMsg = '';
                }}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </span>
          {:else if !currentPresetInfo.requiresKey}
            <span class="ai-key-hint">{copy.apiKeyOptional}</span>
          {/if}
        </div>
        <div class="ai-key-input-wrap">
          <input
            id={`${uid}-key`}
            type={showKey ? 'text' : 'password'}
            bind:value={apiKeyInput}
            placeholder={hasSavedKey ? activeApi?.keyHint : copy.apiKeyPlaceholder}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            oninput={() => {
              if (apiKeyInput) clearStoredKey = false;
              statusError = '';
            }}
          />
          <button
            type="button"
            class="ai-key-toggle"
            aria-pressed={showKey}
            aria-label={showKey ? copy.hideKey : copy.showKey}
            title={showKey ? copy.hideKey : copy.showKey}
            onclick={() => (showKey = !showKey)}
          >
            {#if showKey}
              <EyeOff size={15} aria-hidden="true" />
            {:else}
              <Eye size={15} aria-hidden="true" />
            {/if}
          </button>
        </div>
      </div>

      <div class="ai-api-actions">
        <button
          type="button"
          class="primary-button compact-button"
          disabled={saving || testing || !baseUrl.trim() || !model.trim()}
          onclick={handleSave}
        >
          {#if saving}
            <LoaderCircle size={14} class="spinning" />
          {:else}
            <Check size={14} aria-hidden="true" />
          {/if}
          <span>{copy.saveBtn}</span>
        </button>

        <button
          type="button"
          class="secondary-button compact-button"
          disabled={saving || testing || !baseUrl.trim() || !model.trim()}
          onclick={handleTest}
        >
          {#if testing}
            <LoaderCircle size={14} class="spinning" />
            <span>{copy.testing}</span>
          {:else}
            <span>{copy.testBtn}</span>
          {/if}
        </button>

        {#if statusMsg}
          <span class="ai-api-status ok" role="status">{statusMsg}</span>
        {:else if statusError}
          <span class="ai-api-status err" role="alert">{statusError}</span>
        {/if}
      </div>
    </div>
  {:else if statusMsg}
    <p class="ai-api-status ok" role="status">{statusMsg}</p>
  {/if}
</div>

<style>
  .ai-api-config {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .ai-mode-segments {
    display: inline-flex;
    align-self: flex-start;
    margin-top: 4px;
    padding: 4px;
    gap: 4px;
    border-radius: calc(24px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
  }

  .ai-mode-segments button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 0 16px;
    border: 0;
    border-radius: calc(20px * var(--ui-corner-factor, 1));
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .ai-mode-segments button:hover:not(:disabled):not(.active) {
    background: color-mix(in srgb, var(--text) 6%, transparent);
    color: var(--text);
  }

  .ai-mode-segments button.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }

  .ai-mode-segments button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .ai-api-fields {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: calc(16px * var(--ui-corner-factor, 1));
    background: var(--surface-soft);
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
  }

  .compact .ai-api-fields {
    padding: 12px;
    background: var(--surface);
  }

  .ai-preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .ai-preset-pill {
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    border-radius: 999px;
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .ai-preset-pill:hover:not(.selected) {
    background: color-mix(in srgb, var(--text) 6%, transparent);
    color: var(--text);
  }

  .ai-preset-pill.selected {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    border-color: transparent;
  }

  .ai-preset-pill:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .ai-api-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
  }

  .ai-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .ai-field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ai-field label {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-soft);
  }

  .ai-field input {
    width: 100%;
    box-sizing: border-box;
    min-height: 40px;
    padding: 8px 12px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: calc(12px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    transition: border-color 140ms ease;
  }

  .compact .ai-field input {
    min-height: 36px;
    background: var(--surface-soft);
  }

  .ai-field input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    border-color: var(--accent);
  }

  .ai-key-input-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .ai-key-input-wrap input {
    flex: 1;
    min-width: 0;
  }

  .ai-key-toggle {
    display: inline-grid;
    place-items: center;
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: calc(10px * var(--ui-corner-factor, 1));
    background: var(--surface);
    color: var(--muted);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .ai-key-toggle:hover {
    background: var(--surface-soft);
    color: var(--text);
  }

  .ai-key-toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .ai-key-status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    color: var(--accent-dark);
    font-variant-numeric: tabular-nums;
  }

  .ai-key-hint {
    font-size: 11.5px;
    color: var(--muted);
  }

  .ai-clear-key {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .ai-clear-key:hover {
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 12%, transparent);
  }

  .ai-api-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 2px;
  }

  .ai-api-status {
    margin: 0;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .ai-api-status.ok {
    color: var(--accent-dark);
  }

  .ai-api-status.err {
    color: var(--danger);
  }
</style>
