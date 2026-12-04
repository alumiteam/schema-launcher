import { describe, expect, it, vi } from 'vitest';
import {
  filterQuickActions,
  getQuickActionShortcut,
  groupQuickActions,
  moveQuickActionIndex,
  type QuickAction,
  type QuickActionShortcutContext,
  type QuickActionShortcutEvent,
} from './quick-actions';

const commands: QuickAction[] = [
  {
    id: 'launch',
    label: 'Launch Minecraft',
    description: 'Start the selected instance',
    group: 'Actions',
    keywords: 'play run',
    run: vi.fn(),
  },
  {
    id: 'elite',
    label: 'Élite Survival',
    description: 'Fabric · Minecraft 1.21.1',
    group: 'Instances',
    run: vi.fn(),
  },
  {
    id: 'compact',
    label: 'Compact layout',
    group: 'Layouts',
    keywords: 'макет компактный',
    run: vi.fn(),
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'Actions',
    run: vi.fn(),
  },
];

describe('quick action search', () => {
  it('matches every term across the name, details, category and keywords', () => {
    expect(filterQuickActions(commands, '  ELITE fabric 1.21 ')).toEqual([
      commands[1],
    ]);
    expect(filterQuickActions(commands, 'instances survival')).toEqual([
      commands[1],
    ]);
    expect(filterQuickActions(commands, 'play selected')).toEqual([
      commands[0],
    ]);
    expect(filterQuickActions(commands, 'макет компакт')).toEqual([
      commands[2],
    ]);
    expect(filterQuickActions(commands, 'fabric 1.20')).toEqual([]);
  });

  it('preserves command order and callbacks without executing or mutating them', () => {
    expect(filterQuickActions(commands, ' \n ')).toEqual(commands);
    const result = filterQuickActions(commands, 'actions');
    expect(result).toEqual([commands[0], commands[3]]);
    expect(result[0]).toBe(commands[0]);
    for (const command of commands) expect(command.run).not.toHaveBeenCalled();
    expect(commands.map((command) => command.id)).toEqual([
      'launch',
      'elite',
      'compact',
      'settings',
    ]);
  });

  it('handles commands without optional descriptions or keywords', () => {
    expect(filterQuickActions(commands, 'settings')).toEqual([commands[3]]);
    expect(filterQuickActions([], 'anything')).toEqual([]);
  });
});

describe('quick action keyboard shortcuts', () => {
  const workspace: QuickActionShortcutContext = {
    open: false,
    blocked: false,
  };
  const tab: QuickActionShortcutEvent = {
    key: 'Tab',
    code: 'Tab',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    repeat: false,
    defaultPrevented: false,
  };
  const command = { ...tab, key: 'k', code: 'KeyK', ctrlKey: true };

  it('preserves Tab navigation in the workspace and the palette', () => {
    expect(getQuickActionShortcut(tab, workspace)).toBeNull();
    expect(
      getQuickActionShortcut(tab, { ...workspace, open: true })
    ).toBeNull();
    expect(
      getQuickActionShortcut({ ...tab, shiftKey: true }, workspace)
    ).toBeNull();
    expect(
      getQuickActionShortcut({ ...tab, key: 'Enter' }, workspace)
    ).toBeNull();
  });

  it('toggles with Ctrl or Cmd+K using the physical key across keyboard layouts', () => {
    expect(getQuickActionShortcut(command, workspace)).toBe('open');
    expect(getQuickActionShortcut(command, { ...workspace, open: true })).toBe(
      'close'
    );
    expect(getQuickActionShortcut({ ...command, key: 'л' }, workspace)).toBe(
      'open'
    );
    expect(
      getQuickActionShortcut(
        { ...command, ctrlKey: false, metaKey: true },
        workspace
      )
    ).toBe('open');
    expect(
      getQuickActionShortcut({ ...command, ctrlKey: false }, workspace)
    ).toBeNull();
  });

  it.each(['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const)(
    'leaves modified Tab (%s) to ordinary keyboard navigation',
    (modifier) => {
      expect(
        getQuickActionShortcut({ ...tab, [modifier]: true }, workspace)
      ).toBeNull();
    }
  );

  it.each(['altKey', 'shiftKey'] as const)(
    'does not capture modified Ctrl+K (%s)',
    (modifier) => {
      expect(
        getQuickActionShortcut({ ...command, [modifier]: true }, workspace)
      ).toBeNull();
    }
  );

  it('does not override another handler, composition, setup or another modal', () => {
    for (const event of [tab, command]) {
      expect(
        getQuickActionShortcut({ ...event, isComposing: true }, workspace)
      ).toBeNull();
      expect(
        getQuickActionShortcut({ ...event, defaultPrevented: true }, workspace)
      ).toBeNull();
      expect(
        getQuickActionShortcut(event, { ...workspace, blocked: true })
      ).toBeNull();
      expect(
        getQuickActionShortcut(event, {
          ...workspace,
          blocked: true,
          open: true,
        })
      ).toBeNull();
    }
  });

  it('consumes command repeats without toggling or stealing Tab navigation', () => {
    expect(
      getQuickActionShortcut({ ...tab, repeat: true }, workspace)
    ).toBeNull();
    expect(
      getQuickActionShortcut({ ...command, repeat: true }, workspace)
    ).toBe('consume');
    expect(
      getQuickActionShortcut(
        { ...command, repeat: true },
        { ...workspace, open: true }
      )
    ).toBe('consume');
    expect(
      getQuickActionShortcut(
        { ...tab, repeat: true },
        { ...workspace, open: true }
      )
    ).toBeNull();
  });
});

describe('quick action grouping and navigation', () => {
  it('combines categories in first-seen order and preserves order within them', () => {
    expect(groupQuickActions(commands)).toEqual([
      { label: 'Actions', commands: [commands[0], commands[3]] },
      { label: 'Instances', commands: [commands[1]] },
      { label: 'Layouts', commands: [commands[2]] },
    ]);
    expect(groupQuickActions([])).toEqual([]);
  });

  it('wraps in both directions and recovers a stale selection after filtering', () => {
    expect(moveQuickActionIndex(2, 1, 3)).toBe(0);
    expect(moveQuickActionIndex(0, -1, 3)).toBe(2);
    expect(moveQuickActionIndex(1, -1, 3)).toBe(0);
    expect(moveQuickActionIndex(8, 1, 2)).toBe(0);
    expect(moveQuickActionIndex(-1, -1, 2)).toBe(1);
    expect(moveQuickActionIndex(0, 1, 0)).toBe(-1);
    expect(moveQuickActionIndex(0, -1, 0)).toBe(-1);
    expect(moveQuickActionIndex(0, 1, 1)).toBe(0);
  });
});
