<script lang="ts">
  import { tick, untrack } from 'svelte';
  import {
    ArrowDown,
    Copy,
    Download,
    Pause,
    Play,
    Search,
    Square,
    Terminal,
    Trash2,
    Clock3,
    CircleCheck,
    Hourglass,
    TriangleAlert,
    WrapText,
    Palette,
    X,
    Sparkles,
  } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import CrashAnalysis from './CrashAnalysis.svelte';
  import AiConsoleDiagnostics from './AiConsoleDiagnostics.svelte';
  import { aiConsoleText } from './ai-assistant';
  import { canAnalyzeCrash } from './crash-analysis';
  import {
    appendConsoleEntries,
    CONSOLE_VISIBLE_LIMIT,
    filterConsoleEntries,
    consolePhase,
    consoleLevelCounts,
    type ConsolePhase,
  } from './gameConsole';
  import type { GameConsoleEntry, NativeApp } from './native';
  import type { Translator, TranslationKey, Locale } from './i18n';
  import { startVisiblePolling, type PerformanceMode } from './performance';

  let {
    t,
    native,
    sessionId,
    title = '',
    onstopped,
    launching = false,
    stopping = false,
    launchError = '',
    activity = 'idle',
    performanceMode = 'balanced',
    aiDisabled = false,
    locale = 'en',
  }: {
    t: Translator;
    native?: NativeApp;
    sessionId: string;
    title?: string;
    onstopped?: () => void;
    launching?: boolean;
    stopping?: boolean;
    launchError?: string;
    activity?: 'idle' | 'installing' | 'launching';
    performanceMode?: PerformanceMode;
    aiDisabled?: boolean;
    locale?: Locale;
  } = $props();
  // Log batches are immutable snapshots. Deep proxies would allocate reactive
  // bookkeeping for every field of every retained line on each refresh.
  let entries = $state.raw<GameConsoleEntry[]>([]);
  let cursor = 0;
  let latestSequence = 0;
  let clearSequence = 0;
  let running = $state(true);
  let exitCode = $state<number | null>(null);
  let pid = $state(0);
  let paused = $state(false);
  let follow = $state(true);
  let wrap = $state(true);
  let colors = $state(true);
  let query = $state('');
  let level = $state('all');
  let truncated = $state(false);
  let error = $state('');
  let status = $state('');
  let actionBusy = $state(false);
  let stoppedByUser = $state(false);
  let hasSnapshot = $state(false);
  let cleared = $state(false);
  let showAiDiagnostics = $state(false);
  const aiText = $derived(aiConsoleText(locale));
  let view: HTMLDivElement | undefined;
  const matches = $derived(filterConsoleEntries(entries, query, level));
  const rendered = $derived(matches.slice(-CONSOLE_VISIBLE_LIMIT));
  const counts = $derived(consoleLevelCounts(entries));
  const filtered = $derived(!!query.trim() || level !== 'all');
  const phase = $derived(
    consolePhase({
      sessionId,
      launching,
      activity,
      launchError,
      pollError: error,
      ready: hasSnapshot,
      running,
      paused,
      stopping,
      stoppedByUser,
      exitCode,
    })
  );
  const phaseLabels: Record<ConsolePhase, TranslationKey> = {
    waiting: 'consolePhaseWaiting',
    preparing: 'consolePhasePreparing',
    running: 'consolePhaseRunning',
    paused: 'consolePhasePaused',
    stopping: 'consolePhaseStopping',
    finished: 'consolePhaseFinished',
    error: 'consolePhaseError',
  };
  const phaseIcons = {
    waiting: Clock3,
    preparing: Hourglass,
    running: Play,
    paused: Pause,
    stopping: Square,
    finished: CircleCheck,
    error: TriangleAlert,
  };
  const PhaseIcon = $derived(phaseIcons[phase]);
  const hint = $derived(
    phase === 'error'
      ? error ||
          t(launchError ? 'consoleHintLaunchError' : 'consoleHintExitError')
      : phase === 'preparing'
        ? t(
            activity === 'installing'
              ? 'consoleHintInstalling'
              : launching || activity === 'launching'
                ? 'consoleHintPreparing'
                : 'consoleHintConnecting'
          )
        : t(
            phase === 'waiting'
              ? 'consoleWaiting'
              : phase === 'paused'
                ? 'consoleHintPaused'
                : phase === 'stopping'
                  ? 'consoleHintStopping'
                  : phase === 'finished'
                    ? stoppedByUser
                      ? 'consoleHintStopped'
                      : 'consoleHintFinished'
                    : 'consoleHintRunning'
          )
  );
  const emptyKind = $derived(
    !native
      ? 'desktop'
      : !matches.length && entries.length && filtered
        ? 'filter'
        : phase === 'waiting'
          ? 'waiting'
          : phase === 'preparing'
            ? 'preparing'
            : phase === 'error'
              ? 'error'
              : phase === 'paused'
                ? 'paused'
                : phase === 'stopping'
                  ? 'stopping'
                  : cleared
                    ? 'cleared'
                    : phase === 'finished'
                      ? 'finished'
                      : 'running'
  );
  const emptyTitle = $derived(
    t(
      emptyKind === 'filter'
        ? 'consoleNoResultsTitle'
        : emptyKind === 'cleared'
          ? 'consoleEmptyClearedTitle'
          : emptyKind === 'finished'
            ? 'consoleEmptyFinishedTitle'
            : emptyKind === 'running'
              ? 'consoleEmptyRunningTitle'
              : emptyKind === 'waiting' || emptyKind === 'desktop'
                ? 'consoleEmptyWaitingTitle'
                : phaseLabels[phase]
    )
  );
  const emptyHint = $derived(
    emptyKind === 'desktop'
      ? t('consoleDesktopOnly')
      : emptyKind === 'filter'
        ? t('consoleNoResultsHint')
        : emptyKind === 'cleared'
          ? t('consoleEmptyClearedHint')
          : emptyKind === 'finished'
            ? t('consoleEmptyFinishedHint')
            : emptyKind === 'running'
              ? t('consoleEmptyRunningHint')
              : hint
  );
  const levels = $derived([
    { value: 'all', label: t('consoleAllLevels') },
    { value: 'info', label: t('consoleInfo') },
    { value: 'warn', label: t('consoleWarn') },
    { value: 'error', label: t('consoleError') },
  ]);

  $effect(() => {
    const target = sessionId;
    untrack(() => {
      entries = [];
      cursor = latestSequence = clearSequence = 0;
      running = true;
      exitCode = null;
      pid = 0;
      truncated = false;
      stoppedByUser = hasSnapshot = cleared = false;
      error = status = '';
      // A pause belongs to the viewed session, not to the next game launch.
      if (target) paused = false;
    });
  });

  $effect(() => {
    const target = sessionId;
    const desktop = native;
    const hold = paused;
    if (!target || !desktop || hold) return;
    let alive = true;
    let stopPolling = () => {};
    stopPolling = untrack(() =>
      startVisiblePolling(async () => {
        let changed = false;
        try {
          // Catch up after opening a long-running game without one call per line.
          for (let batch = 0; batch < 4; batch++) {
            const snapshot = await desktop.GetGameConsole(target, cursor);
            if (!alive || sessionId !== target) return;
            const next = appendConsoleEntries(
              entries,
              snapshot.entries.filter((entry) => entry.sequence > clearSequence)
            );
            changed ||= next !== entries;
            entries = next;
            cursor = Math.max(cursor, snapshot.lastSequence);
            latestSequence = snapshot.latestSequence;
            truncated ||= snapshot.truncated;
            pid = snapshot.pid;
            hasSnapshot = true;
            const wasRunning = running;
            running = snapshot.running;
            stoppedByUser = !!snapshot.stoppedByUser;
            exitCode = snapshot.exitCode;
            error = '';
            if (wasRunning && !running) onstopped?.();
            if (cursor >= snapshot.latestSequence) {
              if (!running) stopPolling();
              break;
            }
          }
          if (follow && changed) {
            await tick();
            if (alive) bottom();
          }
        } catch (cause) {
          if (!alive) return;
          const missing = String(cause).includes('console.sessionMissing');
          error = t(missing ? 'consoleSessionMissing' : 'consoleFailed');
          if (missing) stopPolling();
        }
      }, 500)
    );
    return () => {
      alive = false;
      stopPolling();
    };
  });

  function bottom() {
    if (view) view.scrollTop = view.scrollHeight;
  }
  function clearView() {
    clearSequence = latestSequence;
    cursor = Math.max(cursor, latestSequence);
    entries = [];
    truncated = false;
    cleared = true;
  }
  async function action(kind: 'copy' | 'save') {
    if (!native || !sessionId || actionBusy) return;
    const target = sessionId;
    const desktop = native;
    actionBusy = true;
    status = '';
    try {
      if (kind === 'copy') {
        await desktop.CopyGameConsole(target);
        status = t('consoleCopied');
      } else {
        const path = await desktop.SaveGameConsole(target);
        if (path) status = t('consoleSaved');
      }
    } catch {
      status = t('consoleActionFailed');
    } finally {
      actionBusy = false;
    }
  }
