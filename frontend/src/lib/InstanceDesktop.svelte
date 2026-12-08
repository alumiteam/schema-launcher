<script lang="ts">
  import { onMount, tick, untrack, type Snippet } from 'svelte';
  import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Plus,
    Search,
    X,
    FolderOpen,
    Play,
    Square,
    Settings2,
    Blocks,
    Trash2,
    Clock3,
    LoaderCircle,
    ChevronRight,
    Terminal,
    Download,
    BookOpen,
    Check,
    Folders,
    LayoutGrid,
    GripVertical,
  } from './icons';
  import MaterialSymbol from './icons/MaterialSymbol.svelte';
  import PackagePlus from '@lucide/svelte/icons/package-plus';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import Move from '@lucide/svelte/icons/move';
  import BlockIcon from './BlockIcon.svelte';
  import InstanceIcon from './InstanceIcon.svelte';
  import OverflowText from './OverflowText.svelte';
  import { canScrollHorizontally, normalizeWheelDelta } from './overflow-text';
  import CustomSelect from './CustomSelect.svelte';
  import LibraryControls from './LibraryControls.svelte';
  import { type Instance, type WidgetId } from './model';
  import {
    BASE_COLUMNS,
    DEFAULT_COLUMN_WIDTHS,
    desktopColumnOrder,
    migrateDesktopColumn,
    desktopColumnWidth,
    desktopTileSpans,
    desktopFloors,
    desktopFloorCount,
    desktopActiveFloor,
    removeDesktopFloor,
    DESKTOP_LAYOUTS,
    MAX_FLOORS,
    type DesktopLayout,
    type DesktopColumn,
  } from './instance-desktop-layout';
  import { desktopLayoutText } from './desktop-layout.i18n';
  import { type LibraryPreferences } from './instance-library';
  import {
    createTranslator,
    translateInstanceName,
    translateInstanceDescription,
    type Locale,
  } from './i18n';
  import { createDesktopTranslator } from './instance-desktop.i18n';
  import { createAdventurePassportTranslator } from './adventure-passport.i18n';
  import { formatPlaytime } from './playtime';
  import { createInstanceSearchIndex } from './instance-search';
  import { createLibraryTranslator } from './instance-library.i18n';
  import { libraryGridColumns, libraryGridWindow } from './instance-library';
  import { widgetVisibility } from './widget-visibility';

  let {
    instances,
    selectedInstanceId,
    selectedPreview,
    locale,
    library,
    runningInstanceId = '',
    launching = false,
    stopping = false,
    downloadInstanceId = '',
    downloadPercent = 0,
    manualLaunchConfigured = false,
    onselect,
    onlaunch,
    onstop,
    onadd,
    onmanage,
    onmods,
    onfolder,
    onremove,
    onconsole,
    onpassport,
    oniconsize,
    oncategoryadd,
    oncategoryrename,
    oncategoryremove,
    oncategoryassign,
    onorganizerchange,
    widgets = [],
    widgetContent,
    onwidgets,
    onwidgetclose,
  }: {
    instances: Instance[];
    selectedInstanceId: string;
    selectedPreview?: Instance;
    locale: Locale;
    library: LibraryPreferences;
    runningInstanceId?: string;
    launching?: boolean;
    stopping?: boolean;
    downloadInstanceId?: string;
    downloadPercent?: number;
    manualLaunchConfigured?: boolean;
    onselect: (id: string) => void;
    onlaunch: (instance: Instance) => void;
    onstop: () => void;
    onadd: (categoryId?: string) => void;
    onmanage: (instance: Instance) => void;
    onmods: (instance: Instance) => void;
    onfolder: (instance?: Instance) => void;
    onremove: (instance: Instance) => void;
    onconsole?: (instance: Instance) => void;
    onpassport?: (instance: Instance) => void;
    oniconsize: (size: number) => void;
    oncategoryadd: (name: string) => void;
    oncategoryrename: (id: string, name: string) => void;
    oncategoryremove: (id: string) => void;
    oncategoryassign: (instanceId: string, categoryId: string) => void;
    onorganizerchange?: (open: boolean) => void;
    widgets?: { id: WidgetId; title: string; icon: typeof Plus }[];
    widgetContent?: Snippet<[WidgetId]> | Snippet<[WidgetId, boolean]>;
    onwidgets?: () => void;
    onwidgetclose?: (id: WidgetId) => void;
  } = $props();

  const t = $derived(createTranslator(locale));
  const d = $derived(createDesktopTranslator(locale));
  const passportText = $derived(createAdventurePassportTranslator(locale));
  const l = $derived(createLibraryTranslator(locale));
  const categories = $derived(library.categories);
  let search = $state('');
  let widgetsButton = $state<HTMLButtonElement>();
  let categoryId = $state<string | null>(null);
  let grid = $state<HTMLDivElement>();
  let searchInput = $state<HTMLInputElement>();
  let libraryCanvas = $state<HTMLDivElement>();
  let libraryViewport = $state({ width: 0, height: 600 });
  let gridFirstRow = $state(0);
  let measuredColumns = $state<number>();
  const gridColumns = $derived(
    measuredColumns ??
      libraryGridColumns(libraryViewport.width, library.iconSize)
  );
  let visibleWidgets = $state<Record<string, boolean>>({});
  let contextMenu = $state<{
    instanceId: string | null;
    x: number;
    y: number;
  } | null>(null);
  let menuElement = $state<HTMLDivElement>();
  let menuOrigin: HTMLElement | null = null;
  let menuRevision = 0;
  const menuInstance = $derived(
    contextMenu?.instanceId
      ? instances.find((item) => item.id === contextMenu?.instanceId)
      : undefined
  );
  const selected = $derived(
    selectedPreview?.id === selectedInstanceId
      ? selectedPreview
      : instances.find((item) => item.id === selectedInstanceId)
  );
  const searchQuery = $derived(search.trim().toLocaleLowerCase(locale));
  const searchIndex = $derived(createInstanceSearchIndex(instances, locale));
  const categoryIds = $derived(
    new Set(categories.map((category) => category.id))
  );
  const categoryOptions = $derived([
    { value: '', label: l('uncategorized') },
    ...categories.map((category) => ({
      value: category.id,
      label: category.name,
    })),
  ]);
  const visible = $derived(
    !searchQuery && categoryId === null
      ? instances
      : instances.filter(
          (item, index) =>
            (!searchQuery || searchIndex[index].includes(searchQuery)) &&
            (categoryId === null ||
              (categoryId === ''
                ? !item.categoryId || !categoryIds.has(item.categoryId)
                : item.categoryId === categoryId))
        )
  );
  const selectedVisible = $derived(
    visible.some((item) => item.id === selectedInstanceId)
  );
  const gridRange = $derived(
    libraryGridWindow(
      visible.length,
      gridColumns,
      library.iconSize,
      gridFirstRow,
      libraryViewport.height
    )
  );
  const gridItems = $derived(
    visible.length > 120
      ? visible.slice(gridRange.start, gridRange.end)
      : visible
  );
  const renderedSelected = $derived(
    gridItems.some((item) => item.id === selectedInstanceId)
  );
  $effect.pre(() => {
    const { start, end } = gridRange;
    if (visible.length <= 120 || !grid || !libraryCanvas) return;
    const focused = document.activeElement as HTMLElement | null;
    const index = Number(focused?.dataset.instanceIndex);
    if (
      focused &&
      grid.contains(focused) &&
      Number.isFinite(index) &&
      (index < start || index >= end)
    )
      libraryCanvas.focus({ preventScroll: true });
  });
  function measureLibrary() {
    if (!libraryCanvas) return;
    const {
      clientWidth: width,
      clientHeight: height,
      scrollTop: top,
    } = libraryCanvas;
    if (width && height && (width !== libraryViewport.width || height !== libraryViewport.height))
      libraryViewport = { width, height };
    gridFirstRow = Math.floor(Math.max(0, top - 12) / (library.iconSize + 32));
  }
  $effect(() => {
    const node = libraryCanvas;
    const element = grid;
    void library.iconSize;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      measureLibrary();
      // Use resolved CSS tracks so fractional DPI and resized panels stay aligned.
      if (element?.clientWidth) {
        const tracks = getComputedStyle(element).gridTemplateColumns;
        if (tracks && tracks !== 'none')
          measuredColumns = tracks.trim().split(/\s+/).length;
      }
    });
    observer.observe(node);
    if (element) observer.observe(element);
    return () => observer.disconnect();
  });
  $effect(() => {
    void searchQuery;
    void categoryId;
    if (libraryCanvas) {
      libraryCanvas.scrollTop = 0;
      untrack(measureLibrary);
    }
  });
  const selectedRunning = $derived(
    !!selected && selected.id === runningInstanceId
  );
  const selectedDownloading = $derived(
    !!selected && selected.id === downloadInstanceId
  );
  const busy = $derived(launching || !!downloadInstanceId);
  const percent = $derived(
    Math.round(Math.max(0, Math.min(100, downloadPercent || 0)))
  );
  const canLaunch = $derived(!!selected && !busy && !runningInstanceId);
  const canManage = $derived(
    !!selected && !launching && !selectedRunning && !selectedDownloading
  );
  const dateFormatter = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  );
  const lastPlayed = $derived.by(() => {
    const date = selected?.playtime?.lastPlayedAt;
    if (!date || !Number.isFinite(Date.parse(date)))
      return t('playtimeNeverPlayed');
    return dateFormatter.format(new Date(date));
  });

  const LAYOUT_STORAGE_KEY = 'schema-workspace-layout-v3';
  const DEFAULT_WIDTHS = DEFAULT_COLUMN_WIDTHS;

  const layoutText = (key: Parameters<typeof desktopLayoutText>[1]) =>
    desktopLayoutText(locale, key);
  const defaultLayout: DesktopLayout = 'flow';
  let layoutMode = $state<DesktopLayout>(defaultLayout);
  let savedColumnFloors = $state(desktopFloors(null));
  let floorCount = $state(1);
  let activeFloor = $state(0);
  let arranging = $state(false);
  let arrangeButton: HTMLButtonElement;
  let activePanRow: HTMLElement | null = null;
  let focusedColumn = $state<DesktopColumn>('library');
  let savedColumnOrder = $state<DesktopColumn[]>([...BASE_COLUMNS]);
  const columnOrder = $derived(
    desktopColumnOrder(
      savedColumnOrder,
      widgets.map((widget) => widget.id)
    )
  );
  let columnWidths = $state<Record<DesktopColumn, number>>({
    ...DEFAULT_WIDTHS,
  });
  const columnFloors = $derived(desktopFloors(savedColumnFloors, columnOrder));
  let overviewMode = $state(false);
  let stripElement = $state<HTMLDivElement>();
  let workspaceWidth = $state(0);
  let isDraggingStrip = $state(false);
  type DragSlot = {
    col: DesktopColumn;
    left: number;
    width: number;
    center: number;
    top: number;
    height: number;
  };
  let activePanelDrag = $state<{
    col: DesktopColumn;
    startIdx: number;
    targetIdx: number;
    dx: number;
    dy: number;
    shiftAmount: number;
    slots: DragSlot[];
    floor: number;
    targetFloor: number;
  } | null>(null);
  let activeResizeCol = $state<DesktopColumn | null>(null);
  let capturedPointer: { element: HTMLElement; id: number } | null = null;
  let dragRow: HTMLElement | null = null;
  let panelStartScroll = 0;
  let panelStartScrollTop = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartScroll = 0;
  let resizeStartWidth = 0;

  const isLayoutCustomized = $derived(
    layoutMode !== defaultLayout ||
      floorCount !== 1 ||
      Object.values(columnFloors).some((floor) => floor !== 0) ||
      columnOrder.some(
        (col, index) =>
          col !==
          desktopColumnOrder(
            [],
            widgets.map((widget) => widget.id)
          )[index]
      ) ||
      columnOrder.some(
        (col) => panelWidth(col) !== desktopColumnWidth(col, undefined)
      )
  );

  function panelWidth(col: DesktopColumn) {
    return desktopColumnWidth(col, columnWidths[col]);
  }

  function saveLayoutPrefs() {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        LAYOUT_STORAGE_KEY,
        JSON.stringify({
          columnOrder: savedColumnOrder,
          columnWidths,
          columnFloors,
          floorCount,
          layoutMode,
          activeFloor,
        })
      );
    } catch {
      /* Ignore storage quota errors */
    }
  }

  onMount(() => {
    try {
      const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        savedColumnFloors = desktopFloors(parsed?.columnFloors, columnOrder);
        floorCount = desktopFloorCount(parsed?.floorCount, columnFloors);
        activeFloor = desktopActiveFloor(parsed?.activeFloor, floorCount);
        if (DESKTOP_LAYOUTS.includes(parsed?.layoutMode))
          layoutMode = parsed.layoutMode;
        if (Array.isArray(parsed?.columnOrder)) {
          savedColumnOrder = parsed.columnOrder.filter(
            (col: unknown): col is DesktopColumn =>
              typeof col === 'string' && /^(?:custom:)?[\w-]{1,80}$/.test(col)
          );
        }
        if (parsed?.columnWidths && typeof parsed.columnWidths === 'object') {
          for (const savedId of Object.keys(parsed.columnWidths).filter((id) =>
            /^(?:custom:)?[\w-]{1,80}$/.test(id)
          )) {
            const col = migrateDesktopColumn(savedId);
            if (col !== savedId && Object.prototype.hasOwnProperty.call(parsed.columnWidths, col)) continue;
            columnWidths[col] = desktopColumnWidth(
              col,
              parsed.columnWidths[savedId]
            );
          }
        }
        if (
          Array.isArray(parsed?.columnOrder) &&
          parsed.columnOrder.includes('inspector') &&
          parsed?.columnWidths?.library === 540
        )
          columnWidths.library = DEFAULT_WIDTHS.library;
      }
    } catch {
      /* Ignore invalid saved layout */
    }
  });

  const activeCategoryName = $derived.by(() => {
    if (categoryId === null) return l('showAll');
    if (categoryId === '') return l('uncategorized');
    return (
      categories.find((cat) => cat.id === categoryId)?.name ?? l('showAll')
    );
  });

  function captureColumnRects(): Map<string, DOMRect> {
    const map = new Map<string, DOMRect>();
    if (!stripElement) return map;
    for (const el of stripElement.querySelectorAll<HTMLElement>(
      '[data-workspace-col]'
    )) {
      el.getAnimations?.().forEach((anim) => anim.cancel());
      const id = el.dataset.workspaceCol;
      if (id && !el.closest('[hidden]'))
        map.set(id, el.getBoundingClientRect());
    }
    return map;
  }

  function playFlipAnimation(before: Map<string, DOMRect>, skipCol?: string) {
    if (!stripElement || typeof Element.prototype.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    for (const el of stripElement.querySelectorAll<HTMLElement>(
      '[data-workspace-col]'
    )) {
      const id = el.dataset.workspaceCol;
      if (!id || id === skipCol) continue;
      const prev = before.get(id);
      if (!prev || !prev.width || !prev.height) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          {
            duration: 240,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    }
  }

  async function focusColumn(col: DesktopColumn, focusTarget: 'header' | 'launch' | 'search' = 'header') {
    focusedColumn = col;
    activeFloor = columnFloors[col];
    saveLayoutPrefs();
    if (overviewMode) overviewMode = false;
    if (!stripElement) return;
    await tick();
    const el = stripElement.querySelector<HTMLElement>(
      `[data-workspace-col="${CSS.escape(col)}"]`
    );
    if (focusTarget !== 'search') {
      const header = el?.querySelector<HTMLElement>('.workspace-window-header');
      const target = focusTarget === 'launch'
        ? el?.querySelector<HTMLElement>('.launch-action:enabled') ?? header
        : header;
      target?.focus({ preventScroll: true });
    }
    el?.scrollIntoView({
      behavior: 'instant',
      inline: 'center',
      block: 'nearest',
    });
  }

  async function hideWidget(id: WidgetId) {
    if (!onwidgetclose) return;
    const row = columnOrder.filter(
      (col) => columnFloors[col] === columnFloors[id]
    );
    const index = row.indexOf(id);
    const next = row[index + 1] ?? row[index - 1];
    onwidgetclose(id);
    await tick();
    if (next) {
      focusedColumn = next;
      const header = stripElement?.querySelector<HTMLElement>(
        `[data-workspace-col="${CSS.escape(next)}"] .workspace-window-header`
      );
      if (header) {
        header.focus({ preventScroll: true });
      } else widgetsButton?.focus({ preventScroll: true });
    } else widgetsButton?.focus({ preventScroll: true });
  }

  async function moveColumn(col: DesktopColumn, delta: -1 | 1) {
    const row = columnOrder.filter(
      (id) => columnFloors[id] === columnFloors[col]
    );
    const idx = row.indexOf(col);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= row.length) return;
    const before = captureColumnRects();
    const next = [...columnOrder];
    const a = next.indexOf(col),
      b = next.indexOf(row[target]);
    [next[a], next[b]] = [next[b], next[a]];
    savedColumnOrder = next;
    saveLayoutPrefs();
    await tick();
    playFlipAnimation(before);
    focusColumn(col);
  }

  function selectFloor(floor: number) {
    activeFloor = desktopActiveFloor(floor, floorCount);
    focusedColumn =
      columnOrder.find((col) => columnFloors[col] === activeFloor) ??
      focusedColumn;
    overviewMode = false;
    saveLayoutPrefs();
  }

  async function moveToFloor(col: DesktopColumn, floor: number) {
    if (floor < 0 || floor >= MAX_FLOORS) return;
    const before = captureColumnRects();
    floorCount = Math.max(floorCount, floor + 1);
    savedColumnFloors = { ...columnFloors, [col]: floor };
    activeFloor = floor;
    saveLayoutPrefs();
    await tick();
    playFlipAnimation(before);
    focusColumn(col);
  }

  async function removeFloor(floor: number) {
    if (floorCount <= 1) return;
    const before = captureColumnRects();
    savedColumnFloors = removeDesktopFloor(columnFloors, floor);
    floorCount -= 1;
    activeFloor = desktopActiveFloor(
      activeFloor >= floor ? activeFloor - 1 : activeFloor,
      floorCount
    );
    saveLayoutPrefs();
    await tick();
    playFlipAnimation(before);
  }

  async function resetLayout() {
    const before = captureColumnRects();
    savedColumnOrder = [...BASE_COLUMNS];
    savedColumnFloors = desktopFloors(null);
    floorCount = 1;
    activeFloor = 0;
    layoutMode = defaultLayout;
    columnWidths = { ...DEFAULT_WIDTHS };
    overviewMode = false;
    saveLayoutPrefs();
    await tick();
    playFlipAnimation(before);
  }

  function capturePointer(event: PointerEvent) {
    const element = event.currentTarget as HTMLElement;
    capturedPointer = { element, id: event.pointerId };
    element.setPointerCapture?.(event.pointerId);
  }

  function cancelDesktopInteraction() {
    const pointer = capturedPointer;
    capturedPointer = null;
    activePanelDrag = null;
    dragRow = null;
    if (activeResizeCol) saveLayoutPrefs();
    activeResizeCol = null;
    isDraggingStrip = false;
    activePanRow = null;
    if (pointer?.element.hasPointerCapture?.(pointer.id))
      pointer.element.releasePointerCapture(pointer.id);
  }

  function startPanelHeaderDrag(event: PointerEvent, col: DesktopColumn) {
    if (!arranging || capturedPointer || event.button !== 0 || !stripElement) return;
    if (
      event.target instanceof Element &&
      event.target.closest('button, input, select, a')
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    cancelDesktopInteraction();
    focusedColumn = col;
    dragRow = (event.currentTarget as HTMLElement).closest('.workspace-strip');
    panelStartScroll = dragRow?.scrollLeft ?? 0;
    panelStartScrollTop = dragRow?.scrollTop ?? 0;
    dragStartX = event.clientX;
    dragStartY = event.clientY;

    const slots: DragSlot[] = [];
    for (const c of columnOrder.filter(
      (id) => columnFloors[id] === columnFloors[col]
    )) {
      const el = stripElement.querySelector<HTMLElement>(
        `[data-workspace-col="${CSS.escape(c)}"]`
      );
      if (!el) continue;
      el.getAnimations?.().forEach((anim) => anim.cancel());
      const { left, width, top, height } = el.getBoundingClientRect();
      slots.push({
        col: c,
        left,
        width,
        top,
        height,
        center: left + width / 2,
      });
    }
    const startIdx = slots.findIndex((s) => s.col === col);
    if (startIdx < 0) return;

    const gap = dragRow
      ? parseFloat(getComputedStyle(dragRow).columnGap) || 0
      : 14;
    activePanelDrag = {
      col,
      startIdx,
      targetIdx: startIdx,
      dx: 0,
      dy: 0,
      shiftAmount: slots[startIdx].width + gap,
      slots,
      floor: columnFloors[col],
      targetFloor: columnFloors[col],
    };
    capturePointer(event);
  }

  function movePanelHeaderDrag(event: PointerEvent) {
    if (!activePanelDrag || event.pointerId !== capturedPointer?.id) return;
    if (!(event.buttons & 1)) {
      cancelDesktopInteraction();
      return;
    }
    const { startIdx, slots } = activePanelDrag;
    const dx =
      event.clientX -
      dragStartX +
      (dragRow?.scrollLeft ?? 0) -
      panelStartScroll;
    const dy = event.clientY - dragStartY;
    const draggedCenter = slots[startIdx].center + dx;

    let targetIdx = startIdx;
    if (dx > 0) {
      for (let i = startIdx + 1; i < slots.length; i++) {
        if (draggedCenter > slots[i].left + slots[i].width * 0.42) {
          targetIdx = i;
        }
      }
    } else if (dx < 0) {
      for (let i = startIdx - 1; i >= 0; i--) {
        if (draggedCenter < slots[i].left + slots[i].width * 0.58) {
          targetIdx = i;
        }
      }
    }

    activePanelDrag.targetFloor = activePanelDrag.floor;
    const floorTarget = document.elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-floor-target]');
    if (floorTarget) activePanelDrag.targetFloor = Number(floorTarget.dataset.floorTarget);
    activePanelDrag.dx = dx;
    activePanelDrag.dy = dy;
    if ((layoutMode !== 'flow' || overviewMode) && stripElement) {
      let distance = Infinity;
      const x = event.clientX + (dragRow?.scrollLeft ?? 0) - panelStartScroll;
      const y = event.clientY + (dragRow?.scrollTop ?? 0) - panelStartScrollTop;
      for (const [index, slot] of slots.entries()) {
        const nextDistance = Math.hypot(
          Math.max(slot.left - x, x - slot.left - slot.width, 0),
          Math.max(slot.top - y, y - slot.top - slot.height, 0)
        );
        if (nextDistance < distance) {
          distance = nextDistance;
          targetIdx = index;
        }
      }
    }
    activePanelDrag.targetIdx = targetIdx;
  }

  async function stopPanelHeaderDrag(event: PointerEvent) {
    if (!activePanelDrag || event.pointerId !== capturedPointer?.id) return;
    const { col, startIdx, targetIdx, slots, floor, targetFloor } =
      activePanelDrag;
    const before = captureColumnRects();
    cancelDesktopInteraction();
    await tick();

    if (floor !== targetFloor) {
      await moveToFloor(col, targetFloor);
    } else if (startIdx !== targetIdx) {
      const next = [...columnOrder];
      const target = slots[targetIdx].col;
      if (!next.includes(col) || !next.includes(target)) return;
      next.splice(next.indexOf(col), 1);
      next.splice(
        next.indexOf(target) + (targetIdx > startIdx ? 1 : 0),
        0,
        col
      );
      savedColumnOrder = next;
      saveLayoutPrefs();
      await tick();
      playFlipAnimation(before);
    } else playFlipAnimation(before);
  }

  function getColumnTransform(
    col: DesktopColumn,
    colIndex: number
  ): string | undefined {
    if (
      !activePanelDrag ||
      columnFloors[col] !== activePanelDrag.floor ||
      layoutMode !== 'flow' ||
      overviewMode
    )
      return undefined;
    if (activePanelDrag.col === col) {
      return `translate3d(${activePanelDrag.dx}px, ${activePanelDrag.dy}px, 0)`;
    }
    const { startIdx, targetIdx, shiftAmount } = activePanelDrag;
    if (startIdx < targetIdx && colIndex > startIdx && colIndex <= targetIdx) {
      return `translate3d(${-shiftAmount}px, 0, 0)`;
    }
    if (startIdx > targetIdx && colIndex < startIdx && colIndex >= targetIdx) {
      return `translate3d(${shiftAmount}px, 0, 0)`;
    }
    return 'translate3d(0, 0, 0)';
  }

  /* Interactive Column Width Resize */
  function startColumnResize(event: PointerEvent, col: DesktopColumn) {
    if (!arranging || capturedPointer || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    cancelDesktopInteraction();
    activeResizeCol = col;
    dragStartX = event.clientX;
    const panel = (event.currentTarget as HTMLElement).closest(
      '[data-workspace-col]'
    );
    resizeStartWidth =
      panel?.getBoundingClientRect().width ?? columnWidths[col];
    capturePointer(event);
  }

  function moveColumnResize(event: PointerEvent) {
    if (!activeResizeCol || event.pointerId !== capturedPointer?.id) return;
    if (!(event.buttons & 1)) {
      cancelDesktopInteraction();
      return;
    }
    const col = activeResizeCol;
    const nextWidth = desktopColumnWidth(
      col,
      Math.round(resizeStartWidth + (event.clientX - dragStartX))
    );
    if (columnWidths[col] !== nextWidth) {
      columnWidths[col] = nextWidth;
    }
  }

  function stopColumnResize(event: PointerEvent) {
    if (!activeResizeCol || event.pointerId !== capturedPointer?.id) return;
    cancelDesktopInteraction();
  }

  function resetColumnWidth(col: DesktopColumn) {
    columnWidths[col] =
      DEFAULT_WIDTHS[col as keyof typeof DEFAULT_WIDTHS] ?? 340;
    saveLayoutPrefs();
  }

  /* Strip Background Pan */
  function startStripDrag(event: PointerEvent) {
    if (capturedPointer || overviewMode || layoutMode !== 'flow') return;
    if (event.button !== 0 && event.button !== 1) return;
    if (event.button === 0 && event.target !== event.currentTarget) return;
    if (
      event.target instanceof Element &&
      event.target.closest(
        'button, input, textarea, select, a, [role="option"], .workspace-window-header, .workspace-col-resizer'
      )
    ) {
      return;
    }
    if (!stripElement) return;
    cancelDesktopInteraction();
    activePanRow = event.currentTarget as HTMLElement;
    isDraggingStrip = true;
    dragStartX = event.clientX;
    dragStartScroll = activePanRow.scrollLeft;
    capturePointer(event);
  }

  function moveStripDrag(event: PointerEvent) {
    if (!isDraggingStrip || !activePanRow || event.pointerId !== capturedPointer?.id) return;
    const dx = event.clientX - dragStartX;
    activePanRow.scrollLeft = dragStartScroll - dx;
  }

  function stopStripDrag(event: PointerEvent) {
    if (!isDraggingStrip || event.pointerId !== capturedPointer?.id) return;
    cancelDesktopInteraction();
  }

  function handleStripWheel(event: WheelEvent) {
    if (overviewMode || layoutMode !== 'flow') return;
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (canScrollHorizontally(event.target, event.currentTarget as Element)) {
      return;
    }
    if (
      event.shiftKey ||
      !(event.target as Element | null)?.closest(
        '.desktop-canvas, .workspace-inspector-body, .workspace-widget-body'
      )
    ) {
      event.preventDefault();
      (event.currentTarget as HTMLElement).scrollBy({
        left: normalizeWheelDelta(event, 'y') * 1.15,
        behavior: 'auto',
      });
    }
  }

  type MenuAction = {
    id: string;
    label: string;
    icon: typeof Plus;
    disabled?: boolean;
    danger?: boolean;
    separator?: boolean;
    run: () => void;
  };
  const menuActions = $derived.by((): MenuAction[] => {
    const actions: MenuAction[] = [];
    const item = menuInstance;
    if (item) {
      const isRunning = item.id === runningInstanceId;
      const editable =
        !launching && !isRunning && item.id !== downloadInstanceId;
      actions.push(
        isRunning
          ? {
              id: 'stop',
              label: t(stopping ? 'stoppingMinecraft' : 'stopMinecraft'),
              icon: Square,
              disabled: stopping,
              run: onstop,
            }
          : {
              id: 'launch',
              label:
                item.installation ||
                (manualLaunchConfigured && !item.rootDirectory)
                  ? d('desktopLaunch')
                  : t('downloadMinecraft'),
              icon:
                item.installation ||
                (manualLaunchConfigured && !item.rootDirectory)
                  ? Play
                  : Download,
              disabled: busy || !!runningInstanceId,
              run: () => launch(item),
            },
        {
          id: 'edit',
          label: d('desktopEdit'),
          icon: Settings2,
          disabled: !editable,
          separator: true,
          run: () => onmanage(item),
        },
        {
          id: 'mods',
          label: d('desktopMods'),
          icon: Blocks,
          disabled: !editable,
          run: () => onmods(item),
        },
        {
          id: 'folder',
          label: t('openFolder'),
          icon: FolderOpen,
          run: () => onfolder(item),
        }
      );
      if (onconsole) {
        actions.push({
          id: 'console',
          label: t('gameConsole'),
          icon: Terminal,
          run: () => onconsole?.(item),
        });
      }
      if (onpassport) {
        actions.push({
          id: 'passport',
          label: passportText('title'),
          icon: BookOpen,
          run: () => onpassport?.(item),
        });
      }
      actions.push({
        id: 'remove',
        label: d('desktopRemove'),
        icon: Trash2,
        disabled: !editable,
        danger: true,
        separator: true,
        run: () => onremove(item),
      });
    }
    actions.push({
      id: 'add',
      label: t('addInstance'),
      icon: Plus,
      separator: !!item,
      run: addToCategory,
    });
    return actions;
  });

  function launch(item: Instance) {
    if (!busy && !runningInstanceId) onlaunch(item);
  }

  function addToCategory() {
    onadd(categoryId || undefined);
  }

  async function navigate(event: KeyboardEvent, index: number) {
    if (
      event.key === 'ContextMenu' ||
      (event.shiftKey && event.key === 'F10')
    ) {
      await openContextMenu(
        event,
        event.currentTarget as HTMLButtonElement,
        visible[index]
      );
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      launch(visible[index]);
      return;
    }
    if (
      ![
        'ArrowRight',
        'ArrowLeft',
        'ArrowDown',
        'ArrowUp',
        'Home',
        'End',
      ].includes(event.key)
    )
      return;
    const columns = gridColumns;
    let next = index;
    switch (event.key) {
      case 'ArrowRight':
        next += 1;
        break;
      case 'ArrowLeft':
        next -= 1;
        break;
      case 'ArrowDown':
        next += columns;
        break;
      case 'ArrowUp':
        next -= columns;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = visible.length - 1;
        break;
    }
    event.preventDefault();
    next = Math.max(0, Math.min(visible.length - 1, next));
    if (visible[next]) {
      onselect(visible[next].id);
      if (visible.length > 120 && libraryCanvas) {
        const rowTop =
          12 + Math.floor(next / columns) * (library.iconSize + 32);
        if (rowTop < libraryCanvas.scrollTop) libraryCanvas.scrollTop = rowTop;
        else if (
          rowTop + library.iconSize + 24 >
          libraryCanvas.scrollTop + libraryCanvas.clientHeight
        )
          libraryCanvas.scrollTop =
            rowTop + library.iconSize + 24 - libraryCanvas.clientHeight;
        measureLibrary();
      }
      await tick();
      grid
        ?.querySelector<HTMLButtonElement>(`[data-instance-index="${next}"]`)
        ?.focus();
    }
  }

  function clearSearch() {
    search = '';
    searchInput?.focus();
  }

  function enabledMenuButtons() {
    return Array.from(
      menuElement?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)'
      ) ?? []
    );
  }

  function closeContextMenu(restoreFocus = false) {
    menuRevision += 1;
    contextMenu = null;
    if (restoreFocus && menuOrigin?.isConnected) menuOrigin.focus();
    menuOrigin = null;
  }

  async function openContextMenu(
    event: MouseEvent | KeyboardEvent,
    origin: HTMLElement,
    item?: Instance
  ) {
    event.preventDefault();
    event.stopPropagation();
    const revision = ++menuRevision;
    menuOrigin = origin;
    const originBounds = origin.getBoundingClientRect();
    contextMenu = {
      instanceId: item?.id ?? null,
      x:
        event instanceof MouseEvent
          ? event.clientX
          : originBounds.left + Math.min(24, originBounds.width),
      y: event instanceof MouseEvent ? event.clientY : originBounds.bottom,
    };
    if (item) onselect(item.id);
    await tick();
    if (revision !== menuRevision || !contextMenu || !menuElement) return;
    const bounds = menuElement.getBoundingClientRect();
    contextMenu.x = Math.max(
      8,
      Math.min(contextMenu.x, window.innerWidth - bounds.width - 8)
    );
    contextMenu.y = Math.max(
      8,
      Math.min(contextMenu.y, window.innerHeight - bounds.height - 8)
    );
    await tick();
    if (revision === menuRevision) enabledMenuButtons()[0]?.focus();
  }

  function openCanvasMenu(event: MouseEvent) {
    if (
      event.target instanceof Element &&
      event.target.closest(
        'button, input, textarea, select, a, [contenteditable]'
      )
    )
      return;
    void openContextMenu(event, event.currentTarget as HTMLElement);
  }

  function canvasKeydown(event: KeyboardEvent) {
    if (
      event.target === event.currentTarget &&
      visible.length &&
      [
        'ArrowRight',
        'ArrowLeft',
        'ArrowDown',
        'ArrowUp',
        'Home',
        'End',
      ].includes(event.key)
    ) {
      void navigate(event, Math.min(visible.length - 1, gridRange.start));
      return;
    }
    if (
      event.target === event.currentTarget &&
      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
    )
      void openContextMenu(event, event.currentTarget as HTMLElement);
  }

  function menuKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu(true);
      return;
    }
    const buttons = enabledMenuButtons();
    const index = buttons.findIndex(
      (button) => button === document.activeElement
    );
    let next = index;
    switch (event.key) {
      case 'ArrowDown':
        next = (index + 1) % buttons.length;
        break;
      case 'ArrowUp':
        next = (index - 1 + buttons.length) % buttons.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = buttons.length - 1;
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        event.stopPropagation();
        buttons[Math.max(0, index)]?.click();
        return;
      case 'Tab':
        closeContextMenu(true);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    buttons[next]?.focus();
  }

  function runMenuAction(action: MenuAction) {
    if (action.disabled) return;
    closeContextMenu(true);
    action.run();
  }

  function dismissOutside(event: PointerEvent) {
    if (
      contextMenu &&
      event.target instanceof Node &&
      !menuElement?.contains(event.target)
    )
      closeContextMenu();
  }

  function finishArranging() {
    cancelDesktopInteraction();
    overviewMode = false;
    arranging = false;
  }

  function pointerCancelled(event: PointerEvent) {
    if (capturedPointer?.id === event.pointerId && capturedPointer.element === event.target)
      cancelDesktopInteraction();
  }

  function windowKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (contextMenu && event.key === 'Escape') {
      event.preventDefault();
      closeContextMenu(true);
      return;
    }
    if (event.key === 'Escape' && arranging) {
      event.preventDefault();
      finishArranging();
      arrangeButton.focus();
      return;
    }
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        selectFloor(activeFloor + (event.key === 'ArrowDown' ? 1 : -1));
        return;
      }
      if (event.key === '1') {
        event.preventDefault();
        focusColumn('library');
      } else if (event.key === '2' && instances.length > 0) {
        event.preventDefault();
        void focusColumn('library', 'launch');
      } else if (event.key.toLowerCase() === 'o' && arranging) {
        event.preventDefault();
        overviewMode = !overviewMode;
      }
    }
  }
