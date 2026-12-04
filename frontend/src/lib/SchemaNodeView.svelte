<script lang="ts">
  import CustomSelect from './CustomSelect.svelte';
  import Self from './SchemaNodeView.svelte';
  import {
    applySchemaButtonAction,
    evaluateSchemaExpression,
    interpolateSchemaText,
    resolveSchemaTone,
    type CompiledSchemaWidget,
    type SchemaNode,
    type SchemaPrimitive,
    type SchemaStateValues,
  } from './schema-xaml';

  let {
    node,
    widget,
    stateMap,
    onstatechange,
  }: {
    node: SchemaNode;
    widget: CompiledSchemaWidget;
    stateMap: SchemaStateValues;
    onstatechange: (next: SchemaStateValues) => void;
  } = $props();

  function setVar(name: string, value: SchemaPrimitive) {
    const next: SchemaStateValues = Object.assign(Object.create(null), stateMap);
    next[name] = value;
    onstatechange(next);
  }

  function safeNumberExpr(expr: string, fallback: number): number {
    try {
      const val = Number(evaluateSchemaExpression(expr, stateMap));
      return Number.isFinite(val) ? val : fallback;
    } catch {
      return fallback;
    }
  }

  function safeBoolExpr(expr: string, fallback = false): boolean {
    if (!expr) return fallback;
    try {
      return Boolean(evaluateSchemaExpression(expr, stateMap));
    } catch {
      return fallback;
    }
  }

  function handleTabKeydown(
    event: KeyboardEvent,
    tabs: { id: string }[],
    currentIndex: number,
    bindVar: string
  ) {
    let target = -1;
    if (event.key === 'ArrowRight') target = (currentIndex + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') target = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = tabs.length - 1;
    if (target < 0) return;
    event.preventDefault();
    setVar(bindVar, tabs[target].id);
    const list = (event.currentTarget as HTMLElement)?.closest('[role="tablist"]');
    const btn = list?.querySelectorAll<HTMLElement>('[role="tab"]')[target];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
</script>

{#if node.kind === 'Stack'}
  <div
    class="sx-stack align-{node.align}"
    style:--sx-gap="{node.spacing}px"
    style:--sx-pad="{node.padding}px"
  >
    {#each node.children as child}
      <Self node={child} {widget} {stateMap} {onstatechange} />
    {/each}
  </div>
{:else if node.kind === 'Row'}
  <div
    class="sx-row justify-{node.justify} align-{node.align}"
    class:no-wrap={!node.wrap}
    style:--sx-gap="{node.spacing}px"
  >
    {#each node.children as child}
      <Self node={child} {widget} {stateMap} {onstatechange} />
    {/each}
  </div>
{:else if node.kind === 'Grid'}
  <div
    class="sx-grid"
    style:--sx-cols={node.columns}
    style:--sx-gap="{node.spacing}px"
  >
    {#each node.children as child}
      <Self node={child} {widget} {stateMap} {onstatechange} />
    {/each}
  </div>
{:else if node.kind === 'Card'}
  <div
    class="sx-card variant-{node.variant}"
    style:--sx-pad="{node.padding}px"
  >
    {#each node.children as child}
      <Self node={child} {widget} {stateMap} {onstatechange} />
    {/each}
  </div>
{:else if node.kind === 'Text'}
  {@const tone = resolveSchemaTone(node.tone, ['default', 'accent', 'danger'] as const, 'default', stateMap)}
  <p class="sx-text var-{node.variant} align-{node.align} tone-{tone}">
    {interpolateSchemaText(node.text, stateMap)}
  </p>
{:else if node.kind === 'Badge'}
  {@const tone = resolveSchemaTone(node.tone, ['neutral', 'accent', 'success', 'danger'] as const, 'accent', stateMap)}
  <span class="sx-badge tone-{tone}">
    {interpolateSchemaText(node.text, stateMap)}
  </span>
{:else if node.kind === 'KeyValue'}
  <div class="sx-kv">
    <span class="sx-kv-label">{interpolateSchemaText(node.label, stateMap)}</span>
    <strong class="sx-kv-value">{interpolateSchemaText(node.value, stateMap)}</strong>
  </div>
{:else if node.kind === 'Progress'}
  {@const currentVal = safeNumberExpr(node.valueExpr, 0)}
  {@const maxVal = Math.max(0.0001, safeNumberExpr(node.maxExpr, 100))}
  {@const pct = Math.min(100, Math.max(0, (currentVal / maxVal) * 100))}
  <div class="sx-progress">
    {#if node.label || node.showValue}
      <div class="sx-progress-head">
        <span>{interpolateSchemaText(node.label, stateMap)}</span>
        {#if node.showValue}
          <span class="sx-progress-num">{Math.round(currentVal * 100) / 100} / {Math.round(maxVal * 100) / 100}</span>
        {/if}
      </div>
    {/if}
    <div
      class="sx-progress-track"
      role="progressbar"
      aria-valuenow={currentVal}
      aria-valuemin={0}
      aria-valuemax={maxVal}
    >
      <div class="sx-progress-fill" style:width="{pct}%"></div>
    </div>
  </div>
{:else if node.kind === 'Divider'}
  <hr class="sx-divider" />
{:else if node.kind === 'Button'}
  {@const disabled = safeBoolExpr(node.disabledExpr, false)}
  <button
    type="button"
    class="sx-btn variant-{node.variant}"
    {disabled}
    onclick={() => onstatechange(applySchemaButtonAction(node, stateMap, widget))}
  >
    {interpolateSchemaText(node.label, stateMap)}
  </button>
{:else if node.kind === 'Switch'}
  <label class="sx-switch">
    <span>{interpolateSchemaText(node.label, stateMap)}</span>
    <input
      type="checkbox"
      role="switch"
      checked={Boolean(stateMap[node.bind])}
      onchange={(e) => setVar(node.bind, (e.currentTarget as HTMLInputElement).checked)}
    />
  </label>
{:else if node.kind === 'Input'}
  <label class="field sx-field">
    {#if node.label}
      <span>{interpolateSchemaText(node.label, stateMap)}</span>
    {/if}
    <input
      type="text"
      value={String(stateMap[node.bind] ?? '')}
      placeholder={node.placeholder}
      maxlength={node.maxLength}
      oninput={(e) => setVar(node.bind, (e.currentTarget as HTMLInputElement).value)}
    />
  </label>
{:else if node.kind === 'Slider'}
  {@const current = Number(stateMap[node.bind] ?? node.min)}
  <label class="sx-field">
    <div class="sx-slider-head">
      <span>{interpolateSchemaText(node.label, stateMap)}</span>
      <strong>{current}{node.unit ? ` ${node.unit}` : ''}</strong>
    </div>
    <input
      type="range"
      min={node.min}
      max={node.max}
      step={node.step}
      value={current}
      style={`--range-progress:${node.max > node.min ? Math.min(100, Math.max(0, ((current - node.min) / (node.max - node.min)) * 100)) : 0}%`}
      oninput={(e) => setVar(node.bind, Number((e.currentTarget as HTMLInputElement).value))}
    />
  </label>
{:else if node.kind === 'Select'}
  {@const label = node.label ? interpolateSchemaText(node.label, stateMap) : ''}
  <div class="sx-field">
    {#if label}<span>{label}</span>{/if}
    <CustomSelect
      label={label || node.bind}
      options={node.options}
      value={String(stateMap[node.bind] ?? node.options[0]?.value ?? '')}
      onchange={(value) => setVar(node.bind, value)}
    />
  </div>
{:else if node.kind === 'If'}
  {#if safeBoolExpr(node.conditionExpr, false)}
    {#each node.children as child}
      <Self node={child} {widget} {stateMap} {onstatechange} />
    {/each}
  {/if}
{:else if node.kind === 'Tabs'}
  {@const activeId = String(stateMap[node.bind] ?? node.tabs[0]?.id ?? '')}
  <div class="sx-tabs">
    <div class="sx-tablist" role="tablist" aria-label={widget.title}>
      {#each node.tabs as tab, index (tab.id)}
        {@const selected = activeId === tab.id || (!node.tabs.some((t) => t.id === activeId) && index === 0)}
        <button
          type="button"
          role="tab"
          class="sx-tab"
          aria-selected={selected}
          tabindex={selected ? 0 : -1}
          onclick={() => setVar(node.bind, tab.id)}
          onkeydown={(e) => handleTabKeydown(e, node.tabs, index, node.bind)}
        >
          {interpolateSchemaText(tab.label, stateMap)}
        </button>
      {/each}
    </div>
    {#each node.tabs as tab, index (tab.id)}
      {@const selected = activeId === tab.id || (!node.tabs.some((t) => t.id === activeId) && index === 0)}
      <div class="sx-tabpanel" role="tabpanel" hidden={!selected} tabindex={selected ? 0 : undefined}>
        <div class="sx-tabpanel-inner">
          {#each tab.children as child}
            <Self node={child} {widget} {stateMap} {onstatechange} />
          {/each}
        </div>
      </div>
    {/each}
  </div>
{/if}

<style>
  .sx-stack {
    display: flex;
    flex-direction: column;
    gap: var(--sx-gap, 10px);
    padding: var(--sx-pad, 0);
    min-width: 0;
  }
  .sx-stack.align-start { align-items: flex-start; }
  .sx-stack.align-center { align-items: center; }
  .sx-stack.align-end { align-items: flex-end; }
  .sx-stack.align-stretch { align-items: stretch; }

  .sx-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sx-gap, 8px);
    min-width: 0;
  }
  .sx-row.no-wrap { flex-wrap: nowrap; }
  .sx-row.justify-between { justify-content: space-between; }
  .sx-row.justify-center { justify-content: center; }
  .sx-row.justify-end { justify-content: flex-end; }
  .sx-row.justify-start { justify-content: flex-start; }
  .sx-row.align-start { align-items: flex-start; }
  .sx-row.align-center { align-items: center; }
  .sx-row.align-end { align-items: flex-end; }
  .sx-row.align-stretch { align-items: stretch; }

  .sx-grid {
    display: grid;
    grid-template-columns: repeat(var(--sx-cols, 2), minmax(0, 1fr));
    gap: var(--sx-gap, 8px);
    min-width: 0;
  }

  .sx-card {
    padding: var(--sx-pad, 12px);
    border-radius: var(--m3-shape-medium, 16px);
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    min-width: 0;
  }
  .sx-card.variant-soft {
    background: var(--m3-surface-container, var(--surface-soft));
  }
  .sx-card.variant-surface {
    background: var(--m3-surface-container-low, var(--surface));
  }
  .sx-card.variant-accent {
    background: var(--accent-light);
    border-color: var(--accent-border);
  }

  .sx-text {
    margin: 0;
    color: var(--text);
    line-height: 1.45;
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .sx-text.var-title {
    font-size: 14px;
    font-weight: 650;
    letter-spacing: -0.01em;
  }
  .sx-text.var-subtitle {
    font-size: 13px;
    font-weight: 600;
  }
  .sx-text.var-muted {
    font-size: 12px;
    color: var(--muted);
  }
  .sx-text.var-mono {
    font-family: ui-monospace, 'Cascadia Code', monospace;
    font-size: 12px;
  }
  .sx-text.var-stat {
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }
  .sx-text.align-center { text-align: center; }
  .sx-text.align-right { text-align: right; }
  .sx-text.tone-accent { color: var(--accent-dark); }
  .sx-text.tone-danger { color: var(--danger); }

  .sx-badge {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: var(--m3-shape-full, 9999px);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .sx-badge.tone-neutral {
    background: var(--m3-surface-container-high, var(--surface-soft));
    color: var(--text-soft);
  }
  .sx-badge.tone-accent {
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .sx-badge.tone-success {
    background: color-mix(in srgb, #22c55e 18%, transparent);
    color: #4ade80;
    border: 1px solid color-mix(in srgb, #22c55e 35%, transparent);
  }
  .sx-badge.tone-danger {
    background: var(--danger-surface);
    color: var(--danger);
    border: 1px solid var(--danger-border);
  }

  .sx-kv {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }
  .sx-kv-label {
    font-size: 12px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sx-kv-value {
    font-size: 13px;
    font-weight: 650;
    color: var(--text);
    white-space: nowrap;
  }

  .sx-progress {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .sx-progress-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    color: var(--text-soft);
    gap: 8px;
  }
  .sx-progress-num {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    color: var(--text);
  }
  .sx-progress-track {
    height: 8px;
    border-radius: 999px;
    background: var(--m3-surface-container-highest, var(--surface-soft));
    overflow: hidden;
  }
  .sx-progress-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--accent);
    transition: width 180ms ease;
  }

  .sx-divider {
    margin: 2px 0;
    border: 0;
    border-top: 1px solid var(--m3-outline-variant, var(--border-soft));
  }

  .sx-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 32px;
    padding: 6px 14px;
    border-radius: var(--m3-shape-full, 9999px);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid transparent;
    transition: background-color 140ms ease, opacity 140ms ease, transform 80ms ease;
  }
  .sx-btn:active:not(:disabled) { transform: scale(0.98); }
  .sx-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .sx-btn.variant-primary {
    background: var(--accent);
    color: var(--accent-contrast, #fff);
  }
  .sx-btn.variant-primary:hover:not(:disabled) {
    background: var(--accent-hover, var(--accent));
  }
  .sx-btn.variant-secondary {
    background: var(--m3-surface-container-high, var(--surface-soft));
    border-color: var(--m3-outline-variant, var(--border));
    color: var(--text);
  }
  .sx-btn.variant-secondary:hover:not(:disabled) {
    border-color: var(--accent-border);
  }
  .sx-btn.variant-ghost {
    background: transparent;
    color: var(--text-soft);
  }
  .sx-btn.variant-ghost:hover:not(:disabled) {
    background: var(--surface-soft);
    color: var(--text);
  }
  .sx-btn.variant-danger {
    background: var(--danger-surface);
    border-color: var(--danger-border);
    color: var(--danger);
  }

  .sx-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 4px 0;
    font-size: 13px;
    color: var(--text);
    cursor: pointer;
  }

  .sx-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .sx-field > span,
  .sx-slider-head span {
    font-size: 12px;
    color: var(--text-soft);
  }
  .sx-slider-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
  }
  .sx-slider-head strong {
    font-size: 12px;
    color: var(--accent-dark);
    font-variant-numeric: tabular-nums;
  }
  .sx-tabs {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .sx-tablist {
    display: flex;
    gap: 4px;
    overflow-x: auto;
    border-bottom: 1px solid var(--m3-outline-variant, var(--border-soft));
    margin-bottom: 10px;
  }
  .sx-tab {
    position: relative;
    flex: none;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px 8px 0 0;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .sx-tab[aria-selected='true'] {
    color: var(--accent-dark);
  }
  .sx-tab[aria-selected='true']::after {
    content: '';
    position: absolute;
    inset: auto 6px 0;
    border-block-end: 3px solid var(--accent);
    border-radius: 3px 3px 0 0;
  }
  .sx-tab:hover:not([aria-selected='true']) {
    color: var(--text);
    background: var(--surface-soft);
  }
  .sx-tabpanel-inner {
    min-width: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .sx-progress-fill,
    .sx-btn {
      transition: none;
    }
  }
</style>
