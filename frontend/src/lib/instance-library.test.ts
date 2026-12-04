import { describe, expect, it } from 'vitest';
import { libraryGridColumns, libraryGridWindow } from './instance-library';

describe('large library grid', () => {
  it('renders only viewport rows with a full scroll range and complete boundary rows', () => {
    const columns = libraryGridColumns(864, 58);
    expect(columns).toBe(3);
    const range = libraryGridWindow(1000, columns, 58, 40, 500);
    expect(range.start).toBe(38 * columns);
    expect(range.end - range.start).toBeLessThan(70);
    expect(range.start % columns).toBe(0);
    expect(range.end % columns).toBe(0);
    expect(
      range.before + ((range.end - range.start) / columns) * 90 + range.after
    ).toBe(Math.ceil(1000 / columns) * 90);
    const end = libraryGridWindow(1000, columns, 58, 100000, 500);
    expect(end.end).toBe(1000);
    expect(end.after).toBe(0);
  });
  it('keeps small libraries intact and updates the column budget for narrow panels and icon sizes', () => {
    expect(libraryGridWindow(2, 6, 58, 900, 500)).toEqual({
      start: 0,
      end: 2,
      before: 0,
      after: 0,
    });
    expect(libraryGridColumns(0, 58)).toBe(1);
    expect(libraryGridColumns(864, 88)).toBe(3);
    expect(libraryGridWindow(0, 1, 40, 0, 400).end).toBe(0);
  });
});
import {
  addInstanceCategory,
  assignInstanceCategory,
  INSTANCE_CATEGORY_LIMIT,
  normalizeLibrary,
  removeInstanceCategory,
  renameInstanceCategory,
  setLibraryIconSize,
} from './instance-library';
import { createDefaultState, parseConfig, serializeConfig } from './model';
import { createLegacyWorkspace } from './test-fixtures';

function workspace() {
  const state = createLegacyWorkspace();
  state.library = {
    iconSize: 64,
    categories: [
      { id: 'survival', name: 'Survival' },
      { id: 'mods', name: 'Mods' },
    ],
  };
  state.instances[0].categoryId = 'survival';
  return state;
}

describe('instance library preferences', () => {
  it('migrates old configurations with neutral defaults and keeps existing builds', () => {
    const source = createLegacyWorkspace();
    const { library: _library, ...legacy } = source;
    const restored = parseConfig(JSON.stringify(legacy));
    expect(restored.library).toEqual({ iconSize: 58, categories: [] });
    expect(restored.instances).toEqual(source.instances);
    expect(restored.settings).toEqual(source.settings);
    expect(createDefaultState().library).toEqual(restored.library);
  });

  it('bounds icon sizes and repairs malformed imported category lists', () => {
    expect(normalizeLibrary({ iconSize: -20 }).iconSize).toBe(40);
    expect(normalizeLibrary({ iconSize: 500 }).iconSize).toBe(88);
    expect(normalizeLibrary({ iconSize: 63.7 }).iconSize).toBe(64);
    for (const iconSize of [NaN, Infinity, '70', null, undefined]) {
      expect(normalizeLibrary({ iconSize }).iconSize).toBe(58);
    }
    expect(
      normalizeLibrary({
        categories: [
          null,
          { id: '', name: 'Empty ID' },
          { id: ' ', name: 'Whitespace ID' },
          { id: 'x'.repeat(129), name: 'Long ID' },
          { id: 'bad\u0000id', name: 'Control ID' },
          { id: 'first', name: '  Survival\n  Worlds  ' },
          { id: 'first', name: 'Duplicate ID' },
          { id: 'second', name: 'sURVIVAL worlds' },
          { id: 'third', name: '  ' },
          { id: 'long', name: 'a'.repeat(60) },
          { id: 'extension', name: 'Custom', color: 'blue' },
        ],
        extensionPreference: { retained: true },
      })
    ).toEqual({
      iconSize: 58,
      categories: [
        { id: 'first', name: 'Survival Worlds' },
        { id: 'long', name: 'a'.repeat(48) },
        { id: 'extension', name: 'Custom', color: 'blue' },
      ],
      extensionPreference: { retained: true },
    });
    const categories = Array.from({ length: 120 }, (_, index) => ({
      id: `category-${index}`,
      name: `Category ${index}`,
    }));
    expect(normalizeLibrary({ categories }).categories).toHaveLength(
      INSTANCE_CATEGORY_LIMIT
    );
    expect(normalizeLibrary({ categories: 'invalid' }).categories).toEqual([]);
  });

  it('round trips valid assignments and removes invalid references without removing builds', () => {
    const state = workspace();
    state.instances[1].categoryId = 'missing';
    const source = {
      ...state,
      futurePlugin: { enabled: true },
      settings: { ...state.settings, futurePreference: 'kept' },
      library: { ...state.library, futureLibrary: 'kept' },
    };
    const restored = parseConfig(serializeConfig(source));
    expect(restored.instances).toHaveLength(state.instances.length);
    expect(restored.instances[0].categoryId).toBe('survival');
    expect(restored.instances[1]).not.toHaveProperty('categoryId');
    expect(restored).toMatchObject({
      futurePlugin: { enabled: true },
      settings: { futurePreference: 'kept' },
      library: { futureLibrary: 'kept' },
    });
    expect(restored.library.categories).toEqual(state.library.categories);
    expect(state.instances[1].categoryId).toBe('missing');
  });
});

