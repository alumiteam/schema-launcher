import { createLegacyWorkspace } from './test-fixtures';
import { describe, expect, it } from 'vitest';
import {
  STORAGE_KEY,
  LOADERS,
  createDefaultState,
  getInstanceIcon,
  loadState,
  parseArgumentList,
  parseConfig,
  serializeConfig,
  validAlternativeUsername,
  type StateStorage,
} from './model';
import type { InstalledInstance } from './native';

function memoryStorage(initial: unknown = null): StateStorage {
  const entries = new Map<string, string>();
  if (initial !== null) entries.set(STORAGE_KEY, JSON.stringify(initial));
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

describe('launcher state persistence', () => {
  it('drops removed widgets from older configurations without changing retained widget data', () => {
    const state = parseConfig(
      JSON.stringify({
        schemaVersion: 2,
        settings: {},
        widgets: ['notes', 'jukebox', 'tasks', 'timer'],
        widgetData: {
          timer: { minutes: 5, remaining: 300, endsAt: null },
          tasks: [{ id: 'old', text: 'old', done: false }],
        },
      })
    );
    expect(state.widgets).toEqual(['notes', 'timer']);
    expect(state.widgetData.timer.remaining).toBe(300);
    expect(state.widgetData.tasks).toEqual([{ id: 'old', text: 'old', done: false }]);
  });
  it.each([
    '#006a60',
    '#628e85',
    '#5b8a82',
    '#6750a4',
    '#b55342',
    '#0061a4',
    '#9c4174',
    '#825500',
  ])(
    'preserves the chosen accent %s across repeated saves and reloads',
    (accentColor) => {
      let state = createDefaultState();
      state.settings.accentColor = accentColor;
      for (let i = 0; i < 3; i++) {
        state = parseConfig(serializeConfig(state));
        expect(state.settings.accentColor).toBe(accentColor);
      }
    }
  );
  it('round trips developer preferences and supplies defaults to older configurations', () => {
    const state = createDefaultState();
    expect(parseConfig('{"settings":{}}').settings.developer).toEqual(
      state.settings.developer
    );
    state.settings.developerMode = true;
    state.settings.developer = {
      showWelcomeOnLaunch: true,
      performanceOverlay: true,
      disableAnimations: true,
      disableBlur: true,
      freezeBackground: true,
      pauseWidgets: true,
      pauseBackgroundTasks: true,
      diagnosticsIntervalMS: 5000,
      simulateSlowNetwork: true,
      verboseGameConsole: true,
      showDebugBadges: true,
    };
    expect(parseConfig(serializeConfig(state)).settings.developer).toEqual(
      state.settings.developer
    );
    state.settings.developerMode = false;
    const restored = parseConfig(serializeConfig(state)).settings;
    expect(restored.developerMode).toBe(false);
    expect(restored.developer).toEqual(state.settings.developer);
  });
  it('keeps RPC enabled for legacy configurations and persists the off switch', () => {
    expect(createDefaultState().settings.discordRPCEnabled).toBe(true);
    expect(
      parseConfig('{"settings":{"discord":{"enabled":false}}}').settings
        .discordRPCEnabled
    ).toBe(true);
    for (const enabled of [true, false]) {
      const state = createDefaultState();
      state.settings.discordRPCEnabled = enabled;
      expect(
        parseConfig(serializeConfig(state)).settings.discordRPCEnabled
      ).toBe(enabled);
      expect(loadState(memoryStorage(state)).settings.discordRPCEnabled).toBe(
        enabled
      );
    }
  });
  it('keeps launcher auto-close opt-in when migrating, saving and importing settings', () => {
    expect(createDefaultState().settings.closeLauncherAfterLaunch).toBe(false);
    for (const value of [undefined, null, 'true', 1, false]) {
      expect(
        parseConfig(
          JSON.stringify({ settings: { closeLauncherAfterLaunch: value } })
        ).settings.closeLauncherAfterLaunch
      ).toBe(false);
    }
    const state = createLegacyWorkspace();
    state.settings.closeLauncherAfterLaunch = true;
    expect(
      parseConfig(serializeConfig(state)).settings.closeLauncherAfterLaunch
    ).toBe(true);
    const storage = memoryStorage(state);
    expect(loadState(storage).settings.closeLauncherAfterLaunch).toBe(true);
  });
  it('round-trips automatic tuning and rejects invalid collector preferences', () => {
    const state = createLegacyWorkspace();
    expect(state.settings.autoTune).toBe(true);
    expect(state.settings.autoTuneMods).toBe(true);
    state.settings.autoTune = false;
    state.settings.autoTuneMods = false;
    state.settings.preferredGC = 'shenandoah';
    expect(parseConfig(serializeConfig(state)).settings).toEqual(
      state.settings
    );
    const restored = parseConfig(
      '{"settings":{"autoTune":"yes","autoTuneMods":0,"preferredGC":"-XX:+UnknownGC"}}'
    );
    expect(restored.settings.autoTune).toBe(true);
    expect(restored.settings.autoTuneMods).toBe(true);
    expect(restored.settings.preferredGC).toBe('auto');
  });
  it('keeps independent profile and instance icon choices when saving schema.json', () => {
    const state = createLegacyWorkspace();
    state.profiles[0].icon = 'diamond';
    state.profiles[1].icon = 'bookshelf';
    state.instances[0].icon = 'chest';
    state.instances[1].icon = 'obsidian';

    const restored = parseConfig(serializeConfig(state));
    expect(restored.profiles).toEqual(state.profiles);
    expect(restored.instances).toEqual(state.instances);
  });

  it('opens and round-trips legacy instances without icon fields', () => {
    const state = createLegacyWorkspace();
    for (const instance of state.instances) delete instance.icon;

    const restored = parseConfig(JSON.stringify(state));
    expect(restored.instances).toEqual(state.instances);
    expect(restored.profiles).toEqual(state.profiles);
    expect(parseConfig(serializeConfig(restored))).toEqual(restored);
    expect(restored.instances.map(getInstanceIcon)).toEqual([
      'grass',
      'craft',
      'experiment',
    ]);
    expect(
      getInstanceIcon({ loader: 'Vanilla', version: '1.21', icon: 'emerald' })
    ).toBe('emerald');
  });

  it('repairs unknown icon values without discarding profiles or instances', () => {
    const defaults = createLegacyWorkspace();
    const restored = parseConfig(
      JSON.stringify({
        ...defaults,
        profiles: defaults.profiles.map((profile, index) => ({
          ...profile,
          icon: index === 0 ? 'future-icon' : index === 1 ? null : profile.icon,
        })),
        instances: defaults.instances.map((instance, index) => ({
          ...instance,
          icon: index === 0 ? 'future-icon' : index === 1 ? {} : instance.icon,
        })),
      })
    );

    expect(restored.profiles).toEqual(
      defaults.profiles.map((profile, index) => ({
        ...profile,
        icon: index < 2 ? 'grass' : profile.icon,
      }))
    );
    expect(restored.instances).toHaveLength(defaults.instances.length);
    expect(restored.instances[0].icon).toBeUndefined();
    expect(restored.instances[1].icon).toBeUndefined();
    expect(restored.instances[2].icon).toBe('experiment');
    expect(restored.activeProfileId).toBe(defaults.activeProfileId);
  });

  it('migrates the performance budget and preserves valid selections', () => {
    expect(parseConfig('{"settings":{}}').settings.performanceMode).toBe(
      'balanced'
    );
    expect(
      parseConfig('{"settings":{"performanceMode":"invalid"}}').settings
        .performanceMode
    ).toBe('balanced');
    for (const performanceMode of ['economy', 'balanced', 'quality'] as const) {
      const state = createLegacyWorkspace();
      state.settings.performanceMode = performanceMode;
      expect(parseConfig(serializeConfig(state)).settings.performanceMode).toBe(
        performanceMode
      );
    }
  });
  it('round-trips legacy window settings without adding them to new configs', () => {
    const defaults = serializeConfig(createLegacyWorkspace());
    expect(JSON.parse(defaults).settings).not.toHaveProperty('nativeBackdrop');
    expect(JSON.parse(defaults).settings).not.toHaveProperty('desktopOpacity');

    const settings = { nativeBackdrop: false, desktopOpacity: 0.32 };
    const loaded = parseConfig(JSON.stringify({ settings }));
    expect(parseConfig(serializeConfig(loaded)).settings).toMatchObject(settings);
    expect(loaded.settings.glassEnabled).toBe(false);
  });
  it('creates independent state with a resolvable active profile and instance', () => {
    const first = createLegacyWorkspace();
    const second = createLegacyWorkspace();
    first.profiles[0].name = 'Changed';
    first.settings.memoryMB = 8192;
    expect(second.profiles[0].name).toBe('Main Profile');
    expect(second.settings.memoryMB).toBe(4096);
    const active = second.profiles.find(
      (profile) => profile.id === second.activeProfileId
    );
    expect(
      second.instances.some((instance) => instance.id === active?.instanceId)
    ).toBe(true);
  });

  it('round-trips a customized workspace, including launch arguments and widgets', () => {
    const state = createLegacyWorkspace();
    state.activeProfileId = 'modded-profile';
    state.settings.username = 'Alex';
    state.accounts[0].username = 'Alex';
    state.settings.accent = 'green';
    state.settings.javaArgs =
      '-Dgame.path=C:\\My Games\\Minecraft\n-XX:+UseG1GC';
    state.widgets = ['notes', 'instance'];
    state.notes = 'Build a home by the river.';
    const storage = memoryStorage(state);
    expect(loadState(storage)).toEqual(state);
  });

  it('restores missing settings while retaining valid settings from earlier state', () => {
    const state = loadState(
      memoryStorage({
        settings: {
          username: 'Steve',
          compact: true,
          accent: 'blue',
          memoryMB: 8192,
        },
      })
    );
    expect(state.settings).toEqual({
      ...createLegacyWorkspace().settings,
      username: 'Steve',
      compact: true,
      accent: 'blue',
      accentColor: '#6485a0',
      memoryMB: 8192,
    });
  });

  it('rejects malformed settings and ignores duplicate or unknown widgets', () => {
    const state = loadState(
      memoryStorage({
        settings: {
          username: ' ',
          memoryMB: -2048,
          javaPath: {},
          compact: 'false',
          accent: 'orange',
        },
        widgets: ['notes', 'unknown', 'notes', {}, 'shortcuts'],
        notes: { text: 'unexpected object' },
      })
    );
    expect(state.settings).toEqual(createLegacyWorkspace().settings);
    expect(state.widgets).toEqual(['notes', 'shortcuts']);
    expect(state.notes).toBe('');
  });

  it('filters invalid instances, duplicate IDs, and orphaned profiles', () => {
    const defaults = createLegacyWorkspace();
    const state = loadState(
      memoryStorage({
        instances: [
          defaults.instances[0],
          { ...defaults.instances[0], name: 'Duplicate' },
          { ...defaults.instances[1], loader: 'Unknown' },
          null,
        ],
        profiles: [
          defaults.profiles[0],
          { ...defaults.profiles[0], name: 'Duplicate' },
          defaults.profiles[1],
          { id: 'invalid' },
        ],
        activeProfileId: 'modded-profile',
      })
    );
    expect(state.instances).toEqual([defaults.instances[0]]);
    expect(state.profiles).toEqual([defaults.profiles[0]]);
    expect(state.activeProfileId).toBe('main-profile');
  });

  it('keeps recovered custom instances without inventing a missing profile', () => {
    const state = loadState(
      memoryStorage({
        instances: [
          {
            id: 'custom',
            name: 'My instance',
            version: '1.21',
            loader: 'Forge',
          },
        ],
        profiles: [
          {
            id: 'orphan',
            name: 'Orphan',
            instanceId: 'deleted',
            icon: 'grass',
          },
        ],
        activeProfileId: 'orphan',
      })
    );
    expect(state.instances[0].description).toBe('');
    expect(state.profiles).toEqual([]);
    expect(state.activeProfileId).toBe('');
    expect(state.activeInstanceId).toBe('custom');
  });

  it('opens with defaults when storage contains broken JSON or a non-object value', () => {
    const broken = { getItem: () => '{broken', setItem: () => {} };
    expect(loadState(broken)).toEqual(createDefaultState());
    expect(loadState(memoryStorage(['unexpected']))).toEqual(
      createDefaultState()
    );
    expect(loadState(null)).toEqual(createDefaultState());
  });

  it('tolerates unavailable legacy storage reads', () => {
    const unavailable: StateStorage = {
      getItem: () => {
        throw new Error('Access denied');
      },
      setItem: () => {
        throw new Error('Quota exceeded');
      },
    };
    expect(loadState(unavailable)).toEqual(createDefaultState());
  });
});

describe('version selector persistence', () => {
  it('restores loader and build alongside theme, layout and active authentication', () => {
    const state = createLegacyWorkspace();
    state.versionSelection = {
      version: '1.21.1',
      loader: 'NeoForge',
      loaderVersion: '21.1.219',
    };
    state.settings.theme = 'dark';
    state.widgets = ['shortcuts', 'notes'];
    state.layout.order = ['versions', 'launch', 'profiles', 'plugins'];
    expect(parseConfig(serializeConfig(state))).toEqual(state);
  });

  it('migrates a missing selector from the active saved instance', () => {
    const state = createLegacyWorkspace();
    const { versionSelection, activeInstanceId, ...legacy } = state;
    legacy.activeProfileId = 'modded-profile';
    legacy.instances[1].loaderVersion = '0.16.10';
    expect(parseConfig(JSON.stringify(legacy)).versionSelection).toEqual({
      version: '1.20.1',
      loader: 'Fabric',
      loaderVersion: '0.16.10',
    });
  });

  it('repairs malformed choices and clears irrelevant Vanilla builds', () => {
    const state = createLegacyWorkspace();
    expect(
      parseConfig(
        JSON.stringify({
          ...state,
          versionSelection: {
            version: null,
            loader: 'Unknown',
            loaderVersion: {},
          },
        })
      ).versionSelection
    ).toEqual(state.versionSelection);
    expect(
      parseConfig(
        JSON.stringify({
          ...state,
          versionSelection: {
            ...state.versionSelection,
            loaderVersion: 'stale',
          },
        })
      ).versionSelection.loaderVersion
    ).toBe('');
  });
});

describe('account metadata persistence and migration', () => {
  const uuid = '0123456789abcdef0123456789abcdef';
  const online = {
    id: `microsoft:${uuid}`,
    type: 'microsoft' as const,
    username: 'OnlinePlayer',
    uuid,
  };

  it('accepts only Minecraft-compatible Ely.by usernames', () => {
    for (const username of [
      '小明君',
      'Skin[+]',
      'Two Words',
      '12345678901234567',
      '',
    ])
      expect(validAlternativeUsername(username)).toBe(false);
    for (const username of ['Ely_Player', 'x', '1234567890123456'])
      expect(validAlternativeUsername(username)).toBe(true);
  });

  it('drops removed providers and selects an existing supported account', () => {
    const removed = {
      id: `littleskin:${uuid}`,
      type: 'littleskin',
      username: 'RemovedPlayer',
      uuid,
    };
    const restored = parseConfig(
      JSON.stringify({
        settings: { username: removed.username },
        accounts: [removed, online],
        activeAccountId: removed.id,
      })
    );
    expect(restored.accounts).toEqual([online]);
    expect(restored.activeAccountId).toBe(online.id);
    expect(restored.settings.username).toBe(online.username);
    expect(serializeConfig(restored)).not.toContain(removed.type);
  });

  it('creates an offline fallback when all saved providers were removed', () => {
    const restored = parseConfig(
      JSON.stringify({
        settings: { username: 'LegacyPlayer' },
        accounts: [
          {
            id: `littleskin:${uuid}`,
            type: 'littleskin',
            username: 'LegacyPlayer',
            uuid,
          },
        ],
        activeAccountId: `littleskin:${uuid}`,
      })
    );
    expect(restored.accounts).toEqual([
      {
        id: 'offline:default',
        type: 'offline',
        username: 'LegacyPlayer',
        uuid: '',
      },
    ]);
    expect(restored.activeAccountId).toBe('offline:default');
  });

  it('defaults developer mode to off and accepts only a real boolean setting', () => {
    expect(createDefaultState().settings.developerMode).toBe(false);
    expect(
      parseConfig('{"settings":{"developerMode":"true"}}').settings
        .developerMode
    ).toBe(false);
    expect(
      parseConfig('{"settings":{"developerMode":true}}').settings.developerMode
    ).toBe(true);
  });

  it('round trips alternative profiles with normalized identities and no credentials', () => {
    const state = createDefaultState();
    state.settings.developerMode = true;
    const alt = {
      id: `elyby:${uuid}`,
      type: 'elyby' as const,
      username: 'SkinPlayer',
      uuid,
    };
    state.accounts.push({
      ...alt,
      accessToken: 'hidden-token',
      clientToken: 'hidden-client',
      password: 'hidden-password',
    } as typeof alt);
    state.activeAccountId = alt.id;
    const serialized = serializeConfig(state);
    for (const privateValue of [
      'hidden-token',
      'hidden-client',
      'hidden-password',
      'accessToken',
      'clientToken',
      'password',
    ])
      expect(serialized).not.toContain(privateValue);
    const restored = parseConfig(serialized);
    expect(restored.accounts[1]).toEqual(alt);
    expect(restored.activeAccountId).toBe(alt.id);
    expect(restored.settings.username).toBe(alt.username);
    expect(restored.settings.developerMode).toBe(true);
  });

  it('keeps a saved alternative active when the legacy developer mode flag is disabled', () => {
    const alt = {
      id: `elyby:${uuid}`,
      type: 'elyby',
      username: 'ElyPlayer',
      uuid,
    };
    const restored = parseConfig(
      JSON.stringify({
        settings: { developerMode: false },
        accounts: [alt],
        activeAccountId: alt.id,
      })
    );
    expect(restored.accounts[0]).toEqual(alt);
    expect(restored.activeAccountId).toBe(alt.id);
    expect(restored.settings.username).toBe(alt.username);
    expect(parseConfig(serializeConfig(restored)).activeAccountId).toBe(alt.id);
  });

  it('normalizes hyphenated alternative UUIDs and drops mismatched providers, duplicates and invalid nicknames', () => {
    const hyphenated = '01234567-89ab-cdef-0123-456789abcdef';
    const valid = {
      id: `elyby:${uuid}`,
      type: 'elyby',
      username: 'SkinPlayer',
      uuid,
    };
    const restored = parseConfig(
      JSON.stringify({
        settings: { developerMode: true },
        accounts: [
          {
            ...valid,
            id: `ELYBY:${hyphenated.toUpperCase()}`,
            uuid: hyphenated.toUpperCase(),
          },
          valid,
          { ...valid, id: `microsoft:${uuid}` },
          { ...valid, id: 'elyby:invalid', uuid: 'invalid' },
          {
            ...valid,
            id: `elyby:${uuid}`,
            type: 'elyby',
            username: 'Invalid Name',
          },
        ],
        activeAccountId: `ELYBY:${hyphenated.toUpperCase()}`,
      })
    );
    expect(restored.accounts).toEqual([valid]);
    expect(restored.activeAccountId).toBe(valid.id);
  });

  it('migrates older schema settings into an offline account without inventing credentials', () => {
    const migrated = parseConfig(
      JSON.stringify({ settings: { username: 'LegacyPlayer', memoryMB: 8192 } })
    );
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.accounts).toEqual([
      {
        id: 'offline:default',
        type: 'offline',
        username: 'LegacyPlayer',
        uuid: '',
      },
    ]);
    expect(migrated.activeAccountId).toBe('offline:default');
    expect(migrated.settings.microsoftClientId).toBe('');
    expect(migrated.settings.memoryMB).toBe(8192);
  });

  it('keeps the first valid account after canonical duplicate detection', () => {
    const hyphenated = '01234567-89ab-cdef-0123-456789abcdef';
    const canonicalId = `elyby:${uuid}`;
    const restored = parseConfig(
      JSON.stringify({
        settings: {},
        accounts: [
          {
            id: canonicalId,
            type: 'elyby',
            username: 'Invalid Name',
            uuid,
          },
          {
            id: `ELYBY:${hyphenated.toUpperCase()}`,
            type: 'elyby',
            username: 'FirstValid',
            uuid: hyphenated,
          },
          { id: canonicalId, type: 'elyby', username: 'Duplicate', uuid },
          {
            id: `ELYBY:${hyphenated}`,
            type: 'elyby',
            username: 'OtherDuplicate',
            uuid,
          },
        ],
        activeAccountId: canonicalId,
      })
    );
    expect(restored.accounts).toEqual([
      { id: canonicalId, type: 'elyby', username: 'FirstValid', uuid },
    ]);
    expect(restored.settings.username).toBe('FirstValid');
  });

  it('round trips multiple accounts and their active identity while persisting only public metadata', () => {
    const state = createLegacyWorkspace();
    state.accounts.push({
      ...online,
      accessToken: 'secret-access',
      refreshToken: 'secret-refresh',
    } as typeof online & { accessToken: string; refreshToken: string });
    state.activeAccountId = online.id;
    state.settings.username = online.username;
    state.settings.microsoftClientId = '00000000-0000-4000-8000-000000000001';
    const json = serializeConfig(state);
    expect(json).not.toContain('secret-access');
    expect(json).not.toContain('secret-refresh');
    expect(json).not.toContain('accessToken');
    expect(json).not.toContain('refreshToken');
    const restored = parseConfig(json);
    expect(restored.accounts).toEqual([
      createLegacyWorkspace().accounts[0],
      online,
    ]);
    expect(restored.activeAccountId).toBe(online.id);
    expect(restored.settings.username).toBe(online.username);
    expect(restored.settings.microsoftClientId).toBe(
      state.settings.microsoftClientId
    );
  });

  it('takes the selected account name as authoritative over a stale settings username', () => {
    const state = createLegacyWorkspace();
    const restored = parseConfig(
      JSON.stringify({
        ...state,
        accounts: [...state.accounts, online],
        activeAccountId: online.id,
        settings: { ...state.settings, username: 'StaleOfflineName' },
      })
    );
    expect(restored.settings.username).toBe('OnlinePlayer');
    expect(restored.accounts[0].username).toBe('Player');
  });

  it('filters duplicates and malformed identities and resolves a surviving active account', () => {
    const defaults = createLegacyWorkspace();
    const restored = parseConfig(
      JSON.stringify({
        ...defaults,
        accounts: [
          defaults.accounts[0],
          online,
          { ...online, username: 'Duplicate' },
          { ...online, id: 'microsoft:invalid', uuid: 'not-a-uuid' },
          {
            id: 'offline:invalid',
            type: 'offline',
            username: 'Name With Spaces',
          },
          { id: 'unexpected', type: 'unknown', username: 'Unknown' },
          null,
        ],
        activeAccountId: 'removed-account',
      })
    );
    expect(restored.accounts).toEqual([defaults.accounts[0], online]);
    expect(restored.activeAccountId).toBe(defaults.accounts[0].id);
  });

  it('rejects account type and ID pairings that could launch a displayed Microsoft account offline', () => {
    const defaults = createLegacyWorkspace();
    const restored = parseConfig(
      JSON.stringify({
        ...defaults,
        accounts: [
          defaults.accounts[0],
          { ...online, id: 'offline:mislabelled' },
          { ...online, id: 'microsoft:fedcba9876543210fedcba9876543210' },
          {
            id: 'microsoft:offline-name',
            type: 'offline',
            username: 'Steve',
            uuid: '',
          },
        ],
        activeAccountId: 'offline:mislabelled',
      })
    );
    expect(restored.accounts).toEqual(defaults.accounts);
    expect(restored.activeAccountId).toBe(defaults.activeAccountId);
  });

  it('preserves all six loader choices and their selected builds', () => {
    expect(LOADERS).toEqual([
      'Vanilla',
      'Fabric',
      'Forge',
      'NeoForge',
      'Quilt',
      'LiteLoader',
    ]);
    const defaults = createLegacyWorkspace();
    const instances = LOADERS.map((loader, index) => ({
      id: `loader-${index}`,
      name: `${loader} workspace`,
      version: loader === 'LiteLoader' ? '1.12.2' : '1.21.1',
      loader,
      loaderVersion: loader === 'Vanilla' ? '' : 'selected-build',
      description: '',
    }));
    const versionSelection = {
      version: '1.12.2',
      loader: 'LiteLoader',
      loaderVersion: '1.12.2-SNAPSHOT-r4CC2BB0-b4-4',
    };
    const restored = parseConfig(
      JSON.stringify({ ...defaults, instances, versionSelection })
    );
    expect(restored.instances).toEqual(instances);
    expect(restored.profiles).toEqual([]);
    expect(restored.activeInstanceId).toBe(instances[0].id);
    expect(restored.versionSelection).toEqual(versionSelection);
  });
});

