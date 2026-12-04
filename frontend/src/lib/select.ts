import type { BlockIconId } from './block-icons';
import type { Instance } from './model';
import type { Folders } from './icons';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  icon?: BlockIconId;
  glyph?: typeof Folders;
  instance?: Instance;
}

interface SelectAnchor {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

interface SelectViewport {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Keep the whole list inside the visible viewport, including a zoomed viewport. */
export function getSelectPopupLayout(
  anchor: SelectAnchor,
  viewport: SelectViewport,
  optionCount: number,
  rowHeight: number,
  searchable: boolean,
  minWidth: number,
  preferredSide?: 'above' | 'below'
): {
  left: number;
  top: number;
  width: number;
  height: number;
  listHeight: number;
  side: 'above' | 'below';
} | null {
  const edge = 10;
  const gap = 7;
  if (
    viewport.width <= edge * 2 ||
    anchor.bottom < viewport.top ||
    anchor.top > viewport.top + viewport.height ||
    anchor.right < viewport.left ||
    anchor.left > viewport.left + viewport.width
  )
    return null;
  const width = Math.min(
    Math.max(anchor.width, minWidth),
    viewport.width - edge * 2
  );
  const chrome = (searchable ? 56 : 0) + 12;
  const rowStep = Math.max(1, rowHeight);
  const maxVisibleRows = Math.max(1, Math.floor((344 - chrome) / rowStep));
  const naturalHeight =
    Math.min(Math.max(1, optionCount), maxVisibleRows) * rowHeight + chrome;
  const below = viewport.top + viewport.height - edge - anchor.bottom - gap;
  const above = anchor.top - viewport.top - edge - gap;
  // Filtering a list should not make it jump across the trigger.
  const preserveSide =
    preferredSide &&
    (preferredSide === 'above' ? above : below) >= naturalHeight;
  const side = preserveSide
    ? preferredSide
    : below < naturalHeight && above > below
      ? 'above'
      : 'below';
  const maximum = Math.max(0, Math.min(344, side === 'above' ? above : below));
  if (maximum < Math.min(naturalHeight, chrome + 30)) return null;
  const clampedHeight = Math.min(naturalHeight, maximum);
  // Snap height to whole rows when at least one fits so options are not sliced mid-text.
  const height =
    clampedHeight >= rowHeight + chrome
      ? Math.floor((clampedHeight - chrome) / rowStep) * rowHeight + chrome
      : clampedHeight;
  return {
    left: Math.max(
      viewport.left + edge,
      Math.min(anchor.left, viewport.left + viewport.width - width - edge)
    ),
    top:
      side === 'above'
        ? Math.max(viewport.top + edge, anchor.top - gap - height)
        : anchor.bottom + gap,
    width,
    height,
    listHeight: height - chrome,
    side,
  };
}

/** Fixed-height rows keep even the full Minecraft manifest cheap to open and scroll. */
export function selectWindow(
  count: number,
  rowHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 4
): { start: number; end: number; before: number; after: number } {
  const first = Math.min(
    Math.max(0, count - 1),
    Math.floor(Math.max(0, scrollTop) / rowHeight)
  );
  const start = Math.max(0, first - overscan);
  const end = Math.min(
    count,
    first + Math.ceil(viewportHeight / rowHeight) + overscan + 1
  );
  return {
    start,
    end,
    before: start * rowHeight,
    after: (count - end) * rowHeight,
  };
}

function searchable(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

/** Normalize option labels and descriptions only when the options change. */
export function createSelectSearchIndex(
  options: readonly SelectOption[]
): string[] {
  return options.map((option) =>
    searchable(`${option.label} ${option.description ?? ''}`)
  );
}

/** Keep original positions for keyboard selection and virtualized rows. */
export function filterSelectOptionIndexes(
  options: readonly SelectOption[],
  query: string,
  searchIndex?: readonly string[]
): number[] {
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return options.map((_, index) => index);
  const text = searchIndex ?? createSelectSearchIndex(options);
  const matches: number[] = [];
  for (let index = 0; index < options.length; index++) {
    if (terms.every((term) => text[index].includes(term))) matches.push(index);
  }
  return matches;
}

/** Start after the current item to support cycling through a repeated first letter. */
export function findTypeaheadIndex(
  options: SelectOption[],
  query: string,
  startIndex: number
): number {
  if (!options.length || !query) return -1;
  const search = searchable(query);
  for (let offset = 0; offset < options.length; offset++) {
    const index = (startIndex + offset + options.length) % options.length;
    if (searchable(options[index].label).startsWith(search)) return index;
  }
  return -1;
}
