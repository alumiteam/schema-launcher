import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './desktop-runtime';
import type {
  AutoTuneProfile,
  AutoTuneRequest,
  AutoTuneInstallResult,
  HardwareBenchmark,
  HardwareBenchmarkRequest,
} from './auto-tune';
import type { CrashAnalysis } from './crash-analysis';
import type { ModConflictReport } from './mod-conflicts';
import type { ProfileAppearance, SavedSkin, SkinModel } from './skins';
import type {
  AdventurePassportRequest,
  AdventureChapterRequest,
  AdventurePassport,
} from './adventure-passport';
import type {
  HorizonContentFile,
  HorizonLaunchRequest,
  HorizonPrepareRequest,
  HorizonReleaseInfo,
  HorizonStatus,
} from './horizon';
export type ModLoader =
  'Vanilla' | 'Fabric' | 'Forge' | 'NeoForge' | 'Quilt' | 'LiteLoader';
export interface AudioMedia {
  title: string;
  artist: string;
  source: string;
  artwork: string;
  album?: string;
  artworkKey?: string;
  playing: boolean;
  canToggle: boolean;
  canPrevious: boolean;
  canNext: boolean;
  position: number;
  duration: number;
  playbackRate: number;
  canSeek: boolean;
}
export interface AudioLyrics {
  trackKey: string;
  synced: string;
  plain: string;
  instrumental: boolean;
  status: string;
}
export type JavaRuntimeProvider = 'temurin' | 'zulu' | 'mojang';
export interface JavaRuntimeRequest {
  javaPath: string;
  gameDirectory: string;
  instanceId: string;
  requiredMajor: number;
}
export interface JavaRuntimeStatus {
  available: boolean;
  path: string;
  major: number;
  requiredMajor: number;
}
export interface JavaRuntimeInstallRequest {
  provider: JavaRuntimeProvider;
  requiredMajor: number;
}
export interface JavaRuntimeInstallResult {
  path: string;
  major: number;
  provider: JavaRuntimeProvider;
}
export interface Account {
  id: string;
  type: 'offline' | 'microsoft' | 'elyby';
  username: string;
  uuid: string;
}
export interface DeviceChallenge {
  sessionId: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}
export type CatalogSource = 'modrinth' | 'curseforge';
export type CatalogKind = 'mod' | 'modpack' | 'resourcepack' | 'shader';
export interface CatalogProject {
  id: string;
  source: CatalogSource;
  kind: CatalogKind;
  title: string;
  slug: string;
  description: string;
  iconURL: string;
  downloads: number;
  webURL: string;
  body?: string;
  screenshots?: string[];
  categories?: string[];
  gameVersions?: string[];
  loaders?: string[];
}
export interface CatalogSearchRequest {
  source: CatalogSource;
  kind: CatalogKind;
  query: string;
  gameVersion: string;
  loader: string;
  offset: number;
  limit: number;
}
export interface CatalogSearchResult {
  projects: CatalogProject[];
  total: number;
  offset: number;
  limit: number;
}
export interface CatalogProjectVersion {
  id: string;
  projectId: string;
  source: CatalogSource;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  published: string;
}
export interface CatalogInstallRequest {
  source: CatalogSource;
  projectId: string;
  versionId: string;
  kind: CatalogKind;
  instanceId: string;
  gameDirectory: string;
  javaPath: string;
}
export interface CatalogInstallResult {
  instanceId: string;
  kind: CatalogKind;
  installed?: InstalledInstance;
  files: { path: string; name: string; projectId: string; versionId: string }[];
  minecraftVersion?: string;
  loader?: ModLoader;
}
export interface CatalogProgress {
  instanceId: string;
  phase:
    | 'metadata'
    | 'pack'
    | 'files'
    | 'dependencies'
    | 'overrides'
    | 'minecraft'
    | 'complete'
    | 'cancelled'
    | 'error';
  percent: number;
  file?: string;
  completedFiles: number;
  totalFiles: number;
  errorCode?: string;
}

export interface MinecraftVersion {
  id: string;
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha';
  releaseTime: string;
  url?: string;
}

export interface MinecraftCatalog {
  latestRelease: string;
  latestSnapshot: string;
  versions: MinecraftVersion[];
  cached: boolean;
}

export interface LoaderVersion {
  version: string;
  stable: boolean;
}

export interface InstallRequest {
  instanceId: string;
  version: string;
  loader: ModLoader;
  loaderVersion: string;
  gameDirectory: string;
  javaPath: string;
}

export interface ModpackTransferReport {
  token: string;
  mods: {
    file: string;
    disabled: boolean;
    status: 'ready' | 'beta' | 'alpha' | 'unknownChannel' | 'noVersion' | 'noDownload' |
      'unidentified' | 'lookupError' | 'unreadable' | 'duplicate' | 'dependency' | 'incompatible';
    reason: string;
    version: string | null;
    targetFile: string | null;
  }[];
}

