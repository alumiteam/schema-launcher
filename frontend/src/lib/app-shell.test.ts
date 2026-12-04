import { describe, expect, it, vi } from 'vitest';
import {
  installErrorKey,
  settingsCategories,
  suppressBrowserShortcuts,
  widgetCatalog,
} from './app-shell';

describe('app-shell helpers', () => {
  it('maps backend error codes to translation keys', () => {
    expect(installErrorKey('[auth.signInRequired] sign in')).toBe('accountReauth');
    expect(installErrorKey('[download.integrity] bad sha1')).toBe(
      'installErrorChecksum'
    );
    expect(installErrorKey('[install.cancelled] stopped')).toBe(
      'installErrorCancelled'
    );
    expect(installErrorKey('[install.path] unsafe')).toBe('contentUnsafePack');
    expect(installErrorKey('[install.write] disk full')).toBe('installErrorDisk');
    expect(installErrorKey('unexpected error')).toBe('installErrorUnknown');
  });

  it('suppresses native browser shortcuts and routes Ctrl+F to search callback', () => {
    const focusSearch = vi.fn();
    const ctrlF = {
      key: 'f',
      code: 'KeyF',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;

    expect(suppressBrowserShortcuts(ctrlF, focusSearch)).toBe(true);
    expect(ctrlF.preventDefault).toHaveBeenCalledOnce();
    expect(focusSearch).toHaveBeenCalledOnce();

    const normalKey = {
      key: 'w',
      code: 'KeyW',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    expect(suppressBrowserShortcuts(normalKey, focusSearch)).toBe(false);
  });

  it('exposes complete settings and widget catalogs', () => {
    expect(Object.keys(settingsCategories)).toContain('personalization');
    expect(widgetCatalog.some((w) => w.id === 'audio')).toBe(true);
  });
});
