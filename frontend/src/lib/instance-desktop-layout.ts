import type { WidgetId } from './model';

export const DEFAULT_COLUMN_WIDTHS = {
  paint: 440,
  'local-ai': 440,
  library: 820,
  notes: 320,
  instance: 320,
  shortcuts: 320,
  audio: 380,
  resources: 360,
  screenshots: 400,
  minigame: 360,
  worldseed: 360,
  timer: 300,
  links: 340,
  image: 360,
  browser: 600,
  youtube: 600,
  topservers: 440,
};

export type DesktopColumn = keyof typeof DEFAULT_COLUMN_WIDTHS | (string & {});
export const BASE_COLUMNS: DesktopColumn[] = ['library'];

export function migrateDesktopColumn(col: string): DesktopColumn {
  if (col === 'pollinations') return 'local-ai';
  return col === 'servers' ? 'topservers' : col;
}

export function desktopColumnOrder(
  saved: unknown,
  widgets: WidgetId[]
): DesktopColumn[] {
  const enabled = new Set<DesktopColumn>([...BASE_COLUMNS, ...widgets]);
  const order: DesktopColumn[] = [];
  for (const rawCol of Array.isArray(saved) ? saved : []) {
    if (typeof rawCol !== 'string') continue;
    const col = migrateDesktopColumn(rawCol);
    if (enabled.has(col) && !order.includes(col)) order.push(col);
  }
  return [...order, ...[...enabled].filter((col) => !order.includes(col))];
}

export function desktopColumnWidth(col: DesktopColumn, value: unknown): number {
  const min = col === 'library' ? 340 : 280;
  const max =
    col === 'library'
      ? 1280
      : col === 'browser' || col === 'youtube'
          ? 960
          : 640;
  const configured = DEFAULT_COLUMN_WIDTHS[col as keyof typeof DEFAULT_COLUMN_WIDTHS];
  const numeric = typeof value === 'string' ? Number(value) : value;
  const width = typeof numeric === 'number' && Number.isFinite(numeric) && numeric !== 0
    ? numeric
    : typeof configured === 'number' ? configured : 340;
  return Math.max(min, Math.min(max, width));
}

export const DESKTOP_LAYOUTS = ['flow', 'tiles', 'beacon'] as const;

export function desktopTileSpans(
  panels: readonly DesktopColumn[],
  widths: Readonly<Record<string, number>>,
  viewport: number
): number[] {
  const capacity = Math.max(1, Math.min(4, Math.floor((viewport + 20) / 370)));
  if (capacity === 1) return panels.map(() => 12);
  const units = Math.min(capacity, panels.length + (capacity >= 3 && panels.includes('library') ? 1 : 0));
  let remaining = 12;
  return panels.map((col) => {
    const width = desktopColumnWidth(col, widths[col]);
    let span: number;
    if (viewport > 0 && width !== desktopColumnWidth(col, undefined)) {
      span = Math.max(1, Math.min(12, Math.round((width + 20) * 12 / (viewport + 20))));
    } else {
      const unit = 12 / units;
      span = Math.min(12, col === 'library' && capacity >= 3 ? 2 * unit : unit);
      if (remaining >= unit) span = Math.min(span, remaining);
    }
    if (span > remaining) remaining = 12;
    remaining -= span;
    return span;
  });
}
export type DesktopLayout = (typeof DESKTOP_LAYOUTS)[number];
export const MAX_FLOORS = Object.keys(DEFAULT_COLUMN_WIDTHS).length;

export function desktopFloors(
  value: unknown,
  columns: readonly DesktopColumn[] = []
): Record<DesktopColumn, number> {
  const saved =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const allKeys = new Set([
    ...Object.keys(DEFAULT_COLUMN_WIDTHS),
    ...columns,
    ...Object.keys(saved).filter((k) => k.startsWith('custom')),
  ]);
  return Object.fromEntries(
    [...allKeys].map((col) => {
      const floor = saved[col] ?? (col === 'topservers' ? saved.servers
        : col === 'local-ai' ? saved.pollinations : undefined);
      return [
        col,
        typeof floor === 'number' &&
        Number.isInteger(floor) &&
        floor >= 0 &&
        floor < MAX_FLOORS
          ? floor
          : 0,
      ];
    })
  ) as Record<DesktopColumn, number>;
}

export function desktopFloorCount(
  value: unknown,
  floors: Record<DesktopColumn, number>
): number {
  const count =
    typeof value === 'number' && Number.isInteger(value) ? value : 1;
  return Math.min(
    MAX_FLOORS,
    Math.max(1, count, ...Object.values(floors).map((floor) => floor + 1))
  );
}

export function desktopActiveFloor(value: unknown, count: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    !Number.isInteger(count) ||
    count < 1
  )
    return 0;
  return Math.max(0, Math.min(count - 1, value));
}

export function removeDesktopFloor(
  floors: Record<DesktopColumn, number>,
  removed: number
): Record<DesktopColumn, number> {
  return Object.fromEntries(
    Object.entries(floors).map(([col, floor]) => [
      col,
      floor >= removed ? Math.max(0, floor - 1) : floor,
    ])
  ) as Record<DesktopColumn, number>;
}