export interface InstalledInstance {
  instanceId: string;
  version: string;
  loader: ModLoader;
  loaderVersion: string;
  directory: string;
  rootDirectory: string;
  versionId: string;
  javaMajor: number;
  installedAt: string;
}

export interface DownloadProgress {
  instanceId: string;
  phase:
    | 'metadata'
    | 'client'
    | 'libraries'
    | 'assets'
    | 'natives'
    | 'loader'
    | 'pack'
    | 'files'
    | 'dependencies'
    | 'overrides'
    | 'minecraft'
    | 'download'
    | 'extract'
    | 'verify'
    | 'complete'
    | 'cancelled'
    | 'error';
  downloadedBytes: number;
  totalBytes: number;
  completedFiles: number;
  totalFiles: number;
  percent: number;
  file?: string;
  errorCode?: string;
}

export interface InstalledLaunchRequest {
  closeLauncherAfterLaunch?: boolean;
  autoTune?: boolean;
  preferredGC?: string;
  serverAddress?: string;
  accountId?: string;
  instanceId: string;
  gameDirectory: string;
  javaPath: string;
  username: string;
  memoryMB: number;
  gameArgs?: string[];
  javaArgs?: string[];
  /** Set only after the player confirmed launching despite blocking mod conflicts. */
  ignoreModConflicts?: boolean;
}

export interface DeveloperRequest {
  instanceId: string;
  gameDirectory: string;
  javaPath: string;
}
export interface DeveloperDiagnostics {
  launcherVersion: string;
  runtimeVersion: string;
  platform: string;
  arch: string;
  configPath: string;
  rootDirectory: string;
  java: JavaRuntimeStatus;
  instance: InstalledInstance | null;
  classPathCount: number;
  trackedFiles: number;
  consoleSessions: number;
}
export type DeveloperIssueCode =
  | 'missing'
  | 'sizeMismatch'
  | 'hashMismatch'
  | 'pathUnsafe'
  | 'unreadable'
  | 'notRegular'
  | 'metadataInvalid';
export interface DeveloperVerification {
  checkedFiles: number;
  totalFiles: number;
  complete: boolean;
  issues: { path: string; code: DeveloperIssueCode }[];
}
export interface DeveloperLaunchPreview {
  javaPath: string;
  workingDirectory: string;
  mainClass: string;
  memoryMB: number;
  javaArgs: string[];
  gameArgs: string[];
  classPath: string[];
  command: string;
  autoTuneApplied: false;
}
export type DeveloperDirectory =
  | 'config'
  | 'instance'
  | 'mods'
  | 'game-config'
  | 'logs'
  | 'crash-reports'
  | 'libraries'
  | 'versions';

export interface LaunchRequest {
  closeLauncherAfterLaunch?: boolean;
  serverAddress?: string;
  minecraftVersion?: string;
  accountId?: string;
  username?: string;
  javaPath: string;
  gameDirectory: string;
  memoryMB: number;
  mainClass: string;
  classPath: string[];
  args: string[];
  javaArgs: string[];
  ignoreModConflicts?: boolean;
}

export interface LaunchResult {
  pid: number;
  sessionId: string;
  logPath: string;
  startedAt?: number;
  endedAt?: number;
  durationSeconds?: number;
}
export interface LaunchExit extends LaunchResult {
  exitCode: number;
  stoppedByUser?: boolean;
  error?: string;
}
export interface GameConsoleEntry {
  sequence: number;
  time: string;
  stream: 'stdout' | 'stderr' | 'launcher';
  level: 'info' | 'warn' | 'error';
  text: string;
}
export interface GameConsoleSnapshot {
  sessionId: string;
  pid: number;
  running: boolean;
  stoppedByUser: boolean;
  exitCode: number | null;
  entries: GameConsoleEntry[];
  truncated: boolean;
  lastSequence: number;
  latestSequence: number;
  startedAt?: number;
  endedAt?: number;
  durationSeconds?: number;
}
export type InstanceContentKind = 'mods' | 'resourcepacks' | 'shaderpacks';
export interface ContentTrashItem {
  id: string;
  batch: string;
  fileName: string;
  kind: string;
  size: number;
  deletedAt: string;
}
export interface InstanceContentItem {
  fileName: string;
  displayName: string;
  version: string;
  size: number;
  enabled: boolean;
  modifiedAt: string;
  directory: boolean;
  iconDataURL: string;
  description: string;
  modId: string;
}

