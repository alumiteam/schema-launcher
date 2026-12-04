export interface QuickAction {
  id: string;
  label: string;
  description?: string;
  group: string;
  keywords?: string;
  run: () => void;
}

export interface QuickActionGroup {
  label: string;
  commands: QuickAction[];
}

export type QuickActionShortcutEvent = Pick<
  KeyboardEvent,
  | 'key'
  | 'code'
  | 'ctrlKey'
  | 'metaKey'
  | 'altKey'
  | 'shiftKey'
  | 'isComposing'
  | 'repeat'
  | 'defaultPrevented'
>;

export interface QuickActionShortcutContext {
  open: boolean;
  /** Setup/loading or a modal other than the quick action palette is active. */
  blocked: boolean;
}

/**
 * Ctrl/Cmd+K remains available from inputs and toggles the palette. Other keys,
 * including Tab, keep their ordinary behavior and focus navigation.
 * A repeated shortcut is consumed without opening or closing again.
 */
export function getQuickActionShortcut(
  event: QuickActionShortcutEvent,
  context: QuickActionShortcutContext
): 'open' | 'close' | 'consume' | null {
  if (event.defaultPrevented || event.isComposing || context.blocked)
    return null;

  const commandShortcut =
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.code === 'KeyK';
  if (commandShortcut) {
    if (event.repeat) return 'consume';
    return context.open ? 'close' : 'open';
  }

  return null;
}

function searchable(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

/** Every word can match a name, description, category or shortcut keyword. */
export function filterQuickActions(
  commands: readonly QuickAction[],
  query: string
): QuickAction[] {
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [...commands];
  return commands.filter((command) => {
    const text = searchable(
      `${command.label} ${command.description ?? ''} ${command.group} ${command.keywords ?? ''}`
    );
    return terms.every((term) => text.includes(term));
  });
}

/** Keep categories and commands in the order supplied by the launcher. */
export function groupQuickActions(
  commands: readonly QuickAction[]
): QuickActionGroup[] {
  const groups = new Map<string, QuickAction[]>();
  for (const command of commands) {
    const group = groups.get(command.group);
    if (group) group.push(command);
    else groups.set(command.group, [command]);
  }
  return Array.from(groups, ([label, items]) => ({ label, commands: items }));
}

/** Keyboard navigation wraps and stays safe when a search has no matches. */
export function moveQuickActionIndex(
  current: number,
  direction: 1 | -1,
  count: number
): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}
