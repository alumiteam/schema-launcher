<script lang="ts">
  import { tick } from 'svelte';
  import { Check, ChevronDown, Search } from './icons';
  import BlockIcon from './BlockIcon.svelte';
  import InstanceIcon from './InstanceIcon.svelte';
  import OverflowText from './OverflowText.svelte';
  import {
    findTypeaheadIndex,
    getSelectPopupLayout,
    createSelectSearchIndex,
    filterSelectOptionIndexes,
    selectWindow,
    type SelectOption,
  } from './select';

  const uid = $props.id();
  let {
    value = $bindable(''),
    options,
    label,
    placeholder,
    id,
    disabled = false,
    onchange,
    variant = 'default',
    searchable = false,
    searchLabel = label,
    noResultsLabel = label,
  }: {
    value?: string;
    options: SelectOption[];
    label: string;
    placeholder?: string;
    id?: string;
    disabled?: boolean;
    onchange?: (value: string) => void;
    variant?: 'instance' | 'default' | 'panel';
    searchable?: boolean;
    searchLabel?: string;
    noResultsLabel?: string;
  } = $props();

  const triggerId = $derived(id ?? `custom-select-${uid}`);
  const listboxId = $derived(`${triggerId}-listbox`);
  const popupId = $derived(`${triggerId}-popup`);
  const selectedIndex = $derived(
    options.findIndex((option) => option.value === value)
  );
  const selected = $derived(options[selectedIndex]);
  let trigger: HTMLButtonElement;
  let popup: HTMLDivElement;
  let listbox: HTMLDivElement;
  let searchInput = $state<HTMLInputElement>();
  let query = $state('');
  let open = $state(false);
  const indexedOptions = $derived(
    options.map((option, index) => ({ option, index }))
  );
  const searchIndex = $derived(createSelectSearchIndex(options));
  const visibleOptions = $derived(
    !open
      ? []
      : !searchable || !query.trim()
        ? indexedOptions
        : filterSelectOptionIndexes(options, query, searchIndex).map(
            (index) => indexedOptions[index]
          )
  );
  let activeIndex = $state(0);
  let scrollTop = $state(0);
  let listHeight = $state(280);
  const rowHeight = $derived(
    variant === 'panel' ? 36 : options.some((option) => option.description || option.icon) ? 64 : 48
  );
  const windowed = $derived(visibleOptions.length > 60);
  const range = $derived(
    selectWindow(visibleOptions.length, rowHeight, scrollTop, listHeight)
  );
  const renderedOptions = $derived(
    !open
      ? []
      : windowed
        ? visibleOptions.slice(range.start, range.end)
        : visibleOptions
  );
  const activeRendered = $derived(
    open && renderedOptions.some((item) => item.index === activeIndex)
  );
  let menuSide = $state<'above' | 'below'>('below');
  let positioned = false;
  let menuRevision = 0;
  let positionFrame = 0;
  let typeahead = '';
  let lastTyped = 0;

  function closeMenu(restoreFocus = false) {
    menuRevision++;
    cancelAnimationFrame(positionFrame);
    if (popup?.matches(':popover-open')) popup.hidePopover();
    open = false;
    if (searchInput) searchInput.disabled = true;
    typeahead = '';
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }

  function positionMenu() {
    if (!trigger || !popup || !open) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const layout = getSelectPopupLayout(
      rect,
      {
        top: viewport?.offsetTop ?? 0,
        left: viewport?.offsetLeft ?? 0,
        width: viewport?.width ?? window.innerWidth,
        height: viewport?.height ?? window.innerHeight,
      },
      visibleOptions.length,
      rowHeight,
      searchable,
      variant === 'default' ? 180 : 240,
      positioned ? menuSide : undefined
    );
    if (!layout) {
      closeMenu(true);
      return;
    }
    listHeight = layout.listHeight;
    popup.style.width = `${layout.width}px`;
    popup.style.height = `${layout.height}px`;
    popup.style.left = `${layout.left}px`;
    popup.style.top = `${layout.top}px`;
    menuSide = layout.side;
    positioned = true;
  }

  function reposition() {
    cancelAnimationFrame(positionFrame);
    if (popup?.matches(':popover-open'))
      positionFrame = requestAnimationFrame(positionMenu);
  }

  function scrollActiveIntoView() {
    if (!open || !listbox) return;
    const index = visibleOptions.findIndex(
      (item) => item.index === activeIndex
    );
    if (index < 0) return;
    const top = index * rowHeight;
    const bottom = top + rowHeight;
    if (top < listbox.scrollTop) listbox.scrollTop = top;
    else if (bottom > listbox.scrollTop + listHeight)
      listbox.scrollTop = bottom - listHeight;
    scrollTop = listbox.scrollTop;
  }

  function setActive(index: number) {
    if (!visibleOptions.length) return;
    activeIndex = index;
    scrollActiveIntoView();
  }

  function moveActive(direction: number) {
    if (!visibleOptions.length) return;
    const current = visibleOptions.findIndex(
      (item) => item.index === activeIndex
    );
    setActive(
      visibleOptions[
        current < 0
          ? direction > 0
            ? 0
            : visibleOptions.length - 1
          : (current + direction + visibleOptions.length) %
            visibleOptions.length
      ].index
    );
  }

  function filterOptions() {
    const match =
      visibleOptions.find((item) => item.index === selectedIndex) ??
      visibleOptions[0];
    activeIndex = match?.index ?? -1;
    if (listbox) listbox.scrollTop = 0;
    scrollTop = 0;
    reposition();
  }

  async function openMenu(index = selectedIndex < 0 ? 0 : selectedIndex) {
    if (disabled || !options.length || !popup || open) return;
    const revision = ++menuRevision;
    positioned = false;
    query = '';
    scrollTop = 0;
    activeIndex = Math.max(0, Math.min(options.length - 1, index));
    open = true;
    // Prepare geometry and rows before entering the top layer, so opening never
    // paints an empty list at the browser's default popover position.
    positionMenu();
    await tick();
    if (!open || revision !== menuRevision || !popup.isConnected) return;
    popup.showPopover();
    listbox.scrollTop = 0;
    scrollActiveIntoView();
    if (searchable) searchInput?.focus({ preventScroll: true });
  }

  function choose(index: number, restoreFocus = true) {
    const option = options[index];
    if (!option) return;
    // Language changes can update the whole app. Dismiss and restore focus before
    // handing control to the parent, including parents that unmount this select.
    closeMenu(restoreFocus);
    if (value !== option.value || variant === 'panel') {
      value = option.value;
      onchange?.(value);
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (disabled || !options.length) return;
    if (event.key === 'Tab') {
      if (open) {
        if (searchable && event.shiftKey) event.preventDefault();
        closeMenu(searchable);
      }
      return;
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) void openMenu();
      else if (event.altKey && event.key === 'ArrowUp') closeMenu(true);
      else moveActive(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const index = !open
        ? event.key === 'Home'
          ? 0
          : options.length - 1
        : event.key === 'Home'
          ? visibleOptions[0]?.index
          : visibleOptions[visibleOptions.length - 1]?.index;
      if (index === undefined) return;
      if (!open) void openMenu(index);
      else setActive(index);
      return;
    }
    if (open && (event.key === 'PageDown' || event.key === 'PageUp')) {
      event.preventDefault();
      const current = visibleOptions.findIndex(
        (item) => item.index === activeIndex
      );
      const direction = event.key === 'PageDown' ? 1 : -1;
      const next = Math.max(
        0,
        Math.min(
          visibleOptions.length - 1,
          current + direction * Math.max(1, Math.floor(listHeight / rowHeight))
        )
      );
      if (visibleOptions[next]) setActive(visibleOptions[next].index);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(activeIndex);
      else void openMenu();
      return;
    }
    if (
      event.key.length !== 1 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    const now = Date.now();
    typeahead = now - lastTyped > 650 ? event.key : typeahead + event.key;
    lastTyped = now;
    const repeated = [...typeahead].every(
      (character) => character.toLowerCase() === typeahead[0].toLowerCase()
    );
    const query = repeated ? typeahead[0] : typeahead;
    const current = open ? activeIndex : selectedIndex;
    const found = findTypeaheadIndex(
      options,
      query,
      repeated ? current + 1 : Math.max(0, current)
    );
    if (found !== -1) {
      if (open) setActive(found);
      else void openMenu(found);
    }
  }

  function handleSearchKeydown(event: KeyboardEvent) {
    event.stopPropagation();
    if (
      [
        'ArrowUp',
        'ArrowDown',
        'PageUp',
        'PageDown',
        'Enter',
        'Escape',
        'Tab',
      ].includes(event.key)
    )
      handleKeydown(event);
  }

  function handleToggle(event: Event) {
    const { newState } = event as Event & { newState: 'open' | 'closed' };
    open = newState === 'open';
    if (!open) {
      menuRevision++;
      cancelAnimationFrame(positionFrame);
      typeahead = '';
      if (searchInput) searchInput.disabled = true;
    }
  }

  $effect(() => {
    if ((disabled || !options.length) && open) closeMenu();
  });

  $effect(() => {
    if (!open || !trigger || !popup) return;
    // Popovers stay in their original DOM subtree, so app-shell theme tokens inherit
    // even while the browser paints the listbox in its unclipped top layer.
    const scroll = (event: Event) => {
      // Scrolling options does not move the trigger; avoid repeated layout reads.
      if (event.target instanceof Node && popup.contains(event.target)) return;
      reposition();
    };
    const outside = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !trigger.contains(target) &&
        !popup.contains(target)
      )
        closeMenu();
    };
    const observer = new ResizeObserver(reposition);
    observer.observe(trigger);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', scroll, true);
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    reposition();
    return () => {
      cancelAnimationFrame(positionFrame);
      observer.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', scroll, true);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  });

  $effect(() => {
    if (!open) return;
    visibleOptions;
    rowHeight;
    variant;
    reposition();
  });
</script>

<div class="custom-select" class:instance={variant === 'instance'}>
  <button
    bind:this={trigger}
    id={triggerId}
    type="button"
    class="select-trigger"
    class:expanded={open}
    role="combobox"
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={listboxId}
    aria-activedescendant={activeRendered && !searchable
      ? `${listboxId}-${activeIndex}`
      : undefined}
    disabled={disabled || !options.length}
    popovertarget={popupId}
    onclick={(event) => {
      event.preventDefault();
      if (open) closeMenu();
      else void openMenu();
    }}
    onkeydown={handleKeydown}
  >
    {#if selected?.glyph}
      <selected.glyph size={16} strokeWidth={1.7} aria-hidden="true" />
    {:else if variant === 'instance' && selected?.icon}
      <span class="trigger-icon"
        >{#if selected.instance}<InstanceIcon
            instance={selected.instance}
            size={37}
          />{:else}<BlockIcon type={selected.icon} size={37} />{/if}</span
      >
    {/if}
    <span class="trigger-copy">
      {#if variant === 'instance'}<span class="select-label">{label}</span>{/if}
      <span class="select-value"
        ><OverflowText
          tooltip={false}
          text={selected?.label ?? placeholder ?? label}
        /></span
      >
    </span>
    <ChevronDown
      class="select-arrow"
      size={variant === 'instance' ? 18 : 15}
      strokeWidth={1.6}
    />
  </button>

  <div
    bind:this={popup}
    id={popupId}
    class="select-popup"
    data-side={menuSide}
    popover="auto"
    role={searchable ? 'dialog' : undefined}
    aria-label={searchable ? label : undefined}
    tabindex="-1"
    onbeforetoggle={handleToggle}
    onkeydown={handleKeydown}
  >
    {#if searchable}
      <div class="select-search">
        <Search size={14} />
        <input
          bind:this={searchInput}
          bind:value={query}
          disabled={!open}
          role="combobox"
          aria-label={searchLabel}
          placeholder={searchLabel}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={activeRendered
            ? `${listboxId}-${activeIndex}`
            : undefined}
          oninput={() => {
            void tick().then(filterOptions);
          }}
          onkeydown={handleSearchKeydown}
        />
      </div>
    {/if}
    <div
      bind:this={listbox}
      class="select-list"
      id={listboxId}
      role="listbox"
      aria-label={label}
      onscroll={() => (scrollTop = listbox.scrollTop)}
      style={`--option-height:${rowHeight}px`}
    >
      {#if open && windowed && range.before > 0}<div
          class="list-spacer"
          role="presentation"
          style={`height:${range.before}px`}
        ></div>{/if}
      {#each renderedOptions as { option, index }, position (option.value)}
        <button
          id={`${listboxId}-${index}`}
          type="button"
          class="select-option"
          class:active={index === activeIndex}
          class:selected={option.value === value}
          role="option"
          aria-selected={option.value === value}
          aria-setsize={visibleOptions.length}
          aria-posinset={(windowed ? range.start : 0) + position + 1}
          tabindex="-1"
          data-index={index}
          onpointermove={(event) => {
            // Rows can move under a stationary pointer while keyboard scrolling.
            if (
              event.pointerType !== 'touch' &&
              (event.movementX || event.movementY)
            )
              activeIndex = index;
          }}
          onpointerdown={(event) => event.preventDefault()}
          onclick={() => choose(index)}
        >
          {#if option.glyph}<option.glyph size={16} strokeWidth={1.7} aria-hidden="true" />
          {:else if option.icon}<span class="option-icon"
              >{#if option.instance}<InstanceIcon
                  instance={option.instance}
                  size={34}
                />{:else}<BlockIcon type={option.icon} size={34} />{/if}</span
            >{/if}
          <span class="option-copy">
            <span class="option-label"
              ><OverflowText tooltip={false} text={option.label} /></span
            >
            {#if option.description}<span class="option-description"
                ><OverflowText
                  tooltip={false}
                  text={option.description}
                /></span
              >{/if}
          </span>
          {#if option.value === value}<Check
              class="option-check"
              size={16}
              strokeWidth={1.8}
            />{/if}
        </button>
      {/each}
      {#if open && windowed && range.after > 0}<div
          class="list-spacer"
          role="presentation"
          style={`height:${range.after}px`}
        ></div>{/if}
      {#if open && visibleOptions.length === 0}<p
          class="select-empty"
          role="status"
        >
          {noResultsLabel}
        </p>{/if}
    </div>
  </div>
</div>

<style>
  .select-search {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 4px 6px 10px;
    box-sizing: border-box;
    min-height: 50px;
    height: 50px;
    flex-shrink: 0;
    background: transparent;
    border-bottom: 1px solid var(--m3-outline-variant, var(--border));
    margin: 0 0 6px;
    color: var(--muted);
  }
  .select-search input {
    width: 100%;
    min-width: 0;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: var(--m3-shape-full, 9999px);
    height: 34px;
    box-sizing: border-box;
    background: var(--m3-surface-container-low, var(--surface));
    color: var(--text);
    padding: 6px 14px;
    font-size: 12px;
    line-height: 1.4;
    outline: none;
    box-shadow: none;
  }
  .select-search > :global(svg) {
    flex: none;
  }
  .select-search input:focus {
    border-color: var(--accent-dark);
    box-shadow: inset 0 0 0 1px var(--accent-dark);
    background: var(--m3-surface-container-low, var(--surface));
  }
  .select-empty {
    padding: 17px 10px;
    color: var(--muted);
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .custom-select {
    width: 100%;
    min-width: 0;
  }
  .select-trigger {
    display: flex;
    width: 100%;
    min-width: 0;
    align-items: center;
    gap: 11px;
    text-align: left;
    padding: 11px 14px;
    min-height: 40px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: var(--m3-shape-medium, 14px);
    background: var(--m3-surface-container-low, var(--surface));
    color: var(--text);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1.5;
    transition:
      border-color 160ms,
      background 160ms,
      box-shadow 160ms;
  }
  .select-trigger:hover:not(:disabled) {
    border-color: var(--border-strong);
    background: var(--m3-surface-container-high, var(--surface));
  }
  .select-trigger.expanded {
    border-color: var(--accent-dark);
    box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.15);
    background: var(--surface);
  }
  .select-trigger:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: 3px;
  }
  .trigger-copy {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .select-value {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .select-trigger :global(.select-arrow) {
    flex-shrink: 0;
    color: var(--icon);
    transition:
      transform 190ms ease,
      color 160ms;
  }
  .select-trigger.expanded :global(.select-arrow) {
    transform: rotate(180deg);
    color: var(--accent-dark);
  }
  .instance .select-trigger {
    min-height: 70px;
    padding: 10px 14px;
    gap: 13px;
    background: var(--surface-soft);
  }
  .instance .select-value {
    font-size: 18px;
    font-weight: 550;
    letter-spacing: -0.4px;
    line-height: 1.5;
  }
  .select-label {
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.01em;
    color: var(--muted);
    margin-bottom: 2px;
  }
  .trigger-icon,
  .option-icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .select-popup {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 5px 6px;
    box-sizing: border-box;
    max-height: 344px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--m3-outline, var(--border-strong)) 55%, transparent);
    border-radius: 18px;
    background: var(--m3-surface-container-high, var(--surface-floating));
    color: var(--text);
    box-shadow:
      0 18px 42px rgba(var(--shadow), 0.36),
      0 4px 14px rgba(var(--shadow), 0.2);
    opacity: 0;
    transform: translateY(-6px) scale(0.985);
    transform-origin: top center;
    /* Close immediately: rows are released on dismissal and must not leave an
       empty panel in the top layer while the app changes language. */
    transition:
      opacity 150ms ease,
      transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .select-popup[data-side='above'] {
    transform-origin: bottom center;
    transform: translateY(6px) scale(0.985);
  }
  .select-popup:popover-open {
    display: flex;
    flex-direction: column;
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  .select-popup:not(:popover-open) {
    pointer-events: none;
  }
  .select-popup::backdrop {
    background: transparent;
    pointer-events: none;
  }
  .select-list {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding-right: 4px;
    scrollbar-color: var(--border-strong) transparent;
  }
  .list-spacer {
    pointer-events: none;
  }
  @starting-style {
    .select-popup:popover-open {
      opacity: 0;
      transform: translateY(-6px) scale(0.985);
    }
    .select-popup[data-side='above']:popover-open {
      transform: translateY(6px) scale(0.985);
    }
  }
  .select-option {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    height: var(--option-height);
    min-height: var(--option-height);
    box-sizing: border-box;
    padding: 9px 12px;
    border: 1px solid transparent;
    border-radius: var(--m3-shape-medium, 12px);
    text-align: left;
    color: var(--text);
    font-size: 11px;
    transition:
      background 120ms,
      border-color 120ms;
  }
  .select-option.active {
    background: var(--m3-surface-container-highest, var(--surface-floating-soft));
  }
  .select-option.selected {
    color: var(--accent-dark);
  }
  .select-option.active.selected {
    background: var(--accent-light);
    border-color: var(--accent-border);
  }
  .option-copy {
    display: flex;
    flex: 1;
    min-width: 0;
    flex-direction: column;
    gap: 3px;
  }
  .option-label {
    min-width: 0;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1.5;
  }
  .option-description {
    min-width: 0;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--muted);
    font-size: 9px;
    line-height: 1.5;
    font-weight: 400;
  }
  .select-option :global(.option-check) {
    margin-left: auto;
    color: var(--accent-dark);
    flex-shrink: 0;
  }
  @media (max-width: 680px) {
    .instance .select-value {
      font-size: 15px;
    }
    .instance .select-trigger {
      gap: 10px;
      padding-left: 11px;
      min-height: 65px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .select-popup,
    .select-trigger,
    .select-option,
    .select-trigger :global(.select-arrow) {
      transition-duration: 0.01ms;
    }
  }
</style>
