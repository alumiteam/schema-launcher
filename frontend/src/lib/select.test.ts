import { describe, expect, it } from 'vitest';
import {
  findTypeaheadIndex,
  getSelectPopupLayout,
  createSelectSearchIndex,
  filterSelectOptionIndexes,
  selectWindow,
} from './select';

describe('popup placement', () => {
  const viewport = { left: 0, top: 0, width: 800, height: 600 };
  const anchor = { left: 80, right: 300, top: 100, bottom: 140, width: 220 };

  it('opens next to the trigger with enough room for every language', () => {
    expect(getSelectPopupLayout(anchor, viewport, 5, 42, false, 180)).toEqual({
      left: 80,
      top: 147,
      width: 220,
      height: 222,
      listHeight: 210,
      side: 'below',
    });
  });

  it('opens above a low trigger without clipping the final option', () => {
    const lowAnchor = { ...anchor, top: 500, bottom: 540 };
    const layout = getSelectPopupLayout(
      lowAnchor,
      viewport,
      5,
      42,
      false,
      180
    )!;
    expect(layout.side).toBe('above');
    expect(layout.top + layout.height).toBe(lowAnchor.top - 7);
    expect(layout.listHeight).toBe(5 * 42);
    expect(layout.top).toBeGreaterThanOrEqual(10);
  });

  it('keeps a filtered list on its original side of the trigger', () => {
    const middleAnchor = { ...anchor, top: 340, bottom: 380 };
    const full = getSelectPopupLayout(
      middleAnchor,
      viewport,
      100,
      62,
      true,
      180
    )!;
    expect(full.side).toBe('above');
    const filtered = getSelectPopupLayout(
      middleAnchor,
      viewport,
      1,
      62,
      true,
      180,
      full.side
    )!;
    expect(filtered.side).toBe('above');
    expect(filtered.top + filtered.height).toBe(middleAnchor.top - 7);
    expect(filtered.listHeight).toBe(62);
  });

  it('snaps tall searchable lists to whole rows instead of slicing the last option', () => {
    const tallViewport = { left: 0, top: 0, width: 1000, height: 800 };
    const layout = getSelectPopupLayout(
      { left: 100, right: 860, top: 120, bottom: 164, width: 760 },
      tallViewport,
      20,
      64,
      true,
      180
    )!;
    expect(layout.height).toBeLessThanOrEqual(344);
    expect(layout.listHeight).toBe(4 * 64);
    expect(layout.listHeight % 64).toBe(0);
  });

  it('accounts for a zoomed viewport and clamps horizontal placement', () => {
    const zoomed = { left: 150, top: 60, width: 320, height: 380 };
    const rightAnchor = {
      left: 390,
      right: 490,
      top: 150,
      bottom: 190,
      width: 100,
    };
    const layout = getSelectPopupLayout(
      rightAnchor,
      zoomed,
      5,
      42,
      false,
      180
    )!;
    expect(layout.left).toBe(280);
    expect(layout.left + layout.width).toBe(zoomed.left + zoomed.width - 10);
    expect(layout.top).toBe(197);
    expect(layout.top + layout.height).toBeLessThanOrEqual(430);
  });

  it('fits a narrow viewport and dismisses when no usable list can fit', () => {
    const narrow = getSelectPopupLayout(
      { ...anchor, left: 5, right: 305, width: 300 },
      { ...viewport, width: 160 },
      5,
      42,
      false,
      180
    )!;
    expect(narrow.width).toBe(140);
    expect(narrow.left).toBe(10);
    expect(
      getSelectPopupLayout(
        anchor,
        { ...viewport, height: 145 },
        5,
        42,
        true,
        180
      )
    ).toBeNull();
    expect(
      getSelectPopupLayout(
        { ...anchor, top: 700, bottom: 740 },
        viewport,
        5,
        42,
        false,
        180
      )
    ).toBeNull();
  });
});

describe('option search', () => {
  const option = {
    value: 'survival',
    label: 'Élite Survival',
    description: 'Fabric · Minecraft 1.21.1',
  };

  it('finds names, loaders and versions across multiple search terms', () => {
    expect(
      filterSelectOptionIndexes([option], '  elite FABRIC 1.21  ')
    ).toEqual([0]);
    expect(filterSelectOptionIndexes([option], '1.21 survival')).toEqual([0]);
    expect(filterSelectOptionIndexes([option], 'survival forge')).toEqual([]);
    expect(filterSelectOptionIndexes([option], '1.20')).toEqual([]);
  });

  it('shows all options for an empty query and accepts missing details', () => {
    expect(filterSelectOptionIndexes([option], ' \n ')).toEqual([0]);
    expect(
      filterSelectOptionIndexes([{ value: 'test', label: 'Vanilla' }], 'van')
    ).toEqual([0]);
    expect(
      filterSelectOptionIndexes([{ value: 'test', label: 'Vanilla' }], 'fabric')
    ).toEqual([]);
  });

  it('preserves original positions and accent-insensitive matches with a cached index', () => {
    const options = [
      { value: 'first', label: 'Vanilla', description: 'Minecraft 1.20' },
      option,
      { value: 'third', label: 'Élite Creative', description: 'Forge 1.21' },
    ];
    const index = createSelectSearchIndex(options);
    for (const [query, expected] of [
      ['élite 1.21', [1, 2]],
      ['fabric', [1]],
      ['missing', []],
      [' \n ', [0, 1, 2]],
    ] as const) {
      expect(filterSelectOptionIndexes(options, query, index)).toEqual(
        expected
      );
      expect(filterSelectOptionIndexes(options, query)).toEqual(expected);
    }
    expect(filterSelectOptionIndexes(options, 'elite FABRIC', index)).toEqual([
      1,
    ]);
    expect(filterSelectOptionIndexes(options, 'forge', index)).toEqual([2]);
  });
});

describe('large option lists', () => {
  it('only renders a small window while preserving the full scroll height', () => {
    const range = selectWindow(1500, 62, 31_000, 282);
    expect(range.start).toBe(496);
    expect(range.end - range.start).toBeLessThanOrEqual(14);
    expect(range.before + (range.end - range.start) * 62 + range.after).toBe(
      1500 * 62
    );
    expect(range.start).toBeLessThanOrEqual(500);
    expect(range.end).toBeGreaterThan(504);
  });

  it('includes the final option when the keyboard jumps to the end', () => {
    const range = selectWindow(901, 42, 901 * 42 - 280, 280);
    expect(range.end).toBe(901);
    expect(range.after).toBe(0);
    expect(range.start).toBeGreaterThan(880);
  });

  it('clamps stale scroll positions after the search result count shrinks', () => {
    expect(selectWindow(2, 62, 100_000, 280)).toEqual({
      start: 0,
      end: 2,
      before: 0,
      after: 0,
    });
    expect(selectWindow(0, 62, 100_000, 280)).toEqual({
      start: 0,
      end: 0,
      before: 0,
      after: 0,
    });
  });

  it('finds keyboard matches outside the rendered window and wraps', () => {
    const options = Array.from({ length: 900 }, (_, index) => ({
      value: String(index),
      label: `Release ${index}`,
    }));
    options[880].label = 'Élite';
    expect(findTypeaheadIndex(options, 'elite', 0)).toBe(880);
    expect(findTypeaheadIndex(options, 'Release 4', 899)).toBe(4);
  });
});
