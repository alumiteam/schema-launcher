import type { QuickActionShortcutEvent } from './quick-actions';

/** Open developer settings without enabling tools or modifying an active draft. */
export function isDeveloperShortcut(
  event: QuickActionShortcutEvent,
  context: { blocked: boolean; editable: boolean }
): boolean {
  return (
    !context.blocked &&
    !context.editable &&
    !event.defaultPrevented &&
    !event.isComposing &&
    !event.repeat &&
    !event.altKey &&
    event.shiftKey &&
    (event.ctrlKey || event.metaKey) &&
    event.code === 'KeyD'
  );
}
