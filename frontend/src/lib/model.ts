import { normalizeSearchEngine, type SearchEngine } from './search-engines';
import { isLocale, type Locale } from './i18n';
import { normalizeInterfaceAppearance, type InterfaceAppearance } from './interface-appearance';
import { normalizeUtilityWidgets, type UtilityWidgetData } from './utility-widgets';
import {
  normalizeHorizonPreferences,
  type HorizonPreferences,
} from './horizon';
import type { Account, InstalledInstance, ModLoader } from './native';
import { isBlockIconId, type BlockIconId } from './block-icons';
import { customIconURL } from './custom-instance-icon';
import {
  createDefaultDeveloperPreferences,
  normalizeDeveloperPreferences,
  type DeveloperPreferences,
} from './developer-settings';
import {
  normalizeInstanceCatalog,
  type InstanceCatalog,
} from './instance-artwork';
import { normalizePlaytime, type InstancePlaytime } from './playtime';
import {
  normalizeLibrary,
  type InstanceCategory,
  type LibraryPreferences,
} from './instance-library';
export type { InstanceCategory, LibraryPreferences } from './instance-library';
import {
  createDefaultExperience,
  normalizeExperience,
  type ExperienceSettings,
} from './experience';
import {
  normalizeDiscord,
  readServers,
  type DiscordSettings,
  type ServerEntry,
} from './widgets';
export type { ServerEntry } from './widgets';

export type Loader = ModLoader;
export const LOADERS: Loader[] = [
  'Vanilla',
  'Fabric',
  'Forge',
  'NeoForge',
  'Quilt',
  'LiteLoader',
];
export type WidgetId =
  | 'local-ai'
  | 'paint'
  | 'notes'
  | 'instance'
  | 'shortcuts'
  | 'audio'
  | 'resources'
  | 'screenshots'
  | 'minigame'
  | 'worldseed'
  | 'timer'
  | 'links'
  | 'image'
  | 'browser'
  | 'youtube'
  | 'topservers'
  | (string & {});
export const BLOCK_IDS = ['profiles', 'versions', 'plugins', 'launch'] as const;
export type BlockId = (typeof BLOCK_IDS)[number];
export interface LayoutConfig {
  mode: 'dashboard' | 'balanced' | 'stacked';
  order: BlockId[];
}

export interface Instance {
  id: string;
  name: string;
  version: string;
  loader: Loader;
  description: string;
  icon?: BlockIconId;
  iconImage?: string;
  useCatalogIcon?: boolean;
  catalog?: InstanceCatalog;
  loaderVersion?: string;
  rootDirectory?: string;
  installation?: InstalledInstance;
  playtime?: InstancePlaytime;
  backupBeforeLaunch?: boolean;
  categoryId?: string;
}

export interface Profile {
  id: string;
  name: string;
  description: string;
  instanceId: string;
  icon: BlockIconId;
}

export function getInstanceIcon(
  instance: Pick<Instance, 'icon' | 'loader' | 'version'>
): BlockIconId {
  if (isBlockIconId(instance.icon)) return instance.icon;
  if (instance.loader !== 'Vanilla') return 'craft';
  return instance.version.includes('w') ? 'experiment' : 'grass';
}

export function getInstanceRoot(
  instance: Instance | undefined,
  sharedRoot: string
): string {
  return (
    instance?.rootDirectory ||
    instance?.installation?.rootDirectory ||
    sharedRoot
  );
}

export const LAUNCHER_FONT_IDS = [
  'roboto',
  'grotesk',
  'jetbrains',
  'serif',
  'rounded',
  'arcade',
] as const;
export type LauncherFont = (typeof LAUNCHER_FONT_IDS)[number];