export interface InstanceWorldItem {
  folderName: string;
  name: string;
  iconDataURL: string;
  modifiedAt: string;
}
export interface WorldBackupItem {
  id: string;
  worldFolder: string;
  worldName: string;
  createdAt: string;
  sizeBytes: number;
  auto?: boolean;
}
export interface ModUpdateItem {
  fileName: string;
  name: string;
  fromVersion: string;
  toVersion: string;
  source: string;
  status: 'updated' | 'current' | 'unmatched' | 'error' | 'cancelled';
  errorCode?: string;
  backupPath?: string;
}
export interface ModUpdateResult {
  instanceId: string;
  total: number;
  updated: number;
  added: number;
  cancelled: number;
  current: number;
  unmatched: number;
  failed: number;
  items: ModUpdateItem[];
}
export interface ModUpdateProgress {
  instanceId: string;
  phase: 'checking' | 'downloading' | 'installing' | 'complete' | 'cancelled';
  completed: number;
  total: number;
  file: string;
}

export interface SettingsBackup {
  id: string;
  createdAt: string;
  bytes: number;
}
export interface ImageCacheInfo {
  files: number;
  bytes: number;
}

export interface NativeApp {
  SetWelcomeWindow(active: boolean): Promise<void>;
  GetAdventurePassport(
    request: AdventurePassportRequest
  ): Promise<AdventurePassport>;
  CaptureAdventureChapter(
    request: AdventureChapterRequest
  ): Promise<AdventurePassport>;
  GetDeveloperDiagnostics(
    request: DeveloperRequest
  ): Promise<DeveloperDiagnostics>;
  VerifyDeveloperInstance(
    request: DeveloperRequest
  ): Promise<DeveloperVerification>;
  PreviewDeveloperLaunch(
    request: InstalledLaunchRequest
  ): Promise<DeveloperLaunchPreview>;
  OpenDeveloperDirectory(
    request: DeveloperRequest,
    target: DeveloperDirectory
  ): Promise<void>;
  GetJavaStatus(request: JavaRuntimeRequest): Promise<JavaRuntimeStatus>;
  InstallJavaRuntime(
    request: JavaRuntimeInstallRequest
  ): Promise<JavaRuntimeInstallResult>;
  CancelJavaRuntimeInstall(): Promise<void>;
  AnalyzeModConflicts(
    instanceId: string,
    gameDirectory: string
  ): Promise<ModConflictReport>;
  GetHardwareBenchmark(): Promise<HardwareBenchmark>;
  RunHardwareBenchmark(
    request: HardwareBenchmarkRequest
  ): Promise<HardwareBenchmark>;
  GetAutoTuneProfile(request: AutoTuneRequest): Promise<AutoTuneProfile>;
  InstallAutoTuneMods(request: AutoTuneRequest): Promise<AutoTuneInstallResult>;
  AnalyzeGameCrash(sessionId: string): Promise<CrashAnalysis>;
  SelectJavaExecutable(): Promise<string>;
  ListInstanceWorlds(
    instanceId: string,
    gameDirectory: string
  ): Promise<InstanceWorldItem[]>;
  OpenInstanceWorldDirectory(
    instanceId: string,
    gameDirectory: string,
    folderName: string
  ): Promise<void>;
  ImportInstanceWorld(
    instanceId: string,
    gameDirectory: string,
    sourceKind: 'folder' | 'zip'
  ): Promise<InstanceWorldItem[]>;
  RemoveInstanceWorld(
    instanceId: string,
    gameDirectory: string,
    folderName: string
  ): Promise<void>;
  ListWorldBackups(
    instanceId: string,
    gameDirectory: string
  ): Promise<WorldBackupItem[]>;
  CreateWorldBackup(
    instanceId: string,
    gameDirectory: string,
    folderName: string
  ): Promise<WorldBackupItem>;
  CreateLaunchWorldBackups(
    instanceId: string,
    gameDirectory: string
  ): Promise<WorldBackupItem[]>;
  RestoreWorldBackup(
    instanceId: string,
    gameDirectory: string,
    backupId: string
  ): Promise<string>;
  OpenWorldBackupsDirectory(
    instanceId: string,
    gameDirectory: string
  ): Promise<void>;
  UpdateInstanceMods(
    instanceId: string,
    gameDirectory: string
  ): Promise<ModUpdateResult>;
  CancelInstanceModUpdate(instanceId: string): Promise<void>;
  GetGameConsole(
    sessionId: string,
    afterSequence: number
  ): Promise<GameConsoleSnapshot>;
  StopMinecraft(sessionId: string): Promise<void>;
  CloseLauncherAfterLaunch(sessionId: string): Promise<void>;
  ShowLauncher(): Promise<void>;
  CopyGameConsole(sessionId: string): Promise<void>;
  SaveGameConsole(sessionId: string): Promise<string>;
  ListInstanceContent(
    instanceId: string,
    gameDirectory: string,
    kind: InstanceContentKind
  ): Promise<InstanceContentItem[]>;
  ImportInstanceContent(
    instanceId: string,
    gameDirectory: string,
    kind: InstanceContentKind
  ): Promise<InstanceContentItem[]>;
  SetInstanceContentEnabled(
    instanceId: string,
    gameDirectory: string,
    kind: InstanceContentKind,
    fileName: string,
    enabled: boolean
  ): Promise<void>;
  DeleteManagedInstance(instanceId: string, gameDirectory: string): Promise<void>;
  RemoveInstanceContent(
    instanceId: string,
    gameDirectory: string,
    kind: InstanceContentKind,
    fileName: string
  ): Promise<void>;
  OpenInstanceContentDirectory(
    instanceId: string,
    gameDirectory: string,
    kind: InstanceContentKind
  ): Promise<void>;
  ListContentTrash(
    instanceId: string,
    gameDirectory: string
  ): Promise<ContentTrashItem[]>;
  ClearContentTrash(instanceId: string, gameDirectory: string): Promise<void>;
  RestoreContentTrashItem(
    instanceId: string,
    gameDirectory: string,
    batch: string,
    fileName: string
  ): Promise<void>;
  StartAudioVisualizer(): Promise<void>;
  CheckLauncherUpdate(): Promise<string | null>;
  InstallLauncherUpdate(version: string): Promise<void>;
  StopAudioVisualizer(): Promise<void>;
  GetAudioSpectrum(): Promise<{ bands: number[]; status: string }>;
  GetAudioMedia(knownArtwork: string): Promise<AudioMedia>;
  ControlAudioMedia(action: 'toggle' | 'previous' | 'next'): Promise<void>;
  SeekAudioMedia(seconds: number): Promise<void>;
  GetAudioLyrics?(
    title: string,
    artist: string,
    album: string,
    duration: number
  ): Promise<AudioLyrics>;
  GetResourceSnapshot(pid: number, memoryMB: number): Promise<ResourceSnapshot>;
  PingMinecraftServer(address: string): Promise<MinecraftServerStatus>;
  SetDiscordPresence(
    request: DiscordPresenceRequest
  ): Promise<DiscordPresenceStatus>;
  ClearDiscordPresence(): Promise<void>;
  GetScreenshots(
    instanceId: string,
    gameDirectory: string
  ): Promise<ScreenshotItem[]>;
  ReadScreenshot(
    instanceId: string,
    gameDirectory: string,
    id: string
  ): Promise<string>;
  CopyScreenshot(
    instanceId: string,
    gameDirectory: string,
    id: string
  ): Promise<void>;
  UploadScreenshotToImgur(
    instanceId: string,
    gameDirectory: string,
    id: string,
    clientId: string
  ): Promise<{ url: string; deleteHash: string }>;
  FetchSchemaPreset(url: string): Promise<string>;
  GetLoaderMinecraftVersions(loader: string): Promise<string[]>;
  LaunchInstalledMinecraft(
    request: InstalledLaunchRequest
  ): Promise<LaunchResult>;
  BeginMicrosoftLogin(clientId: string): Promise<DeviceChallenge>;
  BeginAlternativeLogin(
    provider: 'elyby',
    login: string,
    password: string,
    otp: string
  ): Promise<{ sessionId: string; profiles: Account[] }>;
  CompleteAlternativeLogin(
    sessionId: string,
    profileID: string
  ): Promise<Account>;
  CancelAlternativeLogin(sessionId: string): Promise<void>;
  CompleteMicrosoftLogin(sessionId: string): Promise<Account>;
  CancelMicrosoftLogin(sessionId: string): Promise<void>;
  OpenMicrosoftLogin(sessionId: string): Promise<void>;
  RemoveAccountCredentials(accountId: string): Promise<void>;
  GetProfileAppearance(accountId: string): Promise<ProfileAppearance>;
  UploadProfileSkin(
    accountId: string,
    pngBase64: string,
    model: SkinModel
  ): Promise<ProfileAppearance>;
  ResetProfileSkin(accountId: string): Promise<ProfileAppearance>;
  SetProfileCape(accountId: string, capeId: string): Promise<ProfileAppearance>;
  ListSavedSkins(): Promise<SavedSkin[]>;
  SaveSkinPreset(
    name: string,
    pngBase64: string,
    model: SkinModel
  ): Promise<SavedSkin>;
  DeleteSkinPreset(id: string): Promise<void>;
  GetIntegrationStatus(): Promise<{
    microsoftConfigured: boolean;
    curseForgeConfigured: boolean;
    secureStorage: boolean;
  }>;
  SearchProjects(request: CatalogSearchRequest): Promise<CatalogSearchResult>;
  GetProjectDetails(source: string, id: string): Promise<CatalogProject>;
  GetCatalogIcon(url: string): Promise<string>;
  GetInstanceContentIcon(
    instanceId: string,
    gameDirectory: string,
    kind: InstanceContentKind,
    fileName: string
  ): Promise<string>;
  GetProjectVersions(
    source: string,
    id: string,
    gameVersion: string,
    loader: string
  ): Promise<CatalogProjectVersion[]>;
  InstallCatalogProject(
    request: CatalogInstallRequest
  ): Promise<CatalogInstallResult>;
  CancelCatalogInstall(instanceId: string): Promise<void>;
  ImportModpackArchive(
    instanceId: string,
    gameDirectory: string,
    javaPath: string
  ): Promise<{ name: string; installed: InstalledInstance } | null>;
  ExportModpackArchive(
    instanceId: string,
    name: string,
    version: string,
    loader: string,
    loaderVersion: string,
    gameDirectory: string,
    format: 'mrpack' | 'curseforge' | 'schema'
  ): Promise<string>;
  FetchMinecraftVersions(force: boolean): Promise<MinecraftCatalog>;
  GetLoaderVersions(
    gameVersion: string,
    loader: string
  ): Promise<LoaderVersion[]>;
  InstallInstance(request: InstallRequest): Promise<InstalledInstance>;
  PreviewModpackTransfer(sourceId: string, request: InstallRequest): Promise<ModpackTransferReport>;
  ApplyModpackTransfer(token: string): Promise<InstalledInstance>;
  CancelInstall(instanceId: string): Promise<void>;
  GetInstalledInstance(
    instanceId: string,
    gameDirectory: string
  ): Promise<InstalledInstance | null>;
  SelectGameDirectory(): Promise<string>;
  OpenGameDirectory(path: string): Promise<void>;
  OpenInstanceDirectory(
    instanceId: string,
    gameDirectory: string
  ): Promise<void>;
  OpenLauncherDirectory(path: string): Promise<void>;
  LaunchMinecraft(request: LaunchRequest): Promise<LaunchResult>;
  LoadConfig(): Promise<{
    json: string;
    path: string;
    exists: boolean;
    errorCode?: string;
    backupPath?: string;
  }>;
  SaveConfig(json: string): Promise<string>;
  ListSettingsBackups(): Promise<SettingsBackup[]>;
  CreateSettingsBackup(json: string): Promise<SettingsBackup>;
  ReadSettingsBackup(id: string): Promise<string>;
  DeleteSettingsBackup(id: string): Promise<void>;
  GetImageCacheInfo(): Promise<ImageCacheInfo>;
  ClearImageCache(): Promise<ImageCacheInfo>;
  ApplyAppearance(settings: {
    theme: 'light' | 'dark';
    locale: import('./i18n').Locale;
    accentColor?: string;
    windowControlStyle?: import('./interface-appearance').WindowControlStyle;
  }): Promise<void>;
  OpenWidgetStudio(locale?: string): Promise<void>;
  AddWidgetFromStudio(title: string, content: string): Promise<void>;
  GetHorizonStatus(
    customGameDir: string,
    customMcDir: string,
    schemaMcDir: string,
    selectedBuildId: string
  ): Promise<HorizonStatus>;
  FetchHorizonReleases(): Promise<HorizonReleaseInfo[]>;
  InstallHorizonBuild(buildId: string): Promise<string>;
  RemoveHorizonBuild(buildId: string): Promise<void>;
  PrepareHorizonResources(request: HorizonPrepareRequest): Promise<void>;
  LaunchHorizonClient(request: HorizonLaunchRequest): Promise<number>;
  SelectHorizonFolder(kind: 'game' | 'minecraft'): Promise<string>;
  OpenHorizonFolder(path: string, content?: InstanceContentKind): Promise<void>;
  ListHorizonContent(gameDir: string, kind: InstanceContentKind): Promise<HorizonContentFile[]>;
  ImportHorizonContent(gameDir: string, kind: InstanceContentKind): Promise<void>;
  SetHorizonContentStored(gameDir: string, kind: InstanceContentKind, name: string, stored: boolean): Promise<void>;
  StopHorizonProcess(): Promise<void>;
}

