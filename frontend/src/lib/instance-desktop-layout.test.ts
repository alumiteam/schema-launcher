import { describe, expect, it } from 'vitest';
import {
  BASE_COLUMNS,
  desktopColumnOrder,
  desktopColumnWidth,
  desktopTileSpans,
  desktopFloors,
  desktopFloorCount,
  desktopActiveFloor,
  removeDesktopFloor,
  MAX_FLOORS,
} from './instance-desktop-layout';

describe('home widget layout', () => {
  it('sizes grid panels within twelve tracks and keeps untouched panels responsive', () => {
    expect(desktopTileSpans(['library', 'notes'], {}, 1120)).toEqual([8, 4]);
    expect(desktopTileSpans(['library', 'notes'], {}, 800)).toEqual([6, 6]);
    expect(desktopTileSpans(['notes', 'library', 'shortcuts'], { notes: 450 }, 1120)).toEqual([5, 7, 4]);
    expect(desktopTileSpans(['library', 'notes'], {}, 640)).toEqual([12, 12]);
    expect(desktopTileSpans(['library', 'notes'], { library: 400, notes: 280 }, 640)).toEqual([12, 12]);
    expect(desktopTileSpans(['library'], {}, 0)).toEqual([12]);
    expect(desktopTileSpans([], {}, 0)).toEqual([]);
  });
  it('assigns newly enabled custom widgets to a real floor and preserves saved floors', () => {
    const floors = desktopFloors({ 'custom-saved': 2 }, [
      'custom-new',
      'custom-saved',
      'legacy-note',
    ]);
    expect(floors['custom-new']).toBe(0);
    expect(floors['legacy-note']).toBe(0);
    expect(floors['custom-saved']).toBe(2);
    expect(
      desktopFloors({ ...floors, 'custom-new': 1 }, ['custom-new'])[
        'custom-new'
      ]
    ).toBe(1);
  });
  it('extends existing layouts with selected widgets and preserves their saved positions', () => {
    expect(
      desktopColumnOrder(
        ['dashboard', 'library', 'inspector'],
        ['notes', 'topservers']
      )
    ).toEqual(['library', 'notes', 'topservers']);
    expect(
      desktopColumnOrder(
        ['servers', 'library', 'notes', 'inspector'],
        ['notes', 'topservers']
      )
    ).toEqual(['topservers', 'library', 'notes']);
    expect(desktopColumnOrder(['pollinations', 'library'], ['local-ai']))
      .toEqual(['local-ai', 'library']);
    expect(desktopFloors({ pollinations: 2 })['local-ai']).toBe(2);
  });

  it('drops disabled widgets, duplicate columns and invalid saved values without losing base panels', () => {
    expect(
      desktopColumnOrder(
        ['notes', 'notes', 'unknown', {}, 'servers', 'library'],
        ['notes']
      )
    ).toEqual(['notes', 'library']);
    expect(desktopColumnOrder(null, [])).toEqual(BASE_COLUMNS);
    expect(desktopColumnOrder(['notes', 'topservers'], [])).toEqual(BASE_COLUMNS);
  });

  it('drops retired overview and Discord widgets from saved order', () => {
    expect(desktopColumnOrder(['dashboard', 'discord', 'library'], [])).toEqual(
      ['library']
    );
  });

  it('validates floors and restores legacy layouts on the first floor', () => {
    expect(
      Object.values(desktopFloors(null)).every((value) => value === 0)
    ).toBe(true);
    const floors = desktopFloors({
      notes: 2,
      library: -1,
      inspector: 1.5,
      servers: 2,
      screenshots: '2',
      discord: 3,
    });
    expect(floors.notes).toBe(2);
    expect(floors.library).toBe(0);
    expect(floors).not.toHaveProperty('inspector');
    expect(floors.topservers).toBe(2);
    expect(floors.screenshots).toBe(0);
    expect(floors).not.toHaveProperty('discord');
    expect(desktopFloorCount(undefined, floors)).toBe(3);
    expect(desktopFloorCount(999, floors)).toBe(MAX_FLOORS);
  });

  it('removes a floor without losing its windows or leaving invalid floor numbers', () => {
    const floors = desktopFloors({ notes: 1, topservers: 2, audio: 3 });
    const next = removeDesktopFloor(floors, 1);
    expect(next.notes).toBe(0);
    expect(next.topservers).toBe(1);
    expect(next.audio).toBe(2);
    expect(Object.keys(next)).toEqual(Object.keys(floors));
    expect(removeDesktopFloor(floors, 0).library).toBe(0);
  });

  it('restores a valid active floor after loading or removing floors', () => {
    expect(desktopActiveFloor(1, 3)).toBe(1);
    expect(desktopActiveFloor(2, 2)).toBe(1);
    expect(desktopActiveFloor(999, 1)).toBe(0);
    expect(desktopActiveFloor(-1, 3)).toBe(0);
    for (const value of [undefined, null, '2', {}, 1.5, NaN, Infinity])
      expect(desktopActiveFloor(value, 3)).toBe(0);
    expect(desktopActiveFloor(1, 0)).toBe(0);
  });

  it('restores default widths and bounds saved or resized columns', () => {
    expect(desktopColumnWidth('notes', undefined)).toBe(320);
    expect(desktopColumnWidth('screenshots', 500)).toBe(500);
    expect(desktopColumnWidth('topservers', -10)).toBe(280);
    expect(desktopColumnWidth('topservers', 10000)).toBe(640);
    expect(desktopColumnWidth('timer', 280)).toBe(280);
    expect(desktopColumnWidth('library', 10000)).toBe(1280);
    expect(desktopColumnWidth('custom-new', undefined)).toBe(340);
    expect(desktopColumnWidth('notes', Infinity)).toBe(320);
    expect(desktopColumnWidth('notes', '420')).toBe(420);
  });
});