export interface Settings {
  searchEngine: SearchEngine;
  developerMode: boolean;
  developerOutlines: boolean;
  developer: DeveloperPreferences;
  autoTune: boolean;
  autoTuneMods: boolean;
  preferredGC: 'auto' | 'g1' | 'zgc' | 'shenandoah';
  performanceMode: 'economy' | 'balanced' | 'quality';
  closeLauncherAfterLaunch: boolean;
  autoUpdateLauncher: boolean;
  discordRPCEnabled: boolean;
  disableAiFeatures?: boolean;
  experience: ExperienceSettings;
  discord: DiscordSettings; // Legacy config is preserved; RPC uses built-in Schema branding.
  imgurClientId: string;
  microsoftClientId: string;
  username: string;
  memoryMB: number;
  gameDirectory: string;
  javaPath: string;
  mainClass: string;
  classPath: string;
  gameArgs: string;
  javaArgs: string;
  compact: boolean;
  interfaceAppearance: InterfaceAppearance;
  accent: 'teal' | 'green' | 'blue';
  locale: Locale;
  theme: 'light' | 'dark';
  accentColor: string;
  fontFamily: LauncherFont;
  glassEnabled: boolean;
  glassBlur: number;
  glassOpacity: number;
  /** Falling snow is only drawn during the winter-holiday window (see snow.ts). */
  snowEnabled: boolean;
}

export interface LauncherState {
  versionSelection: { version: string; loader: Loader; loaderVersion: string };
  accounts: Account[];
  activeAccountId: string;
  schemaVersion: 2;
  profiles: Profile[];
  instances: Instance[];
  library: LibraryPreferences;
  activeProfileId: string;
  activeInstanceId: string;
  settings: Settings;
  widgets: WidgetId[];
  servers: ServerEntry[];
  notes: string;
  widgetData: UtilityWidgetData;
  layout: LayoutConfig;
  horizon?: HorizonPreferences;
}

export interface StateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const STORAGE_KEY = 'schema-launcher-v1';

export function createDefaultState(): LauncherState {
  return {
    schemaVersion: 2,
    versionSelection: { version: '1.21', loader: 'Vanilla', loaderVersion: '' },
    accounts: [
      { id: 'offline:default', type: 'offline', username: 'Player', uuid: '' },
    ],
    activeAccountId: 'offline:default',
    profiles: [],
    instances: [],
    library: normalizeLibrary(null),
    activeProfileId: '',
    activeInstanceId: '',
    settings: {
      searchEngine: 'duckduckgo',
      developerMode: false,
      developerOutlines: false,
      developer: createDefaultDeveloperPreferences(),
      autoTune: true,
      autoTuneMods: true,
      preferredGC: 'auto',
      performanceMode: 'balanced',
      closeLauncherAfterLaunch: false,
      autoUpdateLauncher: true,
      discordRPCEnabled: true,
      disableAiFeatures: false,
      experience: createDefaultExperience(),
      discord: normalizeDiscord(null),
      imgurClientId: '',
      microsoftClientId: '',
      username: 'Player',
      memoryMB: 4096,
      gameDirectory: '',
      javaPath: '',
      mainClass: '',
      classPath: '',
      gameArgs: '',
      javaArgs: '',
      compact: false,
      interfaceAppearance: normalizeInterfaceAppearance(null),
      accent: 'teal',
      locale: 'en',
      theme: 'light',
      accentColor: '#b55342',
      fontFamily: 'roboto',
      glassEnabled: false,
      glassBlur: 20,
      glassOpacity: 0.85,
      snowEnabled: true,
    },
    widgets: [],
    servers: [],
    notes: '',
    widgetData: normalizeUtilityWidgets(null),
    layout: { mode: 'dashboard', order: [...BLOCK_IDS] },
  };
}

