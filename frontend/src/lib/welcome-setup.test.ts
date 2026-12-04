import { describe, expect, it } from 'vitest';
import { createDefaultState, serializeConfig } from './model';
import type { Account } from './native';
import { createWelcomeState } from './welcome-setup';

const microsoft: Account = {
  id: 'microsoft:12345678901234567890123456789012',
  type: 'microsoft',
  username: 'LicensedPlayer',
  uuid: '12345678901234567890123456789012',
};

describe('pending Welcome setup', () => {
  it('keeps the existing desktop and media while applying only setup choices', () => {
    const state = createDefaultState();
    state.library = {
      iconSize: 76,
      categories: [{ id: 'survival', name: 'Survival' }],
    };
    state.instances = [
      {
        id: 'modded',
        name: 'Modded',
        version: '1.21',
        loader: 'Fabric',
        description: '',
        categoryId: 'survival',
      },
    ];
    state.profiles = [
      {
        id: 'profile',
        name: 'Profile',
        instanceId: 'modded',
        description: '',
        icon: 'grass',
      },
    ];
    const draft = structuredClone(state.settings);
    const wallpaper = `data:image/png;base64,${'A'.repeat(300_000)}`;
    const clip = `data:audio/wav;base64,${'A'.repeat(100_000)}`;
    draft.experience.background.wallpaper = wallpaper;
    draft.experience.sound.clips.welcomeComplete = clip;
    draft.username = ' Alex ';
    draft.theme = 'dark';
    const next = createWelcomeState(state, {
      settings: draft,
      locale: 'ru',
      accountMode: 'offline',
    });

    expect(next.instances).toBe(state.instances);
    expect(next.library).toBe(state.library);
    expect(next.profiles).toBe(state.profiles);
    expect(next.versionSelection).toBe(state.versionSelection);
    expect(next.layout).toBe(state.layout);
    expect(next.widgets).toBe(state.widgets);
    expect(next.servers).toBe(state.servers);
    expect(next.settings).toMatchObject({
      username: 'Alex',
      locale: 'ru',
      theme: 'dark',
    });
    expect(next.settings.experience.background.wallpaper).toBe(wallpaper);
    expect(next.settings.experience.sound.clips.welcomeComplete).toBe(clip);
  });

  it('leaves committed settings and accounts intact until a successful save', () => {
    const state = createDefaultState();
    const committed = serializeConfig(state);
    const draft = structuredClone(state.settings);
    draft.username = 'NewPlayer';
    draft.memoryMB = 8192;
    const next = createWelcomeState(state, {
      settings: draft,
      locale: 'pl',
      accountMode: 'offline',
    });

    expect(serializeConfig(state)).toBe(committed);
    expect(state.accounts[0].username).toBe('Player');
    expect(next.accounts[0].username).toBe('NewPlayer');
    expect(draft.username).toBe('NewPlayer');
    draft.experience.sound.volume = 0.1;
    draft.experience.sound.clips.error = 'changed';
    draft.experience.background.motion = false;
    draft.discord.details = 'changed';
    draft.discord.buttons.push({ label: 'Link', url: 'https://example.org' });
    draft.developer.pauseWidgets = true;
    expect(next.settings.experience.sound.volume).toBe(0.35);
    expect(next.settings.experience.sound.clips.error).toBe('');
    expect(next.settings.experience.background.motion).toBe(true);
    expect(next.settings.discord.details).toBe(state.settings.discord.details);
    expect(next.settings.discord.buttons).toEqual([]);
    expect(next.settings.developer.pauseWidgets).toBe(false);
    expect(serializeConfig(state)).toBe(committed);
  });

  it('uses the specifically selected Microsoft account without rebuilding unrelated profiles', () => {
    const state = createDefaultState();
    const second = {
      ...microsoft,
      id: 'microsoft:abcdef0123456789abcdef0123456789',
      uuid: 'abcdef0123456789abcdef0123456789',
      username: 'SecondPlayer',
    };
    state.accounts.push(microsoft, second);
    const next = createWelcomeState(state, {
      settings: state.settings,
      locale: 'en',
      accountMode: 'microsoft',
      accountId: second.id,
    });

    expect(next.activeAccountId).toBe(second.id);
    expect(next.settings.username).toBe(second.username);
    expect(next.accounts[0]).toBe(state.accounts[0]);
    expect(next.accounts[1]).toBe(microsoft);
    expect(state.activeAccountId).toBe('offline:default');
    expect(state.settings.username).toBe('Player');
  });

  it('preserves extension state and rejects an incomplete choice without changing saved data', () => {
    const state = {
      ...createDefaultState(),
      futurePlugin: { enabled: true, entries: ['value'] },
    };
    const next = createWelcomeState(state, {
      settings: state.settings,
      locale: 'en',
      accountMode: 'offline',
    });
    expect((next as typeof state).futurePlugin).toBe(state.futurePlugin);
    const committed = serializeConfig(state);
    expect(() =>
      createWelcomeState(state, {
        settings: { ...state.settings, username: 'Invalid name' },
        locale: 'en',
        accountMode: 'offline',
      })
    ).toThrow('account.nickname');
    expect(() =>
      createWelcomeState(state, {
        settings: state.settings,
        locale: 'en',
        accountMode: 'microsoft',
      })
    ).toThrow('auth.signInRequired');
    expect(serializeConfig(state)).toBe(committed);
  });
});