describe('instance library edits', () => {
  it('updates only the library icon preference, clamps sizes and reuses unchanged state', () => {
    const state = workspace();
    const next = setLibraryIconSize(state, 100);
    expect(next.library.iconSize).toBe(88);
    expect(next.library.categories).toBe(state.library.categories);
    expect(next.instances).toBe(state.instances);
    expect(next.settings).toBe(state.settings);
    expect(state.library.iconSize).toBe(64);
    expect(setLibraryIconSize(next, 100)).toBe(next);
    expect(setLibraryIconSize(state, 20).library.iconSize).toBe(40);
  });

  it('adds normalized names and rejects empty, duplicate and overflowing categories', () => {
    const state = workspace();
    const next = addInstanceCategory(state, '  Creative\n Worlds  ');
    expect(next.library.categories).toHaveLength(3);
    expect(next.library.categories[2]).toMatchObject({
      name: 'Creative Worlds',
    });
    expect(next.library.categories[2].id).toBeTruthy();
    expect(next.instances).toBe(state.instances);
    expect(next.settings).toBe(state.settings);
    expect(state.library.categories).toHaveLength(2);
    expect(addInstanceCategory(state, '  sURVIVAL  ')).toBe(state);
    expect(addInstanceCategory(state, ' \n ')).toBe(state);
    const full = {
      ...state,
      library: {
        ...state.library,
        categories: Array.from({ length: INSTANCE_CATEGORY_LIMIT }, (_, i) => ({
          id: `${i}`,
          name: `${i}`,
        })),
      },
    };
    expect(addInstanceCategory(full, 'New category')).toBe(full);
  });

  it('renames one category without changing assignments or unrelated branches', () => {
    const state = workspace();
    const next = renameInstanceCategory(state, 'survival', '  Adventures  ');
    expect(next.library.categories[0]).toEqual({
      id: 'survival',
      name: 'Adventures',
    });
    expect(next.library.categories[1]).toBe(state.library.categories[1]);
    expect(next.instances).toBe(state.instances);
    expect(state.library.categories[0].name).toBe('Survival');
    expect(renameInstanceCategory(state, 'survival', 'MODS')).toBe(state);
    expect(renameInstanceCategory(state, 'survival', ' ')).toBe(state);
    expect(renameInstanceCategory(state, 'missing', 'New')).toBe(state);
    expect(renameInstanceCategory(state, 'survival', 'Survival')).toBe(state);
  });

  it('removes a category and unassigns its builds while preserving profiles, installations and selection', () => {
    const state = workspace();
    state.instances[1].categoryId = 'survival';
    const next = removeInstanceCategory(state, 'survival');
    expect(next.library.categories).toEqual([{ id: 'mods', name: 'Mods' }]);
    expect(next.instances).toHaveLength(state.instances.length);
    for (const instance of next.instances)
      expect(instance).not.toHaveProperty('categoryId');
    expect(next.instances[0]).toEqual(
      (({ categoryId: _categoryId, ...rest }) => rest)(state.instances[0])
    );
    expect(next.instances[2]).toBe(state.instances[2]);
    expect(next.profiles).toBe(state.profiles);
    expect(next.activeInstanceId).toBe(state.activeInstanceId);
    expect(next.settings).toBe(state.settings);
    expect(state.instances[0].categoryId).toBe('survival');
    expect(removeInstanceCategory(state, 'missing')).toBe(state);
    expect(removeInstanceCategory(state, 'mods').instances).toBe(
      state.instances
    );
  });

  it('assigns or clears one build and rejects nonexistent categories or builds', () => {
    const state = workspace();
    const id = state.instances[0].id;
    const next = assignInstanceCategory(state, id, 'mods');
    expect(next.instances[0].categoryId).toBe('mods');
    expect(next.instances[1]).toBe(state.instances[1]);
    expect(next.library).toBe(state.library);
    expect(state.instances[0].categoryId).toBe('survival');
    const unassigned = assignInstanceCategory(next, id, '');
    expect(unassigned.instances[0]).not.toHaveProperty('categoryId');
    expect(assignInstanceCategory(unassigned, id, '')).toBe(unassigned);
    expect(assignInstanceCategory(state, id, 'survival')).toBe(state);
    expect(assignInstanceCategory(state, id, 'missing')).toBe(state);
    expect(assignInstanceCategory(state, 'missing', 'mods')).toBe(state);
  });
});
