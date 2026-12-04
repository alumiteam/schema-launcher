import { describe, expect, it, vi } from 'vitest';
import {
  createDefaultState,
  createSnapshotConfigSerializer,
  parseConfig,
  serializeConfig,
} from './model';
import type { LauncherState } from './model';

describe('immutable snapshot configuration serialization', () => {
  it('validates and restores interface customization through the saved config', () => {
    const state = createDefaultState();
    const defaults = state.settings.interfaceAppearance;
    state.settings.interfaceAppearance = {
      textSize: 40,
      cornerScale: 25,
      surfaceTint: -4,
      navigationSide: 'right',
      navigationLabels: false,
      windowControlStyle: 'macos',
    };
    const serialize = createSnapshotConfigSerializer();
    expect(parseConfig(serialize(state)).settings.interfaceAppearance).toEqual({
      textSize: 17,
      cornerScale: 25,
      surfaceTint: 0,
      navigationSide: 'right',
      navigationLabels: false,
      windowControlStyle: 'macos',
    });
    const legacy = JSON.stringify({ settings: { compact: true } });
    expect(parseConfig(legacy).settings.interfaceAppearance).toEqual(defaults);
    for (const [saved, expected] of [['windows', 'windows'], ['invalid', 'material']]) {
      const json = JSON.stringify({
        settings: { interfaceAppearance: { windowControlStyle: saved } },
      });
      expect(parseConfig(json).settings.interfaceAppearance.windowControlStyle).toBe(expected);
    }
  });

  it('revalidates category references when categories change but builds do not', () => {
    const state = createDefaultState();
    state.library.categories = [{ id: 'survival', name: 'Survival' }];
    state.instances = [
      {
        id: 'world',
        name: 'World',
        loader: 'Vanilla',
        version: '1.21',
        description: '',
        categoryId: 'survival',
      },
    ];
    const serialize = createSnapshotConfigSerializer();
    expect(JSON.parse(serialize(state)).instances[0].categoryId).toBe(
      'survival'
    );
    const next = { ...state, library: { ...state.library, categories: [] } };
    expect(serialize(next)).toBe(serializeConfig(next));
    expect(JSON.parse(serialize(next)).instances[0]).not.toHaveProperty(
      'categoryId'
    );
    expect(JSON.parse(serialize(state)).instances[0].categoryId).toBe(
      'survival'
    );
  });

  it('reuses unchanged settings and instances validation while encoding current scalars', () => {
    const state = createDefaultState();
    const experience = state.settings.experience;
    const readExperience = vi.fn(() => experience);
    Object.defineProperty(state.settings, 'experience', {
      enumerable: true,
      get: readExperience,
    });
    const readName = vi.fn(() => 'Fabric build');
    state.instances = [
      {
        id: 'fabric',
        get name() {
          return readName();
        },
        version: '1.21',
        loader: 'Fabric',
        description: '',
      },
    ];
    const serialize = createSnapshotConfigSerializer();
    const first = serialize(state);
    const settingsReads = readExperience.mock.calls.length;
    const instanceReads = readName.mock.calls.length;
    expect(settingsReads).toBeGreaterThan(0);
    expect(instanceReads).toBeGreaterThan(0);
    const next = { ...state, notes: 'Latest note', activeInstanceId: 'fabric' };
    const json = serialize(next);
    expect(readExperience).toHaveBeenCalledTimes(settingsReads);
    expect(readName).toHaveBeenCalledTimes(instanceReads);
    expect(JSON.parse(json)).toMatchObject({
      notes: 'Latest note',
      activeInstanceId: 'fabric',
    });
    expect(json).toBe(serializeConfig(next));
    expect(serialize(state)).toBe(first);
  });

  it('invalidates profiles and selection when a shared instance branch changes', () => {
    const state = createDefaultState();
    state.instances = [
      {
        id: 'fabric',
        name: 'Fabric',
        version: '1.21',
        loader: 'Fabric',
        loaderVersion: '0.16.10',
        description: '',
      },
    ];
    state.profiles = [
      {
        id: 'profile',
        name: 'Profile',
        instanceId: 'fabric',
        icon: 'grass',
        description: '',
      },
    ];
    const serialize = createSnapshotConfigSerializer();
    expect(serialize(state)).toBe(serializeConfig(state));
    const next = { ...state, instances: [] };
    expect(serialize(next)).toBe(serializeConfig(next));
    expect(JSON.parse(serialize(next)).profiles).toEqual([]);
    expect(serialize(state)).toBe(serializeConfig(state));
    const updated = {
      ...state,
      instances: [{ ...state.instances[0], name: 'Updated', version: '1.22' }],
      versionSelection: undefined,
    } as unknown as LauncherState;
    expect(serialize(updated)).toBe(serializeConfig(updated));
    expect(JSON.parse(serialize(updated)).versionSelection.version).toBe(
      '1.22'
    );
  });

  it('derives account usernames on every save without changing cached fallback settings', () => {
    const state = createDefaultState();
    state.settings.username = 'Legacy';
    state.accounts = [
      { id: 'offline:one', type: 'offline', username: 'First', uuid: '' },
      { id: 'offline:two', type: 'offline', username: 'Second', uuid: '' },
    ];
    const serialize = createSnapshotConfigSerializer();
    for (const activeAccountId of ['offline:one', 'offline:two', 'missing']) {
      const next = { ...state, activeAccountId };
      expect(serialize(next)).toBe(serializeConfig(next));
    }
    const missingAccounts = { ...state, accounts: [] };
    expect(serialize(missingAccounts)).toBe(serializeConfig(missingAccounts));
    expect(JSON.parse(serialize(missingAccounts)).settings.username).toBe(
      'Legacy'
    );
    expect(state.settings.username).toBe('Legacy');
  });

  it('preserves unknown fields, source key order and validation of replaced settings', () => {
    const { settings, ...defaults } = createDefaultState();
    const source = JSON.parse(
      JSON.stringify({
        7: 'numeric root field',
        futurePlugin: { data: ['retained', { 4: true }], omitted: null },
        settings: {
          3: 'numeric setting',
          extensionSetting: { retained: true },
          ...settings,
        },
        ...defaults,
      })
    ) as LauncherState;
    // Keep an extension setting before defaults to exercise spread key order.
    source.settings = {
      extensionSetting: { retained: true },
      ...source.settings,
    } as LauncherState['settings'];
    const serialize = createSnapshotConfigSerializer();
    expect(serialize(source)).toBe(serializeConfig(source));
    const next = {
      ...source,
      settings: {
        ...source.settings,
        glassBlur: 999,
        experience: {
          ...source.settings.experience,
          background: {
            ...source.settings.experience.background,
            wallpaper: 'https://invalid.example/image.png',
          },
        },
      },
    };
    expect(serialize(next)).toBe(serializeConfig(next));
    expect(JSON.parse(serialize(next)).settings).toMatchObject({
      extensionSetting: { retained: true },
      glassBlur: 60,
      experience: { background: { wallpaper: '' } },
    });
  });

  it('does not cache a failed normalization as a successful result', () => {
    const state = createDefaultState();
    const experience = state.settings.experience;
    const readExperience = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('read failed');
      })
      .mockReturnValue(experience);
    Object.defineProperty(state.settings, 'experience', {
      enumerable: true,
      get: readExperience,
    });
    const serialize = createSnapshotConfigSerializer();
    expect(() => serialize(state)).toThrow('read failed');
    expect(serialize(state)).toBe(serializeConfig(state));
  });

  it('keeps public serialization compatible with mutable states', () => {
    const state = createDefaultState();
    serializeConfig(state);
    state.settings.theme = 'dark';
    expect(JSON.parse(serializeConfig(state)).settings.theme).toBe('dark');
  });
});