</script>

<section
  class="game-console"
  data-phase={phase}
  data-performance={performanceMode}
  aria-label={t('gameConsole')}
>
  <div class="console-controls">
    <div class="console-heading">
      <div class="console-identity">
        <span class="console-mark"><Terminal size={17} /></span><strong
          title={title || t('gameConsole')}>{title || t('gameConsole')}</strong
        >
      </div>
      {#if hasSnapshot && sessionId}
        <span class="process-detail"
          >{!running && exitCode !== null
            ? t('consoleExitCode', { code: exitCode })
            : pid
              ? 'PID ' + pid
              : ''}</span
        >
      {/if}
    </div>
    {#key phase}
      <div class="console-state state-enter">
        <div class="phase-label" role="status">
          <PhaseIcon size={13} /><strong>{t(phaseLabels[phase])}</strong>
        </div>
        <p class="state-hint">{hint}</p>
      </div>
    {/key}
    {#if hasSnapshot && canAnalyzeCrash( { sessionId, running, exitCode, stoppedByUser } )}
      <CrashAnalysis {sessionId} {locale} {native} />
    {/if}
    <div
      class="console-stats"
      aria-label={t('consoleCountLines', { count: counts.total })}
    >
      <span class="row-count"
        >{t('consoleCountLines', { count: counts.total })}</span
      >
      <span class="level-count info" title={t('consoleInfo')}
        >INFO <b>{counts.info}</b></span
      >
      <span class="level-count warn" title={t('consoleWarn')}
        >WARN <b>{counts.warn}</b></span
      >
      <span class="level-count error" title={t('consoleError')}
        >ERROR <b>{counts.error}</b></span
      >
      {#if filtered}<span class="match-count"
          >{t('consoleMatches', { count: matches.length })}</span
        >{/if}
    </div>
    <div class="console-toolbar">
      <div class="view-tools">
        <button
          class="console-toggle"
          class:active={follow}
          aria-pressed={follow}
          aria-label={t('consoleFollow')}
          title={t('consoleFollow')}
          onclick={() => {
            follow = !follow;
            if (follow) void tick().then(bottom);
          }}><ArrowDown size={14} /><span>{t('consoleFollow')}</span></button
        >
        <button
          class="console-toggle"
          class:active={wrap}
          aria-pressed={wrap}
          aria-label={t('consoleWrap')}
          title={t('consoleWrap')}
          onclick={() => {
            wrap = !wrap;
            if (follow) void tick().then(bottom);
          }}><WrapText size={14} /><span>{t('consoleWrap')}</span></button
        >
        <button
          class="console-toggle"
          class:active={colors}
          aria-pressed={colors}
          aria-label={t('consoleColors')}
          title={t('consoleColors')}
          onclick={() => (colors = !colors)}
          ><Palette size={14} /><span>{t('consoleColors')}</span></button
        >
        {#if !aiDisabled}
          <button
            type="button"
            class="console-toggle ai-console-btn"
            class:active={showAiDiagnostics}
            class:has-errors={counts.error > 0 || phase === 'error'}
            aria-pressed={showAiDiagnostics}
            aria-label={aiText.buttonLabel}
            title={aiText.buttonLabel}
            onclick={() => (showAiDiagnostics = !showAiDiagnostics)}
          >
            <Sparkles size={14} /><span>{aiText.buttonLabel}</span>
          </button>
        {/if}
      </div>
      <div class="file-tools">
        <button
          class="console-icon-button"
          onclick={() => action('copy')}
          disabled={!native || !sessionId || actionBusy}
          title={t('consoleCopy')}
          aria-label={t('consoleCopy')}><Copy size={15} /></button
        >
        <button
          class="console-icon-button"
          onclick={() => action('save')}
          disabled={!native || !sessionId || actionBusy}
          title={t('consoleSave')}
          aria-label={t('consoleSave')}><Download size={15} /></button
        >
        <button
          class="console-icon-button"
          onclick={clearView}
          disabled={!entries.length}
          title={t('consoleClear')}
          aria-label={t('consoleClear')}><Trash2 size={15} /></button
        >
      </div>
    </div>
    {#if showAiDiagnostics && !aiDisabled}
      <AiConsoleDiagnostics
        {entries}
        {title}
        {launchError}
        {exitCode}
        {phase}
        {locale}
        onclose={() => (showAiDiagnostics = false)}
      />
    {/if}
    <div class="console-search">
      <label
        ><Search size={15} /><input
          type="search"
          bind:value={query}
          placeholder={t('consoleSearch')}
          aria-label={t('consoleSearch')}
        /></label
      >
      <CustomSelect
        bind:value={level}
        options={levels}
        label={t('consoleLevel')}
      />
    </div>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (Scrollable log output must be reachable for keyboard scrolling.) -->
  <div
    class="console-output"
    class:wrap
    class:colors
    bind:this={view}
    tabindex="0"
    role="region"
    aria-label={t('gameConsole')}
  >
    {#if !rendered.length}
      {#key emptyKind}
        <div class="console-empty state-enter">
          <span class="empty-mark"
            >{#if emptyKind === 'filter'}<Search size={25} />{:else}<PhaseIcon
                size={25}
              />{/if}</span
          >
          <strong>{emptyTitle}</strong>
          <p>{emptyHint}</p>
          {#if emptyKind === 'filter'}<button
              class="console-button"
              onclick={() => {
                query = '';
                level = 'all';
              }}><X size={13} />{t('consoleResetFilters')}</button
            >{/if}
        </div>
      {/key}
    {:else}
      {#each rendered as entry (entry.sequence)}
        <div
          class="console-line"
          data-level={entry.level}
          title={entry.stream === 'launcher'
            ? t('consoleSourceLauncher')
            : entry.stream === 'stderr'
              ? t('consoleSourceStderr')
              : t('consoleSourceStdout')}
        >
          <time class="line-time" datetime={entry.time} title={entry.time}
            >{entry.time.slice(11, 19)}</time
          >
          <span class="line-source"
            >{entry.stream === 'launcher'
              ? 'Schema'
              : entry.stream === 'stderr'
                ? 'ERR'
                : 'OUT'}</span
          >
          <span class="line-level">{entry.level.toUpperCase()}</span>
          <span class="line-text">{entry.text || ' '}</span>
        </div>
      {/each}
    {/if}
  </div>
  <div class="console-footer">
    {#if truncated}<p class="console-notice">{t('consoleTruncated')}</p>{/if}
    {#if matches.length > CONSOLE_VISIBLE_LIMIT}<p class="console-notice">
        {t('consoleVisibleLimit', { count: CONSOLE_VISIBLE_LIMIT })}
      </p>{/if}
    <div class="console-actions">
      <button
        class="console-button"
        onclick={() => (paused = !paused)}
        disabled={!native ||
          !sessionId ||
          !hasSnapshot ||
          !running ||
          launching ||
          activity === 'installing'}
        aria-pressed={paused}
      >
        {#if paused}<Play size={14} />{:else}<Pause size={14} />{/if}<span
          >{t(paused ? 'consoleResume' : 'consolePause')}</span
        >
      </button>
      <button
        class="console-icon-button bottom-button"
        onclick={bottom}
        disabled={!rendered.length}
        title={t('consoleBottom')}
        aria-label={t('consoleBottom')}><ArrowDown size={15} /></button
      >
    </div>
    {#if status}<p class="console-notice action-status" role="status">
        {status}
      </p>{/if}
  </div>
</section>

<style>
  .game-console {
    --console-warn: #78551a;
    container-type: inline-size;
    container-name: game-console;
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 8px;
    min-width: 0;
    /* Keep the controls and a usable log visible when diagnostics take space.
       The manager panel can scroll once this minimum exceeds its viewport. */
    min-height: auto;
    color: var(--text);
  }
  :global(.app-shell[data-theme='dark']) .game-console {
    --console-warn: #e4c585;
  }
  .console-controls,
  .console-footer {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    min-width: 0;
    flex-shrink: 0;
  }
  .console-controls {
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
  }
  .console-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .console-identity {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    flex: 1 1 120px;
  }
  .console-identity strong {
    min-width: 0;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.2px;
    line-height: 1.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .console-mark {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border: 1px solid var(--accent-border);
    background: var(--accent-light);
    color: var(--accent-dark);
    border-radius: 10px;
  }
  .process-detail {
    font-size: 10px;
    color: var(--text-soft);
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .console-state {
    display: grid;
    gap: 3px;
    padding-left: 2px;
  }
  .phase-label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--accent-dark);
    font-size: 11px;
    line-height: 1.45;
  }
  .phase-label strong {
    font-weight: 600;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .phase-label > :global(svg) {
    flex: none;
  }
  [data-phase='error'] .phase-label {
    color: var(--danger);
  }
  [data-phase='paused'] .phase-label,
  [data-phase='waiting'] .phase-label {
    color: var(--text-soft);
  }
  .state-hint {
    margin: 0;
    color: var(--text-soft);
    font-size: 11px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .console-stats {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px 9px;
    font-size: 10px;
    line-height: 1.2;
    color: var(--text-soft);
    overflow-wrap: anywhere;
  }
  .row-count {
    margin-right: 2px;
  }
  .level-count {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-family: Consolas, 'Cascadia Mono', monospace;
    font-size: 9px;
    padding: 3px 5px;
    border-radius: 6px;
    background: var(--surface);
    border: 1px solid var(--border-soft);
  }
  .level-count b {
    font-size: 10px;
    font-variant-numeric: tabular-nums;
  }
  .level-count.warn {
    color: var(--console-warn);
  }
  .level-count.error {
    color: var(--danger);
  }
  .match-count {
    margin-left: auto;
    color: var(--accent-dark);
  }
  .console-toolbar,
  .view-tools,
  .file-tools,
  .console-actions {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .console-toolbar {
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .view-tools {
    flex-wrap: wrap;
    min-width: 0;
  }
  .file-tools {
    flex-shrink: 0;
    margin-left: auto;
  }
  .console-button,
  .console-icon-button,
  .console-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 31px;
    padding: 6px 9px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface);
    color: var(--text-soft);
    font: inherit;
    font-size: 10px;
    line-height: 1.3;
    cursor: pointer;
    transition:
      background-color 140ms ease,
      border-color 140ms ease,
      color 140ms ease;
  }
  .console-button,
  .console-toggle {
    min-width: 0;
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .console-button :global(svg),
  .console-icon-button :global(svg),
  .console-toggle :global(svg) {
    flex-shrink: 0;
  }
  .console-icon-button {
    flex: 0 0 31px;
    width: 31px;
    padding: 6px;
  }
  .console-toggle {
    border-color: transparent;
    background: var(--surface);
    min-width: 0;
    max-width: 100%;
  }
  .console-toggle.active {
    color: var(--accent-dark);
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .console-button:hover:not(:disabled),
  .console-icon-button:hover:not(:disabled),
  .console-toggle:hover:not(:disabled) {
    color: var(--accent-dark);
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .console-button:focus-visible,
  .console-icon-button:focus-visible,
  .console-toggle:focus-visible,
  .console-output:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: 2px;
  }
  .console-button:disabled,
  .console-icon-button:disabled,
  .console-toggle:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .console-search {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 152px;
    gap: 8px;
  }
  .console-search > label {
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 0 10px;
    background: var(--surface);
    color: var(--muted);
    min-width: 0;
  }
  .console-search > label > :global(svg) {
    flex: none;
  }
  .console-search input {
    width: 100%;
    min-width: 0;
    padding: 9px 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 11px;
  }
  .console-search input::placeholder {
    color: var(--placeholder);
  }
  .console-search > label:focus-within {
    border-color: var(--accent-border);
    outline: 2px solid var(--accent-dark);
    outline-offset: 2px;
  }
  .console-output {
    flex: 1 1 0;
    min-width: 0;
    min-height: 140px;
    /* Log lines must not contribute their entire height to the flex minimum.
       Only this viewport grows; additional output scrolls inside it. */
    contain: size;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-floating-soft);
    color: var(--text);
    padding: 8px 0;
    font:
      11px/1.6 Consolas,
      'Cascadia Mono',
      monospace;
    tab-size: 4;
  }
  .console-line {
    display: flex;
    gap: 9px;
    padding: 2px 10px;
    align-items: baseline;
  }
  .console-output:not(.wrap) .console-line {
    width: max-content;
    min-width: 100%;
  }
  .console-line:nth-child(even) {
    background: color-mix(in srgb, var(--surface-floating) 40%, transparent);
  }
  .line-time {
    flex: 0 0 57px;
    color: var(--muted);
    font-size: 10px;
    user-select: none;
  }
  .line-level {
    flex: 0 0 38px;
    color: var(--text-soft);
    font-size: 9px;
    font-weight: 600;
    user-select: none;
  }
  .line-source {
    flex: 0 0 37px;
    color: var(--text-soft);
    font-size: 9px;
    user-select: none;
  }
  .line-text {
    flex: 1 0 auto;
    white-space: pre;
  }
  .wrap .line-text {
    flex: 1 1 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .colors .console-line[data-level='warn'] .line-level,
  .colors .console-line[data-level='warn'] .line-text {
    color: var(--console-warn);
  }
  .colors .console-line[data-level='error'] .line-level,
  .colors .console-line[data-level='error'] .line-text {
    color: var(--danger);
  }
  .console-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 100%;
    min-width: 0;
    padding: 16px 24px;
    text-align: center;
    font-family: var(--font-sans, 'Roboto', 'Segoe UI', system-ui, sans-serif);
  }
  .empty-mark {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    margin-bottom: 1px;
    border: 1px solid var(--accent-border);
    border-radius: 13px;
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .console-empty strong {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .console-empty p {
    max-width: 420px;
    margin: 0;
    color: var(--text-soft);
    font-size: 11px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .console-empty .console-button {
    margin-top: 3px;
  }
  .console-notice {
    margin: 0;
    color: var(--text-soft);
    font-size: 10px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .action-status {
    color: var(--accent-dark);
  }
  .state-enter {
    animation: console-state-enter 200ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }
  @keyframes console-state-enter {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  .game-console[data-performance='economy'] .state-enter {
    animation: none;
  }
  .game-console[data-performance='economy'] .console-button,
  .game-console[data-performance='economy'] .console-icon-button,
  .game-console[data-performance='economy'] .console-toggle {
    transition: none;
  }
  @container game-console (max-width: 650px) {
    .console-toolbar {
      align-items: flex-start;
    }
    .console-search {
      grid-template-columns: minmax(0, 1fr) 132px;
    }
    .console-stats {
      gap: 4px 6px;
    }
    .line-time {
      flex-basis: 52px;
    }
    .console-line {
      gap: 6px;
    }
  }
  @container game-console (max-width: 480px) {
    .console-toggle span {
      display: none;
    }
    .console-toggle {
      width: 31px;
      padding: 6px;
    }
    .console-search {
      grid-template-columns: minmax(0, 1fr);
    }
    .match-count {
      margin-left: 0;
    }
  }
  @container game-console (max-width: 360px) {
    .line-source {
      display: none;
    }
    .console-empty {
      padding-inline: 12px;
    }
    .console-button {
      min-width: 0;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .state-enter {
      animation: none;
    }
    .console-button,
    .console-icon-button,
    .console-toggle {
      transition: none;
    }
  }
</style>
