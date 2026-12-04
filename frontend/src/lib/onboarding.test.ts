import { describe, expect, it, vi } from 'vitest';
import {
  ConfigPersistence,
  CONFIG_STORAGE_KEY,
  ONBOARDING_STORAGE_KEY,
} from './config';
import {
  createDefaultState,
  parseConfig,
  serializeConfig,
  STORAGE_KEY,
} from './model';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function nativeDisk(initial: string | null = null) {
  let json = initial;
  return {
    LoadConfig: vi.fn(async () => ({
      exists: json !== null,
      json: json ?? '',
      path: 'schema.json',
    })),
    SaveConfig: vi.fn(async (document: string) => {
      json = document;
      return 'schema.json';
    }),
  };
}

describe('first-time setup lifecycle', () => {
  it('uses missing native schema.json even when browser storage has a seen flag and config', async () => {
    const native = nativeDisk();
    const storage = memoryStorage({
      [ONBOARDING_STORAGE_KEY]: 'true',
      [CONFIG_STORAGE_KEY]: serializeConfig(createDefaultState()),
    });
    const persistence = new ConfigPersistence(native, storage);
    const loaded = await persistence.load();
    expect(loaded.firstRun).toBe(true);
    loaded.state.settings.locale = 'uk';
    persistence.schedule(loaded.state);
    await persistence.flush();
    persistence.dispose();
    expect(native.SaveConfig).not.toHaveBeenCalled();
    expect((await new ConfigPersistence(native, storage).load()).firstRun).toBe(
      true
    );
  });

  it('saves the chosen language only on completion and skips the next desktop launch', async () => {
    const native = nativeDisk();
    const storage = memoryStorage();
    const persistence = new ConfigPersistence(native, storage);
    const loaded = await persistence.load();
    loaded.state.settings.locale = 'es';
    await persistence.completeOnboarding(loaded.state);
    expect(native.SaveConfig).toHaveBeenCalledOnce();
    expect(
      parseConfig(native.SaveConfig.mock.calls[0][0]).settings.locale
    ).toBe('es');
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBe('true');
    persistence.dispose();
    const reopened = new ConfigPersistence(native, memoryStorage());
    expect(await reopened.load()).toMatchObject({
      firstRun: false,
      state: { settings: { locale: 'es' } },
    });
    reopened.dispose();
  });

  it('does not welcome users with existing or recovered native configurations', async () => {
    const existing = new ConfigPersistence(
      nativeDisk(serializeConfig(createDefaultState())),
      memoryStorage()
    );
    expect((await existing.load()).firstRun).toBe(false);
    existing.dispose();
    const recovered = new ConfigPersistence(
      {
        LoadConfig: async () => ({
          exists: true,
          json: '',
          path: 'schema.json',
          errorCode: 'config.corrupt',
          backupPath: 'schema-corrupt.json',
        }),
        SaveConfig: vi.fn(),
      },
      memoryStorage()
    );
    expect(await recovered.load()).toMatchObject({
      firstRun: false,
      recovered: true,
      backupPath: 'schema-corrupt.json',
    });
    recovered.dispose();
  });

  it('keeps a failed completion pending, leaves the flag unset, and permits explicit retry', async () => {
    const native = nativeDisk();
    native.SaveConfig.mockRejectedValueOnce(new Error('disk full'));
    const storage = memoryStorage();
    const persistence = new ConfigPersistence(native, storage);
    const loaded = await persistence.load();
    await expect(persistence.completeOnboarding(loaded.state)).rejects.toThrow(
      'disk full'
    );
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBeNull();
    expect((await native.LoadConfig()).exists).toBe(false);
    persistence.dispose();
    expect(native.SaveConfig).toHaveBeenCalledTimes(1);
    loaded.state.settings.locale = 'ru';
    await persistence.completeOnboarding(loaded.state);
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toBe('true');
    expect(parseConfig((await native.LoadConfig()).json).settings.locale).toBe(
      'ru'
    );
    persistence.dispose();
  });

  it('uses the browser seen flag, persists completion and skips subsequent previews', async () => {
    const storage = memoryStorage();
    const persistence = new ConfigPersistence(undefined, storage);
    const loaded = await persistence.load();
    expect(loaded.firstRun).toBe(true);
    persistence.schedule(loaded.state);
    await persistence.flush();
    expect(storage.getItem(CONFIG_STORAGE_KEY)).toBeNull();
    loaded.state.settings.locale = 'uk';
    await persistence.completeOnboarding(loaded.state);
    persistence.dispose();
    const reopened = new ConfigPersistence(undefined, storage);
    expect(await reopened.load()).toMatchObject({
      firstRun: false,
      state: { settings: { locale: 'uk' } },
    });
    reopened.dispose();
    const flagOnly = new ConfigPersistence(
      undefined,
      memoryStorage({ [ONBOARDING_STORAGE_KEY]: 'true' })
    );
    expect((await flagOnly.load()).firstRun).toBe(false);
    flagOnly.dispose();
  });

  it('migrates existing preview users while rejecting malformed caches as completion markers', async () => {
    for (const key of [CONFIG_STORAGE_KEY, STORAGE_KEY]) {
      const persistence = new ConfigPersistence(
        undefined,
        memoryStorage({ [key]: serializeConfig(createDefaultState()) })
      );
      expect((await persistence.load()).firstRun).toBe(false);
      persistence.dispose();
    }
    const corrupt = new ConfigPersistence(
      undefined,
      memoryStorage({
        [CONFIG_STORAGE_KEY]: '{broken',
        [STORAGE_KEY]: 'null',
        [ONBOARDING_STORAGE_KEY]: 'false',
      })
    );
    expect((await corrupt.load()).firstRun).toBe(true);
    corrupt.dispose();
  });

  it('supports native completion when browser local storage is unavailable', async () => {
    const native = nativeDisk();
    const unavailable = {
      getItem: () => {
        throw new Error('storage disabled');
      },
      setItem: () => {
        throw new Error('storage disabled');
      },
    };
    const persistence = new ConfigPersistence(native, unavailable);
    const loaded = await persistence.load();
    expect(loaded.firstRun).toBe(true);
    await persistence.completeOnboarding(loaded.state);
    expect((await native.LoadConfig()).exists).toBe(true);
    persistence.dispose();
  });

  it('keeps preview setup open if configuration cannot be persisted', async () => {
    const storage = {
      getItem: () => null,
      setItem: vi.fn((_key: string, _value: string) => {
        throw new Error('quota exceeded');
      }),
    };
    const persistence = new ConfigPersistence(undefined, storage);
    const loaded = await persistence.load();
    expect(loaded.firstRun).toBe(true);
    await expect(persistence.completeOnboarding(loaded.state)).rejects.toThrow(
      'quota exceeded'
    );
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem.mock.calls[0][0]).toBe(CONFIG_STORAGE_KEY);
    persistence.dispose();
  });
});
