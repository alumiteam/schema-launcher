<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { copyDesktopText } from './desktop-runtime';
  import CustomSelect from './CustomSelect.svelte';
  import { contentSize } from './instance-content';
  import {
    Copy,
    LoaderCircle,
    Compass,
    GitBranch,
    ShieldCheck,
    PackageOpen,
    CheckCircle2,
    AlertCircle,
    Texture,
    LayoutGrid,
  } from './icons';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type { NativeApp } from './native';
  import type { Locale } from './i18n';
  import { minecraftToolsText } from './minecraft-tools.i18n';
  import {
    portalCoordinates,
    resourceStacks,
    chunkCoordinates,
    compareMods,
    checkInstanceReadiness,
    type ReadinessReport,
  } from './minecraft-tools';

  let {
    instances,
    settings,
    native,
    locale,
    initialInstanceId = '',
  }: {
    instances: Instance[];
    settings: Settings;
    native?: NativeApp;
    locale: Locale;
    initialInstanceId?: string;
  } = $props();
  const u = $derived(minecraftToolsText(locale));
  const uid = $props.id();
  const tools = [
    { id: 'portals', icon: Compass },
    { id: 'compare', icon: GitBranch },
    { id: 'preflight', icon: ShieldCheck },
    { id: 'resources', icon: PackageOpen },
    { id: 'chunks', icon: LayoutGrid },
  ] as const;
  let tab = $state<(typeof tools)[number]['id']>('portals');
  const ActiveIcon = $derived(tools.find((tool) => tool.id === tab)!.icon);
  let amount = $state('4096');
  let stackSize = $state('64');
  const resources = $derived(resourceStacks(amount, Number(stackSize)));
  let chunkX = $state('0');
  let chunkZ = $state('0');
  const chunk = $derived(chunkCoordinates(chunkX, chunkZ));
  const number = $derived(new Intl.NumberFormat(locale));
  let direction = $state('nether');
  let x = $state('0');
  let z = $state('0');
  let copyStatus = $state('');
  const target = $derived(portalCoordinates(x, z, direction === 'nether'));
  // Initial selection belongs to this dialog, not to the launcher's active instance.
  let leftId = $state(
    untrack(() => initialInstanceId || instances[0]?.id || '')
  );
  let rightId = $state(
    untrack(() => instances.find((item) => item.id !== leftId)?.id || '')
  );
  let busy = $state(false);
  let error = $state('');
  let comparison = $state<ReturnType<typeof compareMods>>();
  let readiness = $state<ReadinessReport>();
  let visible = $state(100);
  const options = $derived(
    instances.map((item) => ({
      value: item.id,
      label: item.name,
      description: `${item.version} · ${item.loader}`,
    }))
  );
  const left = $derived(instances.find((item) => item.id === leftId));
  const right = $derived(instances.find((item) => item.id === rightId));
  let revision = 0;
  $effect(() => {
    // Discard results if either target, its definition or its root changes during a scan.
    JSON.stringify([
      left,
      right,
      settings.gameDirectory,
      settings.javaPath,
      settings.mainClass,
    ]);
    revision++;
    comparison = undefined;
    readiness = undefined;
    error = '';
    busy = false;
    visible = 100;
  });
  onDestroy(() => {
    revision++;
  });

  async function copy() {
    if (!target) return;
    try {
      const value = `X: ${target.x}, Z: ${target.z}`;
      if (!(await copyDesktopText(value))) throw new Error('clipboard');
      copyStatus = u('copied');
    } catch {
      copyStatus = u('copyFailed');
    }
  }
  async function run() {
    if (!native || !left || busy) return;
    const request = ++revision;
    const selected = left;
    busy = true;
    error = '';
    comparison = undefined;
    readiness = undefined;
    visible = 100;
    try {
      if (tab === 'compare') {
        if (!right || right.id === selected.id) return;
        const content = (item: Instance) =>
          native.ListInstanceContent(
            item.installation || item.rootDirectory || !settings.mainClass
              ? item.id
              : '',
            getInstanceRoot(item, settings.gameDirectory),
            'mods'
          );
        const [first, second] = await Promise.all([
          content(selected),
          content(right),
        ]);
        if (request === revision) comparison = compareMods(first, second);
      } else {
        const result = await checkInstanceReadiness(native, selected, settings);
        if (request === revision) readiness = result;
      }
    } catch (cause) {
      if (request === revision) error = String(cause);
    } finally {
      if (request === revision) busy = false;
    }
  }
