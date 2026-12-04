<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import {
    Check,
    Folders,
    Pencil,
    Plus,
    Trash2,
    X,
  } from './icons';
  import MaterialSymbol from './icons/MaterialSymbol.svelte';
  import type { Instance } from './model';
  import type { Locale } from './i18n';
  import {
    INSTANCE_CATEGORY_LIMIT,
    INSTANCE_CATEGORY_NAME_MAX,
    INSTANCE_ICON_SIZE_MIN,
    INSTANCE_ICON_SIZE_MAX,
    type LibraryPreferences,
  } from './instance-library';
  import { createLibraryTranslator } from './instance-library.i18n';
  import { scrollHorizontalStripOnWheel } from './overflow-text';

  let {
    library,
    instances,
    locale,
    categoryId = $bindable<string | null>(null),
    oniconsize,
    oncategoryadd,
    oncategoryrename,
    oncategoryremove,
    onorganizerchange,
  }: {
    library: LibraryPreferences;
    instances: Instance[];
    locale: Locale;
    categoryId?: string | null;
    oniconsize: (size: number) => void;
    oncategoryadd: (name: string) => void;
    oncategoryrename: (id: string, name: string) => void;
    oncategoryremove: (id: string) => void;
    onorganizerchange?: (open: boolean) => void;
  } = $props();

  const uid = $props.id();
  const l = $derived(createLibraryTranslator(locale));
  const categories = $derived(library.categories);
  const counts = $derived.by(() => {
    const result = new Map(categories.map((category) => [category.id, 0]));
    result.set('', 0);
    for (const instance of instances) {
      const id =
        instance.categoryId && result.has(instance.categoryId)
          ? instance.categoryId
          : '';
      result.set(id, (result.get(id) ?? 0) + 1);
    }
    return result;
  });
  let open = $state(false);
  let sizeOpen = $state(false);
  let sizePopover = $state<HTMLDivElement>();
  let sizeButton = $state<HTMLButtonElement>();
  let dialog = $state<HTMLDialogElement>();
  let createInput = $state<HTMLInputElement>();
  let renameInput = $state<HTMLInputElement>();
  let newName = $state('');
  let editingId = $state('');
  let editName = $state('');
  let removingId = $state('');
  let origin: HTMLElement | undefined;
  let backdropPressed = false;
  const full = $derived(categories.length >= INSTANCE_CATEGORY_LIMIT);
  const duplicateNew = $derived(duplicate(newName));
  const duplicateEdit = $derived(duplicate(editName, editingId));
  const sizeProgress = $derived(
    ((library.iconSize - INSTANCE_ICON_SIZE_MIN) /
      (INSTANCE_ICON_SIZE_MAX - INSTANCE_ICON_SIZE_MIN)) *
      100
  );

  function positionSize() {
    if (!sizePopover || !sizeButton) return;
    const bounds = sizeButton.getBoundingClientRect();
    sizePopover.style.left = `${Math.max(12, Math.min(bounds.right - 244, window.innerWidth - 256))}px`;
    sizePopover.style.top = `${Math.max(12, Math.min(bounds.bottom + 8, window.innerHeight - 130))}px`;
  }

  function cleanName(name: string) {
    return name.trim().replace(/\s+/g, ' ');
  }

  function duplicate(name: string, exceptId = '') {
    const normalized = cleanName(name).toLocaleLowerCase();
    return (
      !!normalized &&
      categories.some(
        (category) =>
          category.id !== exceptId &&
          category.name.toLocaleLowerCase() === normalized
      )
    );
  }

  function restoreFocus() {
    if (origin?.isConnected) origin.focus({ preventScroll: true });
    origin = undefined;
  }

  function outside(event: MouseEvent | PointerEvent) {
    if (!dialog || event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    );
  }

  function close() {
    open = false;
    editingId = '';
    removingId = '';
    newName = '';
  }

  function create(event: SubmitEvent) {
    event.preventDefault();
    if (!cleanName(newName) || duplicateNew || full) return;
    oncategoryadd(cleanName(newName));
    newName = '';
    createInput?.focus();
  }

  async function edit(id: string, name: string) {
    removingId = '';
    editingId = id;
    editName = name;
    await tick();
    renameInput?.focus();
    renameInput?.select();
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!editingId || !cleanName(editName) || duplicateEdit) return;
    oncategoryrename(editingId, cleanName(editName));
    editingId = '';
  }

  $effect(() => {
    if (
      (categoryId === '' && categories.length === 0) ||
      (categoryId && !categories.some((category) => category.id === categoryId))
    )
      categoryId = null;
  });

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      origin =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : undefined;
      dialog.showModal();
      createInput?.focus({ preventScroll: true });
    } else if (!open && dialog.open) {
      dialog.close();
      restoreFocus();
    }
  });

  $effect(() => {
    onorganizerchange?.(open);
  });

  onDestroy(() => {
    if (dialog?.open) dialog.close();
    onorganizerchange?.(false);
    restoreFocus();
  });