function browserStorage(): StateStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Storage may be disabled by browser privacy preferences.
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readInstances(
  value: unknown,
  categories: InstanceCategory[]
): Instance[] {
  if (!Array.isArray(value)) return [];
  const categoryIds = new Set(categories.map((category) => category.id));
  const ids = new Set<string>();
  const instances: Instance[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      !hasText(entry.id) ||
      ids.has(entry.id) ||
      !hasText(entry.name) ||
      !hasText(entry.version) ||
      !LOADERS.includes(entry.loader as Loader)
    )
      continue;
    ids.add(entry.id);
    const playtime = normalizePlaytime(entry.playtime);
    const catalog = normalizeInstanceCatalog(entry.catalog);
    const rootDirectory = hasText(entry.rootDirectory)
      ? entry.rootDirectory
      : isRecord(entry.installation) &&
          entry.installation.instanceId === entry.id &&
          hasText(entry.installation.rootDirectory)
        ? entry.installation.rootDirectory
        : undefined;
    instances.push({
      id: entry.id,
      name: entry.name,
      version: entry.version,
      loader: entry.loader as Loader,
      description:
        typeof entry.description === 'string' ? entry.description : '',
      ...(isBlockIconId(entry.icon) ? { icon: entry.icon } : {}),
      ...(customIconURL(entry.iconImage) ? { iconImage: customIconURL(entry.iconImage) } : {}),
      ...(typeof entry.useCatalogIcon === 'boolean' ? { useCatalogIcon: entry.useCatalogIcon } : {}),
      ...(catalog ? { catalog } : {}),
      ...(rootDirectory ? { rootDirectory } : {}),
      ...(typeof entry.loaderVersion === 'string' &&
      entry.loaderVersion.length <= 100
        ? { loaderVersion: entry.loaderVersion }
        : {}),
      ...(validInstallation(entry.installation, entry)
        ? { installation: entry.installation as unknown as InstalledInstance }
        : {}),
      ...(playtime ? { playtime } : {}),
      ...(typeof entry.backupBeforeLaunch === 'boolean'
        ? { backupBeforeLaunch: entry.backupBeforeLaunch }
        : {}),
      ...(typeof entry.categoryId === 'string' &&
      categoryIds.has(entry.categoryId)
        ? { categoryId: entry.categoryId }
        : {}),
    });
  }
  return instances;
}

function validInstallation(
  value: unknown,
  instance: Record<string, unknown>
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    value.instanceId === instance.id &&
    value.version === instance.version &&
    value.loader === instance.loader &&
    (!hasText(instance.rootDirectory) ||
      value.rootDirectory === instance.rootDirectory) &&
    (!instance.loaderVersion ||
      value.loaderVersion === instance.loaderVersion) &&
    ['directory', 'rootDirectory', 'versionId', 'installedAt'].every((key) =>
      hasText(value[key])
    ) &&
    typeof value.loaderVersion === 'string' &&
    typeof value.javaMajor === 'number' &&
    Number.isInteger(value.javaMajor) &&
    value.javaMajor >= 0 &&
    value.javaMajor < 100
  );
}

function readProfiles(value: unknown, instances: Instance[]): Profile[] {
  if (!Array.isArray(value)) return [];
  const instanceIds = new Set(instances.map((instance) => instance.id));
  const profileIds = new Set<string>();
  const profiles: Profile[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      !hasText(entry.id) ||
      profileIds.has(entry.id) ||
      !hasText(entry.name) ||
      typeof entry.instanceId !== 'string' ||
      (entry.instanceId !== '' && !instanceIds.has(entry.instanceId))
    )
      continue;
    profileIds.add(entry.id);
    profiles.push({
      id: entry.id,
      name: entry.name,
      instanceId: entry.instanceId,
      icon: isBlockIconId(entry.icon) ? entry.icon : 'grass',
      description:
        typeof entry.description === 'string' ? entry.description : '',
    });
  }
  return profiles;
}