</script>

<svelte:window
  onpointerdown={dismissOutside}
  onkeydown={windowKeydown}
  onblur={cancelDesktopInteraction}
  onresize={() => {
    cancelDesktopInteraction();
    closeContextMenu(true);
  }}
/>

{#snippet closeWidget(id: WidgetId, title: string)}
  {#if onwidgetclose}
    <button
      type="button"
      class="workspace-close-btn"
      title={`${layoutText('hideWidget')}: ${title}`}
      aria-label={`${layoutText('hideWidget')}: ${title}`}
      onclick={() => void hideWidget(id)}
      ><X size={14} strokeWidth={2} /></button
    >
  {/if}
{/snippet}

{#snippet launchPanel()}
  <div class="workspace-inspector-body">
    {#if selected}
      {#if !selectedVisible}<p class="selection-filter-hint">{l('hiddenSelection')}</p>{/if}
      {#key selected.id}
        <div class="selected-summary workspace-switch-card">
          <div class="selected-icon"><InstanceIcon instance={selected} size={48} /></div>
          <h2>{translateInstanceName(selected, locale)}</h2>
          <p class="selected-version">Minecraft {selected.version} <span>·</span> {selected.loader}</p>
          <div class="instance-state" class:active={selectedRunning}>
            <span class="state-dot"></span>
            {#if selectedRunning}{t('playtimePlaying')}
            {:else if selectedDownloading}{t('downloading')} {percent}%
            {:else if launching}{d('desktopPreparing')}
            {:else if selected.installation || (manualLaunchConfigured && !selected.rootDirectory)}{d('desktopReady')}
            {:else}{d('desktopNotInstalled')}{/if}
          </div>
        </div>
      {/key}
      {#if selectedRunning}
        <button
          class="primary launch-action stop-action"
          onclick={onstop}
          disabled={stopping}
        >
          {#if stopping}<LoaderCircle size={16} class="spinner" />
          {:else}<Square size={15} fill="currentColor" />{/if}
          {t(stopping ? 'stoppingMinecraft' : 'stopMinecraft')}
        </button>
      {:else}
        <button
          class="primary launch-action"
          disabled={!canLaunch}
          onclick={() => launch(selected)}
        >
          {#if selectedDownloading || launching}<LoaderCircle
              size={16}
              class="spinner"
            />
          {:else if selected.installation || (manualLaunchConfigured && !selected.rootDirectory)}<Play
              size={16}
              fill="currentColor"
            />
          {:else}<Download size={17} />{/if}
          {selectedDownloading
            ? `${t('downloading')} ${percent}%`
            : launching
              ? d('desktopPreparing')
              : selected.installation ||
                  (manualLaunchConfigured && !selected.rootDirectory)
                ? t('launchButton')
                : t('downloadMinecraft')}
        </button>
      {/if}
      {#if selectedDownloading}
        <progress
          class="download-progress"
          value={percent}
          max="100"
          aria-label={t('downloading')}
        ></progress>
      {:else if runningInstanceId && !selectedRunning}
        <p class="busy-hint">{d('desktopAnotherRunning')}</p>
      {/if}
      <div class="detail-actions">
        <button
          onclick={() => onmanage(selected)}
          disabled={!canManage}
          class:wide-detail={!onpassport && !onconsole}
          ><Settings2 size={17} strokeWidth={1.7} /><span
            >{d('desktopEdit')}</span
          ><ChevronRight size={13} class="action-chevron" /></button
        >
        <button
          onclick={() => onmods(selected)}
          class="secondary-detail"
          class:wide-detail={!onpassport}
          disabled={!canManage}
          ><Blocks size={16} strokeWidth={1.7} /><span>{d('desktopMods')}</span
          ></button
        >
        {#if onpassport}
          <button
            class="secondary-detail"
            onclick={() => onpassport?.(selected)}
            ><BookOpen size={16} strokeWidth={1.7} /><span
              >{passportText('title')}</span
            ></button
          >
        {/if}
        <button
          class="utility-action"
          class:wide-detail={!onconsole}
          aria-label={t('openFolder')}
          title={t('openFolder')}
          onclick={() => onfolder(selected)}
          ><FolderOpen size={16} strokeWidth={1.7} /><span
            >{d('desktopFolder')}</span
          ></button
        >
        {#if onconsole}
          <button
            class="utility-action"
            aria-label={t('gameConsole')}
            title={t('gameConsole')}
            onclick={() => onconsole?.(selected)}
            ><Terminal size={16} strokeWidth={1.7} /><span
              >{d('desktopConsole')}</span
            ></button
          >
        {/if}
      </div>
      <div class="category-assignment">
        <span class="category-assignment-label"
          ><Folders size={12} />{l('category')}</span
        >
        <CustomSelect
          value={selected.categoryId ?? ''}
          options={categoryOptions}
          label={l('category')}
          onchange={(id) => oncategoryassign(selected.id, id)}
        />
      </div>
      {#if selected.description}
        <p class="instance-description">
          {translateInstanceDescription(selected, locale)}
        </p>
      {/if}
      <dl class="instance-activity">
        <div>
          <dt><Clock3 size={13} />{t('playtimeTotal')}</dt>
          <dd>
            {formatPlaytime(selected.playtime?.totalSeconds ?? 0, locale)}
          </dd>
        </div>
        <div>
          <dt>{t('playtimeLastPlayed')}</dt>
          <dd>{lastPlayed}</dd>
        </div>
      </dl>
    {:else}
      <div class="no-selection">
        <BlockIcon type="grass" size={56} />
        <p>{d('desktopSelectHint')}</p>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet columnResizer(col: DesktopColumn, index: number)}
  {#if arranging && !overviewMode && (layoutMode !== 'beacon' || index === 0)}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (Focusable separators support pointer dragging and arrow keys.) -->
    <div
      class="workspace-col-resizer"
      role="separator"
      aria-orientation="vertical"
      tabindex="0"
      aria-label={layoutText('resizeHint')}
      aria-valuenow={panelWidth(col)}
      aria-valuemin={desktopColumnWidth(col, -1)}
      aria-valuemax={desktopColumnWidth(col, Number.MAX_SAFE_INTEGER)}
      title={layoutText('resizeHint')}
      ondblclick={() => resetColumnWidth(col)}
      onpointerdown={(event) => startColumnResize(event, col)}
      onpointermove={moveColumnResize}
      onpointerup={stopColumnResize}
      onpointercancel={pointerCancelled}
      onlostpointercapture={pointerCancelled}
      onkeydown={(event) => {
        if (event.key === 'Home') {
          event.preventDefault();
          resetColumnWidth(col);
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const width = event.currentTarget.parentElement?.getBoundingClientRect().width ?? panelWidth(col);
          const step = layoutMode === 'tiles' ? Math.ceil((workspaceWidth + 20) / 12) : 40;
          columnWidths[col] = desktopColumnWidth(
            col,
            Math.round(width) + (event.key === 'ArrowRight' ? step : -step)
          );
          saveLayoutPrefs();
        }
      }}
    ></div>
  {/if}
{/snippet}

{#snippet columnHeaderControls(
  col: DesktopColumn,
  colIndex: number,
  floorLen: number,
  title: string
)}
  {#if arranging}
    <div class="workspace-header-controls">
      {#if floorCount > 1}
        <button
          type="button"
          class="workspace-move-btn"
          title={layoutText('moveUp')}
          aria-label={layoutText('moveUp')}
          disabled={columnFloors[col] === 0}
          onclick={() => void moveToFloor(col, columnFloors[col] - 1)}><ArrowUp size={15} /></button
        >
        <button
          type="button"
          class="workspace-move-btn"
          title={layoutText('moveDown')}
          aria-label={layoutText('moveDown')}
          disabled={columnFloors[col] >= floorCount - 1}
          onclick={() => void moveToFloor(col, columnFloors[col] + 1)}><ArrowDown size={15} /></button
        >
      {/if}
      {#if floorLen > 1}
        <button
          type="button"
          class="workspace-move-btn"
          title={layoutText('moveLeft')}
          aria-label={layoutText('moveLeft')}
          disabled={colIndex === 0}
          onclick={() => void moveColumn(col, -1)}><ArrowLeft size={15} /></button
        >
        <button
          type="button"
          class="workspace-move-btn"
          title={layoutText('moveRight')}
          aria-label={layoutText('moveRight')}
          disabled={colIndex >= floorLen - 1}
          onclick={() => void moveColumn(col, 1)}><ArrowRight size={15} /></button
        >
      {/if}
      {#if col !== 'library' && col !== 'inspector'}
        {@render closeWidget(col as WidgetId, title)}
      {/if}
    </div>
  {/if}
{/snippet}

<section
  class="instance-desktop workspace-wm"
  class:workspace-overview={overviewMode}
  class:workspace-arranging={arranging}
  class:workspace-resizing={!!activeResizeCol}
  aria-label={d('desktopInstances')}
  style={`--instance-icon-size:${library.iconSize}px`}
>
  <div class="desktop-toolbar workspace-topbar">
    <h1 class="sr-only">{d('desktopInstances')}</h1>
    <div class="workspace-toolbar-left">
      <div class="desktop-search">
        <Search size={14} strokeWidth={1.8} aria-hidden="true" />
        <input
          bind:this={searchInput}
          bind:value={search}
          onfocus={() => void focusColumn('library', 'search')}
          placeholder={t('searchInstances')}
          aria-label={t('searchInstances')}
        />
        {#if search}
          <button
            class="clear-search"
            onclick={clearSearch}
            title={d('desktopClearSearch')}
            aria-label={d('desktopClearSearch')}><X size={13} /></button
          >
        {/if}
      </div>
      {#if columnOrder.length > 1}
        <div class="workspace-panel-picker">
          <CustomSelect
            variant="panel"
            value={columnOrder.includes(focusedColumn) && columnFloors[focusedColumn] === activeFloor ? focusedColumn : ''}
            label={layoutText('panel')}
            options={columnOrder.map((id) => {
              const widget = widgets.find((item) => item.id === id);
              return { value: id, label: widget?.title ?? d('desktopInstances'), glyph: widget?.icon ?? Folders };
            })}
            onchange={(id) => void focusColumn(id)}
          />
        </div>
      {/if}
    </div>
    <div class="workspace-toolbar-right">
      <button
        class="shell-icon-button add-action"
        title={t('addInstance')}
        aria-label={t('addInstance')}
        onclick={addToCategory}
      ><PackagePlus size={22} /></button>
      {#if onwidgets}
        <button
          bind:this={widgetsButton}
          class="shell-icon-button"
          title={t('editPlugins')}
          aria-label={t('editPlugins')}
          onclick={onwidgets}
        ><Puzzle size={22} /></button>
      {/if}
      <button
        class="shell-icon-button arrange-button"
        bind:this={arrangeButton}
        aria-pressed={arranging}
        title={layoutText(arranging ? 'done' : 'arrange')}
        aria-label={layoutText(arranging ? 'done' : 'arrange')}
        onclick={() => arranging ? finishArranging() : (arranging = true)}
      >
        {#if arranging}<Check size={22} />{:else}<Move size={22} />{/if}
      </button>
    </div>
    {#if arranging}
      <div class="arrange-tools" role="group" aria-label={layoutText('layout')}>
        <button
          type="button"
          class="toolbar-action"
          aria-pressed={overviewMode}
          onclick={() => (overviewMode = !overviewMode)}><MaterialSymbol name="overview" size={18} />{layoutText('overviewMode')}</button
        >
        <CustomSelect
          value={layoutMode}
          options={DESKTOP_LAYOUTS.map((value) => ({
            value,
            label: layoutText(value),
          }))}
          label={layoutText('layout')}
          onchange={(value) => {
            layoutMode = value as DesktopLayout;
            saveLayoutPrefs();
          }}
        />
        <button
          type="button"
          class="toolbar-action"
          disabled={floorCount >= MAX_FLOORS}
          onclick={() => {
            floorCount += 1;
            selectFloor(floorCount - 1);
          }}><MaterialSymbol name="layers" size={18} />{layoutText('addFloor')}</button
        >
        {#if floorCount > 1}<button
            type="button"
            class="toolbar-action"
            onclick={() => void removeFloor(activeFloor)}>{layoutText('removeFloor')}</button
          >{/if}
        {#if isLayoutCustomized}
          <button
            type="button"
            class="toolbar-action workspace-reset-btn"
            onclick={() => void resetLayout()}
          >
            <span>{layoutText('resetLayout')}</span>
          </button>
        {/if}
      </div>
    {/if}
    {#if floorCount > 1}
      <div class="workspace-toolbar-center">
        <nav class="floor-switcher" aria-label={layoutText('floors')}>
          <div class="floor-markers">
            {#each Array.from({ length: floorCount }, (_, index) => index) as floor}
              {@const label = layoutText('floor') + ' ' + (floor + 1)}
              <button
                type="button"
                class="floor-tab"
                class:active={activeFloor === floor}
                class:drop-target={activePanelDrag?.targetFloor === floor &&
                  activePanelDrag.floor !== floor}
                aria-current={activeFloor === floor ? 'page' : undefined}
                aria-label={label}
                title={label +
                  ' · ' +
                  columnOrder.filter((col) => columnFloors[col] === floor)
                    .length}
                data-floor-target={floor}
                onclick={() => selectFloor(floor)}
                ><span>{floor + 1}</span></button
              >
            {/each}
          </div>
        </nav>
      </div>
    {/if}
  </div>

  <div class="desktop-workspace workspace-stage">
    <div
      class="desktop-floors"
      bind:this={stripElement}
      bind:clientWidth={workspaceWidth}
      class:floor-overview={overviewMode}
    >
      {#each Array.from({ length: floorCount }, (_, index) => index) as floor (floor)}
        {@const floorColumns = columnOrder.filter(
          (col) => columnFloors[col] === floor
        )}
        {@const spans = layoutMode === 'tiles' && !overviewMode
          ? desktopTileSpans(floorColumns, columnWidths, workspaceWidth) : null}
        <section
          class="desktop-floor"
          aria-label={layoutText('floor') + ' ' + (floor + 1)}
          data-floor={floor}
          data-floor-target={overviewMode ? floor : undefined}
          hidden={!overviewMode && activeFloor !== floor}
          class:drop-target={activePanelDrag?.targetFloor === floor}
        >
          {#if floorCount > 1 && overviewMode}<div class="floor-heading">
              <span>{layoutText('floor')} {floor + 1}</span>
              <button
                type="button"
                class="workspace-move-btn"
                title={layoutText('removeFloor')}
                aria-label={layoutText('removeFloor')}
                onclick={() => void removeFloor(floor)}><X size={12} /></button
              >
            </div>{/if}
          <!-- Scrollable row of windows -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="workspace-strip"
            class:dragging={isDraggingStrip}
            data-layout={overviewMode ? 'tiles' : layoutMode}
            style:--side-count={Math.max(1, floorColumns.length - 1)}
            style:--main-width={`${panelWidth(floorColumns[0])}px`}
            onpointerdown={startStripDrag}
            onpointermove={moveStripDrag}
            onpointerup={stopStripDrag}
            onpointercancel={pointerCancelled}
            onlostpointercapture={pointerCancelled}
            onwheel={handleStripWheel}
          >
            {#each floorColumns as col, colIndex (col)}
              {#if col === 'library'}
                <!-- PANEL: Instances Library -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                  class="workspace-column workspace-col-library"
                  class:workspace-focused={focusedColumn === 'library'}
                  class:workspace-panel-dragging={activePanelDrag?.col ===
                    'library'}
                  class:workspace-drop-position={!!activePanelDrag && activePanelDrag.floor === activePanelDrag.targetFloor && activePanelDrag.slots[activePanelDrag.targetIdx]?.col === col && activePanelDrag.col !== col}
                  class:workspace-sibling-shifting={!!activePanelDrag &&
                    activePanelDrag.col !== 'library'}
                  data-workspace-col="library"
                  style:grid-column={spans ? 'span ' + spans[colIndex] : undefined}
                  style:flex-basis={overviewMode
                    ? undefined
                    : `${columnWidths.library}px`}
                  style:width={overviewMode
                    ? undefined
                    : `${columnWidths.library}px`}
                  style:transform={getColumnTransform('library', colIndex)}
                  onpointerdown={() => (focusedColumn = 'library')}
                  onfocusin={() => (focusedColumn = 'library')}
                >
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <div
                    class="workspace-window-header" tabindex="-1"
                    title={arranging ? layoutText('dragHint') : undefined}
                    onpointerdown={(e) => startPanelHeaderDrag(e, 'library')}
                    onpointermove={movePanelHeaderDrag}
                    onpointerup={stopPanelHeaderDrag}
                    onpointercancel={pointerCancelled}
                    onlostpointercapture={pointerCancelled}
                  >
                    <div class="workspace-window-title">
                      {#if arranging}<GripVertical size={14} class="workspace-grip-icon" />{/if}
                      <Folders size={15} />
                      <span>{d('desktopInstances')}</span>
                      {#if categoryId !== null && categoryId !== undefined}
                        <span class="workspace-window-sub"
                          >{activeCategoryName}</span
                        >
                      {/if}
                    </div>
                    {@render columnHeaderControls(
                      'library',
                      colIndex,
                      floorColumns.length,
                      d('desktopInstances')
                    )}
                  </div>

                  <div
                    class="collection-content"
                    class:has-selection={instances.length > 0}
                  >
                    <div class="collection-library">
                      <div class="workspace-library-controls-bar">
                        <LibraryControls
                          {library}
                          {instances}
                          {locale}
                          bind:categoryId
                          {oniconsize}
                          {oncategoryadd}
                          {oncategoryrename}
                          {oncategoryremove}
                          {onorganizerchange}
                        />
                      </div>

                      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (The empty desktop is focusable so its context menu can also be opened from the keyboard.) -->
                      <div
                        class="desktop-canvas"
                        bind:this={libraryCanvas}
                        onscroll={measureLibrary}
                        role="region"
                        aria-label={d('desktopInstances')}
                        tabindex="0"
                        oncontextmenu={openCanvasMenu}
                        onkeydown={canvasKeydown}
                      >
                        {#if instances.length === 0}
                          <div class="desktop-empty">
                            <div class="empty-inventory" aria-hidden="true">
                              <span><BlockIcon type="grass" size={48} /></span>
                              <span><BlockIcon type="craft" size={48} /></span>
                              <span><BlockIcon type="diamond" size={48} /></span>
                            </div>
                            <div class="empty-intro">
                              <h2>{t('emptyInstancesTitle')}</h2>
                              <p>{d('desktopEmptyHint')}</p>
                              <div class="empty-actions">
                                <button class="primary" onclick={addToCategory}
                                  ><Plus size={17} />{t('addInstance')}</button
                                >
                              </div>
                            </div>
                          </div>
                        {:else if visible.length === 0}
                          <div class="search-empty">
                            {#if !searchQuery && categoryId !== null}
                              <span class="empty-category-icon"
                                ><Folders size={28} strokeWidth={1.4} /></span
                              >
                              <h3>{l('emptyCategory')}</h3>
                              <p class="empty-category-hint">
                                {l('emptyCategoryHint')}
                              </p>
                              <div class="empty-actions">
                                <button class="primary" onclick={addToCategory}
                                  ><Plus size={16} />{t('addInstance')}</button
                                >
                                <button
                                  class="text-action"
                                  onclick={() => (categoryId = null)}
                                  >{l('showAll')}</button
                                >
                              </div>
                            {:else}
                              <Search size={26} strokeWidth={1.3} />
                              <p>{t('noInstancesFound')}</p>
                              <button class="text-action" onclick={clearSearch}
                                >{d('desktopClearSearch')}</button
                              >
                            {/if}
                          </div>
                        {:else}
                          <div
                            class="instance-grid"
                            bind:this={grid}
                            role="listbox"
                            aria-label={d('desktopInstances')}
                          >
                            {#if gridRange.before > 0}<div
                                class="grid-spacer"
                                role="presentation"
                                style:height={`${Math.max(0, gridRange.before - 8)}px`}
                              ></div>{/if}
                            {#each gridItems as item, index (item.id)}
                              <button
                                class="instance-tile"
                                class:selected={item.id === selectedInstanceId}
                                class:playing={item.id === runningInstanceId}
                                role="option"
                                aria-selected={item.id === selectedInstanceId}
                                aria-setsize={visible.length}
                                aria-posinset={gridRange.start + index + 1}
                                aria-label={`${translateInstanceName(item, locale)}, Minecraft ${item.version}, ${item.loader}`}
                                title={`${translateInstanceName(item, locale)} · Minecraft ${item.version} · ${item.loader}`}
                                tabindex={item.id === selectedInstanceId ||
                                (!renderedSelected && index === 0)
                                  ? 0
                                  : -1}
                                data-instance-tile
                                data-instance-index={gridRange.start + index}
                                onclick={() => onselect(item.id)}
                                ondblclick={() => launch(item)}
                                oncontextmenu={(event) =>
                                  openContextMenu(
                                    event,
                                    event.currentTarget,
                                    item
                                  )}
                                onkeydown={(event) =>
                                  navigate(event, gridRange.start + index)}
                              >
                                {#if item.id === selectedInstanceId}
                                  <span
                                    class="tile-selected-mark"
                                    aria-hidden="true"
                                    ><Check size={10} strokeWidth={2.4} /></span
                                  >
                                {/if}
                                <span class="tile-icon">
                                  <InstanceIcon
                                    instance={item}
                                    size={library.iconSize}
                                    lazy={visible.length > 40 && Boolean(item.iconImage || item.catalog?.iconURL)}
                                  />
                                  {#if item.id === runningInstanceId}
                                    <span
                                      class="tile-status running-dot"
                                      title={t('playtimePlaying')}
                                    ></span>
                                  {:else if item.id === downloadInstanceId}
                                    <span class="tile-status downloading-dot"
                                      ><LoaderCircle
                                        size={12}
                                        class="spinner"
                                      /></span
                                    >
                                  {/if}
                                </span>
                                <span
                                  class="tile-name"
                                  title={translateInstanceName(item, locale)}
                                  ><OverflowText
                                    text={translateInstanceName(item, locale)}
                                  /></span
                                >
                                <span
                                  class="tile-version"
                                  title={`${item.version} · ${item.loader}`}
                                  >{item.version} · {item.loader}</span
                                >
                              </button>
                            {/each}
                            {#if gridRange.after > 0}<div
                                class="grid-spacer"
                                role="presentation"
                                style:height={`${Math.max(0, gridRange.after - 8)}px`}
                              ></div>{/if}
                          </div>
                        {/if}
                      </div>
                    </div>
                    {#if instances.length > 0}{@render launchPanel()}{/if}
                  </div>
                  {@render columnResizer('library', colIndex)}
                </div>
              {:else if widgetContent}
                {@const widget = widgets.find((item) => item.id === col) ?? {
                  id: col,
                  title: col,
                  icon: LayoutGrid,
                }}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <section
                  class="workspace-column workspace-col-widget"
                  class:workspace-focused={focusedColumn === col}
                  class:workspace-panel-dragging={activePanelDrag?.col === col}
                  class:workspace-drop-position={!!activePanelDrag && activePanelDrag.floor === activePanelDrag.targetFloor && activePanelDrag.slots[activePanelDrag.targetIdx]?.col === col && activePanelDrag.col !== col}
                  class:workspace-sibling-shifting={!!activePanelDrag &&
                    activePanelDrag.col !== col}
                  data-workspace-col={col}
                  style:grid-column={spans ? 'span ' + spans[colIndex] : undefined}
                  aria-label={widget.title}
                  style:flex-basis={overviewMode
                    ? undefined
                    : panelWidth(col) + 'px'}
                  style:width={overviewMode
                    ? undefined
                    : panelWidth(col) + 'px'}
                  style:transform={getColumnTransform(col, colIndex)}
                  onpointerdown={() => (focusedColumn = col)}
                  onfocusin={() => (focusedColumn = col)}
                >
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <div
                    class="workspace-window-header" tabindex="-1"
                    title={arranging ? layoutText('dragHint') : undefined}
                    onpointerdown={(e) => startPanelHeaderDrag(e, col)}
                    onpointermove={movePanelHeaderDrag}
                    onpointerup={stopPanelHeaderDrag}
                    onpointercancel={pointerCancelled}
                    onlostpointercapture={pointerCancelled}
                  >
                    <div class="workspace-window-title">
                      {#if arranging}<GripVertical size={14} class="workspace-grip-icon" />{/if}
                      <widget.icon size={14} /><span
                        ><OverflowText text={widget.title} /></span
                      >
                    </div>
                    {@render columnHeaderControls(
                      col,
                      colIndex,
                      floorColumns.length,
                      widget.title
                    )}
                  </div>
                  <div
                    class="workspace-widget-body"
                    use:widgetVisibility={(visible) => {
                      visibleWidgets[col] = visible;
                    }}
                  >
                    {@render (widgetContent as Snippet<[WidgetId, boolean]>)(
                      col,
                      (!overviewMode && activeFloor !== floor) ||
                        visibleWidgets[col] !== true
                    )}
                  </div>
                  {@render columnResizer(col, colIndex)}
                </section>
              {/if}
            {/each}
            {#if floorColumns.length === 0}<div class="floor-empty">
                <Folders size={26} />
                <p>{layoutText('emptyFloor')}</p>
                {#if arranging && columnOrder.includes(focusedColumn) && columnFloors[focusedColumn] !== floor}<button
                    class="secondary"
                    onclick={() => void moveToFloor(focusedColumn, floor)}
                    >{layoutText('bringWindow')}</button
                  >{/if}
              </div>{/if}
          </div>
        </section>
      {/each}
    </div>
  </div>
</section>

{#if contextMenu}
  <div
    bind:this={menuElement}
    class="desktop-context-menu"
    role="menu"
    aria-label={menuInstance
      ? translateInstanceName(menuInstance, locale)
      : d('desktopInstances')}
    tabindex="-1"
    style:left={`${contextMenu.x}px`}
    style:top={`${contextMenu.y}px`}
    onkeydown={menuKeydown}
    oncontextmenu={(event) => event.preventDefault()}
  >
    {#each menuActions as action (action.id)}
      {#if action.separator}<div
          class="menu-separator"
          role="separator"
        ></div>{/if}
      <button
        role="menuitem"
        class:danger={action.danger}
        disabled={action.disabled}
        tabindex="-1"
        onclick={() => runMenuAction(action)}
      >
        <action.icon size={16} strokeWidth={1.7} />
        <span>{action.label}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .instance-desktop {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
    width: 100%;
    color: var(--text);
    padding: 12px 18px 8px;
    gap: 10px;
  }

  .workspace-topbar {
    position: relative;
    z-index: 40;
    min-height: 40px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    box-sizing: border-box;
  }
  .workspace-toolbar-left {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 0 1 auto;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .workspace-toolbar-left::-webkit-scrollbar {
    display: none;
  }
  .workspace-toolbar-center {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 1 auto;
    min-width: 0;
  }
  .workspace-toolbar-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    flex: 0 0 auto;
    margin-left: auto;
    z-index: 5;
  }
  .toolbar-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 38px;
    box-sizing: border-box;
    padding: 0 15px;
    border-radius: var(--m3-shape-full, 9999px);
    border: 1px solid var(--m3-outline-variant);
    background: var(--m3-surface-container);
    white-space: nowrap;
    font-size: 12.5px;
    font-weight: 550;
    color: var(--text);
    box-shadow: none;
    transition: background-color var(--motion-fast) var(--motion-ease);
  }
  .toolbar-action:hover:not(:disabled) {
    background: var(--m3-surface-container-high);
  }
  .desktop-search input::placeholder {
    color: var(--text-soft, var(--muted));
    opacity: 0.75;
  }
  .clear-search {
    display: flex;
    align-items: center;
    padding: 2px;
    color: var(--muted);
  }

  /* Workspace Stage: Tiling Strip */
  .workspace-resizing {
    user-select: none;
  }
  .workspace-reset-btn {
    color: var(--accent-dark);
    border-color: color-mix(in srgb, var(--accent) 42%, transparent);
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    font-weight: 600;
  }
  .desktop-workspace.workspace-stage {
    flex-direction: column;
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
    gap: 12px;
    align-items: stretch;
  }
  .arrange-tools {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 16px;
    background: var(--m3-surface-container);
  }
  .arrange-tools > :global(.custom-select) {
    flex: 0 1 220px;
    max-width: 100%;
  }
  .workspace-toolbar-left > .workspace-panel-picker {
    flex: 0 1 180px;
  }
  .workspace-column.workspace-drop-position {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .floor-switcher {
    align-self: center;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    flex-shrink: 0;
    min-height: 38px;
    height: 38px;
    box-sizing: border-box;
    padding: 3px 6px;
    margin: 0;
    border: 1px solid var(--m3-outline-variant);
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--m3-surface-container);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
  }
  .floor-markers {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .floor-markers {
    justify-content: center;
    gap: 2px;
    max-width: 160px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .floor-markers::-webkit-scrollbar {
    display: none;
  }
  .floor-tab {
    display: grid;
    place-items: center;
    width: 18px;
    height: 28px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    flex-shrink: 0;
    border-radius: var(--m3-shape-full, 9999px);
  }
  .floor-tab span {
    width: 18px;
    height: 6px;
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--muted);
    opacity: 0.45;
    transform: scaleX(0.333);
    transition:
      transform 180ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      opacity 160ms ease;
  }
  .floor-tab.active {
    width: 26px;
  }
  .floor-tab.active span {
    opacity: 1;
    transform: scaleX(1);
    background: var(--accent);
  }
  .floor-tab:hover span {
    opacity: 0.9;
  }
  .floor-tab:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  @media (prefers-reduced-motion: reduce) {
    .floor-tab span {
      transition: none;
    }
  }
  .desktop-floors {
    container: workspace / inline-size;
    display: flex;
    flex-direction: column;
    gap: 14px;
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  .desktop-floor {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .desktop-floor[hidden] {
    display: none !important;
  }
  .floor-overview {
    overflow-y: auto;
  }
  .floor-overview .desktop-floor {
    flex: 1 0 420px;
  }
  .floor-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px 6px;
    font-size: 10px;
    color: var(--muted);
  }
  .floor-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 24px;
    border: 1px dashed var(--win-border);
    border-radius: 14px;
    color: var(--muted);
    font-size: 12px;
  }
  .drop-target {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    border-radius: 14px;
  }
  /* Each floor keeps its own horizontal scroll position. */
  .workspace-strip {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    align-items: stretch;
    gap: 14px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: thin;
    padding: 2px 2px 6px;
    cursor: default;
  }
  .workspace-strip.dragging {
    cursor: grabbing;
    user-select: none;
  }
  .workspace-overview .workspace-strip {
    overflow-x: auto;
    gap: 12px;
  }

  .workspace-strip[data-layout='tiles'],
  .workspace-strip[data-layout='beacon'] {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-auto-rows: minmax(360px, 1fr);
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-gutter: stable;
    cursor: default;
  }
  .workspace-strip[data-layout='tiles'] {
    grid-auto-rows: minmax(360px, 430px);
  }
  .workspace-strip[data-layout='tiles']
    :is(.desktop-canvas, .workspace-inspector-body, .workspace-widget-body) {
    overscroll-behavior: auto;
  }
  .workspace-strip[data-layout='beacon'] {
    container-type: size;
    grid-template-columns: minmax(280px, min(var(--main-width), 65%)) minmax(
        280px,
        1fr
      );
  }
  .workspace-strip[data-layout='beacon'] > .workspace-column:first-child {
    position: sticky;
    top: 0;
    height: calc(100cqh - 6px);
    grid-column: 1;
    grid-row: 1 / span var(--side-count);
  }
  .workspace-strip[data-layout='beacon'] > .workspace-column:not(:first-child) {
    grid-column: 2;
  }
  .workspace-strip[data-layout='beacon'] > .workspace-column:only-child {
    grid-column: 1 / -1;
  }
  @container workspace (max-width: 600px) {
    .workspace-strip[data-layout='beacon'] {
      grid-template-columns: minmax(0, 1fr);
    }
    .workspace-strip[data-layout='beacon'] > .workspace-column:first-child,
    .workspace-strip[data-layout='beacon'] > .workspace-column:not(:first-child) {
      position: relative;
      grid-column: 1;
      grid-row: auto;
      height: auto;
    }
    .workspace-strip[data-layout='beacon'] .workspace-col-resizer { display: none; }
  }
  .workspace-strip[data-layout='tiles'] > .workspace-column,
  .workspace-strip[data-layout='beacon'] > .workspace-column {
    width: auto !important;
    min-width: 0;
  }
  .workspace-strip[data-layout='tiles'] > .floor-empty,
  .workspace-strip[data-layout='beacon'] > .floor-empty {
    grid-column: 1 / -1;
  }

  .workspace-strip[data-layout='flow'] > .workspace-column {
    flex-grow: 0;
    flex-shrink: 0;
  }
  .collection-content {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    overflow: hidden;
  }
  .collection-content.has-selection {
    grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  }
  .collection-library {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .collection-content.has-selection .collection-library {
    min-height: 0;
  }
  @container collection (min-width: 680px) {
    .collection-content.has-selection {
      grid-template-columns: minmax(0, 1fr) 300px;
      grid-template-rows: minmax(0, 1fr);
      overflow: hidden;
    }
    .collection-content.has-selection .collection-library {
      min-height: 0;
      height: auto;
    }
  }

  /* Material 3 Tonal Columns */
  .workspace-column {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex-shrink: 0;
    border-radius: var(--m3-shape-xl, 32px);
    border: 1px solid transparent;
    background: var(--win-surface);
    box-shadow: none;
    overflow: hidden;
    contain: layout style;
    backdrop-filter: var(--glass-filter);
    -webkit-backdrop-filter: var(--glass-filter);
    cursor: default;
    transition:
      background-color 160ms ease,
      border-color 160ms ease,
      box-shadow 160ms ease;
  }
  .workspace-column.workspace-focused {
    border-color: color-mix(
      in srgb,
      var(--accent) 35%,
      var(--m3-outline-variant)
    );
    box-shadow: none;
  }
  .workspace-column.workspace-panel-dragging {
    z-index: 20;
    border-color: var(--accent);
    background: var(--win-modal, rgba(var(--surface-rgb), 0.82));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow:
      0 0 0 2px color-mix(in srgb, var(--accent) 45%, transparent),
      0 24px 52px -14px rgba(0, 0, 0, 0.42);
    will-change: transform;
    transition: none !important;
  }
  .workspace-column.workspace-sibling-shifting {
    will-change: transform;
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .workspace-col-library {
    container: collection / inline-size;
    flex: 0 0 auto;
    min-width: 340px;
  }
  .workspace-col-widget {
    flex: 0 0 auto;
    min-width: 320px;
  }
  .workspace-widget-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    container: launcher-widget / inline-size;
  }
  .workspace-widget-body :global(.widget) {
    min-height: 100%;
    border: 0;
    border-radius: 0;
    background: transparent;
    backdrop-filter: none;
  }
  .workspace-widget-body :global(.widget > h3),
  .workspace-widget-body :global(.widget-heading h3) {
    display: none;
  }
  .workspace-overview .workspace-col-library {
    flex: 1.35 1 0;
    min-width: 0;
  }
  .workspace-col-resizer {
    position: absolute;
    top: 12px;
    bottom: 12px;
    right: 0;
    width: 12px;
    touch-action: none;
    cursor: ew-resize;
    z-index: 8;
    border-radius: 999px;
    transition: background-color 140ms ease;
  }
  .workspace-col-resizer:hover,
  .workspace-col-resizer:active {
    background: color-mix(in srgb, var(--accent) 55%, transparent);
  }

  /* Draggable Window Header (Material 3) */
  .workspace-window-header {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 18px;
    border-bottom: 1px solid var(--m3-outline-variant);
    background: var(--m3-surface-container);
    font-size: 13px;
  }
  .workspace-arranging .workspace-window-header {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .workspace-arranging .workspace-window-header:active {
    cursor: grabbing;
  }
  .workspace-window-title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: var(--text);
  }
  .workspace-window-title > :global(svg) {
    flex-shrink: 0;
  }
  .workspace-window-title > span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }
  .workspace-window-sub {
    padding: 3px 10px;
    border-radius: var(--m3-shape-full, 9999px);
    font-weight: 600;
    font-size: 10px;
    color: var(--text-soft, var(--muted));
    background: var(
      --m3-surface-container-highest,
      rgba(var(--surface-soft-rgb), 0.38)
    );
    border: 1px solid var(--m3-outline-variant, var(--win-border-soft));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .workspace-header-controls {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .workspace-move-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: var(--m3-shape-full, 9999px);
    border: none;
    background: transparent;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    transition:
      background 0.15s ease,
      color 0.15s ease;
  }
  .workspace-move-btn:hover:not(:disabled) {
    color: var(--text);
    background: var(--m3-surface-container-highest, rgba(255, 255, 255, 0.12));
  }
  .workspace-move-btn:disabled {
    opacity: 0.25;
    cursor: default;
  }
  .workspace-close-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: var(--m3-shape-full, 9999px);
    border: 1px solid var(--m3-outline-variant, rgba(255, 255, 255, 0.12));
    background: var(--m3-surface-container-high, rgba(255, 255, 255, 0.08));
    color: var(--text-soft, var(--muted));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background 0.15s ease,
      color 0.15s ease,
      border-color 0.15s ease,
      transform 0.15s ease;
  }
  .workspace-close-btn:hover:not(:disabled) {
    color: var(--danger, #ffb4ab);
    background: color-mix(in srgb, var(--danger, #ffb4ab) 20%, transparent);
    border-color: color-mix(in srgb, var(--danger, #ffb4ab) 40%, transparent);
  }
  .workspace-close-btn:active:not(:disabled) {
    transform: scale(0.96);
  }
  .workspace-library-controls-bar {
    flex-shrink: 0;
    padding: 8px 12px;
    border-bottom: 1px solid var(--win-border-soft);
  }

  /* Inspector Body */
  .workspace-inspector-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 16px 18px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }

  .desktop-canvas {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    contain: layout style;
    padding: 12px;
  }
  .instance-grid {
    display: grid;
    grid-template-columns: repeat(
      auto-fill,
      minmax(min(100%, calc(var(--instance-icon-size) + 148px)), 1fr)
    );
    gap: 8px;
    align-items: start;
  }
  .grid-spacer {
    grid-column: 1 / -1;
  }
  .instance-tile {
    position: relative;
    display: grid;
    grid-template-columns: var(--instance-icon-size) minmax(0, 1fr);
    grid-template-rows: 1fr 1fr;
    gap: 2px 12px;
    box-sizing: border-box;
    width: 100%;
    height: calc(var(--instance-icon-size) + 24px);
    padding: 8px 12px;
    text-align: start;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-soft);
    box-shadow: none;
    transition:
      background-color 140ms ease,
      border-color 140ms ease,
      transform 140ms ease;
  }
  .instance-tile:hover {
    background: var(--m3-surface-container-high);
    border-color: var(--m3-outline-variant);
  }
  .instance-tile.selected {
    background: var(--m3-primary-container);
    border-color: var(--accent);
  }
  .tile-selected-mark {
    position: absolute;
    z-index: 2;
    bottom: 6px;
    left: calc(var(--instance-icon-size) - 2px);
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: var(--m3-shape-full, 9999px);
    color: var(--accent-contrast, #ffffff);
    background: var(--accent);
    box-shadow: 0 2px 6px color-mix(in srgb, var(--accent) 35%, transparent);
    animation: tile-check-in var(--motion-fast, 120ms)
      var(--motion-ease, ease-out) both;
  }
  .instance-tile:focus-visible {
    outline-offset: -2px;
  }
  .tile-icon {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--instance-icon-size);
    height: var(--instance-icon-size);
    grid-row: 1 / 3;
    align-self: center;
    border-radius: 8px;
    background: var(--surface);
  }
  .tile-name {
    font-size: 14px;
    line-height: 1.35;
    font-weight: 550;
    max-width: 100%;
    width: 100%;
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    word-break: break-word;
    overflow-wrap: break-word;
    text-align: start;
    align-self: end;
    color: var(--text);
  }
  .tile-version {
    display: block;
    font-size: 12px;
    color: var(--text-soft, var(--muted));
    max-width: 100%;
    width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    line-height: 1.3;
    text-align: start;
    align-self: start;
  }
  .tile-status {
    position: absolute;
    right: 1px;
    bottom: 2px;
    width: 15px;
    height: 15px;
    border: 2px solid var(--surface, #fff);
    border-radius: 50%;
  }
  .running-dot {
    background: var(--accent);
  }
  .downloading-dot {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    background: var(--surface, #fff);
    color: var(--accent);
  }
  .workspace-switch-card { animation: workspace-card-switch 100ms ease-out both; }
  @keyframes workspace-card-switch { from { opacity: 0; } to { opacity: 1; } }
  .selected-summary {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    align-items: center;
    gap: 6px 14px;
    padding: 0 0 20px;
  }
  .selected-icon { grid-column: 1; grid-row: 1 / 3; display: grid; place-items: center; width: 48px; height: 48px; border-radius: 16px; background: var(--surface-soft); }
  .selected-summary h2 { grid-column: 2; margin: 0; font-size: 20px; line-height: 1.35; font-weight: 550; letter-spacing: -0.3px; overflow-wrap: anywhere; }
  .selected-version { grid-column: 2; margin: 0; font-size: 12px; color: var(--muted); line-height: 1.5; }
  .selected-version span { padding-inline: 4px; }
  .instance-state { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; margin-top: 10px; color: var(--text-soft); font-size: 12px; }
  .state-dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--muted); }
  .instance-state.active .state-dot { background: var(--accent-dark); }
  .launch-action {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    width: 100%;
    min-height: 56px;
    padding: 14px 20px;
    border: 0;
    border-radius: 20px;
    background: var(--accent);
    color: var(--accent-contrast);
    font-size: 16px;
    font-weight: 550;
    line-height: 1.4;
    box-shadow: none;
  }
  .launch-action :global(svg) {
    flex-shrink: 0;
  }
  .launch-action:hover:not(:disabled) {
    background: var(--accent-hover);
  }
  .launch-action:disabled {
    opacity: 0.5;
  }
  .stop-action {
    background: var(--danger);
    color: white;
  }
  .download-progress {
    width: 100%;
    height: 4px;
    margin-top: 12px;
    accent-color: var(--accent);
  }
  .busy-hint {
    margin: 12px 0;
    color: var(--muted);
    font-size: 12px;
  }
  .detail-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    margin: 16px 0 20px;
    padding: 0;
    border: 0;
  }
  .detail-actions button {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;
    min-height: 44px;
    padding: 10px 12px;
    border: 0;
    border-radius: 14px;
    background: transparent;
    color: var(--text-soft);
    font-size: 13px;
    text-align: left;
    box-shadow: none;
  }
  .detail-actions button:not(.utility-action) {
    grid-column: 1 / -1;
  }
  .detail-actions button:hover:not(:disabled) {
    background: var(--surface-soft);
    color: var(--text);
  }
  .detail-actions button:disabled {
    opacity: 0.4;
  }
  .detail-actions button :global(svg) {
    flex-shrink: 0;
    color: var(--muted);
  }
  .detail-actions button span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .detail-actions :global(.action-chevron) {
    margin-left: auto;
  }
  .category-assignment {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 16px;
    border-top: 1px solid var(--border-soft);
  }
  .category-assignment-label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    font-size: 12px;
  }
  .instance-description {
    margin: 16px 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.7;
    overflow-wrap: anywhere;
  }
  .instance-activity {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    padding: 16px 0 0;
    border-top: 1px solid var(--win-border-soft, var(--border-soft));
    margin: auto 0 0;
    flex-shrink: 0;
    font-size: 10px;
  }
  .instance-activity div {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    min-width: 0;
    padding: 0;
  }
  .instance-activity dt {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--muted);
  }
  .instance-activity dd {
    margin: 0;
    text-align: left;
    font-size: 11px;
    font-weight: 550;
    line-height: 1.4;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  .no-selection {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    margin-top: 45px;
    text-align: center;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.7;
  }
  .desktop-empty {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 24px;
    padding: clamp(20px, 4cqw, 40px);
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-soft);
  }
  .empty-inventory {
    grid-area: 1 / 2;
    display: flex;
    gap: 4px;
  }
  .empty-inventory span {
    display: inline-flex;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
  }
  .empty-intro { grid-area: 1 / 1; }
  .desktop-empty .empty-actions { justify-content: flex-start; }
  .desktop-empty .primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-radius: 8px;
    background: var(--accent);
    color: var(--accent-contrast);
  }
  @container collection (max-width: 600px) {
    .desktop-empty { grid-template-columns: minmax(0, 1fr); }
    .empty-inventory, .empty-intro { grid-area: auto; }
  }
  .desktop-empty h2 {
    margin: 0;
    font-size: clamp(20px, 3.5cqw, 32px);
    font-weight: 550;
    letter-spacing: -0.45px;
  }
  .desktop-empty p {
    max-width: 340px;
    font-size: 12px;
    line-height: 1.8;
    color: var(--muted);
    margin: 12px 0 24px;
  }
  .empty-actions {
    display: flex;
    gap: 10px;
    justify-content: center;
    flex-wrap: wrap;
  }
  .search-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 15px;
    min-height: 260px;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
  }
  .text-action {
    color: var(--accent-dark);
    font-size: 12px;
  }
  .search-empty h3 {
    font-size: 15px;
    font-weight: 550;
    color: var(--text);
  }
  .empty-category-icon {
    display: grid;
    place-items: center;
    width: 62px;
    height: 62px;
    border: 1px solid var(--accent-border);
    border-radius: 18px;
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .empty-category-hint {
    max-width: 320px;
    font-size: 11px;
    line-height: 1.8;
  }
  .search-empty .empty-actions {
    align-items: center;
    gap: 17px;
  }
  .desktop-context-menu {
    position: fixed;
    z-index: 1000;
    width: 234px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 6px;
    border: 1px solid var(--win-border, var(--border));
    border-radius: 12px;
    background: var(--win-modal, rgba(var(--surface-rgb), 0.78));
    color: var(--text);
    box-shadow: 0 12px 34px rgba(0, 0, 0, 0.32);
  }
  .desktop-context-menu button {
    width: 100%;
    min-height: 34px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 7px;
    text-align: left;
    font-size: 12px;
    line-height: 1.4;
  }
  .desktop-context-menu button:hover:not(:disabled),
  .desktop-context-menu button:focus-visible {
    outline: none;
    background: var(--accent-light);
  }
  .desktop-context-menu button.danger {
    color: var(--danger, #b8645f);
  }
  .desktop-context-menu button:disabled {
    opacity: 0.4;
  }
  .menu-separator {
    height: 1px;
    margin: 5px 6px;
    background: var(--border);
  }
  .instance-desktop :global(.spinner) {
    animation: desktop-spin 1s linear infinite;
  }
  @keyframes desktop-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (max-width: 760px) {
    .workspace-col-library {
      flex-basis: 320px;
      min-width: 290px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .instance-desktop :global(.spinner) {
      animation: none;
    }
  }
  @media (hover: hover) and (pointer: fine) {
    .instance-tile:active {
      transform: scale(0.985);
    }
  }
  @keyframes tile-check-in {
    from {
      opacity: 0;
      transform: scale(0.75);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }
</style>