</script>

<svelte:window onresize={() => sizePopover?.hidePopover()} />

<div class="library-controls">
  <div
    class="category-filters"
    role="group"
    aria-label={l('categories')}
    onwheel={(event) => scrollHorizontalStripOnWheel(event.currentTarget, event)}
  >
    <button
      type="button"
      class:active={categoryId === null}
      aria-pressed={categoryId === null}
      onclick={() => (categoryId = null)}
    >
      <MaterialSymbol name="select_all" size={18} /><span>{l('all')}</span><span class="filter-count"
        >{instances.length}</span
      >
    </button>
    {#if categories.length > 0}
      <button
        type="button"
        class:active={categoryId === ''}
        aria-pressed={categoryId === ''}
        onclick={() => (categoryId = '')}
      >
        <span>{l('uncategorized')}</span><span class="filter-count"
          >{counts.get('') ?? 0}</span
        >
      </button>
    {/if}
    {#each categories as category (category.id)}
      <button
        type="button"
        class:active={categoryId === category.id}
        aria-pressed={categoryId === category.id}
        title={category.name}
        onclick={() => (categoryId = category.id)}
      >
        <span class="category-name">{category.name}</span><span
          class="filter-count">{counts.get(category.id) ?? 0}</span
        >
      </button>
    {/each}
  </div>
  <div class="library-tools">
    <button
      type="button"
      bind:this={sizeButton}
      class="size-button"
      class:active={sizeOpen}
      onclick={positionSize}
      popovertarget={`${uid}-size-popover`}
      aria-label={`${l('iconSize')}: ${library.iconSize} px`}
      aria-expanded={sizeOpen}
      aria-controls={`${uid}-size-popover`}
      title={l('iconSize')}
    >
      <MaterialSymbol name="photo_size_select_small" size={18} /><span
        >{library.iconSize}<span class="size-unit">px</span></span
      >
    </button>
    <button
      type="button"
      class="manage-button"
      onclick={() => {
        sizePopover?.hidePopover();
        open = true;
      }}
      title={l('manage')}
      aria-label={l('manage')}
    >
      <MaterialSymbol name="category" size={18} /><span>{l('categories')}</span>
    </button>
  </div>
</div>

<div
  bind:this={sizePopover}
  id={`${uid}-size-popover`}
  class="icon-size-popover"
  popover="auto"
  ontoggle={(event) => (sizeOpen = event.newState === 'open')}
>
  <div class="icon-size-control">
    <label for={`${uid}-size`}
      >{l('iconSize')}
      <output for={`${uid}-size`}>{library.iconSize} px</output></label
    >
    <input
      id={`${uid}-size`}
      type="range"
      min={INSTANCE_ICON_SIZE_MIN}
      max={INSTANCE_ICON_SIZE_MAX}
      step="1"
      value={library.iconSize}
      style={`--range-progress:${sizeProgress}%`}
      aria-valuetext={`${library.iconSize} px`}
      oninput={(event) => oniconsize(event.currentTarget.valueAsNumber)}
    />
    <div class="size-limits" aria-hidden="true">
      <span>{INSTANCE_ICON_SIZE_MIN} px</span><span
        >{INSTANCE_ICON_SIZE_MAX} px</span
      >
    </div>
  </div>
</div>

<dialog
  bind:this={dialog}
  class="library-dialog"
  aria-labelledby={`${uid}-title`}
  aria-describedby={`${uid}-hint`}
  oncancel={(event) => {
    event.preventDefault();
    close();
  }}
  onpointerdown={(event) => (backdropPressed = outside(event))}
  onclick={(event) => {
    if (backdropPressed && outside(event)) close();
    backdropPressed = false;
  }}
>
  {#if open}
    <div class="dialog-heading">
      <span class="heading-icon"><Folders size={23} /></span>
      <div>
        <span class="eyebrow">{l('manage')}</span>
        <h2 id={`${uid}-title`}>{l('categories')}</h2>
      </div>
      <button
        class="icon-button close-button"
        onclick={close}
        aria-label={l('close')}><X size={18} /></button
      >
    </div>
    <p class="dialog-hint" id={`${uid}-hint`}>{l('categoryHint')}</p>
    <form class="create-category" onsubmit={create}>
      <input
        bind:this={createInput}
        bind:value={newName}
        maxlength={INSTANCE_CATEGORY_NAME_MAX}
        disabled={full}
        placeholder={l('categoryName')}
        aria-label={l('categoryName')}
        aria-invalid={duplicateNew}
        aria-describedby={duplicateNew || full
          ? `${uid}-create-feedback`
          : undefined}
      />
      <button
        class="create-button"
        type="submit"
        disabled={!cleanName(newName) || duplicateNew || full}
        title={l('create')}
        aria-label={l('create')}><Plus size={18} /></button
      >
    </form>
    {#if duplicateNew || full}<p
        id={`${uid}-create-feedback`}
        class="feedback"
        aria-live="polite"
      >
        {full ? l('limit', { count: INSTANCE_CATEGORY_LIMIT }) : l('duplicate')}
      </p>{/if}
    <div class="category-list">
      {#each categories as category (category.id)}
        <div class="category-row" class:confirming={removingId === category.id}>
          {#if editingId === category.id}
            <form class="rename-category" onsubmit={save}>
              <input
                bind:this={renameInput}
                bind:value={editName}
                maxlength={INSTANCE_CATEGORY_NAME_MAX}
                aria-label={l('categoryName')}
                aria-invalid={duplicateEdit}
                aria-describedby={duplicateEdit
                  ? `${uid}-rename-feedback`
                  : undefined}
              />
              <button
                class="icon-button save-button"
                type="submit"
                disabled={!cleanName(editName) || duplicateEdit}
                title={l('save')}
                aria-label={l('save')}><Check size={16} /></button
              >
              <button
                class="icon-button"
                type="button"
                onclick={() => (editingId = '')}
                title={l('cancel')}
                aria-label={l('cancel')}><X size={16} /></button
              >
              {#if duplicateEdit}<p
                  id={`${uid}-rename-feedback`}
                  class="feedback"
                  aria-live="polite"
                >
                  {l('duplicate')}
                </p>{/if}
            </form>
          {:else if removingId === category.id}
            <div class="remove-copy">
              <strong>{l('removePrompt', { name: category.name })}</strong>
              <p>{l('removeHint')}</p>
            </div>
            <div class="remove-actions">
              <button onclick={() => (removingId = '')}>{l('cancel')}</button>
              <button
                class="remove-confirm"
                onclick={() => {
                  oncategoryremove(category.id);
                  removingId = '';
                }}>{l('remove')}</button
              >
            </div>
          {:else}
            <span class="category-icon"><Folders size={16} /></span>
            <span class="row-name" title={category.name}>{category.name}</span>
            <span class="row-count">{counts.get(category.id) ?? 0}</span>
            <button
              class="icon-button"
              onclick={() => edit(category.id, category.name)}
              title={l('rename')}
              aria-label={`${l('rename')}: ${category.name}`}
              ><Pencil size={14} /></button
            >
            <button
              class="icon-button remove-button"
              onclick={() => {
                editingId = '';
                removingId = category.id;
              }}
              title={l('remove')}
              aria-label={`${l('remove')}: ${category.name}`}
              ><Trash2 size={14} /></button
            >
          {/if}
        </div>
      {:else}
        <div class="categories-empty">
          <Folders size={32} strokeWidth={1.5} />
          <p>{l('noCategories')}</p>
        </div>
      {/each}
    </div>
  {/if}
</dialog>

<style>
  .library-controls {
    container: library-tools / inline-size;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    flex-shrink: 0;
  }
  .category-filters {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: 1 1 auto;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .category-filters::-webkit-scrollbar {
    display: none;
  }
  .category-filters button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 28px;
    min-height: 28px;
    max-width: 196px;
    flex-shrink: 0;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: calc(8px * var(--ui-corner-factor));
    border-color: var(--m3-outline-variant);
    background: transparent;
    color: var(--text-soft, var(--text));
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--motion-fast) var(--motion-ease),
      color var(--motion-fast) var(--motion-ease);
  }
  .category-filters button.active {
    background: var(--m3-secondary-container);
    color: var(--m3-on-secondary-container);
    border-color: transparent;
  }
  .category-filters button.active .filter-count {
    color: var(--muted);
  }
  .category-filters button:hover:not(.active) {
    background: var(--m3-surface-container-high);
    color: var(--text);
  }
  .category-filters button:focus-visible,
  .library-tools button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .category-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .filter-count {
    color: var(--muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .library-tools {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  @container library-tools (max-width: 380px) {
    .library-tools button > span { display: none; }
  }
  .icon-size-popover {
    position: fixed;
    width: 244px;
    max-width: calc(100vw - 24px);
    margin: 0;
    padding: 16px;
    overflow: visible;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-floating);
    color: var(--text);
    box-shadow: 0 12px 36px rgba(var(--shadow), 0.18);
  }
  .icon-size-control {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .icon-size-control label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: var(--text);
    white-space: nowrap;
  }
  .icon-size-control output {
    color: var(--accent-dark);
    font-variant-numeric: tabular-nums;
    font-size: 11px;
  }
  .icon-size-control input {
    width: 100%;
    min-width: 0;
  }
  .size-limits {
    display: flex;
    justify-content: space-between;
    margin-top: -7px;
    color: var(--muted);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }
  .size-button,
  .manage-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 28px;
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: var(--m3-shape-full, 9999px);
    background: color-mix(in srgb, var(--m3-surface-container-high) 65%, transparent);
    color: var(--text-soft, var(--text));
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--motion-fast) var(--motion-ease),
      color var(--motion-fast) var(--motion-ease);
  }
  .size-button:hover,
  .manage-button:hover {
    background: var(--m3-surface-container-high);
    color: var(--text);
  }
  .size-button > span {
    font-variant-numeric: tabular-nums;
  }
  .size-unit {
    margin-left: 2px;
    font-size: 11px;
    color: var(--muted);
  }
  .size-button.active {
    background: var(--accent);
    color: var(--accent-contrast, #ffffff);
  }
  .size-button.active .size-unit {
    color: var(--accent-contrast, #ffffff);
    opacity: 0.9;
  }
  .library-dialog {
    width: min(520px, calc(100vw - 32px));
    max-width: none;
    max-height: calc(100dvh - 40px);
    padding: 24px;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: 20px;
    background: var(--surface-floating);
    color: var(--text);
    box-shadow: 0 24px 80px rgba(var(--shadow), 0.24);
  }
  .library-dialog::backdrop {
    background: rgba(var(--overlay), 0.46);
  }
  .dialog-heading {
    display: flex;
    align-items: center;
    gap: 13px;
  }
  .heading-icon {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    flex: 0 0 48px;
    border: 1px solid var(--accent-border);
    border-radius: 14px;
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .dialog-heading h2 {
    margin: 3px 0 0;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: -0.5px;
  }
  .eyebrow {
    font-size: 10px;
    color: var(--muted);
  }
  .dialog-hint {
    margin: 17px 0 18px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.7;
  }
  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    flex-shrink: 0;
    border-radius: 8px;
    color: var(--muted);
  }
  .icon-button:hover {
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .close-button {
    margin-left: auto;
    align-self: flex-start;
  }
  .create-category {
    display: flex;
    gap: 8px;
    padding: 6px;
    background: var(--surface-floating-soft);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  .create-category input,
  .rename-category input {
    width: 100%;
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 6px 9px;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--text);
    font-size: 12px;
  }
  .create-category input:focus,
  .rename-category input:focus {
    outline: none;
    border-color: var(--accent-border);
    background: var(--surface-floating);
    box-shadow: 0 0 0 2px var(--accent-light);
  }
  .create-category input::placeholder {
    color: var(--muted);
  }
  .create-button {
    display: grid;
    place-items: center;
    width: 35px;
    height: 34px;
    flex-shrink: 0;
    border-radius: 8px;
    color: var(--accent-contrast);
    background: var(--accent);
  }
  .create-button:hover:not(:disabled) {
    background: var(--accent-hover);
  }
  .category-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin-top: 18px;
  }
  .category-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 52px;
    padding: 9px 10px;
    border: 1px solid var(--border-soft);
    border-radius: 12px;
    background: var(--surface-floating-soft);
  }
  .category-icon {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border-radius: 8px;
    background: var(--surface-floating);
    color: var(--accent-dark);
  }
  .row-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 500;
  }
  .row-count {
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    margin: 0 3px;
  }
  .remove-button:hover {
    color: var(--danger);
    background: var(--danger-surface);
  }
  .rename-category {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    width: 100%;
  }
  .save-button {
    color: var(--accent-dark);
  }
  .feedback {
    flex-basis: 100%;
    padding: 0 5px;
    margin: 7px 0 0;
    font-size: 11px;
    color: var(--danger);
    line-height: 1.6;
  }
  .confirming {
    flex-direction: column;
    align-items: stretch;
    padding: 13px;
    border-color: var(--danger-border);
  }
  .remove-copy strong {
    display: block;
    overflow-wrap: anywhere;
    font-size: 12px;
    font-weight: 550;
  }
  .remove-copy p {
    margin: 6px 0 0;
    font-size: 11px;
    line-height: 1.7;
    color: var(--muted);
  }
  .remove-actions {
    display: flex;
    justify-content: flex-end;
    gap: 7px;
    margin-top: 5px;
  }
  .remove-actions button {
    padding: 7px 10px;
    border: 1px solid var(--border);
    border-radius: 7px;
    color: var(--text);
    font-size: 11px;
  }
  .remove-actions .remove-confirm {
    background: var(--danger-surface);
    color: var(--danger);
    border-color: var(--danger-border);
  }
  .categories-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 34px 14px 23px;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  @media (max-width: 680px) {
    .library-dialog {
      padding: 20px;
    }
  }
</style>