function readSettings(value: unknown, defaults: Settings): Settings {
  const settings = { ...(isRecord(value) ? value : {}), ...defaults };
  if (!isRecord(value)) return settings;
  settings.searchEngine = normalizeSearchEngine(value.searchEngine);
  settings.developerMode = value.developerMode === true;
  settings.developerOutlines = value.developerOutlines === true;
  settings.developer = normalizeDeveloperPreferences(value.developer);
  if (typeof value.autoTune === 'boolean') settings.autoTune = value.autoTune;
  if (typeof value.autoTuneMods === 'boolean')
    settings.autoTuneMods = value.autoTuneMods;
  if (['auto', 'g1', 'zgc', 'shenandoah'].includes(value.preferredGC as string))
    settings.preferredGC = value.preferredGC as Settings['preferredGC'];
  if (
    value.performanceMode === 'economy' ||
    value.performanceMode === 'balanced' ||
    value.performanceMode === 'quality'
  )
    settings.performanceMode = value.performanceMode;
  settings.experience = normalizeExperience(value.experience);
  settings.discord = normalizeDiscord(value.discord);
  settings.closeLauncherAfterLaunch = value.closeLauncherAfterLaunch === true;
  settings.autoUpdateLauncher = value.autoUpdateLauncher !== false;
  settings.discordRPCEnabled = value.discordRPCEnabled !== false;
  settings.disableAiFeatures = value.disableAiFeatures === true;
  settings.imgurClientId =
    typeof value.imgurClientId === 'string' &&
    /^[a-zA-Z0-9]{0,64}$/.test(value.imgurClientId)
      ? value.imgurClientId
      : '';
  if (hasText(value.username)) settings.username = value.username;
  if (
    typeof value.memoryMB === 'number' &&
    Number.isInteger(value.memoryMB) &&
    value.memoryMB >= 512 &&
    value.memoryMB <= 65536
  )
    settings.memoryMB = value.memoryMB;
  const textSettings = [
    'microsoftClientId',
    'gameDirectory',
    'javaPath',
    'mainClass',
    'classPath',
    'gameArgs',
    'javaArgs',
  ] as const;
  for (const key of textSettings) {
    if (typeof value[key] === 'string') settings[key] = value[key];
  }
  if (typeof value.compact === 'boolean') settings.compact = value.compact;
  settings.interfaceAppearance = normalizeInterfaceAppearance(value.interfaceAppearance);
  if (['teal', 'green', 'blue'].includes(value.accent as string)) {
    settings.accent = value.accent as Settings['accent'];
  }
  if (isLocale(value.locale)) {
    settings.locale = value.locale;
  }
  if (value.theme === 'light' || value.theme === 'dark')
    settings.theme = value.theme;
  if (value.fontFamily === 'inter') settings.fontFamily = 'roboto';
  else if (LAUNCHER_FONT_IDS.includes(value.fontFamily as LauncherFont))
    settings.fontFamily = value.fontFamily as LauncherFont;
  if (
    typeof value.accentColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.accentColor)
  ) {
    settings.accentColor = value.accentColor.toLowerCase();
  } else if (!('accentColor' in value)) {
    settings.accentColor = {
      teal: '#b55342',
      green: '#618466',
      blue: '#6485a0',
    }[settings.accent];
  }
  if (typeof value.glassEnabled === 'boolean')
    settings.glassEnabled = value.glassEnabled;
  if (typeof value.snowEnabled === 'boolean')
    settings.snowEnabled = value.snowEnabled;
  if (typeof value.glassBlur === 'number' && Number.isFinite(value.glassBlur)) {
    settings.glassBlur = Math.min(60, Math.max(0, value.glassBlur));
  }
  if (
    typeof value.glassOpacity === 'number' &&
    Number.isFinite(value.glassOpacity)
  ) {
    settings.glassOpacity = Math.min(1, Math.max(0.15, value.glassOpacity));
  }
  return settings;
}

export function normalizeLayout(value: unknown): LayoutConfig {
  const layout: LayoutConfig = { mode: 'dashboard', order: [] };
  if (isRecord(value)) {
    if (['dashboard', 'balanced', 'stacked'].includes(value.mode as string)) {
      layout.mode = value.mode as LayoutConfig['mode'];
    }
    if (Array.isArray(value.order)) {
      for (const id of value.order) {
        if (
          BLOCK_IDS.includes(id as BlockId) &&
          !layout.order.includes(id as BlockId)
        ) {
          layout.order.push(id as BlockId);
        }
      }
    }
  }
  layout.order.push(...BLOCK_IDS.filter((id) => !layout.order.includes(id)));
  return layout;
}

export function loadState(
  storage: StateStorage | null = browserStorage()
): LauncherState {
  const defaults = createDefaultState();
  if (!storage) return defaults;
  try {
    const serialized = storage.getItem(STORAGE_KEY);
    if (!serialized) return defaults;
    const stored: unknown = JSON.parse(serialized);
    return normalizeState(stored);
  } catch {
    // Broken JSON and unavailable storage should not prevent opening the launcher.
    return defaults;
  }
}

