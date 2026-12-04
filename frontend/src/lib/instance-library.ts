import type { Instance, LauncherState } from './model';
import { selectWindow } from './select';

export function libraryGridColumns(width: number, iconSize: number) {
  return Math.max(
    1,
    Math.floor((Math.max(0, width - 24) + 8) / (iconSize + 156))
  );
}

export function libraryGridWindow(
  count: number,
  columns: number,
  iconSize: number,
  firstRow: number,
  height: number
) {
  if (count <= 120) return { start: 0, end: count, before: 0, after: 0 };
  const pitch = iconSize + 32;
  const rows = selectWindow(
    Math.ceil(count / columns),
    pitch,
    firstRow * pitch,
    height,
    2
  );
  return {
    start: rows.start * columns,
    end: Math.min(count, rows.end * columns),
    before: rows.before,
    after: rows.after,
  };
}

export function summarizeInstances(instances: readonly Instance[]) {
  let installed = 0,
    modded = 0,
    playtimeSeconds = 0;
  for (const instance of instances) {
    if (instance.installation) installed++;
    if (instance.loader !== 'Vanilla') modded++;
    playtimeSeconds += instance.playtime?.totalSeconds ?? 0;
  }
  return { installed, modded, playtimeSeconds };
}

export interface InstanceCategory {
  id: string;
  name: string;
}

export interface LibraryPreferences {
  iconSize: number;
  categories: InstanceCategory[];
}

export const INSTANCE_ICON_SIZE_DEFAULT = 58;
export const INSTANCE_ICON_SIZE_MIN = 40;
export const INSTANCE_ICON_SIZE_MAX = 88;
export const INSTANCE_CATEGORY_NAME_MAX = 48;
export const INSTANCE_CATEGORY_LIMIT = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeIconSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(
        INSTANCE_ICON_SIZE_MAX,
        Math.max(INSTANCE_ICON_SIZE_MIN, Math.round(value))
      )
    : INSTANCE_ICON_SIZE_DEFAULT;
}

function normalizeCategoryName(value: unknown): string {
  return typeof value === 'string'
    ? value
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, INSTANCE_CATEGORY_NAME_MAX)
        .trim()
    : '';
}

function validCategoryId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 128 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

/** Repair imported preferences without discarding unrelated extension fields. */
export function normalizeLibrary(value: unknown): LibraryPreferences {
  const source = isRecord(value) ? value : {};
  const categories: InstanceCategory[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  if (Array.isArray(source.categories)) {
    for (const entry of source.categories) {
      if (!isRecord(entry) || !validCategoryId(entry.id) || ids.has(entry.id))
        continue;
      const name = normalizeCategoryName(entry.name);
      const key = name.toLocaleLowerCase();
      if (!name || names.has(key)) continue;
      categories.push({ ...entry, id: entry.id, name });
      ids.add(entry.id);
      names.add(key);
      if (categories.length === INSTANCE_CATEGORY_LIMIT) break;
    }
  }
  return {
    ...source,
    iconSize: normalizeIconSize(source.iconSize),
    categories,
  };
}

export function setLibraryIconSize(
  state: LauncherState,
  size: number
): LauncherState {
  const iconSize = normalizeIconSize(size);
  if (state.library.iconSize === iconSize) return state;
  return { ...state, library: { ...state.library, iconSize } };
}

export function addInstanceCategory(
  state: LauncherState,
  name: string
): LauncherState {
  const normalized = normalizeCategoryName(name);
  if (
    !normalized ||
    state.library.categories.length >= INSTANCE_CATEGORY_LIMIT ||
    state.library.categories.some(
      (category) =>
        category.name.toLocaleLowerCase() === normalized.toLocaleLowerCase()
    )
  )
    return state;
  let id = crypto.randomUUID();
  while (state.library.categories.some((category) => category.id === id))
    id = crypto.randomUUID();
  return {
    ...state,
    library: {
      ...state.library,
      categories: [...state.library.categories, { id, name: normalized }],
    },
  };
}

export function renameInstanceCategory(
  state: LauncherState,
  id: string,
  name: string
): LauncherState {
  const normalized = normalizeCategoryName(name);
  const current = state.library.categories.find(
    (category) => category.id === id
  );
  if (
    !current ||
    !normalized ||
    current.name === normalized ||
    state.library.categories.some(
      (category) =>
        category.id !== id &&
        category.name.toLocaleLowerCase() === normalized.toLocaleLowerCase()
    )
  )
    return state;
  return {
    ...state,
    library: {
      ...state.library,
      categories: state.library.categories.map((category) =>
        category.id === id ? { ...category, name: normalized } : category
      ),
    },
  };
}

/** A category is organization only: deleting it never removes a build. */
export function removeInstanceCategory(
  state: LauncherState,
  id: string
): LauncherState {
  if (!state.library.categories.some((category) => category.id === id))
    return state;
  const assigned = state.instances.some(
    (instance) => instance.categoryId === id
  );
  return {
    ...state,
    library: {
      ...state.library,
      categories: state.library.categories.filter(
        (category) => category.id !== id
      ),
    },
    instances: assigned
      ? state.instances.map((instance) => {
          if (instance.categoryId !== id) return instance;
          const { categoryId: _categoryId, ...unassigned } = instance;
          return unassigned;
        })
      : state.instances,
  };
}

export function assignInstanceCategory(
  state: LauncherState,
  instanceId: string,
  categoryId: string
): LauncherState {
  const instance = state.instances.find((entry) => entry.id === instanceId);
  if (
    !instance ||
    (categoryId &&
      !state.library.categories.some(
        (category) => category.id === categoryId
      )) ||
    (instance.categoryId ?? '') === categoryId
  )
    return state;
  return {
    ...state,
    instances: state.instances.map((entry) => {
      if (entry.id !== instanceId) return entry;
      if (categoryId) return { ...entry, categoryId };
      const { categoryId: _categoryId, ...unassigned } = entry;
      return unassigned;
    }),
  };
}
