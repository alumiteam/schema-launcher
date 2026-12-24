<script lang="ts">
  import {
    ShieldCheck,
    TriangleAlert,
    GitBranch,
    RefreshCw,
    LoaderCircle,
    ChevronDown,
  } from './icons';
  import { createTranslator, type Locale, type TranslationKey } from './i18n';
  import {
    modDependencyStatus,
    type ModConflictReport,
    type ModConflictIssue,
    type ModDependencyEdge,
  } from './mod-conflicts';
  let {
    report = null,
    locale,
    checking = false,
    failed = false,
    onrefresh,
  }: {
    report?: ModConflictReport | null;
    locale: Locale;
    checking?: boolean;
    failed?: boolean;
    onrefresh?: () => void;
  } = $props();
  const id = $props.id();
  const detailsId = `${id}-details`;
  const expandedStorageKey = 'schema-launcher-mod-conflicts-expanded-v1';
  function loadExpanded() {
    try {
      return window.localStorage.getItem(expandedStorageKey) !== 'false';
    } catch {
      return true;
    }
  }
  let expanded = $state(loadExpanded());
  function toggleExpanded() {
    expanded = !expanded;
    try {
      window.localStorage.setItem(expandedStorageKey, String(expanded));
    } catch {
      // The panel remains usable when browser storage is unavailable.
    }
  }
  const t = $derived(createTranslator(locale));
  const displayedNodes = $derived(
    (report?.nodes || []).filter((node) => !node.builtin).slice(0, 200)
  );
  const displayedIssues = $derived(
    [
      ...(report?.issues || []).filter((issue) => issue.severity === 'error'),
      ...(report?.issues || []).filter((issue) => issue.severity !== 'error'),
    ].slice(0, 200)
  );
  const edgesByMod = $derived.by(() => {
    const map = new Map<string, ModDependencyEdge[]>();
    for (const edge of report?.edges || []) {
      const group = map.get(edge.from);
      if (group) group.push(edge);
      else map.set(edge.from, [edge]);
    }
    return map;
  });
  const edgeStatus = (edge: ModDependencyEdge): TranslationKey =>
    (
      ({
        unknown: 'modConflictUnknown',
        incompatible: 'modConflictIncompatible',
        compatible: 'modConflictNoIncompatibility',
        satisfied: 'modConflictPresent',
        missing: 'modConflictMissing',
        optional: 'modConflictOptional',
      }) as const
    )[modDependencyStatus(edge)];
  const edgeKind = (kind: string): TranslationKey =>
    kind === 'breaks' || kind === 'conflicts'
      ? 'modConflictIncompatible'
      : ['optional', 'suggests', 'recommends'].includes(kind)
        ? 'modConflictOptional'
        : 'modConflictRequired';
  const keys: Record<string, TranslationKey> = {
    duplicateMod: 'modConflictDuplicate',
    incompatibleMods: 'modConflictIncompatibility',
    overlappingFeatures: 'modConflictOverlap',
    missingDependency: 'modConflictDependency',
    dependencyVersion: 'modConflictVersion',
    recommendedDependency: 'modConflictRecommended',
    loaderMismatch: 'modConflictLoader',
    gameVersionMismatch: 'modConflictGameVersion',
    unreadableMetadata: 'modConflictMetadata',
    unsupportedConstraint: 'modConflictConstraint',
    unverifiedCatalog: 'modConflictCatalog',
    catalogDependency: 'modConflictCatalogDependency',
    catalogConflict: 'modConflictIncompatibility',
    analysisLimit: 'modConflictLimit',
    runtimeUnknown: 'modConflictRuntime',
    inspectionUnavailable: 'modConflictFailed',
    loaderConfiguration: 'modConflictConfiguration',
  };
  const describe = (issue: ModConflictIssue) =>
    t(keys[issue.code] || 'modConflictGeneric', {
      mods: issue.mods.length
        ? [
            'incompatibleMods',
            'catalogConflict',
            'missingDependency',
            'dependencyVersion',
            'recommendedDependency',
            'catalogDependency',
            'unsupportedConstraint',
          ].includes(issue.code)
          ? issue.mods[0]
          : issue.mods.join(' + ')
        : issue.files.join(', '),
      dependency: issue.dependency || '',
      constraint: issue.constraint || '',
    });
</script>

<section
  class="mod-conflicts"
  class:blocked={report?.blocking}
  aria-label={t('modConflictTitle')}
  aria-busy={checking}