export interface ResourceSnapshot {
  supported: boolean;
  cpuPercent: number;
  systemRAMPercent: number;
  javaCpuPercent: number;
  javaResidentMB: number;
  allocatedMB: number;
  processAlive: boolean;
  status: 'idle' | 'sampling' | 'normal' | 'pressure' | 'unavailable';
  observedAt: string;
}
export interface MinecraftServerStatus {
  address: string;
  online: boolean;
  latencyMS: number;
  playersOnline: number;
  playersMax: number;
  version: string;
  description: string;
  iconDataURL: string;
  error?: string;
}

export interface DiscordPresenceRequest {
  enabled: boolean;
  applicationId: string;
  details: string;
  state: string;
  largeImage: string;
  largeText: string;
  smallImage: string;
  smallText: string;
  startedAt: number;
  buttons: { label: string; url: string }[];
}
export interface DiscordPresenceStatus {
  connected: boolean;
  errorCode?: string;
}


export interface ScreenshotItem {
  id: string;
  name: string;
  takenAt: string;
  width: number;
  height: number;
  thumbnailDataURL: string;
}

let tauriApp: NativeApp | undefined;

function createTauriNativeApp(): NativeApp {
  return {
    SetWelcomeWindow: (active) => invoke('set_welcome_window', { active }),
    GetAdventurePassport: (request) =>
      invoke('get_adventure_passport', { request }),
    CaptureAdventureChapter: (request) =>
      invoke('capture_adventure_chapter', { request }),
    GetDeveloperDiagnostics: (request) =>
      invoke('get_developer_diagnostics', { request }),
    VerifyDeveloperInstance: (request) =>
      invoke('verify_developer_instance', { request }),
    PreviewDeveloperLaunch: (request) =>
      invoke('preview_developer_launch', { request }),
    OpenDeveloperDirectory: (request, target) =>
      invoke('open_developer_directory', { request, target }),
    GetJavaStatus: (request) => invoke('get_java_status', { request }),
    InstallJavaRuntime: (request) => invoke('install_java_runtime', { request }),
    CancelJavaRuntimeInstall: () => invoke('cancel_java_runtime_install'),
    AnalyzeModConflicts: (instanceId, gameDirectory) =>
      invoke('analyze_mod_conflicts', { instanceId, gameDirectory }),
    GetHardwareBenchmark: () => invoke('get_hardware_benchmark'),
    RunHardwareBenchmark: (request) =>
      invoke('run_hardware_benchmark', { request }),
    GetAutoTuneProfile: (request) =>
      invoke('get_auto_tune_profile', { request }),
    InstallAutoTuneMods: (request) =>
      invoke('install_auto_tune_mods', { request }),
    AnalyzeGameCrash: (sessionId) => invoke('analyze_game_crash', { sessionId }),
    SelectJavaExecutable: () => invoke('select_java_executable'),
    ListInstanceWorlds: (instanceId, gameDirectory) =>
      invoke('list_instance_worlds', { instanceId, gameDirectory }),
    OpenInstanceWorldDirectory: (instanceId, gameDirectory, folderName) =>
      invoke('open_instance_world_directory', {
        instanceId,
        gameDirectory,
        folderName,
      }),
    ImportInstanceWorld: (instanceId, gameDirectory, sourceKind) =>
      invoke('import_instance_world', {
        instanceId,
        gameDirectory,
        sourceKind,
      }),
    RemoveInstanceWorld: (instanceId, gameDirectory, folderName) =>
      invoke('remove_instance_world', {
        instanceId,
        gameDirectory,
        folderName,
      }),
    ListWorldBackups: (instanceId, gameDirectory) =>
      invoke('list_world_backups', { instanceId, gameDirectory }),
    CreateWorldBackup: (instanceId, gameDirectory, folderName) =>
      invoke('create_world_backup', {
        instanceId,
        gameDirectory,
        folderName,
      }),
    CreateLaunchWorldBackups: (instanceId, gameDirectory) =>
      invoke('create_launch_world_backups', { instanceId, gameDirectory }),
    RestoreWorldBackup: (instanceId, gameDirectory, backupId) =>
      invoke('restore_world_backup', { instanceId, gameDirectory, backupId }),
    OpenWorldBackupsDirectory: (instanceId, gameDirectory) =>
      invoke('open_world_backups_directory', { instanceId, gameDirectory }),
    UpdateInstanceMods: (instanceId, gameDirectory) =>
      invoke('update_instance_mods', { instanceId, gameDirectory }),
    CancelInstanceModUpdate: (instanceId) =>
      invoke('cancel_instance_mod_update', { instanceId }),
    GetGameConsole: (sessionId, afterSequence) =>
      invoke('get_game_console', { sessionId, afterSequence }),
    StopMinecraft: (sessionId) => invoke('stop_minecraft', { sessionId }),
    CloseLauncherAfterLaunch: (sessionId) =>
      invoke('close_launcher_after_launch', { sessionId }),
    ShowLauncher: () => invoke('show_launcher'),
    CopyGameConsole: (sessionId) => invoke('copy_game_console', { sessionId }),
    SaveGameConsole: (sessionId) => invoke('save_game_console', { sessionId }),
    ListInstanceContent: (instanceId, gameDirectory, kind) =>
      invoke('list_instance_content', { instanceId, gameDirectory, kind }),
    ImportInstanceContent: (instanceId, gameDirectory, kind) =>
      invoke('import_instance_content', { instanceId, gameDirectory, kind }),
    SetInstanceContentEnabled: (
      instanceId,
      gameDirectory,
      kind,
      fileName,
      enabled
    ) =>
      invoke('set_instance_content_enabled', {
        instanceId,
        gameDirectory,
        kind,
        fileName,
        enabled,
      }),
    DeleteManagedInstance: (instanceId, gameDirectory) =>
      invoke('delete_managed_instance', { instanceId, gameDirectory }),
    RemoveInstanceContent: (instanceId, gameDirectory, kind, fileName) =>
      invoke('remove_instance_content', {
        instanceId,
        gameDirectory,
        kind,
        fileName,
      }),
    OpenInstanceContentDirectory: (instanceId, gameDirectory, kind) =>
      invoke('open_instance_content_directory', {
        instanceId,
        gameDirectory,
        kind,
      }),
    ListContentTrash: (instanceId, gameDirectory) =>
      invoke('list_content_trash', { instanceId, gameDirectory }),
    ClearContentTrash: (instanceId, gameDirectory) =>
      invoke('clear_content_trash', { instanceId, gameDirectory }),
    RestoreContentTrashItem: (instanceId, gameDirectory, batch, fileName) =>
      invoke('restore_content_trash_item', {
        instanceId,
        gameDirectory,
        batch,
        fileName,
      }),
    StartAudioVisualizer: () => invoke('start_audio_visualizer'),
    CheckLauncherUpdate: () => invoke('check_launcher_update'),
    InstallLauncherUpdate: (version) => invoke('install_launcher_update', { version }),
    StopAudioVisualizer: () => invoke('stop_audio_visualizer'),
    GetAudioSpectrum: () => invoke('get_audio_spectrum'),
    GetAudioMedia: (knownArtwork) =>
      invoke('get_audio_media', { knownArtwork }),
    ControlAudioMedia: (action) => invoke('control_audio_media', { action }),
    SeekAudioMedia: (seconds) => invoke('seek_audio_media', { seconds }),
    GetAudioLyrics: (title, artist, album, duration) =>
      invoke('get_audio_lyrics', { title, artist, album, duration }),
    GetResourceSnapshot: (pid, memoryMB) =>
      invoke('get_resource_snapshot', { pid, memoryMb: memoryMB }),
    PingMinecraftServer: (address) =>
      invoke('ping_minecraft_server', { address }),
    SetDiscordPresence: (request) =>
      invoke('set_discord_presence', { request }),
    ClearDiscordPresence: () => invoke('clear_discord_presence'),
    GetScreenshots: (instanceId, gameDirectory) =>
      invoke('get_screenshots', { instanceId, gameDirectory }),
    ReadScreenshot: (instanceId, gameDirectory, id) =>
      invoke('read_screenshot', { instanceId, gameDirectory, id }),
    CopyScreenshot: (instanceId, gameDirectory, id) =>
      invoke('copy_screenshot', { instanceId, gameDirectory, id }),
    UploadScreenshotToImgur: (instanceId, gameDirectory, id, clientId) =>
      invoke('upload_screenshot_to_imgur', {
        instanceId,
        gameDirectory,
        id,
        clientId,
      }),
    FetchSchemaPreset: (url) => invoke('fetch_schema_preset', { url }),
    GetLoaderMinecraftVersions: (loader) =>
      invoke('get_loader_minecraft_versions', { loader }),
    LaunchInstalledMinecraft: (request) =>
      invoke('launch_installed_minecraft', { request }),
    BeginMicrosoftLogin: (clientId) =>
      invoke('begin_microsoft_login', { clientId }),
    BeginAlternativeLogin: (provider, login, password, otp) =>
      invoke('begin_alternative_login', { provider, login, password, otp }),
    CompleteAlternativeLogin: (sessionId, profileID) =>
      invoke('complete_alternative_login', { sessionId, profileId: profileID }),
    CancelAlternativeLogin: (sessionId) =>
      invoke('cancel_alternative_login', { sessionId }),
    CompleteMicrosoftLogin: (sessionId) =>
      invoke('complete_microsoft_login', { sessionId }),
    CancelMicrosoftLogin: (sessionId) =>
      invoke('cancel_microsoft_login', { sessionId }),
    OpenMicrosoftLogin: (sessionId) =>
      invoke('open_microsoft_login', { sessionId }),
    RemoveAccountCredentials: (accountId) =>
      invoke('remove_account_credentials', { accountId }),
    GetProfileAppearance: (accountId) =>
      invoke('get_profile_appearance', { accountId }),
    UploadProfileSkin: (accountId, pngBase64, model) =>
      invoke('upload_profile_skin', { accountId, pngBase64, model }),
    ResetProfileSkin: (accountId) =>
      invoke('reset_profile_skin', { accountId }),
    SetProfileCape: (accountId, capeId) =>
      invoke('set_profile_cape', { accountId, capeId }),
    ListSavedSkins: () => invoke('list_saved_skins'),
    SaveSkinPreset: (name, pngBase64, model) =>
      invoke('save_skin_preset', { name, pngBase64, model }),
    DeleteSkinPreset: (id) => invoke('delete_skin_preset', { id }),
    GetIntegrationStatus: () => invoke('get_integration_status'),
    SearchProjects: (request) => invoke('search_projects', { request }),
    GetProjectDetails: (source, id) =>
      invoke('get_project_details', { source, id }),
    GetCatalogIcon: (url) => invoke('get_catalog_icon', { url }),
    GetInstanceContentIcon: (instanceId, gameDirectory, kind, fileName) =>
      invoke('get_instance_content_icon', {
        instanceId,
        gameDirectory,
        kind,
        fileName,
      }),
    GetProjectVersions: (source, id, gameVersion, loader) =>
      invoke('get_project_versions', { source, id, gameVersion, loader }),
    InstallCatalogProject: (request) =>
      invoke('install_catalog_project', { request }),
    CancelCatalogInstall: (instanceId) =>
      invoke('cancel_catalog_install', { instanceId }),
    ImportModpackArchive: (instanceId, gameDirectory, javaPath) =>
      invoke('import_modpack_archive', { instanceId, gameDirectory, javaPath }),
    ExportModpackArchive: (
      instanceId,
      name,
      version,
      loader,
      loaderVersion,
      gameDirectory,
      format
    ) =>
      invoke('export_modpack_archive', {
        instanceId,
        name,
        version,
        loader,
        loaderVersion,
        gameDirectory,
        format,
      }),
    FetchMinecraftVersions: (force) =>
      invoke('fetch_minecraft_versions', { force }),
    GetLoaderVersions: (gameVersion, loader) =>
      invoke('get_loader_versions', { gameVersion, loader }),
    InstallInstance: (request) => invoke('install_instance', { request }),
    PreviewModpackTransfer: (sourceId, request) =>
      invoke('preview_modpack_transfer', { sourceId, request }),
    ApplyModpackTransfer: (token) => invoke('apply_modpack_transfer', { token }),
    CancelInstall: (instanceId) => invoke('cancel_install', { instanceId }),
    GetInstalledInstance: (instanceId, gameDirectory) =>
      invoke('get_installed_instance', { instanceId, gameDirectory }),
    SelectGameDirectory: () => invoke('select_game_directory'),
    OpenGameDirectory: (path) => invoke('open_game_directory', { path }),
    OpenInstanceDirectory: (instanceId, gameDirectory) =>
      invoke('open_instance_directory', { instanceId, gameDirectory }),
    OpenLauncherDirectory: (path) =>
      invoke('open_launcher_directory', { path }),
    LaunchMinecraft: (request) => invoke('launch_minecraft', { request }),
    LoadConfig: () => invoke('load_config'),
    SaveConfig: (json) => invoke('save_config', { json }),
    ListSettingsBackups: () => invoke('list_settings_backups'),
    CreateSettingsBackup: (json) => invoke('create_settings_backup', { json }),
    ReadSettingsBackup: (id) => invoke('read_settings_backup', { id }),
    DeleteSettingsBackup: (id) => invoke('delete_settings_backup', { id }),
    GetImageCacheInfo: () => invoke('get_image_cache_info'),
    ClearImageCache: () => invoke('clear_image_cache'),
    ApplyAppearance: (settings) => invoke('apply_appearance', { settings }),
    OpenWidgetStudio: (locale) => invoke('open_widget_studio', { locale }),
    AddWidgetFromStudio: (title, content) =>
      invoke('add_widget_from_studio', { title, content }),
    GetHorizonStatus: (customGameDir, customMcDir, schemaMcDir, selectedBuildId) =>
      invoke('get_horizon_status', {
        customGameDir,
        customMcDir,
        schemaMcDir,
        selectedBuildId,
      }),
    FetchHorizonReleases: () => invoke('fetch_horizon_releases'),
    InstallHorizonBuild: (buildId) => invoke('install_horizon_build', { buildId }),
    RemoveHorizonBuild: (buildId) =>
      invoke('remove_horizon_build', { buildId }),
    PrepareHorizonResources: (request) =>
      invoke('prepare_horizon_resources', { request }),
    LaunchHorizonClient: (request) =>
      invoke('launch_horizon_client', { request }),
    SelectHorizonFolder: (kind) => invoke('select_horizon_folder', { kind }),
    OpenHorizonFolder: (path, content) => invoke('open_horizon_folder', { path, content }),
    ListHorizonContent: (gameDir, kind) => invoke('list_horizon_content', { gameDir, kind }),
    ImportHorizonContent: (gameDir, kind) => invoke('import_horizon_content', { gameDir, kind }),
    SetHorizonContentStored: (gameDir, kind, name, stored) =>
      invoke('set_horizon_content_stored', { gameDir, kind, name, stored }),
    StopHorizonProcess: () => invoke('stop_horizon_process'),
  };
}

export function getNativeApp(): NativeApp | undefined {
  return isTauriRuntime() ? (tauriApp ??= createTauriNativeApp()) : undefined;
}
