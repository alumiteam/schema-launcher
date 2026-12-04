import { describe, expect, it, vi } from 'vitest';
import { ConfigPersistence, CONFIG_STORAGE_KEY } from './config';
import {
  createDefaultState,
  serializeConfig,
  STORAGE_KEY,
  normalizeState,
  parseConfig,
} from './model';

function storage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
}

describe('unified configuration', () => {
  it('keeps the latest immutable snapshot after an earlier write fails', async () => {
    let failFirst!: (error: Error) => void;
    const native = {
      LoadConfig: async () => ({ exists: true, json: '', path: 'schema.json' }),
      SaveConfig: vi
        .fn()
        .mockImplementationOnce(
          () => new Promise<void>((_resolve, reject) => (failFirst = reject))
        )
        .mockResolvedValue('schema.json'),
    };
    const persistence = new ConfigPersistence(
      native,
      storage(),
      () => {},
      10000,
      {
        immutableSnapshots: true,
      }
    );
    await persistence.load();
    const state = createDefaultState();
    persistence.schedule(state);
    const first = persistence.flush();
    const latest = { ...state, notes: 'Latest queued snapshot' };
    persistence.schedule(latest);
    failFirst(new Error('disk full'));
    await expect(first).rejects.toThrow('disk full');
    await persistence.flush();
    expect(native.SaveConfig).toHaveBeenLastCalledWith(serializeConfig(latest));
    expect(native.SaveConfig).toHaveBeenCalledTimes(2);
    persistence.dispose();
  });

  it('defers encoding large plugin data until the last scheduled snapshot is flushed', async () => {
    const native = {
      LoadConfig: async () => ({ exists: true, json: '', path: 'schema.json' }),
      SaveConfig: vi.fn(async (_json: string) => 'schema.json'),
    };
    const persistence = new ConfigPersistence(
      native,
      storage(),
      () => {},
      10000
    );
    await persistence.load();
    const readMedia = vi.fn(() => ({ data: 'x'.repeat(200_000) }));
    for (let i = 0; i < 20; i++) {
      const state = createDefaultState();
      state.settings.glassBlur = i;
      Object.defineProperty(state, 'futurePlugin', {
        enumerable: true,
        get: readMedia,
      });
      persistence.schedule(state);
    }
    expect(readMedia).not.toHaveBeenCalled();
    await persistence.flush();
    expect(native.SaveConfig).toHaveBeenCalledOnce();
    expect(readMedia).toHaveBeenCalledOnce();
    expect(
      JSON.parse(native.SaveConfig.mock.calls[0][0]).settings.glassBlur
    ).toBe(19);
    persistence.dispose();
  });

  it('round trips locale, glass, custom color, layout and existing workspace data', () => {
    const state = createDefaultState();
    Object.assign(state.settings, {
      locale: 'uk',
      theme: 'dark',
      accentColor: '#cc4400',
      glassEnabled: true,
      glassBlur: 35,
      glassOpacity: 0.55,
    });
    state.layout.order = ['launch', 'versions', 'plugins', 'profiles'];
    expect(parseConfig(serializeConfig(state))).toEqual(state);
  });

  it('repairs duplicate or missing layout blocks and clamps visual settings', () => {
    const state = normalizeState({
      settings: {
        locale: 'xx',
        theme: 'bad',
        accentColor: 'url(evil)',
        glassBlur: 999,
        glassOpacity: -1,
      },
      layout: {
        mode: 'unknown',
        order: ['launch', 'launch', 'bad', 'profiles'],
      },
    });
    expect(state.layout).toEqual({
      mode: 'dashboard',
      order: ['launch', 'profiles', 'versions', 'plugins'],
    });
    expect(state.settings).toMatchObject({
      locale: 'en',
      theme: 'light',
      accentColor: '#b55342',
      glassBlur: 60,
      glassOpacity: 0.15,
    });
  });

  it('uses the native file over browser migration data', async () => {
    const stored = createDefaultState();
    stored.settings.locale = 'es';
    const preview = createDefaultState();
    preview.settings.locale = 'ru';
    const native = {
      LoadConfig: vi.fn(async () => ({
        exists: true,
        json: serializeConfig(stored),
        path: 'schema.json',
      })),
      SaveConfig: vi.fn(async () => 'schema.json'),
    };
    const persistence = new ConfigPersistence(
      native,
      storage({ [STORAGE_KEY]: JSON.stringify(preview) })
    );
    expect((await persistence.load()).state.settings.locale).toBe('es');
    persistence.dispose();
  });

  it('migrates legacy preferences only when the native file is missing', async () => {
    const old = createDefaultState();
    old.settings.username = 'Migrated';
    const native = {
      LoadConfig: vi.fn(async () => ({
        exists: false,
        json: '',
        path: 'schema.json',
      })),
      SaveConfig: vi.fn(async () => 'schema.json'),
    };
    const persistence = new ConfigPersistence(
      native,
      storage({ [STORAGE_KEY]: JSON.stringify(old) })
    );
    const loaded = await persistence.load();
    await persistence.completeOnboarding(loaded.state);
    expect(native.SaveConfig).toHaveBeenCalledWith(serializeConfig(old));
    persistence.dispose();
  });

  it('writes migrated accounts and loader selection back to an existing native file', async () => {
    const native = {
      LoadConfig: async () => ({
        exists: true,
        json: JSON.stringify({
          schemaVersion: 2,
          settings: { username: 'LegacyPlayer' },
        }),
        path: 'schema.json',
      }),
      SaveConfig: vi.fn(async (_json: string) => 'schema.json'),
    };
    const persistence = new ConfigPersistence(native, storage());
    const loaded = await persistence.load();
    persistence.schedule(loaded.state);
    await persistence.flush();
    expect(native.SaveConfig).toHaveBeenCalledOnce();
    expect(JSON.parse(native.SaveConfig.mock.calls[0][0])).toMatchObject({
      accounts: [{ username: 'LegacyPlayer', type: 'offline' }],
      activeAccountId: 'offline:default',
      versionSelection: { loader: 'Vanilla' },
    });
    persistence.dispose();
  });

  it('serializes overlapping writes so an older snapshot cannot win', async () => {
    let resolveFirst: (() => void) | undefined;
    const writes: string[] = [];
    const native = {
      LoadConfig: async () => ({ exists: true, json: '', path: 'schema.json' }),
      SaveConfig: vi.fn(async (json: string) => {
        writes.push(json);
        if (writes.length === 1)
          await new Promise<void>((resolve) => {
            resolveFirst = resolve;
          });
        return 'schema.json';
      }),
    };
    const persistence = new ConfigPersistence(
      native,
      storage(),
      () => {},
      10000
    );
    await persistence.load();
    const state = createDefaultState();
    persistence.schedule(state);
    const first = persistence.flush();
    state.settings.locale = 'ru';
    persistence.schedule(state);
    resolveFirst!();
    await first;
    expect(writes.map((json) => parseConfig(json).settings.locale)).toEqual([
      'en',
      'ru',
    ]);
    persistence.dispose();
  });

  it('makes concurrent flush callers wait for the latest queued write', async () => {
    let finishFirst!: () => void;
    let finishSecond!: () => void;
    let secondStarted!: () => void;
    const started = new Promise<void>((resolve) => (secondStarted = resolve));
    const native = {
      LoadConfig: async () => ({ exists: true, json: '', path: 'schema.json' }),
      SaveConfig: vi
        .fn()
        .mockImplementationOnce(
          () => new Promise<void>((resolve) => (finishFirst = resolve))
        )
        .mockImplementationOnce(() => {
          secondStarted();
          return new Promise<void>((resolve) => (finishSecond = resolve));
        }),
    };
    const persistence = new ConfigPersistence(
      native,
      storage(),
      () => {},
      10000
    );
    await persistence.load();
    const state = createDefaultState();
    persistence.schedule(state);
    const owner = persistence.flush();
    const next = createDefaultState();
    next.settings.locale = 'ru';
    persistence.schedule(next);
    let followerFinished = false;
    const follower = persistence.flush().then(() => (followerFinished = true));
    finishFirst();
    await started;
    await Promise.resolve();
    expect(followerFinished).toBe(false);
    expect(native.SaveConfig).toHaveBeenCalledTimes(2);
    finishSecond();
    await Promise.all([owner, follower]);
    expect(followerFinished).toBe(true);
    persistence.dispose();
  });

  it('does not overwrite native config after a failed load', async () => {
    const native = {
      LoadConfig: async () => {
        throw new Error('[config.read] permission denied');
      },
      SaveConfig: vi.fn(async () => 'schema.json'),
    };
    const persistence = new ConfigPersistence(native, storage());
    await expect(persistence.load()).rejects.toThrow('config.read');
    persistence.schedule(createDefaultState());
    await persistence.flush();
    expect(native.SaveConfig).not.toHaveBeenCalled();
    persistence.dispose();
  });

  it('retains a failed snapshot for retry and does not claim it saved', async () => {
    const statuses: string[] = [];
    const native = {
      LoadConfig: async () => ({ exists: true, json: '', path: 'schema.json' }),
      SaveConfig: vi
        .fn()
        .mockRejectedValueOnce(new Error('disk full'))
        .mockResolvedValue('schema.json'),
    };
    const persistence = new ConfigPersistence(
      native,
      storage(),
      (status) => statuses.push(status),
      10000
    );
    await persistence.load();
    persistence.schedule(createDefaultState());
    await expect(persistence.flush()).rejects.toThrow('disk full');
    expect(statuses[statuses.length - 1]).toBe('error');
    await persistence.flush();
    expect(statuses[statuses.length - 1]).toBe('saved');
    persistence.dispose();
  });

  it('stores a full JSON configuration in the browser preview', async () => {
    const adapter = storage();
    const persistence = new ConfigPersistence(undefined, adapter);
    const loaded = await persistence.load();
    loaded.state.settings.theme = 'dark';
    await persistence.completeOnboarding(loaded.state);
    expect(
      parseConfig(adapter.getItem(CONFIG_STORAGE_KEY)!).settings.theme
    ).toBe('dark');
    persistence.dispose();
  });

  it('preserves unknown plugin configuration when changing visual settings', () => {
    const source = {
      ...createDefaultState(),
      futurePlugin: { endpoint: 'local', visible: true },
      settings: { ...createDefaultState().settings, extensionSetting: 42 },
    };
    const state = parseConfig(JSON.stringify(source));
    state.settings.theme = 'dark';
    const saved = JSON.parse(serializeConfig(state));
    expect(saved.futurePlugin).toEqual(source.futurePlugin);
    expect(saved.settings.extensionSetting).toBe(42);
  });
});