>
  <div class="conflict-heading">
    <button
      type="button"
      class="conflict-toggle"
      aria-expanded={expanded}
      aria-controls={detailsId}
      aria-label={t(expanded ? 'modConflictCollapse' : 'modConflictExpand')}
      title={t(expanded ? 'modConflictCollapse' : 'modConflictExpand')}
      onclick={toggleExpanded}
    >
      <GitBranch size={16} />
      <strong>{t('modConflictTitle')}</strong>
      <span class="conflict-chevron" class:expanded
        ><ChevronDown size={15} /></span
      >
    </button>
    {#if onrefresh}<button
        type="button"
        class="text-button"
        disabled={checking}
        onclick={onrefresh}
        >{#if checking}<LoaderCircle size={14} />{:else}<RefreshCw
            size={14}
          />{/if}{t('modConflictCheck')}</button
      >{/if}
  </div>
  {#if checking}<p role="status">
      {t('modConflictChecking')}
    </p>{:else if failed}<p role="alert">
      {t('modConflictFailed')}
    </p>{/if}
  {#if report}
    <div class="conflict-status" role={report.blocking ? 'alert' : 'status'}>
      {#if report.issues.length || !report.complete}<TriangleAlert
          size={15}
        />{:else}<ShieldCheck size={15} />{/if}<strong
        >{t(
          report.blocking
            ? 'modConflictBlocked'
            : report.issues.length || !report.complete
              ? 'modConflictWarnings'
              : 'modConflictClean'
        )}</strong
      ><small>{t('modConflictFiles', { count: report.scannedFiles })}</small>
    </div>
  {/if}
  <div id={detailsId} class="conflict-details" hidden={!expanded}>
    {#if report}
      {#if displayedIssues.length}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable list needs focus for keyboard scrolling.) -->
        <ul
          class="conflict-issues"
          tabindex="0"
          aria-label={t('modConflictIssues')}
        >
          {#each displayedIssues as issue}<li
              class:error={issue.severity === 'error'}
            >
              <span>{describe(issue)}</span>{#if issue.files.length}<small
                  >{issue.files.join(' · ')}</small
                >{/if}
            </li>{/each}
        </ul>{/if}
      {#if report.issues.length > displayedIssues.length}<p
          class="conflict-help"
        >
          {t('modConflictIssuesLimit', {
            count: displayedIssues.length,
            total: report.issues.length,
          })}
        </p>{/if}
      {#if !report.complete}<p class="conflict-help">
          {t('modConflictPartial')}
        </p>{/if}
      {#if displayedNodes.length}<details>
          <summary
            >{t('modConflictTree', { count: report.nodes.length })}</summary
          >
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable tree needs focus for keyboard scrolling.) -->
          <div
            class="dependency-tree"
            role="region"
            tabindex="0"
            aria-label={t('modConflictTree', { count: report.nodes.length })}
          >
            {#each displayedNodes as node}<div class="dependency-node">
                <strong>{node.name || node.id}</strong><code
                  >{node.version || '?'}</code
                >{#if node.embedded}<small>{t('modConflictEmbedded')}</small
                  >{/if}<small class="node-file">{node.file}</small
                >{#each edgesByMod.get(node.id) || [] as edge}<p
                    class="dependency-edge"
                  >
                    <span>↳ {edge.to}</span><code>{edge.constraint}</code><small
                      >{t(edgeKind(edge.kind))} · {t(edgeStatus(edge))}</small
                    >
                  </p>{/each}
              </div>{/each}
          </div>
          {#if report.nodes.filter((node) => !node.builtin).length > 200}<p
              class="conflict-help"
            >
              {t('modConflictPreviewLimit', { count: 200 })}
            </p>{/if}
        </details>{/if}
    {/if}
    <p class="conflict-help">{t('modConflictLocal')}</p>
  </div>
</section>

<style>
  .mod-conflicts {
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px;
    display: grid;
    gap: 9px;
    min-width: 0;
    font-size: 12px;
  }
  .mod-conflicts.blocked {
    border-color: var(--danger, #c45959);
  }
  .conflict-heading,
  .conflict-toggle,
  .conflict-status {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .conflict-heading {
    justify-content: space-between;
  }
  .conflict-toggle {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    text-align: left;
    flex-wrap: nowrap;
  }
  .conflict-toggle strong {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .conflict-toggle > :global(svg),
  .conflict-chevron {
    flex-shrink: 0;
  }
  .conflict-chevron {
    display: flex;
    color: var(--muted);
    transition: transform 0.16s;
  }
  .conflict-chevron.expanded {
    transform: rotate(180deg);
  }
  .conflict-toggle:hover .conflict-chevron {
    color: var(--accent-dark);
  }
  .conflict-details {
    display: grid;
    gap: 9px;
    min-width: 0;
  }
  .conflict-details[hidden] {
    display: none;
  }
  .conflict-status {
    color: var(--accent-dark);
  }
  .blocked .conflict-status {
    color: var(--danger, #a84545);
  }
  .conflict-status small,
  .conflict-help {
    color: var(--muted);
  }
  .conflict-help {
    margin: 0;
    line-height: 1.5;
  }
  .conflict-issues {
    margin: 0;
    padding: 2px 8px 2px 19px;
    display: grid;
    gap: 8px;
    max-height: min(240px, 40vh);
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
  .conflict-issues:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    border-radius: 6px;
  }
  .conflict-issues li span {
    display: block;
    line-height: 1.5;
  }
  .conflict-issues li.error span {
    color: var(--danger, #a84545);
  }
  .conflict-issues small {
    display: block;
    margin-top: 3px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  summary {
    cursor: pointer;
  }
  .dependency-tree {
    margin-top: 10px;
    max-height: 280px;
    overflow: auto;
  }
  .dependency-node {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    border-top: 1px solid var(--border);
    padding: 9px 0;
  }
  .dependency-node code {
    font-size: 10px;
    overflow-wrap: anywhere;
  }
  .dependency-node small {
    color: var(--muted);
  }
  .node-file {
    width: 100%;
    overflow-wrap: anywhere;
  }
  .dependency-edge {
    width: 100%;
    margin: 2px 0 0 8px;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
</style>
