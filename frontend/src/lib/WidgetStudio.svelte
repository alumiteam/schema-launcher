<script lang="ts">
  import {
    AlertCircle,
    BookOpen,
    Check,
    CheckCircle2,
    Code2,
    Copy,
    Monitor,
    Moon,
    Pause,
    Play,
    Plus,
    RotateCcw,
    Sun,
    Upload,
    X,
  } from './icons';
  import { copyDesktopText } from './desktop-runtime';
  import type { Locale } from './i18n';
  import SchemaWidgetView from './SchemaWidgetView.svelte';
  import {
    compileSchemaWidget,
    MAX_SCHEMA_SOURCE_BYTES,
    SCHEMA_XAML_EXAMPLES,
    type SchemaExample,
  } from './schema-xaml';
  import { themeVariables } from './theme';

  import { STUDIO_I18N } from './widget-studio.i18n';
  import CustomSelect from './CustomSelect.svelte';

  let {
    locale = 'en',
    theme = 'light',
    accentColor = '#b55342',
    isStandaloneWindow = false,
    onaddwidget,
    onclose,
  }: {
    locale?: Locale;
    theme?: 'light' | 'dark';
    accentColor?: string;
    isStandaloneWindow?: boolean;
    onaddwidget?: (payload: {
      title: string;
      content: string;
    }) => Promise<void> | void;
    onclose?: () => void;
  } = $props();

  const copy = $derived(STUDIO_I18N[locale] ?? STUDIO_I18N.en);

  let leftTab = $state<'code' | 'docs'>('code');
  let activeExampleId = $state<string>(SCHEMA_XAML_EXAMPLES[0].id);
  let code = $state<string>(SCHEMA_XAML_EXAMPLES[0].code);
  let previewWidth = $state<340 | 420 | 560>(420);
  let previewTheme = $state<'sync' | 'light' | 'dark'>('sync');
  let pausedPreview = $state(false);
  let resetToken = $state(0);
  let copied = $state(false);
  let copiedDocIdx = $state<number | null>(null);
  let importError = $state('');
  let adding = $state(false);
  let addDone = $state(false);
  let addError = $state('');
  let fileInputEl = $state<HTMLInputElement>();

  const activeExample = $derived(
    SCHEMA_XAML_EXAMPLES.find((ex) => ex.id === activeExampleId) ??
      SCHEMA_XAML_EXAMPLES[0]
  );

  const compiled = $derived(compileSchemaWidget(code));
  const byteCount = $derived(new TextEncoder().encode(code).length);
  const byteKb = $derived((byteCount / 1024).toFixed(1));
  const maxKb = Math.round(MAX_SCHEMA_SOURCE_BYTES / 1024);

  const effectiveTheme = $derived<'light' | 'dark'>(
    previewTheme === 'sync' ? theme : previewTheme
  );

  const canvasThemeStyle = $derived(
    previewTheme === 'sync'
      ? ''
      : themeVariables({ theme: previewTheme, accentColor })
  );

  const previewTitle = $derived(
    compiled.ok ? compiled.widget.title : copy.invalidTitle
  );

  function selectExample(ex: SchemaExample) {
    activeExampleId = ex.id;
    code = ex.code;
    leftTab = 'code';
    importError = '';
    addError = '';
    addDone = false;
    resetToken += 1;
  }

  function resetCurrentExample() {
    code = activeExample.code;
    importError = '';
    addError = '';
    addDone = false;
    resetToken += 1;
  }

  async function copyCodeToClipboard() {
    await copyDesktopText(code);
    copied = true;
    window.setTimeout(() => {
      copied = false;
    }, 1800);
  }

  async function copyDocSnippet(snippet: string, idx: number) {
    await copyDesktopText(snippet);
    copiedDocIdx = idx;
    window.setTimeout(() => {
      if (copiedDocIdx === idx) copiedDocIdx = null;
    }, 1600);
  }

  function handleImportFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    importError = '';
    addError = '';
    addDone = false;
    if (!file) return;
    if (file.size > MAX_SCHEMA_SOURCE_BYTES) {
      importError = copy.fileTooLarge;
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        importError = copy.readFailed;
        return;
      }
      code = reader.result;
      leftTab = 'code';
      resetToken += 1;
    };
    reader.onerror = () => {
      importError = copy.readFailed;
    };
    reader.readAsText(file);
  }

  function handleEditorKeydown(event: KeyboardEvent) {
    if (
      event.key !== 'Tab' ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.currentTarget as HTMLTextAreaElement;
    event.preventDefault();
    const start = target.selectionStart;
    const end = target.selectionEnd;
    code = `${code.slice(0, start)}  ${code.slice(end)}`;
    queueMicrotask(() => {
      target.selectionStart = start + 2;
      target.selectionEnd = start + 2;
    });
  }

  async function handleAddWidget() {
    if (!compiled.ok || !onaddwidget || adding) return;
    adding = true;
    addError = '';
    addDone = false;
    try {
      await onaddwidget({
        title: compiled.widget.title,
        content: code,
      });
      addDone = true;
      window.setTimeout(() => {
        addDone = false;
      }, 2200);
    } catch (err) {
      addError =
        err instanceof Error && err.message ? err.message
          : typeof err === 'string' && err ? err : copy.addFailed;
    } finally {
      adding = false;
    }
  }
</script>

<div class="widget-studio" class:standalone={isStandaloneWindow}>
  <header class="studio-header">
    <div class="studio-title-group">
      <div class="studio-title-line">
        <h2>{copy.heading}</h2>
      </div>
      <p>{copy.subheading}</p>
    </div>

    <div class="studio-header-actions">
      {#if onaddwidget}
        <button
          type="button"
          class="primary-button studio-primary-btn"
          disabled={!compiled.ok || adding}
          onclick={handleAddWidget}
        >
          {#if addDone}
            <Check size={15} aria-hidden="true" />
            <span>{copy.addedToLauncher}</span>
          {:else}
            <Plus size={15} aria-hidden="true" />
            <span>{copy.addToLauncher}</span>
          {/if}
        </button>
      {/if}

      {#if !isStandaloneWindow && onclose}
        <button
          type="button"
          class="studio-close-btn"
          onclick={onclose}
          aria-label={copy.close}
          title={copy.close}
        >
          <X size={16} aria-hidden="true" />
        </button>
      {/if}
    </div>
  </header>

  <div class="studio-split">
    <section class="studio-pane studio-editor-pane">
      <div class="studio-pane-top">
        <div class="studio-segmented" role="group" aria-label={copy.heading}>
          <button
            type="button"
            class="studio-seg-btn"
            class:active={leftTab === 'code'}
            aria-pressed={leftTab === 'code'}
            onclick={() => (leftTab = 'code')}
          >
            <Code2 size={14} aria-hidden="true" />
            <span>{copy.modeCode}</span>
          </button>
          <button
            type="button"
            class="studio-seg-btn studio-docs-toggle"
            class:active={leftTab === 'docs'}
            aria-pressed={leftTab === 'docs'}
            onclick={() => (leftTab = 'docs')}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>{copy.modeDocs}</span>
          </button>
        </div>

        {#if leftTab === 'code'}
          <div class="studio-toolbar-actions">
            <input
              type="file"
              accept=".sxml,.xaml,.xml"
              class="sr-only-input"
              bind:this={fileInputEl}
              onchange={handleImportFile}
            />
            <button
              type="button"
              class="studio-tonal-btn"
              onclick={() => fileInputEl?.click()}
            >
              <Upload size={14} aria-hidden="true" />
              <span>{copy.importFile}</span>
            </button>
            <button
              type="button"
              class="studio-tonal-btn"
              onclick={resetCurrentExample}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{copy.resetExample}</span>
            </button>
            <button
              type="button"
              class="studio-tonal-btn"
              onclick={copyCodeToClipboard}
            >
              {#if copied}
                <Check size={14} aria-hidden="true" />
                <span>{copy.copied}</span>
              {:else}
                <Copy size={14} aria-hidden="true" />
                <span>{copy.copyCode}</span>
              {/if}
            </button>
          </div>
        {/if}
      </div>

      {#if leftTab === 'code'}
        <div class="studio-examples-row" aria-label={copy.examplesLabel}>
          <CustomSelect
            label={copy.examplesLabel}
            value={activeExampleId}
            options={SCHEMA_XAML_EXAMPLES.map((example) => ({
              value: example.id,
              label: example.titles[locale] ?? example.titles.en,
            }))}
            onchange={(id) => {
              const example = SCHEMA_XAML_EXAMPLES.find((item) => item.id === id);
              if (example) selectExample(example);
            }}
          />
          <span class="studio-example-file">{activeExample.filename}</span>
        </div>

        <textarea
          class="studio-code-editor"
          bind:value={code}
          spellcheck={false}
          autocomplete="off"
          aria-label={copy.codeLabel}
          onkeydown={handleEditorKeydown}
        ></textarea>

        <div class="studio-status-strip">
          {#if addError}
            <span class="studio-status invalid" role="status">{addError}</span>
          {:else if importError}
            <span class="studio-status invalid" role="status">
              <AlertCircle size={14} aria-hidden="true" />
              <span>{importError}</span>
            </span>
          {:else if compiled.ok}
            <span class="studio-status valid" role="status">
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{copy.sandboxOk(compiled.widget.nodeCount)}</span>
            </span>
          {:else}
            <span class="studio-status invalid" role="status">
              <AlertCircle size={14} aria-hidden="true" />
              <span>
                {copy.errorAt(compiled.error.line, compiled.error.column)} —
                {compiled.error.message}
              </span>
            </span>
          {/if}

          <span class="studio-bytes">{byteKb} / {maxKb} KB</span>
        </div>
      {:else}
        <div class="studio-docs-scroll">
          {#each copy.docs as section, idx (section.title)}
            <article class="studio-doc-card">
              <div class="studio-doc-head">
                <div>
                  <h3>{section.title}</h3>
                  <p>{section.summary}</p>
                </div>
                <button
                  type="button"
                  class="studio-tonal-btn compact"
                  onclick={() => copyDocSnippet(section.snippet, idx)}
                  title={copy.copySnippet}
                >
                  {#if copiedDocIdx === idx}
                    <Check size={13} aria-hidden="true" />
                    <span>{copy.copied}</span>
                  {:else}
                    <Copy size={13} aria-hidden="true" />
                    <span>{copy.copySnippet}</span>
                  {/if}
                </button>
              </div>
              <ul class="studio-doc-list">
                {#each section.items as line}
                  <li><code>{line}</code></li>
                {/each}
              </ul>
              <pre class="studio-doc-pre"><code>{section.snippet}</code></pre>
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <section class="studio-pane studio-preview-pane">
      <div class="studio-pane-top">
        <span class="studio-pane-label">{copy.previewLabel}</span>

        <div class="studio-control-groups">
          <div class="studio-segmented" role="group" aria-label={copy.widthLabel}>
            {#each [340, 420, 560] as widthOpt (widthOpt)}
              <button
                type="button"
                class="studio-seg-btn compact"
                class:active={previewWidth === widthOpt}
                aria-pressed={previewWidth === widthOpt}
                onclick={() => (previewWidth = widthOpt as 340 | 420 | 560)}
              >
                {widthOpt}px
              </button>
            {/each}
          </div>

          <div class="studio-segmented" role="group" aria-label={copy.themeSync}>
            <button
              type="button"
              class="studio-seg-btn compact"
              class:active={previewTheme === 'sync'}
              aria-pressed={previewTheme === 'sync'}
              onclick={() => (previewTheme = 'sync')}
              title={copy.themeSync}
            >
              <Monitor size={13} aria-hidden="true" />
              <span>{copy.themeSync}</span>
            </button>
            <button
              type="button"
              class="studio-seg-btn compact"
              class:active={previewTheme === 'light'}
              aria-pressed={previewTheme === 'light'}
              onclick={() => (previewTheme = 'light')}
              title={copy.themeLight}
              aria-label={copy.themeLight}
            >
              <Sun size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              class="studio-seg-btn compact"
              class:active={previewTheme === 'dark'}
              aria-pressed={previewTheme === 'dark'}
              onclick={() => (previewTheme = 'dark')}
              title={copy.themeDark}
              aria-label={copy.themeDark}
            >
              <Moon size={13} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            class="studio-tonal-btn"
            class:active={pausedPreview}
            aria-pressed={pausedPreview}
            onclick={() => (pausedPreview = !pausedPreview)}
          >
            {#if pausedPreview}
              <Play size={13} aria-hidden="true" />
              <span>{copy.standbyOn}</span>
            {:else}
              <Pause size={13} aria-hidden="true" />
              <span>{copy.standbyOff}</span>
            {/if}
          </button>
        </div>
      </div>

      <div
        class="studio-launcher-canvas"
        data-theme={effectiveTheme}
        style={canvasThemeStyle}
      >
        <article
          class="workspace-window studio-preview-window"
          style:width="{previewWidth}px"
        >
          <header class="workspace-window-header">
            <Code2 size={15} aria-hidden="true" />
            <span class="workspace-window-title">{previewTitle}</span>
            <button
              type="button"
              class="studio-window-action"
              onclick={() => (resetToken += 1)}
              title={copy.resetState}
              aria-label={copy.resetState}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          </header>

          <div class="workspace-widget-body studio-preview-body">
            <SchemaWidgetView
              source={code}
              compilation={compiled}
              paused={pausedPreview}
              pausedLabel={copy.pausedPreviewText}
              {resetToken}
            />
          </div>
        </article>
      </div>
    </section>
  </div>
</div>

<style>
  .widget-studio {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 16px 20px 20px;
    box-sizing: border-box;
    color: var(--text);
    background: var(--m3-surface-container-low, var(--surface));
  }
  .widget-studio.standalone {
    padding: 12px 20px 20px;
    background: transparent;
  }

  .studio-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-shrink: 0;
  }
  .studio-title-group {
    min-width: 0;
  }
  .studio-title-line {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .studio-title-group h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.3px;
    color: var(--text);
  }
  .studio-title-group p {
    margin: 3px 0 0;
    font-size: 12px;
    color: var(--muted);
  }

  .studio-header-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
  }
  .studio-primary-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 40px;
    padding: 0 18px;
    border: 0;
    border-radius: var(--m3-shape-small, 12px);
    background: var(--accent);
    color: var(--accent-contrast, #ffffff);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: none;
    transition: background-color 140ms ease, opacity 140ms ease;
  }
  .studio-primary-btn:hover:not(:disabled) {
    background: var(--accent-hover, var(--accent));
  }
  .studio-primary-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  .studio-close-btn {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 0;
    background: var(--surface-soft);
    color: var(--text-soft);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: none;
  }
  .studio-close-btn:hover {
    background: var(--m3-primary-container, var(--accent-soft));
    color: var(--m3-on-primary-container, var(--text));
  }

  .studio-split {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
    gap: 12px;
  }
  .studio-pane {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    min-height: 0;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: var(--m3-shape-medium, 20px);
    background: var(--surface);
    box-shadow: none;
  }

  .studio-pane-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    flex-shrink: 0;
  }
  .studio-pane-label {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-soft);
    padding-left: 4px;
  }

  .studio-segmented {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    border: 0;
    border-radius: var(--m3-shape-medium, 20px);
    background: var(--surface-soft);
  }
  .studio-seg-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--m3-shape-small, 12px);
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: 12.5px;
    font-weight: 550;
    white-space: nowrap;
    flex-shrink: 0;
    cursor: pointer;
    box-shadow: none;
  }
  .studio-seg-btn.compact {
    height: 28px;
    padding: 0 10px;
    font-size: 12px;
  }
  .studio-seg-btn.active {
    background: var(--m3-primary-container, var(--accent-soft));
    color: var(--m3-on-primary-container, var(--accent-dark));
    font-weight: 600;
  }

  .studio-toolbar-actions,
  .studio-control-groups {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .sr-only-input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .studio-tonal-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 13px;
    border: 0;
    border-radius: var(--m3-shape-small, 12px);
    background: var(--surface-soft);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    font-weight: 550;
    white-space: nowrap;
    flex-shrink: 0;
    cursor: pointer;
    box-shadow: none;
  }
  .studio-tonal-btn.compact {
    height: 30px;
    padding: 0 11px;
  }
  .studio-tonal-btn:hover,
  .studio-tonal-btn.active {
    background: var(--m3-primary-container, var(--accent-soft));
    color: var(--m3-on-primary-container, var(--accent-dark));
  }

  .studio-examples-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    flex-shrink: 0;
  }
  .studio-examples-row :global(.custom-select) { width: min(100%, 240px); }
  .studio-example-file {
    margin-left: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: var(--muted);
  }

  .studio-code-editor {
    flex: 1 1 auto;
    min-height: 120px;
    width: 100%;
    box-sizing: border-box;
    resize: none;
    padding: 14px 16px;
    border: 1px solid var(--border-soft);
    border-radius: var(--m3-shape-small, 12px);
    background: var(--m3-surface-container-lowest, var(--surface));
    color: var(--text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12.5px;
    line-height: 1.55;
    tab-size: 2;
  }
  .studio-code-editor:focus-visible {
    outline: 2px solid var(--accent-dark, var(--accent));
    outline-offset: -2px;
  }

  .studio-status-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 4px;
    font-size: 12px;
    flex-shrink: 0;
  }
  .studio-status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .studio-status.valid {
    color: var(--accent-dark, var(--accent));
  }
  .studio-status.invalid {
    color: var(--danger, #dc2626);
  }
  .studio-bytes {
    flex-shrink: 0;
    font-size: 11px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  .studio-docs-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .studio-doc-card {
    padding: 14px 16px;
    border-radius: var(--m3-shape-small, 12px);
    background: var(--m3-surface-container-lowest, var(--surface));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .studio-doc-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }
  .studio-doc-head > div {
    min-width: 0;
  }
  .studio-doc-head h3 {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
  }
  .studio-doc-head p {
    margin: 3px 0 0;
    font-size: 12px;
    color: var(--muted);
  }
  .studio-doc-list {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--text-soft);
  }
  .studio-doc-list code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    word-break: break-word;
  }
  .studio-doc-pre {
    margin: 0;
    padding: 10px 12px;
    border-radius: 14px;
    background: var(--m3-surface-container-low, var(--surface-soft));
    color: var(--text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.45;
    overflow-x: auto;
  }

  .studio-launcher-canvas {
    flex: 1 1 auto;
    min-height: 160px;
    border: 1px solid var(--border-soft);
    border-radius: var(--m3-shape-small, 12px);
    background: var(--page);
    color: var(--text);
    padding: 16px 12px;
    overflow: auto;
    box-sizing: border-box;
  }
  .studio-preview-window {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border);
    border-radius: var(--m3-shape-medium, 20px);
    background: var(--surface-soft);
    box-shadow: none;
    overflow: hidden;
    margin-inline: auto;
  }
  .studio-preview-window .workspace-window-header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border-soft);
    background: var(--surface);
    color: var(--text-soft);
    font-size: 15px;
  }
  .studio-preview-window .workspace-window-title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--text);
  }
  .studio-window-action {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 0;
    background: var(--surface-soft);
    color: var(--text-soft);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .studio-window-action:hover {
    background: var(--m3-primary-container, var(--accent-soft));
    color: var(--m3-on-primary-container, var(--accent-dark));
  }
  .studio-preview-body {
    padding: 0 6px 6px;
  }

  @media (max-width: 760px) {
    .widget-studio { overflow-y: auto; }
    .studio-split {
      grid-template-columns: minmax(0, 1fr);
      grid-auto-rows: minmax(360px, auto);
    }
  }
</style>
