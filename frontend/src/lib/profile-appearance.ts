import type { NativeApp } from './native';
import { isSkinDataURL, type ProfileAppearance, type ProfileCape } from './skins';

type AppearanceBridge = Pick<NativeApp, 'GetProfileAppearance'>;
type AppearanceListener = (appearance: ProfileAppearance | undefined) => void;
type AppearanceMutation = Readonly<{ accountId: string; revision: number }>;
type AppearanceEntry = {
  value?: ProfileAppearance;
  pending?: Promise<ProfileAppearance>;
  revision: number;
  mutationRevision: number;
  listeners: Set<AppearanceListener>;
};

const APPEARANCE_STORAGE_KEY = 'schema-profile-appearance-cache-v1';
const MAX_STORED_PROFILES = 12;

// A bridge owns its accounts. Share concurrent avatar requests without mixing
// profiles across bridges.
const profiles = new WeakMap<AppearanceBridge, Map<string, AppearanceEntry>>();

function isPersistedAccountId(accountId: string): boolean {
  return accountId.includes(':') && !accountId.startsWith('offline:');
}

function sanitizeStoredAppearance(
  raw: unknown,
  expectedAccountId: string
): ProfileAppearance | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Record<string, unknown>;
  if (candidate.accountId !== expectedAccountId) return undefined;
  const provider = candidate.provider;
  if (
    provider !== 'microsoft' &&
    provider !== 'elyby' &&
    provider !== 'offline'
  )
    return undefined;
  const skinModel = candidate.skinModel === 'slim' ? 'slim' : 'classic';
  const skinDataUrl = isSkinDataURL(candidate.skinDataUrl)
    ? candidate.skinDataUrl
    : undefined;
  const capeDataUrl = isSkinDataURL(candidate.capeDataUrl)
    ? candidate.capeDataUrl
    : undefined;
  const capes: ProfileCape[] = Array.isArray(candidate.capes)
    ? candidate.capes
        .filter(
          (item): item is Record<string, unknown> =>
            !!item &&
            typeof item === 'object' &&
            typeof (item as Record<string, unknown>).id === 'string' &&
            typeof (item as Record<string, unknown>).alias === 'string'
        )
        .map((item) => ({
          id: String(item.id),
          alias: String(item.alias),
          active: Boolean(item.active),
          imageDataUrl: isSkinDataURL(item.imageDataUrl)
            ? item.imageDataUrl
            : undefined,
        }))
    : [];
  return {
    accountId: expectedAccountId,
    provider,
    skinDataUrl,
    skinModel,
    capeDataUrl,
    manageURL:
      typeof candidate.manageURL === 'string' ? candidate.manageURL : undefined,
    canUploadSkin: Boolean(candidate.canUploadSkin),
    canManageCapes: Boolean(candidate.canManageCapes),
    capes,
    activeCapeId:
      typeof candidate.activeCapeId === 'string'
        ? candidate.activeCapeId
        : undefined,
  };
}

function readPersistedAppearance(
  accountId: string
): ProfileAppearance | undefined {
  if (
    !isPersistedAccountId(accountId) ||
    typeof window === 'undefined' ||
    typeof window.localStorage === 'undefined'
  )
    return undefined;
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return undefined;
    return sanitizeStoredAppearance(parsed[accountId], accountId);
  } catch {
    return undefined;
  }
}

function writePersistedAppearance(appearance: ProfileAppearance) {
  if (
    !isPersistedAccountId(appearance.accountId) ||
    typeof window === 'undefined' ||
    typeof window.localStorage === 'undefined'
  )
    return;
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    const parsed =
      raw && typeof JSON.parse(raw) === 'object' && JSON.parse(raw) !== null
        ? (JSON.parse(raw) as Record<string, unknown>)
        : {};
    delete parsed[appearance.accountId];
    parsed[appearance.accountId] = appearance;
    const keys = Object.keys(parsed);
    while (keys.length > MAX_STORED_PROFILES) {
      const oldest = keys.shift();
      if (oldest) delete parsed[oldest];
    }
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors; in-memory cache still holds the appearance.
  }
}

function profileEntry(bridge: AppearanceBridge, accountId: string) {
  let accounts = profiles.get(bridge);
  if (!accounts) {
    accounts = new Map();
    profiles.set(bridge, accounts);
  }
  let entry = accounts.get(accountId);
  if (!entry) {
    entry = {
      value: readPersistedAppearance(accountId),
      revision: 0,
      mutationRevision: 0,
      listeners: new Set(),
    };
    accounts.set(accountId, entry);
  }
  return entry;
}

function publish(entry: AppearanceEntry, value: ProfileAppearance) {
  entry.value = value;
  writePersistedAppearance(value);
  for (const listener of entry.listeners) listener(value);
}

export function getCachedProfileAppearance(
  bridge: AppearanceBridge | undefined,
  accountId: string | undefined
): ProfileAppearance | undefined {
  if (!bridge || !accountId) return undefined;
  return profileEntry(bridge, accountId).value;
}

/** Shared across SkinManager mounts so an earlier mutation cannot win a race. */
export function beginProfileAppearanceMutation(
  bridge: AppearanceBridge,
  accountId: string
): AppearanceMutation {
  const entry = profileEntry(bridge, accountId);
  entry.revision++;
  // New mounts must not reuse a fetch that began before the appearance change.
  entry.pending = undefined;
  return { accountId, revision: ++entry.mutationRevision };
}

/** Upload/reset results update avatars only while this mutation is current. */
export function cacheProfileAppearance(
  bridge: AppearanceBridge,
  appearance: ProfileAppearance,
  mutation: AppearanceMutation
) {
  const entry = profileEntry(bridge, appearance.accountId);
  if (
    mutation.accountId !== appearance.accountId ||
    mutation.revision !== entry.mutationRevision
  )
    return false;
  entry.revision++;
  publish(entry, appearance);
  return true;
}

export function loadProfileAppearance(
  bridge: AppearanceBridge,
  accountId: string,
  refresh = false
): Promise<ProfileAppearance> {
  const entry = profileEntry(bridge, accountId);
  if (entry.pending) return entry.pending;
  if (entry.value && !refresh) return Promise.resolve(entry.value);
  const revision = ++entry.revision;
  const pending = bridge
    .GetProfileAppearance(accountId)
    .then((appearance) => {
      if (appearance.accountId !== accountId) throw new Error('skins.response');
      // Discard pre-mutation fetches even when the mutation is still pending.
      if (revision !== entry.revision) {
        if (entry.value) return entry.value;
        throw new Error('skins.stale');
      }
      publish(entry, appearance);
      return appearance;
    })
    .finally(() => {
      if (entry.pending === pending) entry.pending = undefined;
    });
  entry.pending = pending;
  return pending;
}

export function subscribeProfileAppearance(
  bridge: AppearanceBridge,
  accountId: string,
  listener: AppearanceListener
): () => void {
  const entry = profileEntry(bridge, accountId);
  entry.listeners.add(listener);
  listener(entry.value);
  if (!entry.value)
    void loadProfileAppearance(bridge, accountId).catch(() => {});
  return () => {
    entry.listeners.delete(listener);
  };
}
