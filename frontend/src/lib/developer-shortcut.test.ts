import { describe, expect, it } from 'vitest';
import { isDeveloperShortcut } from './developer-shortcut';
import type { QuickActionShortcutEvent } from './quick-actions';

const shortcut: QuickActionShortcutEvent = {
  key: 'D',
  code: 'KeyD',
  ctrlKey: true,
  metaKey: false,
  shiftKey: true,
  altKey: false,
  defaultPrevented: false,
  isComposing: false,
  repeat: false,
};
const context = { blocked: false, editable: false };

describe('developer mode shortcut', () => {
  it('uses the physical key with Ctrl or Cmd across keyboard layouts', () => {
    expect(isDeveloperShortcut(shortcut, context)).toBe(true);
    expect(isDeveloperShortcut({ ...shortcut, key: 'В' }, context)).toBe(true);
    expect(
      isDeveloperShortcut(
        { ...shortcut, ctrlKey: false, metaKey: true },
        context
      )
    ).toBe(true);
    expect(isDeveloperShortcut({ ...shortcut, shiftKey: false }, context)).toBe(
      false
    );
    expect(isDeveloperShortcut({ ...shortcut, ctrlKey: false }, context)).toBe(
      false
    );
  });
  it('preserves text entry, other dialogs, composition and consumed shortcuts', () => {
    expect(isDeveloperShortcut(shortcut, { ...context, editable: true })).toBe(
      false
    );
    expect(isDeveloperShortcut(shortcut, { ...context, blocked: true })).toBe(
      false
    );
    for (const key of [
      'repeat',
      'defaultPrevented',
      'isComposing',
      'altKey',
    ] as const) {
      expect(isDeveloperShortcut({ ...shortcut, [key]: true }, context)).toBe(
        false
      );
    }
    expect(isDeveloperShortcut({ ...shortcut, code: 'KeyK' }, context)).toBe(
      false
    );
  });
});
