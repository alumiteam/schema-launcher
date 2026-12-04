<script lang="ts">
  import { isTauriRuntime, openExternalURL } from './desktop-runtime';
  import { invoke } from '@tauri-apps/api/core';
  import type { Locale } from './i18n';
  import { searchEngines } from './search-engines';
  import type { Settings } from './model';
  import MaterialSymbol from './icons/MaterialSymbol.svelte';
  import type { MaterialSymbolName } from './icons/material-symbols';
  import { onDestroy, tick } from 'svelte';
  import {
    Globe2,
    Gauge,
    ArrowDown,
    ArrowUp,
    BookOpen,
    Journal,
    World,
    Instances,
    Clock3,
    CornerDownLeft,
    Download,
    Palette,
    Play,
    Search,
    ArrowRight,
    Terminal,
    X,
  } from './icons';
  import type { Translator } from './i18n';
  import {
    filterQuickActions,
    groupQuickActions,
    moveQuickActionIndex,
    type QuickAction,
  } from './quick-actions';

  let {
    open = $bindable(false),
    searchEngine = 'duckduckgo',
    locale = 'en',
    commands,
    t,
  }: {
    open?: boolean;
    searchEngine?: Settings['searchEngine'];
    locale?: Locale;
    commands: QuickAction[];
    t: Translator;
  } = $props();

  const id = $props.id();
  let dialog = $state<HTMLDialogElement>();
  let input = $state<HTMLInputElement>();
  let listbox = $state<HTMLDivElement>();
  let query = $state('');
  let activeIndex = $state(0);
  let trigger: HTMLElement | undefined;
  let backdropPressed = false;
  const webMode = $derived(/^s:/i.test(query));
  const terms = $derived(query.slice(2).trim());
  const engineName = $derived(searchEngines[searchEngine].label);
  type Hit = [{ title: string; url: string }, string];
  let hits = $state<Hit[]>([]);
  let status = $state<'previewLoading' | 'previewEmpty' | 'previewFailed' | null>(null);
  function openPage(url: string) {
    if (isTauriRuntime()) openExternalURL(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  }
  $effect(() => {
    hits = [];
    status = null;
    if (!open || !webMode || !terms) return;
    const question = terms.slice(0, 256);
    const language = locale;
    const controller = new AbortController();
    status = 'previewLoading';
    const timer = setTimeout(async () => {
      try {
        let found: Hit[];
        if (isTauriRuntime()) {
          found = await invoke<Hit[]>('search_quick_sources', { question, locale: language });
        } else {
          const endpoint = new URL('https://' + language + '.wikipedia.org/w/api.php');
          endpoint.search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: question,
            gsrlimit: '5', prop: 'extracts', exintro: '1', explaintext: '1', exchars: '300', exlimit: '5',
            format: 'json', formatversion: '2', origin: '*' }).toString();
          const response = await fetch(endpoint, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]) });
          if (!response.ok) throw Error();
          const payload = await response.json();
          if (payload.error) throw Error();
          type Page = { pageid: number; title: string; index: number; extract?: string };
          const pages: Page[] = payload.query?.pages ?? [];
          found = pages.sort((a,b) => a.index - b.index).map(page => [
            { title: page.title, url: endpoint.origin + '/?curid=' + page.pageid }, page.extract ?? ''
          ]);
        }
        if (controller.signal.aborted) return;
        hits = found.filter(([source]) => URL.canParse(source.url) && new URL(source.url).protocol === 'https:');
        status = hits.length ? null : 'previewEmpty';
      } catch {
        if (!controller.signal.aborted) status = 'previewFailed';
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  });
  function searchWeb() {
    const url = new URL(searchEngines[searchEngine].url);
    url.searchParams.set('q', terms);
    openPage(url.href);
  }
  const groups = $derived(
    webMode ? groupQuickActions(terms ? [
      ...hits.map(([source, excerpt]) => ({
        id: source.url, label: source.title, description: excerpt, group: new URL(source.url).hostname,
        run: () => openPage(source.url)
      })),
      { id: 'web-search', label: t('webSearch') + ' · ' + engineName, description: terms, group: engineName, run: searchWeb }
    ] : []) : groupQuickActions(filterQuickActions(commands, query))
  );
  const visibleCommands = $derived(groups.flatMap((group) => group.commands));
  const activeCommand = $derived(visibleCommands[activeIndex]);
  const activeId = $derived(
    activeCommand
      ? `${id}-command-${encodeURIComponent(activeCommand.id)}`
      : undefined
  );

  function restoreFocus() {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = undefined;
  }

  function closePalette() {
    open = false;
    dialog?.close();
    restoreFocus();
  }

  function execute(command: QuickAction | undefined) {
    if (!command) return;
    // Close and restore focus first: the command may open another modal.
    closePalette();
    command.run();
  }

  function outsideDialog(event: MouseEvent | PointerEvent) {
    if (!dialog || event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    );
  }

  async function scrollActiveIntoView() {
    await tick();
    if (!open || !listbox) return;
    const selected = listbox.querySelector<HTMLElement>(
      '[aria-selected="true"]'
    );
    if (!selected) return;
    const row = selected.getBoundingClientRect();
    const viewport = listbox.getBoundingClientRect();
    const top = viewport.top + 8;
    const bottom = viewport.bottom - 8;
    if (row.top < top) listbox.scrollTop += row.top - top;
    else if (row.bottom > bottom) listbox.scrollTop += row.bottom - bottom;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePalette();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = moveQuickActionIndex(
        activeIndex,
        event.key === 'ArrowDown' ? 1 : -1,
        visibleCommands.length
      );
      input?.focus({ preventScroll: true });
      void scrollActiveIntoView();
    } else if (
      event.key === 'Enter' &&
      event.target === input &&
      !event.isComposing
    ) {
      event.preventDefault();
      execute(activeCommand);
    }
  }

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      trigger =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : undefined;
      query = '';
      activeIndex = 0;
      dialog.showModal();
      if (listbox) listbox.scrollTop = 0;
      input?.focus({ preventScroll: true });
    } else if (!open && dialog.open) {
      dialog.close();
      restoreFocus();
    }
  });

  $effect(() => {
    if (
      activeIndex >= visibleCommands.length ||
      (activeIndex < 0 && visibleCommands.length)
    ) {
      activeIndex = Math.max(0, visibleCommands.length - 1);
    }
  });

  $effect(() => {
    if (!open || !listbox) return;
    // Keep the keyboard selection visible when the window or zoom changes.
    const observer = new ResizeObserver(() => void scrollActiveIntoView());
    observer.observe(listbox);
    return () => observer.disconnect();
  });

  function getCommandIcon(commandId: string): typeof Play | MaterialSymbolName {
    if (commandId.startsWith('instance:')) {
      return Instances;
    }
    switch (commandId) {
      case 'web-search': return Globe2;
      case 'launch':
        return Play;
      case 'settings':
        return 'settings';
      case 'appearance':
        return Palette;
      case 'optimization':
        return Gauge;
      case 'developer':
        return 'code';
      case 'catalog':
        return Download;
      case 'instances':
        return 'stacks';
      case 'console':
        return Terminal;
      case 'activity':
        return Clock3;
      case 'passport':
        return Journal;
      case 'help':
        return BookOpen;
      case 'worlds':
        return World;
      case 'widgets':
        return 'widgets';
      case 'news':
        return 'newspaper';
      case 'skins':
        return 'apparel';
      case 'tools':
        return 'construction';
      default:
        return ArrowRight;
    }
  }

  onDestroy(() => {
    if (dialog?.open) dialog.close();
    restoreFocus();
  });
