import type { Account } from './native';
import { isAlternativeAccount, validAlternativeUsername } from './model';

export type WelcomeAccountMode =
  'microsoft' | 'offline' | 'saved' | 'alternative';

export function canUseSavedWelcomeAccount(
  account: Account | undefined
): boolean {
  return (
    !!account &&
    isAlternativeAccount(account) &&
    /^[a-f0-9]{32}$/i.test(account.uuid) &&
    account.id === `${account.type}:${account.uuid.toLowerCase()}` &&
    validAlternativeUsername(account.username)
  );
}

export function initialWelcomeAccountMode(
  accounts: Account[],
  activeAccountId: string
): WelcomeAccountMode {
  const active = accounts.find((account) => account.id === activeAccountId);
  if (canUseSavedWelcomeAccount(active)) return 'saved';
  if (active?.type === 'microsoft' && active.username.trim() && active.uuid)
    return 'microsoft';
  return active?.type === 'offline' ? 'offline' : 'microsoft';
}

/** Resolve the explicit welcome choice without changing unrelated saved profiles. */
export function resolveWelcomeAccount(
  accounts: Account[],
  activeAccountId: string,
  mode: WelcomeAccountMode,
  nickname: string
): { accounts: Account[]; activeAccountId: string; username: string } {
  const active = accounts.find((account) => account.id === activeAccountId);
  if (mode === 'saved' || mode === 'alternative') {
    if (!active || !canUseSavedWelcomeAccount(active))
      throw new Error('auth.signInRequired');
    return {
      accounts: [...accounts],
      activeAccountId: active.id,
      username: active.username,
    };
  }
  if (mode === 'microsoft') {
    const selected =
      (active?.type === 'microsoft' ? active : undefined) ??
      accounts.find((account) => account.type === 'microsoft');
    if (!selected?.username.trim() || !selected.uuid)
      throw new Error('auth.signInRequired');
    return {
      accounts: [...accounts],
      activeAccountId: selected.id,
      username: selected.username,
    };
  }

  const username = nickname.trim();
  if (!/^[A-Za-z0-9_]{1,16}$/.test(username))
    throw new Error('account.nickname');
  const existing =
    accounts.find(
      (account) =>
        account.type === 'offline' &&
        account.username.toLowerCase() === username.toLowerCase()
    ) ?? (active?.type === 'offline' ? active : undefined);
  const selected: Account = existing
    ? { ...existing, username }
    : {
        id: `offline:${crypto.randomUUID().replace(/-/g, '')}`,
        type: 'offline',
        username,
        uuid: '',
      };
  return {
    accounts: existing
      ? accounts.map((account) =>
          account.id === selected.id ? selected : account
        )
      : [...accounts, selected],
    activeAccountId: selected.id,
    username,
  };
}