interface StateNormalizationCache {
  library: typeof normalizeLibrary;
  instances: typeof readInstances;
  profiles: typeof readProfiles;
  settings: (value: unknown) => Settings;
}

export function normalizeState(
  stored: unknown,
  cache?: StateNormalizationCache
): LauncherState {
  const defaults = createDefaultState();
  if (!isRecord(stored)) return defaults;

  const library = (cache?.library ?? normalizeLibrary)(stored.library);
  const instances = (cache?.instances ?? readInstances)(
    stored.instances,
    library.categories
  );
  const profiles = (cache?.profiles ?? readProfiles)(
    stored.profiles,
    instances
  );

  const widgets: WidgetId[] = [];
  if (Array.isArray(stored.widgets)) {
    for (const rawWidget of stored.widgets) {
      const widget = rawWidget === 'servers' ? 'topservers'
        : rawWidget === 'pollinations' ? 'local-ai' : rawWidget;
      if (
        typeof widget === 'string' &&
        ([
          'notes',
          'local-ai',
          'paint',
          'instance',
          'shortcuts',
          'audio',
          'resources',
          'screenshots',
          'minigame',
          'worldseed',
          'timer',
          'links',
          'image',
          'browser',
          'youtube',
          'topservers',
        ].includes(widget) ||
          widget.startsWith('custom-') ||
          widget.startsWith('custom:')) &&
        !widgets.includes(widget)
      ) {
        widgets.push(widget);
      }
    }
  }

  // Account selection adjusts username below; never mutate a cached branch.
  const settings = cache
    ? { ...cache.settings(stored.settings) }
    : readSettings(stored.settings, defaults.settings);
  const accounts: Account[] = [];
  const accountIds = new Set<string>();
  if (Array.isArray(stored.accounts)) {
    for (const item of stored.accounts) {
      if (
        !isRecord(item) ||
        !hasText(item.id) ||
        !hasText(item.username) ||
        !['offline', 'microsoft', 'elyby'].includes(item.type as string) ||
        accountIds.has(item.id)
      )
        continue;
      let accountId = item.id;
      let accountUuid =
        typeof item.uuid === 'string' ? item.uuid.toLowerCase() : '';
      if (item.type === 'elyby') {
        accountUuid = accountUuid.replace(/-/g, '');
        accountId = item.id.toLowerCase().replace(/-/g, '');
        if (
          !/^[a-f0-9]{32}$/.test(accountUuid) ||
          accountId !== `${item.type}:${accountUuid}` ||
          !validAlternativeUsername(item.username) ||
          accountIds.has(accountId)
        )
          continue;
      }
      if (
        item.type === 'microsoft' &&
        (typeof item.uuid !== 'string' || !/^[a-f0-9]{32}$/i.test(item.uuid))
      )
        continue;
      if (
        item.type === 'microsoft' &&
        item.id !== `microsoft:${String(item.uuid).toLowerCase()}`
      )
        continue;
      if (item.type === 'offline' && !item.id.startsWith('offline:')) continue;
      if (
        item.type === 'offline' &&
        !/^[A-Za-z0-9_]{1,16}$/.test(item.username)
      )
        continue;
      accounts.push({
        id: accountId,
        type: item.type as Account['type'],
        username: item.username,
        uuid: accountUuid,
      });
      accountIds.add(accountId);
    }
  }
  if (!accounts.length)
    accounts.push({
      id: 'offline:default',
      type: 'offline',
      username: /^[A-Za-z0-9_]{1,16}$/.test(settings.username)
        ? settings.username
        : 'Player',
      uuid: '',
    });
  const storedActiveId =
    typeof stored.activeAccountId === 'string' &&
    /^elyby:/i.test(stored.activeAccountId)
      ? stored.activeAccountId.toLowerCase().replace(/-/g, '')
      : stored.activeAccountId;
  const activeAccountId = accounts.some(
    (account) => account.id === storedActiveId
  )
    ? (storedActiveId as string)
    : accounts[0].id;
  settings.username = accounts.find(
    (account) => account.id === activeAccountId
  )!.username;
  const activeProfile =
    profiles.find((profile) => profile.id === stored.activeProfileId) ??
    profiles[0];
  const activeInstance =
    instances.find((instance) => instance.id === stored.activeInstanceId) ??
    (activeProfile
      ? instances.find((instance) => instance.id === activeProfile.instanceId)
      : undefined) ??
    instances[0];
  const selection = isRecord(stored.versionSelection)
    ? stored.versionSelection
    : (activeInstance ?? defaults.versionSelection);
  const selectedLoader = LOADERS.includes(selection.loader as Loader)
    ? (selection.loader as Loader)
    : (activeInstance?.loader ?? defaults.versionSelection.loader);
  return {
    ...stored,
    schemaVersion: 2,
    profiles,
    instances,
    library,
    versionSelection: {
      version:
        hasText(selection.version) && selection.version.length <= 100
          ? selection.version
          : (activeInstance?.version ?? defaults.versionSelection.version),
      loader: selectedLoader,
      loaderVersion:
        selectedLoader !== 'Vanilla' &&
        typeof selection.loaderVersion === 'string' &&
        selection.loaderVersion.length <= 100
          ? selection.loaderVersion
          : '',
    },
    activeProfileId: profiles.some(
      (profile) => profile.id === stored.activeProfileId
    )
      ? (stored.activeProfileId as string)
      : (profiles[0]?.id ?? ''),
    activeInstanceId: instances.some(
      (instance) => instance.id === stored.activeInstanceId
    )
      ? (stored.activeInstanceId as string)
      : (activeInstance?.id ?? ''),
    accounts,
    activeAccountId,
    settings,
    widgets,
    servers: readServers(stored.servers),
    notes: typeof stored.notes === 'string' ? stored.notes : '',
    widgetData: normalizeUtilityWidgets(stored.widgetData),
    layout: normalizeLayout(stored.layout),
    ...(stored.horizon !== undefined
      ? { horizon: normalizeHorizonPreferences(stored.horizon) }
      : {}),
  };
}