</script>

<dialog
  bind:this={dialog}
  class="quick-actions"
  aria-modal="true"
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-hint`}
  onkeydown={handleKeydown}
  oncancel={(event) => {
    event.preventDefault();
    closePalette();
  }}
  onclose={() => {
    open = false;
    restoreFocus();
  }}
  onpointerdown={(event) => {
    backdropPressed = outsideDialog(event);
  }}
  onclick={(event) => {
    if (backdropPressed && outsideDialog(event)) closePalette();
    backdropPressed = false;
  }}
>
  <header class="sr-only">
    <h2 id={`${id}-title`}>{t('quickActionsTitle')}</h2>
    <p id={`${id}-hint`}>{t('quickActionsHint')}</p>
  </header>

  <div class="quick-search">
    <button type="button" class="quick-close web-mode" aria-pressed={webMode}
      aria-label={t('webSearch')} title={t('webSearch') + ' (s:)'}
      onclick={() => {
        query = webMode ? query.slice(2).trimStart() : 's: ' + query;
        activeIndex = 0;
        input?.focus();
      }}><Globe2 size={20} /></button>
    <input
      bind:this={input}
      bind:value={query}
      type="search"
      role="combobox"
      aria-label={t('quickActionsSearch')}
      aria-controls={`${id}-list`}
      aria-expanded={open}
      aria-autocomplete="list"
      aria-activedescendant={activeId}
      placeholder={t('quickActionsSearch')}
      autocomplete="off"
      spellcheck="false"
      oninput={() => {
        activeIndex = 0;
        if (listbox) listbox.scrollTop = 0;
      }}
    />
    <button
      class="quick-close"
      type="button"
      aria-label={t('quickActionsClose')}
      onclick={closePalette}
    >
      <X size={15} />
    </button>
  </div>

  <div
    bind:this={listbox}
    id={`${id}-list`}
    class="quick-list"
    role="listbox"
    aria-label={t('quickActionsTitle')}
  >
    {#if webMode && status}<p class="preview-status" role="status">{t(status)}</p>{/if}
    {#each groups as group, groupIndex (group.label)}
      <div
        role="group"
        aria-labelledby={`${id}-group-${groupIndex}`}
        class="quick-group"
      >
        <h3 id={`${id}-group-${groupIndex}`}>{group.label}</h3>
        {#each group.commands as command (command.id)}
          {@const CommandIcon = getCommandIcon(command.id)}
          <button
            type="button"
            role="option"
            tabindex="-1"
            id={`${id}-command-${encodeURIComponent(command.id)}`}
            aria-selected={command === activeCommand}
            class="quick-command"
            class:source-result={webMode && command.id !== 'web-search'}
            class:active={command === activeCommand}
            onpointermove={(event) => {
              // Scrolling rows under a stationary pointer must not replace
              // keyboard selection; touch scrolling never selects a command.
              if (
                event.pointerType !== 'mouse' ||
                (!event.movementX && !event.movementY)
              )
                return;
              activeIndex = visibleCommands.indexOf(command);
            }}
            onclick={() => execute(command)}
          >
            <span class="quick-command-icon" aria-hidden="true">
              {#if typeof CommandIcon === 'string'}<MaterialSymbol name={CommandIcon} size={18} />{:else}<CommandIcon size={18} />{/if}
            </span>
            <span class="quick-command-copy">
              <span class="quick-command-label">{command.label}</span>
              {#if command.description}<span class="quick-command-description"
                  >{command.description}</span
                >{/if}
            </span>
            <CornerDownLeft
              size={14}
              class="quick-run-icon"
              aria-hidden="true"
            />
          </button>
        {/each}
      </div>
    {:else}
      <p class="quick-empty" role="status">
        <Search size={24} aria-hidden="true" />{webMode ? t('webSearch') + ' · ' + engineName : t('quickActionsEmpty')}
      </p>
    {/each}
  </div>

  <footer class="quick-footer">
    <span
      ><kbd><ArrowUp size={11} /><ArrowDown size={11} /></kbd>{t(
        'quickActionsMove'
      )}</span
    >
    <span><kbd><CornerDownLeft size={11} /></kbd>{t('quickActionsRun')}</span>
    <span><kbd>Esc</kbd>{t('quickActionsClose')}</span>
  </footer>
</dialog>

<style>
  .quick-actions {
    position: fixed;
    inset: 0;
    width: min(560px, calc(100vw - 32px));
    height: min(520px, calc(100dvh - 32px));
    margin: auto;
    padding: 0;
    border: 0;
    border-radius: var(--m3-shape-large);
    background: var(--m3-surface-container-low);
    color: var(--text);
    overflow: hidden;
  }
  .quick-actions[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
  }
  .quick-actions::backdrop {
    background: rgba(0, 0, 0, 0.36);
  }
  .quick-search {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
    margin: 16px 16px 8px;
    padding: 0 6px 0 16px;
    border-radius: var(--m3-shape-full);
    background: var(--m3-surface-container-high);
    color: var(--text-soft);
  }
  .quick-search input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 15px;
  }
  .quick-search input::placeholder {
    color: var(--muted);
  }
  .quick-search input::-webkit-search-cancel-button {
    display: none;
  }
  .quick-close {
    display: grid;
    place-items: center;
    flex: 0 0 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-soft);
  }
  .web-mode[aria-pressed=true] { background: var(--m3-secondary-container); color: var(--m3-on-secondary-container); }
  .quick-close:hover {
    background: var(--m3-surface-container-highest);
    color: var(--text);
  }
  .quick-list {
    min-width: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    padding: 0 12px 12px 16px;
  }
  .quick-group + .quick-group {
    margin-top: 8px;
  }
  .quick-group h3 {
    margin: 0;
    padding: 10px 12px 5px;
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 600;
  }
  .quick-command {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 8px 12px;
    border: 0;
    border-radius: 16px;
    text-align: left;
    color: var(--text);
    background: transparent;
  }
  .quick-command-icon {
    display: grid;
    place-items: center;
    flex: 0 0 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--m3-surface-container-high);
  }
  .quick-command.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .quick-command.active .quick-command-icon {
    background: color-mix(in srgb, currentColor 12%, transparent);
  }
  .quick-command-copy {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 3px;
  }
  .quick-command-label {
    font-size: 14px;
    font-weight: 550;
    overflow-wrap: anywhere;
  }
  .quick-command-description {
    color: var(--text-soft);
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .preview-status { margin: 8px 12px; color: var(--text-soft); font-size: 13px; }
  .source-result .quick-command-description { display: -webkit-box; white-space: normal; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .quick-command :global(.quick-run-icon) {
    flex: none;
    visibility: hidden;
  }
  .quick-command.active :global(.quick-run-icon) {
    visibility: visible;
  }
  .quick-empty {
    display: flex;
    align-items: center;
    flex-direction: column;
    gap: 12px;
    padding: 32px 16px;
    color: var(--text-soft);
    font-size: 14px;
    text-align: center;
  }
  .quick-footer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding: 10px 20px;
    border-top: 1px solid var(--m3-outline-variant);
    color: var(--text-soft);
  }
  .quick-footer > span,
  .quick-footer kbd {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
  }
  .quick-footer kbd {
    padding: 3px 6px;
    border-radius: 6px;
    background: var(--m3-surface-container-high);
  }
  .quick-footer > span:last-child {
    margin-left: auto;
  }
  @media (max-height: 320px) {
    .quick-footer {
      display: none;
    }
  }
</style>
