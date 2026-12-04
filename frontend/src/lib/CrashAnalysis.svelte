<script lang="ts">
  import { FileSearch, LoaderCircle, TriangleAlert } from './icons';
  import { untrack } from 'svelte';
  import { getNativeApp, type NativeApp } from './native';
  import type { Locale } from './i18n';
  import {
    crashSummary,
    parseCrashAnalysis,
    type CrashAnalysis,
  } from './crash-analysis';
  import { crashDictionary } from './crash-analysis.i18n';

  let {
    sessionId,
    locale = 'en',
    native,
  }: { sessionId: string; locale?: Locale; native?: NativeApp } = $props();
  let result = $state<CrashAnalysis | null>(null);
  let busy = $state(false);
  let failed = $state(false);
  let generation = 0;
  const text = $derived(crashDictionary(locale));

  $effect(() => {
    // Track the selected session while resetting analysis outside tracking.
    void sessionId;
    untrack(() => {
      result = null;
      failed = false;
      busy = false;
    });
    return () => {
      generation++;
    };
  });

  async function analyze() {
    const desktop = native ?? getNativeApp();
    if (!desktop || busy || !sessionId) return;
    const target = sessionId;
    const current = generation;
    busy = true;
    failed = false;
    try {
      const response = await desktop.AnalyzeGameCrash(target);
      if (generation !== current || target !== sessionId) return;
      result = parseCrashAnalysis(response, target);
      failed = !result;
    } catch {
      if (generation === current && target === sessionId) failed = true;
    } finally {
      if (generation === current && target === sessionId) busy = false;
    }
  }
</script>

<div class="crash-analysis" aria-label={text.title}>
  <button
    class="analyze-button"
    onclick={analyze}
    disabled={busy || !(native ?? getNativeApp())}
  >
    {#if busy}<LoaderCircle size={15} />{:else}<FileSearch size={15} />{/if}
    {busy ? text.analyzing : text.analyze}
  </button>
  {#if failed}<p class="analysis-error" role="status">{text.failed}</p>{/if}
  {#if result}
    <div class="analysis-result" role="status">
      <div class="analysis-heading">
        <TriangleAlert size={15} /><strong>{text.title}</strong><span
          >{text.confidence[result.confidence]}</span
        >
      </div>
      <p class="analysis-summary">{crashSummary(result, locale)}</p>
      {#if result.suggestions.length}<strong class="detail-title"
          >{text.next}</strong
        >
        <ul>
          {#each result.suggestions as suggestion}<li>
              {text.suggestions[suggestion]}
            </li>{/each}
        </ul>{/if}
      {#if result.evidence.length}<details>
          <summary>{text.evidence}</summary
          >{#each result.evidence as line}<pre>{line}</pre>{/each}
        </details>{/if}
      {#if result.truncated}<p class="analysis-note">{text.partial}</p>{/if}
      <p class="analysis-note">{text.local}</p>
    </div>
  {/if}
</div>

<style>
  .crash-analysis {
    display: grid;
    gap: 8px;
    flex: none;
    min-width: 0;
  }
  .analyze-button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    justify-self: start;
    border: 1px solid var(--accent-border);
    border-radius: 8px;
    padding: 7px 10px;
    color: var(--accent-dark);
    background: var(--accent-light);
    cursor: pointer;
    font: inherit;
    font-size: 11px;
  }
  .analyze-button:hover:not(:disabled) {
    filter: brightness(1.03);
  }
  .analyze-button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .analyze-button:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: 2px;
  }
  .analysis-result {
    border: 1px solid var(--accent-border);
    border-radius: 9px;
    background: var(--surface-floating-soft);
    padding: 12px;
    max-height: 260px;
    overflow: auto;
    font-size: 11px;
    line-height: 1.5;
    color: var(--text);
  }
  .analysis-heading {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    color: var(--accent-dark);
  }
  .analysis-heading span {
    color: var(--muted);
    font-size: 10px;
    margin-left: auto;
  }
  .analysis-summary {
    margin: 8px 0;
  }
  .detail-title {
    font-size: 10px;
  }
  ul {
    padding-left: 18px;
    margin: 4px 0 9px;
  }
  li + li {
    margin-top: 4px;
  }
  details {
    margin: 8px 0;
  }
  summary {
    cursor: pointer;
    color: var(--text-soft);
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font:
      10px/1.5 Consolas,
      monospace;
    margin: 5px 0;
    padding: 7px;
    border-radius: 5px;
    background: var(--surface-floating);
  }
  .analysis-note {
    font-size: 10px;
    color: var(--muted);
    margin: 6px 0 0;
  }
  .analysis-error {
    font-size: 11px;
    color: var(--danger);
    margin: 0;
  }
</style>
