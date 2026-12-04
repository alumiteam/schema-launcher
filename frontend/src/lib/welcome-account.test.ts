import { describe, expect, it } from 'vitest';
import type { Account } from './native';
import {
  initialWelcomeAccountMode,
  resolveWelcomeAccount,
} from './welcome-account';
import { createDefaultState, parseConfig, serializeConfig } from './model';

const offline: Account = {
  id: 'offline:default',
  type: 'offline',
  username: 'Player',
  uuid: '',
};
const microsoft: Account = {
  id: 'microsoft:12345678901234567890123456789012',
  type: 'microsoft',
  username: 'LicensedPlayer',
  uuid: '12345678901234567890123456789012',
};

describe('welcome account selection', () => {
  it('preserves the active local or Microsoft method when reopening setup', () => {
    expect(initialWelcomeAccountMode([offline], offline.id)).toBe('offline');
    expect(initialWelcomeAccountMode([microsoft], microsoft.id)).toBe(
      'microsoft'
    );
    expect(initialWelcomeAccountMode([], '')).toBe('microsoft');
  });

  it.each([['elyby', 'ElyPlayer']] as const)(
    'preserves an active %s profile across repeated welcome and configuration saves',
    (type, username) => {
      const uuid = 'abcdef0123456789abcdef0123456789';
      const account: Account = { id: `${type}:${uuid}`, type, username, uuid };
      const state = createDefaultState();
      state.settings.developerMode = false;
      state.accounts.push(account);
      state.activeAccountId = account.id;
      const loaded = parseConfig(serializeConfig(state));
      const mode = initialWelcomeAccountMode(
        loaded.accounts,
        loaded.activeAccountId
      );
      expect(mode).toBe('saved');
      const selection = resolveWelcomeAccount(
        loaded.accounts,
        loaded.activeAccountId,
        mode,
        'Player'
      );
      loaded.accounts = selection.accounts;
      loaded.activeAccountId = selection.activeAccountId;
      loaded.settings.username = selection.username;
      const saved = parseConfig(serializeConfig(loaded));
      expect(saved.activeAccountId).toBe(account.id);
      expect(saved.settings.username).toBe(username);
      expect(saved.accounts).toContainEqual(account);
    }
  );

  it('uses alternatives without developer mode and keeps offline available as an explicit backup', () => {
    const uuid = 'abcdef0123456789abcdef0123456789';
    const account: Account = {
      id: `elyby:${uuid}`,
      type: 'elyby',
      username: 'SkinPlayer',
      uuid,
    };
    expect(initialWelcomeAccountMode([account], account.id)).toBe('saved');
    expect(
      resolveWelcomeAccount([account], account.id, 'saved', 'Player')
    ).toEqual({
      accounts: [account],
      activeAccountId: account.id,
      username: account.username,
    });
    expect(
      resolveWelcomeAccount([account], account.id, 'alternative', 'Player')
    ).toEqual({
      accounts: [account],
      activeAccountId: account.id,
      username: account.username,
    });
    expect(() =>
      resolveWelcomeAccount([offline], offline.id, 'alternative', 'Player')
    ).toThrow('auth.signInRequired');
    const selection = resolveWelcomeAccount(
      [account],
      account.id,
      'offline',
      'Backup'
    );
    expect(selection.accounts[0]).toEqual(account);
    expect(
      selection.accounts.find((item) => item.id === selection.activeAccountId)
        ?.type
    ).toBe('offline');
  });

  it('rejects incomplete or mismatched saved alternative identities', () => {
    const uuid = 'abcdef0123456789abcdef0123456789';
    const account: Account = {
      id: `elyby:${uuid}`,
      type: 'elyby',
      username: 'SkinPlayer',
      uuid,
    };
    for (const invalid of [
      { ...account, uuid: '' },
      { ...account, id: `microsoft:${uuid}` },
      { ...account, username: 'Invalid Name' },
    ]) {
      expect(initialWelcomeAccountMode([invalid], invalid.id)).toBe(
        'microsoft'
      );
      expect(() =>
        resolveWelcomeAccount([invalid], invalid.id, 'saved', 'Player')
      ).toThrow('auth.signInRequired');
    }
  });

  it('requires a Microsoft profile instead of silently using the default offline account', () => {
    expect(() =>
      resolveWelcomeAccount([offline], offline.id, 'microsoft', 'Player')
    ).toThrow('auth.signInRequired');
  });

  it('uses a saved Microsoft identity when Microsoft is selected', () => {
    const result = resolveWelcomeAccount(
      [offline, microsoft],
      offline.id,
      'microsoft',
      'OtherName'
    );
    expect(result.activeAccountId).toBe(microsoft.id);
    expect(result.username).toBe(microsoft.username);
    expect(result.accounts).toEqual([offline, microsoft]);
  });

  it('rejects an incomplete Microsoft profile at the final save boundary', () => {
    for (const profile of [
      { ...microsoft, uuid: '' },
      { ...microsoft, username: ' ' },
    ]) {
      expect(() =>
        resolveWelcomeAccount([profile], profile.id, 'microsoft', 'Player')
      ).toThrow('auth.signInRequired');
    }
  });

  it('preserves the specifically selected Microsoft profile across repeated welcome', () => {
    const second: Account = {
      ...microsoft,
      id: 'microsoft:22345678901234567890123456789012',
      uuid: '22345678901234567890123456789012',
      username: 'SecondPlayer',
    };
    const result = resolveWelcomeAccount(
      [offline, microsoft, second],
      second.id,
      'microsoft',
      'Backup'
    );
    expect(result.activeAccountId).toBe(second.id);
    expect(result.username).toBe(second.username);
  });

  it('accepts an explicit offline fallback before any Microsoft login', () => {
    const result = resolveWelcomeAccount(
      [offline],
      offline.id,
      'offline',
      ' Alex_1 '
    );
    expect(result).toEqual({
      accounts: [{ ...offline, username: 'Alex_1' }],
      activeAccountId: offline.id,
      username: 'Alex_1',
    });
    expect(offline.username).toBe('Player');
  });

  it('creates a backup profile without renaming or removing the licensed profile', () => {
    const result = resolveWelcomeAccount(
      [microsoft],
      microsoft.id,
      'offline',
      'Backup'
    );
    expect(result.accounts[0]).toEqual(microsoft);
    expect(result.accounts[1]).toMatchObject({
      type: 'offline',
      username: 'Backup',
      uuid: '',
    });
    expect(result.activeAccountId).toMatch(/^offline:/);
    expect(result.username).toBe('Backup');
  });

  it('reuses an existing backup nickname without creating duplicate profiles', () => {
    const result = resolveWelcomeAccount(
      [offline, microsoft],
      microsoft.id,
      'offline',
      'player'
    );
    expect(result.accounts).toHaveLength(2);
    expect(result.activeAccountId).toBe(offline.id);
    expect(result.accounts[1]).toEqual(microsoft);
  });

  it('rejects invalid offline nicknames before any state can be persisted', () => {
    for (const nickname of [
      '',
      ' ',
      'Игрок',
      'Two Words',
      '12345678901234567',
    ]) {
      expect(() =>
        resolveWelcomeAccount([microsoft], microsoft.id, 'offline', nickname)
      ).toThrow('account.nickname');
    }
  });

  it('retains either explicit selection through the actual configuration format', () => {
    for (const mode of ['microsoft', 'offline'] as const) {
      const state = createDefaultState();
      const selection = resolveWelcomeAccount(
        [offline, microsoft],
        microsoft.id,
        mode,
        'Backup'
      );
      state.accounts = selection.accounts;
      state.activeAccountId = selection.activeAccountId;
      state.settings.username = selection.username;
      const restored = parseConfig(serializeConfig(state));
      expect(restored.accounts).toEqual(selection.accounts);
      expect(restored.activeAccountId).toBe(selection.activeAccountId);
      expect(restored.settings.username).toBe(selection.username);
    }
  });
});