</script>

<section class="minecraft-tools">
  <nav class="tools-tabs" aria-label={u('title')}>
    {#each tools as tool}
      {@const Icon = tool.icon}
      <button
        class="tools-tab"
        class:active={tab === tool.id}
        aria-pressed={tab === tool.id}
        disabled={busy}
        onclick={() => {
          tab = tool.id;
          error = '';
        }}
        ><span class="tools-tab-icon"
          ><Icon size={17} aria-hidden="true" /></span
        ><span>{u(tool.id)}</span></button
      >
    {/each}
  </nav>
  <div class="tools-main">
    <header class="tools-intro">
        <h3>{u(tab)}</h3>
        <p class="tools-hint">
          {u(
            tab === 'portals'
              ? 'portalHint'
              : tab === 'resources'
                ? 'resourcesHint'
                : tab === 'chunks'
                  ? 'chunksHint'
                  : tab === 'compare'
                    ? 'compareHint'
                    : 'preflightHint'
          )}
        </p>
    </header>
    {#if tab === 'portals'}
      <div class="tools-control">
        <span class="tools-field-label">{u('direction')}</span>
        <CustomSelect
          bind:value={direction}
          onchange={() => (copyStatus = '')}
          label={u('direction')}
          options={[
            { value: 'nether', label: u('toNether') },
            { value: 'overworld', label: u('toOverworld') },
          ]}
        />
      </div>
      <div class="tools-section-label">{u('inputCoordinates')}</div>
      <div class="tools-coordinates">
        <label class="field tools-number-field"
          ><span>X</span><input
            type="number"
            step="1"
            min="-30000000"
            max="30000000"
            value={x}
            oninput={(event) => {
              x = event.currentTarget.value;
              copyStatus = '';
            }}
          /></label
        >
        <label class="field tools-number-field"
          ><span>Z</span><input
            type="number"
            step="1"
            min="-30000000"
            max="30000000"
            value={z}
            oninput={(event) => {
              z = event.currentTarget.value;
              copyStatus = '';
            }}
          /></label
        >
      </div>
      <div class="tools-result" aria-live="polite">
        <div class="tools-result-heading">
          <span>{u('portalResult')}</span><span class="tools-dimension"
            >{u(direction === 'nether' ? 'nether' : 'overworld')}</span
          >
        </div>
        {#if target}<div class="tools-target-coordinates">
            <div><span>X</span><strong>{number.format(target.x)}</strong></div>
            <span class="tools-coordinate-divider" aria-hidden="true"></span>
            <div><span>Z</span><strong>{number.format(target.z)}</strong></div>
          </div>{:else}<p class="tools-error">{u('invalidCoordinates')}</p>{/if}
        <div class="tools-result-footer">
          <span role="status">{copyStatus}</span><button
            class="secondary-button"
            disabled={!target}
            onclick={copy}><Copy size={15} />{u('copy')}</button
          >
        </div>
      </div>
    {:else if tab === 'chunks'}
      <div class="tools-section-label">{u('inputCoordinates')}</div>
      <div class="tools-coordinates">
        <label class="field tools-number-field"
          ><span>X</span><input
            type="number"
            step="1"
            min="-30000000"
            max="30000000"
            value={chunkX}
            oninput={(event) => (chunkX = event.currentTarget.value)}
          /></label
        >
        <label class="field tools-number-field"
          ><span>Z</span><input
            type="number"
            step="1"
            min="-30000000"
            max="30000000"
            value={chunkZ}
            oninput={(event) => (chunkZ = event.currentTarget.value)}
          /></label
        >
      </div>
      <div aria-live="polite">
        {#if chunk}
          <div class="tools-chunk-result">
            <figure class="tools-chunk-map">
              <svg
                viewBox="0 0 256 256"
                role="img"
                aria-label={`${u('chunkMap')} X: ${chunk.localX}, Z: ${chunk.localZ}`}
              >
                <defs
                  ><pattern
                    id={`${uid}-grid`}
                    width="16"
                    height="16"
                    patternUnits="userSpaceOnUse"
                    ><path
                      d="M 16 0 H 0 V 16"
                      fill="none"
                      stroke="var(--border-strong)"
                      stroke-width="1"
                    /></pattern
                  ></defs
                >
                <rect width="256" height="256" fill={`url(#${uid}-grid)`} />
                <rect
                  x={chunk.localX * 16}
                  y={chunk.localZ * 16}
                  width="16"
                  height="16"
                  fill="var(--accent)"
                />
              </svg>
              <figcaption>{u('chunkMap')}</figcaption>
            </figure>
            <div class="tools-chunk-values">
              <div>
                <span>{u('chunkNumber')}</span><strong
                  >X: {number.format(chunk.x)} · Z: {number.format(
                    chunk.z
                  )}</strong
                >
              </div>
              <div>
                <span>{u('localPosition')} <small>0–15</small></span><strong
                  >X: {chunk.localX} · Z: {chunk.localZ}</strong
                >
              </div>
            </div>
          </div>
          <div class="tools-chunk-bounds">
            <span>{u('chunkBounds')}</span>
            <dl>
              <div>
                <dt>X</dt>
                <dd>
                  {number.format(chunk.minX)} … {number.format(chunk.maxX)}
                </dd>
              </div>
              <div>
                <dt>Z</dt>
                <dd>
                  {number.format(chunk.minZ)} … {number.format(chunk.maxZ)}
                </dd>
              </div>
            </dl>
          </div>
        {:else}<p class="tools-error">{u('invalidCoordinates')}</p>{/if}
      </div>
    {:else if tab === 'resources'}
      <div class="tools-selectors">
        <label class="field tools-number-field"
          ><span>{u('amount')}</span><input
            type="number"
            min="0"
            max={Number.MAX_SAFE_INTEGER}
            step="1"
            value={amount}
            oninput={(event) => (amount = event.currentTarget.value)}
            aria-invalid={!resources}
          /></label
        >
        <div class="tools-control">
          <span class="tools-field-label">{u('stackSize')}</span><CustomSelect
            bind:value={stackSize}
            label={u('stackSize')}
            options={[64, 16, 1].map((value) => ({
              value: String(value),
              label: String(value),
            }))}
          />
        </div>
      </div>
      <div aria-live="polite">
        {#if resources}
          <div class="tools-resource-grid">
            <article>
              <Texture size={19} aria-hidden="true" /><strong
                >{number.format(resources.fullStacks)}</strong
              ><span>{u('fullStacks')}</span>
            </article>
            <article>
              <PackageOpen size={19} aria-hidden="true" /><strong
                >{number.format(resources.loose)}</strong
              ><span>{u('loose')}</span>
            </article>
            <article class="tools-shulkers">
              <PackageOpen size={19} aria-hidden="true" /><strong
                >{number.format(resources.shulkers)}</strong
              ><span>{u('shulkers')}</span>
            </article>
          </div>
          <p class="tools-slot-count">
            {u('slots')} <strong>{number.format(resources.slots)}</strong>
          </p>
        {:else}<p class="tools-error">{u('invalidAmount')}</p>{/if}
      </div>
      <p class="tools-note">
        <AlertCircle size={15} aria-hidden="true" /><span
          >{u('shulkerHint')}</span
        >
      </p>
    {:else}
      {#if !instances.length}<p>{u('noInstances')}</p>
      {:else}
        <div class="tools-selectors">
          <div class="tools-control">
            <span class="tools-field-label"
              >{u(tab === 'compare' ? 'left' : 'instance')}</span
            >
            <CustomSelect
              bind:value={leftId}
              {options}
              label={u(tab === 'compare' ? 'left' : 'instance')}
              disabled={busy}
              searchable
            />
          </div>
          {#if tab === 'compare'}<div class="tools-control">
              <span class="tools-field-label">{u('right')}</span><CustomSelect
                bind:value={rightId}
                options={options.filter((item) => item.value !== leftId)}
                label={u('right')}
                disabled={busy}
                searchable
              />
            </div>{/if}
        </div>
        <button
          class="primary-button tools-run"
          disabled={!native ||
            busy ||
            !left ||
            (tab === 'compare' && (!right || rightId === leftId))}
          onclick={run}
        >
          {#if busy}<LoaderCircle size={15} class="spin" />{:else}<ActiveIcon
              size={15}
              aria-hidden="true"
            />{/if}{u(busy ? 'working' : tab)}
        </button>
      {/if}
      {#if !native}<p>{u('desktop')}</p>{/if}
      {#if error}<p role="alert" class="tools-error">{error}</p>{/if}
      <div aria-live="polite" aria-busy={busy}>
        {#if tab === 'compare' && comparison}
          <p class="tools-comparison-summary">
            {u('same')}: <strong>{comparison.same}</strong> · {u(
              'differences'
            )}:
            <strong>{comparison.differences.length}</strong>
          </p>
          <div class="tools-differences">
            {#each comparison.differences.slice(0, visible) as difference (difference.key)}
              <article class="tools-difference">
                <strong>{u(difference.kind)}</strong>
                <div class="tools-mod-pair">
                  {#each [difference.left, difference.right] as items, side}
                    <div>
                      <small>{side === 0 ? left?.name : right?.name}</small>
                      {#each items as item}<p>
                          {item.displayName || item.fileName}
                          {item.version}<br /><small
                            >{item.fileName} · {contentSize(
                              item.size
                            )}{item.enabled ? '' : ` · ${u('disabled')}`}</small
                          >
                        </p>{:else}<p>—</p>{/each}
                    </div>
                  {/each}
                </div>
              </article>
            {/each}
          </div>
          {#if visible < comparison.differences.length}<button
              class="secondary-button"
              onclick={() => (visible += 100)}
              >{u('more')} ({comparison.differences.length - visible})</button
            >{/if}
        {:else if tab === 'preflight' && readiness}
          <h4>{u(readiness.ready ? 'ready' : 'attention')}</h4>
          {#each readiness.checks as check}<article
              class="tools-check"
              data-status={check.status}
            >
              {#if check.status === 'pass'}<CheckCircle2
                  size={19}
                  aria-hidden="true"
                />{:else}<AlertCircle size={19} aria-hidden="true" />{/if}
              <div>
                <strong>{u(check.key)}</strong><span>{u(check.status)}</span
                >{#if check.detail}<small>{check.detail}</small>{/if}
              </div>
            </article>{/each}
          {#if readiness.mods?.issues.length}<ul>
              {#each readiness.mods.issues as issue}<li>
                  {issue.message}
                </li>{/each}
            </ul>{/if}
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .minecraft-tools {
    display: grid;
    grid-template-columns: minmax(164px, 28%) minmax(0, 1fr);
    align-items: start;
    gap: 24px;
    min-width: 0;
  }
  .tools-tabs {
    display: grid;
    gap: 4px;
  }
  .tools-tab {
    display: flex;
    align-items: center;
    min-height: 44px;
    gap: 8px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--m3-shape-medium);
    background: transparent;
    color: var(--text-soft);
    text-align: start;
    font-size: calc(13px + var(--ui-text-offset, 0px));
    font-weight: 500;
    line-height: 1.4;
    transition: background-color 120ms, color 120ms;
  }
  .tools-tab:hover { background: var(--surface-soft); }
  .tools-tab.active {
    background: var(--m3-secondary-container);
    color: var(--m3-on-secondary-container);
  }
  .tools-tab:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .tools-tab-icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 24px;
    height: 24px;
  }
  .tools-main {
    min-width: 0;
    display: grid;
    gap: 16px;
  }
  .tools-intro { display: grid; gap: 4px; }
  .tools-intro h3 {
    margin: 0;
    font-size: 20px;
    font-weight: 500;
    color: var(--text);
  }
  .tools-result-heading,
  .tools-result-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .tools-hint {
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.6;
    margin: 0;
  }
  .tools-coordinates,
  .tools-selectors,
  .tools-mod-pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .tools-control {
    display: grid;
    align-content: start;
    gap: 8px;
    min-width: 0;
  }
  .tools-field-label,
  .tools-number-field > span,
  .tools-section-label {
    color: var(--muted);
    font-size: 10px;
    font-weight: 500;
    line-height: 1.4;
  }
  .tools-section-label {
    margin-bottom: -10px;
  }
  .tools-number-field {
    margin: 0;
    gap: 8px;
  }
  .tools-number-field > input {
    min-height: 46px;
    border: 1px solid var(--border);
    background: var(--surface-soft);
    color: var(--text);
    border-radius: 10px;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
  }
  .tools-number-field > input:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  }
  .tools-number-field > input:focus {
    border-color: var(--accent);
    outline: 2px solid color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: none;
  }
  .tools-control :global(.select-trigger) {
    min-height: 46px;
    border-radius: 10px;
  }
  .tools-result {
    padding: 18px 20px 14px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--m3-surface-container-low, var(--surface-soft));
  }
  .tools-result-heading {
    color: var(--text-soft);
    font-size: 11px;
  }
  .tools-dimension {
    padding: 4px 8px;
    border-radius: 6px;
    color: var(--accent-dark);
    background: var(--surface);
    font-size: 10px;
  }
  .tools-target-coordinates {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 16px;
    padding: 20px 0;
    color: var(--muted);
  }
  .tools-target-coordinates > div {
    display: grid;
    gap: 5px;
    min-width: 0;
  }
  .tools-target-coordinates span {
    font-size: 10px;
  }
  .tools-coordinate-divider {
    width: 1px;
    height: 36px;
    background: var(--border);
  }
  .tools-target-coordinates strong {
    color: var(--text);
    font-size: clamp(20px, 3vw, 30px);
    font-weight: 600;
    letter-spacing: -0.5px;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .tools-result-footer {
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }
  .tools-result-footer > span {
    color: var(--accent-dark);
    font-size: 10px;
  }
  .tools-result-footer button {
    min-height: 34px;
    font-size: 10px;
  }
  .tools-resource-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .tools-resource-grid article {
    display: grid;
    align-content: start;
    gap: 10px;
    padding: 16px 12px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
    color: var(--muted);
  }
  .tools-resource-grid strong {
    color: var(--text);
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.5px;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .tools-resource-grid span {
    font-size: 10px;
    line-height: 1.5;
  }
  .tools-resource-grid .tools-shulkers {
    border-color: color-mix(in srgb, var(--accent) 35%, var(--border));
    background: var(--accent-light);
  }
  .tools-shulkers :global(svg) {
    color: var(--accent-dark);
  }
  .tools-slot-count {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin: 14px 2px 0;
    color: var(--muted);
    font-size: 11px;
  }
  .tools-slot-count strong {
    color: var(--text);
    font-weight: 500;
  }
  .tools-chunk-result {
    display: grid;
    grid-template-columns: 144px minmax(0, 1fr);
    gap: 24px;
    padding: 18px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
  }
  .tools-chunk-map {
    margin: 0;
    min-width: 0;
  }
  .tools-chunk-map svg {
    display: block;
    width: 100%;
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    background: var(--surface);
  }
  .tools-chunk-map figcaption {
    margin-top: 8px;
    font-size: 9px;
    color: var(--muted);
    line-height: 1.5;
  }
  .tools-chunk-values {
    display: grid;
    align-content: center;
    gap: 20px;
    min-width: 0;
  }
  .tools-chunk-values > div {
    display: grid;
    gap: 8px;
  }
  .tools-chunk-values span,
  .tools-chunk-bounds > span {
    color: var(--muted);
    font-size: 10px;
    line-height: 1.5;
  }
  .tools-chunk-values strong {
    font-size: 20px;
    font-weight: 600;
    color: var(--text);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .tools-chunk-bounds {
    margin-top: 16px;
  }
  .tools-chunk-bounds dl {
    display: grid;
    gap: 8px;
    margin: 10px 0 0;
  }
  .tools-chunk-bounds dl > div {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 12px;
    background: var(--surface-soft);
    border: 1px solid var(--border-soft);
    border-radius: 8px;
    font-size: 11px;
  }
  .tools-chunk-bounds dt {
    color: var(--muted);
  }
  .tools-chunk-bounds dd {
    margin: 0;
    color: var(--text);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .tools-note {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 12px;
    margin: 0;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    color: var(--muted);
    background: var(--surface-soft);
    font-size: 10px;
    line-height: 1.6;
  }
  .tools-note :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .tools-run {
    justify-self: start;
    color: var(--accent-contrast);
  }
  .tools-comparison-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 11px;
    color: var(--muted);
  }
  .tools-comparison-summary strong {
    color: var(--text);
  }
  .tools-differences {
    max-height: 42vh;
    overflow: auto;
  }
  .tools-difference,
  .tools-check {
    padding: 14px;
    margin-bottom: 8px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
    overflow-wrap: anywhere;
  }
  .tools-difference > strong {
    color: var(--accent-dark);
    font-size: 11px;
  }
  .tools-mod-pair {
    margin-top: 10px;
  }
  .tools-difference p {
    margin: 6px 0;
    font-size: 11px;
  }
  small {
    color: var(--muted);
    font-size: 10px;
    line-height: 1.6;
  }
  .tools-check {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    color: var(--accent-dark);
  }
  .tools-check > div {
    display: grid;
    gap: 5px;
    min-width: 0;
  }
  .tools-check strong {
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
  }
  .tools-check span {
    font-size: 10px;
  }
  .tools-check :global(svg) {
    flex-shrink: 0;
  }
  .tools-check[data-status='fail'] {
    color: var(--danger);
  }
  .tools-check[data-status='warning'] {
    color: var(--muted);
  }
  h4 {
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
    margin: 0 0 14px;
  }
  li {
    font-size: 11px;
    line-height: 1.6;
    color: var(--muted);
    margin: 6px 0;
  }
  .tools-error {
    color: var(--danger);
    font-size: 11px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  @media (max-width: 680px) {
    .minecraft-tools {
      grid-template-columns: 1fr;
      gap: 20px;
    }
    .tools-tabs {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .tools-tabs { padding-bottom: 8px; border-bottom: 1px solid var(--border-soft); }
    .tools-tab:last-child {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 420px) {
    .tools-chunk-result {
      grid-template-columns: 1fr;
    }
    .tools-chunk-map {
      max-width: 144px;
    }
    .tools-selectors,
    .tools-resource-grid,
    .tools-mod-pair {
      grid-template-columns: 1fr;
    }
    .tools-result-heading,
    .tools-result-footer {
      flex-wrap: wrap;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tools-tab {
      transition: none;
    }
  }
</style>