describe('launch argument parsing', () => {
  it('keeps each line as one argument without shell expansion or quote removal', () => {
    expect(
      parseArgumentList(
        '--username\nAlex Smith\r\n-Dpath=C:\\My Games\\Minecraft\n"literal quotes"\n$(literal)'
      )
    ).toEqual([
      '--username',
      'Alex Smith',
      '-Dpath=C:\\My Games\\Minecraft',
      '"literal quotes"',
      '$(literal)',
    ]);
  });

  it('ignores empty lines and supports platform line endings', () => {
    expect(parseArgumentList(' \r\n -Xmx4G \r\n\r-Dflag=true\n')).toEqual([
      '-Xmx4G',
      '-Dflag=true',
    ]);
    expect(parseArgumentList('')).toEqual([]);
  });
});

describe('saved installation hints', () => {
  function installedFabric(): InstalledInstance {
    return {
      instanceId: 'fabric-1-20',
      version: '1.20.1',
      loader: 'Fabric',
      loaderVersion: '0.16.0',
      directory: 'C:\\Games\\Schema\\instances\\fabric-1-20',
      rootDirectory: 'C:\\Games\\Schema',
      versionId: 'fabric-loader-0.16.0-1.20.1',
      javaMajor: 17,
      installedAt: '2026-10-02T12:00:00Z',
    };
  }

  it('round trips selected loader builds and their matching installation in schema.json', () => {
    const state = createLegacyWorkspace();
    state.instances[1] = {
      ...state.instances[1],
      loaderVersion: '0.16.0',
      rootDirectory: installedFabric().rootDirectory,
      installation: installedFabric(),
    };
    const json = serializeConfig(state);
    const restored = parseConfig(json);
    expect(restored).toEqual(state);
    expect(restored.instances[1].installation?.javaMajor).toBe(17);
    expect(restored.instances[1].installation?.directory).toBe(
      'C:\\Games\\Schema\\instances\\fabric-1-20'
    );
  });

  it.each([
    ['another instance', { instanceId: 'other-instance' }],
    ['another game version', { version: '1.21.1' }],
    ['another loader', { loader: 'Forge' }],
    ['another selected loader build', { loaderVersion: '0.17.0' }],
    ['missing game directory', { directory: '' }],
    ['invalid Java requirement', { javaMajor: '17' }],
    ['negative Java requirement', { javaMajor: -1 }],
  ])(
    'discards a hint for %s while preserving the user configuration',
    (_reason, corruption) => {
      const state = createLegacyWorkspace();
      const file = {
        ...state,
        instances: state.instances.map((instance, index) =>
          index === 1
            ? {
                ...instance,
                loaderVersion: '0.16.0',
                installation: {
                  ...installedFabric(),
                  ...(corruption as object),
                },
              }
            : instance
        ),
      };
      const restored = parseConfig(JSON.stringify(file));
      expect(restored.instances[1].installation).toBeUndefined();
      expect(restored.instances[1].loaderVersion).toBe('0.16.0');
      expect(restored.instances[1].name).toBe(state.instances[1].name);
      expect(restored.profiles).toEqual(state.profiles);
    }
  );
});
