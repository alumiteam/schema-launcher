import { afterEach, describe, expect, it, vi } from 'vitest';
import { desktopServiceURL } from './desktop-runtime';
import { getNativeApp } from './native';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('tauri desktop runtime adapter', () => {
  it('routes custom schema service URLs through convertFileSrc in Tauri runtime', () => {
    expect(desktopServiceURL('/api/browser-proxy?theme=dark')).toBe(
      '/api/browser-proxy?theme=dark'
    );

    const convertFileSrc = vi.fn(
      (filePath: string, protocol: string) =>
        `http://${protocol}.localhost/${encodeURIComponent(filePath)}`
    );
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {
        convertFileSrc,
        invoke: vi.fn(),
      },
    });

    expect(desktopServiceURL('api/browser-proxy?theme=dark')).toBe(
      'http://schema.localhost/api/browser-proxy?theme=dark'
    );
    expect(convertFileSrc).toHaveBeenCalledWith('', 'schema');
  });

  it('leaves the native bridge disabled in the browser preview', () => {
    vi.stubGlobal('window', {});
    expect(getNativeApp()).toBeUndefined();
  });

  it('bridges NativeApp methods to Tauri commands with camelCase args', async () => {
    const invoke = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {
        invoke,
        convertFileSrc: vi.fn(),
      },
    });

    const native = getNativeApp();
    expect(native).toBeDefined();
    await native!.SaveConfig('{"version":1}');
    await native!.ApplyAppearance({
      theme: 'dark',
      locale: 'uk',
      accentColor: '#b55342',
    });
    await native!.OpenInstanceDirectory('fabric-1', 'C:/Games');

    expect(((invoke.mock.calls as unknown) as [string, unknown][]).map(([cmd, args]) => [cmd, args])).toEqual([
      ['save_config', { json: '{"version":1}' }],
      [
        'apply_appearance',
        { settings: { theme: 'dark', locale: 'uk', accentColor: '#b55342' } },
      ],
      [
        'open_instance_directory',
        { instanceId: 'fabric-1', gameDirectory: 'C:/Games' },
      ],
    ]);
  });
});