export function isAlternativeAccount(account: Account | undefined): boolean {
  return account?.type === 'elyby';
}

export function validAlternativeUsername(username: string): boolean {
  return /^[A-Za-z0-9_]{1,16}$/.test(username);
}

export function parseConfig(json: string): LauncherState {
  return normalizeConfig(JSON.parse(json));
}

export function normalizeConfig(value: unknown): LauncherState {
  if (!isRecord(value) || !isRecord(value.settings))
    throw new Error('config.invalid');
  if (value.schemaVersion !== undefined && value.schemaVersion !== 2)
    throw new Error('config.version');
  return normalizeState(value);
}

export function serializeConfig(state: LauncherState): string {
  return JSON.stringify(normalizeState(state), null, 2);
}

function memoizeLatest<Arguments extends unknown[], Value>(
  read: (...args: Arguments) => Value
): (...args: Arguments) => Value {
  let previous: Arguments | undefined;
  let result: Value;
  return (...args) => {
    if (
      !previous ||
      !args.every((value, index) => Object.is(value, previous![index]))
    ) {
      // Commit only after successful validation so a failed read can be retried.
      result = read(...args);
      previous = args;
    }
    return result;
  };
}

/** Only immutable snapshots may reuse validation by branch identity. */
export function createSnapshotConfigSerializer(): (
  state: LauncherState
) => string {
  const defaults = createDefaultState();
  // One retained input per branch bounds memory even during long edit sessions.
  const cache: StateNormalizationCache = {
    library: memoizeLatest(normalizeLibrary),
    instances: memoizeLatest(readInstances),
    // Removing an instance must invalidate profiles even when their input is unchanged.
    profiles: memoizeLatest(readProfiles),
    settings: memoizeLatest((value: unknown) =>
      readSettings(value, defaults.settings)
    ),
  };
  return (state) => JSON.stringify(normalizeState(state, cache), null, 2);
}

/** Each nonempty line is one argument; spaces and quotes inside it remain literal. */
export function parseArgumentList(input: string): string[] {
  return input
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter(Boolean);
}
