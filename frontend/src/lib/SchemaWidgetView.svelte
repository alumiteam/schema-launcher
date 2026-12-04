<script lang="ts">
  import { untrack } from 'svelte';
  import { AlertCircle, Code2 } from './icons';
  import SchemaNodeView from './SchemaNodeView.svelte';
  import {
    compileSchemaWidget,
    createInitialSchemaState,
    type SchemaCompileResult,
    type SchemaStateValues,
  } from './schema-xaml';

  let {
    source,
    compilation,
    paused = false,
    pausedLabel = 'Schema widget paused',
    resetToken = 0,
    onerror,
  }: {
    source: string;
    compilation?: SchemaCompileResult;
    paused?: boolean;
    pausedLabel?: string;
    resetToken?: number;
    onerror?: (message: string) => void;
  } = $props();

  const compiled = $derived(compilation ?? compileSchemaWidget(source));

  let editedVersion = $state('');
  let editedState = $state<SchemaStateValues>(Object.create(null));
  const versionKey = $derived(`${resetToken}\0${source}`);

  const activeState = $derived.by(() => {
    if (!compiled.ok) return Object.create(null) as SchemaStateValues;
    if (editedVersion === versionKey) return editedState;
    return createInitialSchemaState(compiled.widget);
  });

  $effect(() => {
    const res = compiled;
    untrack(() => {
      onerror?.(res.ok ? '' : res.error.message);
    });
  });
</script>

{#if paused}
  <div class="sx-standby">
    <Code2 size={24} aria-hidden="true" />
    <p>{pausedLabel}</p>
  </div>
{:else if !compiled.ok}
  <div class="sx-error" role="status">
    <AlertCircle size={18} aria-hidden="true" />
    <div>
      <strong>Schema XAML</strong>
      <p>
        {#if compiled.error.line}
          {compiled.error.line}:{compiled.error.column ?? 1} —
        {/if}
        {compiled.error.message}
      </p>
    </div>
  </div>
{:else}
  <div class="sx-root" style:padding="{compiled.widget.padding}px">
    {#if compiled.widget.subtitle}
      <p class="sx-widget-subtitle">{compiled.widget.subtitle}</p>
    {/if}
    {#each compiled.widget.children as node}
      <SchemaNodeView
        {node}
        widget={compiled.widget}
        stateMap={activeState}
        onstatechange={(next) => {
          editedVersion = versionKey;
          editedState = next;
        }}
      />
    {/each}
  </div>
{/if}

<style>
  .sx-root {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    box-sizing: border-box;
    contain: content;
  }
  .sx-widget-subtitle {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
    letter-spacing: 0.01em;
  }
  .sx-standby {
    min-height: 150px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 16px;
    text-align: center;
    color: var(--muted);
    font-size: 13px;
  }
  .sx-standby p {
    margin: 0;
  }
  .sx-error {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    margin: 8px;
    border-radius: var(--m3-shape-medium, 14px);
    background: var(--danger-surface);
    border: 1px solid var(--danger-border);
    color: var(--danger);
    font-size: 12px;
  }
  .sx-error strong {
    display: block;
    margin-bottom: 2px;
  }
  .sx-error p {
    margin: 0;
    line-height: 1.45;
  }
</style>
