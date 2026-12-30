<script lang="ts">
  import MaterialSymbol from './lib/icons/MaterialSymbol.svelte';
  import LauncherNavigation from './lib/LauncherNavigation.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import { emit } from '@tauri-apps/api/event';
  import { searchEngineOptions, normalizeSearchEngine } from './lib/search-engines';
  import { getWidgetImage, MAX_CUSTOM_WIDGETS } from './lib/utility-widgets';
  import {
    listenDesktopEvent,
    openExternalURL,
    quitDesktopApp,
  } from './lib/desktop-runtime';
  import { installExternalLinkRouting } from './lib/external-links';
  import { LAUNCHER_VERSION } from './lib/app-meta';
  import { githubRepositoryUrl } from '../../project-links';
  import { launcherUpdates } from './lib/launcher-updates.svelte';
  import DeferredPanel from './lib/DeferredPanel.svelte';
  import { panelLoaders } from './lib/panel-loaders';
  import { isDeveloperShortcut } from './lib/developer-shortcut';
  import { fetchMinecraftCatalog } from './lib/catalog';
  import type { InstallRequest } from './lib/native';
  import { transferText } from './lib/modpack-transfer.i18n';
  import { createNewsTranslator } from './lib/news.i18n';
  import { minecraftToolsText } from './lib/minecraft-tools.i18n';
  import { createAdventurePassportTranslator } from './lib/adventure-passport.i18n';
  import { createLaunchBackupsTranslator } from './lib/launch-backups.i18n';
  import { launchWithWorldBackups } from './lib/launch-backups';
  import { javaRecoveryTarget, javaRuntimeRequest } from './lib/java-runtime';
  import { handleAppHorizontalWheel } from './lib/overflow-text';
  import {
    Instances,
    Plus,
    Settings as SettingsIcon,
    ArrowUpRight,
    FolderOpen,
    Check,
    X,
    SlidersHorizontal,
    UserRound,
    ArrowRight,
    StickyNote,
    Trash2,
    LoaderCircle,
    CheckCheck,
    Info,
    RotateCcw,
    Download,
    LayoutGrid,
    Sparkles,
    Terminal,
    Clock3,
    Search,
    Code2,
    BookOpen,
    Image as ImageIcon,
    Globe2,
  } from './lib/icons';
  import {
    installErrorKey,
    settingsCategories,
    suppressBrowserShortcuts,
    widgetCatalog,
    type SettingsTab,
  } from './lib/app-shell';
  import InstanceIcon from './lib/InstanceIcon.svelte';
  import OverflowText from './lib/OverflowText.svelte';
  import { catalogIconURL, matchLegacyPack, projectArtwork } from './lib/instance-artwork';
  import { isThumbnailCatalogIcon, projectDetails, searchProjects } from './lib/mods-api';

  import InstanceDesktop from './lib/InstanceDesktop.svelte';
  import WindowTitlebar from './lib/WindowTitlebar.svelte';
  import {
    setLibraryIconSize,
    addInstanceCategory,
    renameInstanceCategory,
    removeInstanceCategory,
    assignInstanceCategory,
  } from './lib/instance-library';
  import {
    getDesktopInstance,
    selectDesktopInstance,
  } from './lib/instance-selection';
  import CustomSelect from './lib/CustomSelect.svelte';
  import DownloadStatus from './lib/DownloadStatus.svelte';
  import SteveAvatar from './lib/SteveAvatar.svelte';
  import { aiApiSettingsText, aiSettingsText } from './lib/ai-settings.i18n';
  import { createWelcomeState } from './lib/welcome-setup';
  import { shouldShowWelcomeOnLaunch } from './lib/welcome';
  import { yieldToPaint } from './lib/render-yield';
  import {
    initialWelcomeAccountMode,
    type WelcomeAccountMode,
  } from './lib/welcome-account';
  import GradientBackdrop from './lib/GradientBackdrop.svelte';
  import SnowOverlay from './lib/SnowOverlay.svelte';
  import { snowSeason } from './lib/snow-season.svelte';
  import AlertDialog from './lib/AlertDialog.svelte';
  import { getQuickActionShortcut } from './lib/quick-actions';
  import {
    blockingConflictLines,
    checkModsBeforeLaunch,
    cacheModConflictReport,
    type ModConflictReport,
  } from './lib/mod-conflicts';
  import type { QuickAction } from './lib/quick-actions';
  import type { ManagerTab } from './lib/InstanceManager.svelte';
  import type { InstallerDraft } from './lib/catalog';
  import { SoundRuntime } from './lib/sound';
  import { StartupWorkQueue } from './lib/startup-work';
  import {
    applyCompletedInstallation,
    applyInstallationInspection,
    updateInstanceDefinition,
  } from './lib/instance-inspection';
  import {
    PresenceController,
    buildDiscordPresence,
    type HorizonPresenceContext,
    type PresenceContext,
  } from './lib/presence';
  import type { SchemaPreset } from './lib/presets';
  import { themeVariables, sanitizeColor, HORIZON_ACCENT } from './lib/theme';
  import { themeTransition } from './lib/theme-transition';
  import HorizonLogo from './lib/HorizonLogo.svelte';
  import { createHorizonTranslator } from './lib/horizon.i18n';
  import {
    normalizeHorizonPreferences,
    type HorizonPreferences,
  } from './lib/horizon';
  import { ConfigPersistence } from './lib/config';
  import { createConfigSnapshot } from './lib/config-snapshot.svelte';
  import { settingsEqual } from './lib/settings-equality';
  import {
    formatPlaytime,
    previewPlaySession,
    recordPlaySession,
  } from './lib/playtime';
  import {
    createSelectSearchIndex,
    filterSelectOptionIndexes,
  } from './lib/select';
  import {
    saveInstanceWithIcon,
    removeInstance as withoutInstance,
  } from './lib/profile-icons';
  import { AppearanceSync } from './lib/appearance-sync';
  import type { ConfigStatus } from './lib/config';
  import type {
    DownloadProgress,
    JavaRuntimeInstallResult,
    JavaRuntimeStatus,
  } from './lib/native';
  import type {
    Account,
    CatalogProject,
    CatalogProjectVersion,
    CatalogKind,
    CatalogSource,
    InstanceContentKind,
  } from './lib/native';
  import {
    parseConfig,
    normalizeState,
    serializeConfig,
    createDefaultState,
    getInstanceIcon,
    getInstanceRoot,
    parseArgumentList,
    isAlternativeAccount,
  } from './lib/model';
  import type {
    Instance,
    LauncherState,
    Settings,
    WidgetId,
  } from './lib/model';
  import { getNativeApp } from './lib/native';
  import {
    createTranslator,
    languageNames,
    locales,
    translateInstanceName,
  } from './lib/i18n';
  import type { Locale } from './lib/i18n';

  const native = getNativeApp();
  const updates = launcherUpdates(native);
  const snow = snowSeason();
  $effect(() => snow.start());
  // Persistence selects and parses the authoritative desktop/preview source.
  // Do not parse browser storage a second time while that load is in progress.
  let launcher = $state(createDefaultState());
  const autosaveSnapshot = createConfigSnapshot(() => launcher);
  let lastScheduledSnapshot: LauncherState | undefined;
  let libraryOrganizerOpen = $state(false);
  let modal = $state<
    | 'instance'
    | 'instances'
    | 'plugins'
    | 'settings'
    | 'account'
    | 'skins'
    | 'news'
    | 'catalog'
    | 'help'
    | 'manager'
    | 'tools'
    | null
  >(null);
  let InstanceManager = $state<
    typeof import('./lib/InstanceManager.svelte').default | undefined
  >(panelLoaders.manager.peek()?.default);
  let managerLoadFailed = $state(false);
  let managerLoading = false;
  $effect(() => {
    if (
      modal !== 'manager' ||
      InstanceManager ||
      managerLoadFailed ||
      managerLoading
    )
      return;
    const cached = panelLoaders.manager.peek();
    if (cached) {
      InstanceManager = cached.default;
      return;
    }
    managerLoading = true;
    void panelLoaders
      .manager()
      .then((module) => (InstanceManager = module.default))
      .catch(() => (managerLoadFailed = true))
      .finally(() => (managerLoading = false));
  });
  let instanceDraft = $state<InstallerDraft>({
    name: '',
    icon: getInstanceIcon(createDefaultState().versionSelection),
    ...createDefaultState().versionSelection,
  });
  let instanceDraftCategoryId = $state('');
  let settingsDraft = $state<Settings>({ ...createDefaultState().settings });
  let settingsTab = $state<SettingsTab>('general');
  let settingsContent = $state<HTMLDivElement>();
  let quickActionsOpen = $state(false);
  let QuickActions =
    $state<typeof import('./lib/QuickActions.svelte').default>();
  let quickActionsLoading = $state(false);
  let quickActionsRequest = 0;
  let configReady = $state(false);
  let setupVisible = $state(false);
  let setupReopened = $state(false);
  let setupLanguage = $state<Locale>('en');
  let welcomeAccountMode = $state<WelcomeAccountMode>('offline');
  let settingsSaving = $state(false);
  const settingsChanged = $derived(
    modal === 'settings' && !settingsEqual(settingsDraft, launcher.settings)
  );
  let welcomeMicrosoftAccountId = $state('');
  let welcomeSettingsDraft = $state<Settings>({
    ...createDefaultState().settings,
  });
  let setupSaving = $state(false);
  let setupClosing = $state(false);
  let setupFailed = $state(false);
  let configLoadError = $state(false);
  let configPath = $state('schema.json');
  let configStatus = $state<ConfigStatus>('loading');
  let configFileInput = $state<HTMLInputElement>();
  let toast = $state('');
  let formError = $state('');
  let running = $state(false);
  let launching = $state(false);
  let backingUpWorlds = $state(false);
  let stopping = $state(false);
  let stopRequest = $state<{
    instanceId: string;
    sessionId: string;
    pid: number | null;
  } | null>(null);
  let downloadJobId = $state<string | null>(null);
  let catalogJob = $state(false);
  let catalogReturnState = $state<{
    instanceId: string;
    tab: ManagerTab;
  } | null>(null);
  let downloadName = $state('');
  let instanceSearch = $state('');
  let instanceSearchInput = $state<HTMLInputElement>();
  let catalogKind = $state<CatalogKind>('modpack');
  let catalogSource = $state<CatalogSource>('modrinth');
  let downloadProgress = $state<DownloadProgress | null>(null);
  let cancelRequested = $state(false);
  let processId = $state<number | null>(null);
  let gameStartedAt = $state<number | null>(null);
  let sessionSeconds = $state(0);
  let checkpointBusy = false;
  let playSession = $state<{
    id: string;
    instanceId: string;
    startedAt: number;
    initialSeconds: number;
    clockStartedAt: number;
  } | null>(null);
  let managedInstanceId = $state('');
  let managerTab = $state<ManagerTab>('console');
  let deleteRequest = $state<Instance>();
  let deletingInstanceId = $state('');
  let transferSourceId = $state('');
  let launchInstanceId = $state('');
  let launchError = $state('');
  let javaStatus = $state<JavaRuntimeStatus | null>(null);
  let javaSettingsInstance = $state<Instance | undefined>();
  let javaStatusRevision = 0;
  let modReports = $state.raw<Record<string, ModConflictReport>>({});
  const startupWork = new StartupWorkQueue(320);
  const startupReady = $derived(configReady && !setupVisible);
  $effect(() => {
    if (!native || !startupReady) return;
    const poll = () => void updates.poll(() => launcher.settings.autoUpdateLauncher &&
      !modal && !setupVisible && !running && !launching && !horizonRunning && !downloadJobId);
    untrack(poll);
    const timer = setInterval(poll, 60_000);
    return () => clearInterval(timer);
  });
  let presenceStarted = false;
  let windowHidden = $state(false);
  let launcherInBackground = $state(false);
  let horizonMode = $state(false);
  $effect(() => {
    startupWork.setPaused(
      !startupReady ||
        setupVisible ||
        windowHidden ||
        launcherInBackground ||
        modal !== null ||
        quickActionsOpen ||
        !!stopRequest ||
        libraryOrganizerOpen ||
        horizonMode ||
        horizonRunning ||
        running ||
        launching ||
        !!downloadJobId ||
        (visualSettings.developerMode &&
          visualSettings.developer.pauseBackgroundTasks)
    );
  });
  let consoleSessions = $state<Record<string, string>>({});
  let modalElement = $state<HTMLDialogElement>();
  let closingModal = $state(false);
  let closeModalTimer: ReturnType<typeof setTimeout> | undefined;
  let previouslyFocused: HTMLElement | null = null;
  let toastTimeout: ReturnType<typeof setTimeout>;
  type MinecraftExit = {
    pid: number;
    sessionId?: string;
    exitCode: number;
    stoppedByUser?: boolean;
    startedAt?: number;
    endedAt?: number;
    durationSeconds?: number;
    error?: string;
  };
  const pendingExits = new Map<number, MinecraftExit>();

  const instance = $derived<Instance | undefined>(getDesktopInstance(launcher));
  $effect(() => {
    if (!native || !configReady || setupVisible || windowHidden) return;
    if (
      !instance?.installation &&
      (!manualLaunchConfigured || instance?.rootDirectory)
    ) {
      javaStatus = null;
      return;
    }
    const request = javaRuntimeRequest(
      launcher.settings.javaPath,
      launcher.settings.gameDirectory,
      instance
    );
    const revision = ++javaStatusRevision;
    // Installation inspection and Java discovery both touch the installed files.
    // Share the queue so they cannot scan the same tree at the same time.
    startupWork.enqueue(
      'java-status',
      async () => {
        if (revision !== javaStatusRevision) return;
        const result = await native.GetJavaStatus(request);
        if (revision === javaStatusRevision) javaStatus = result;
      },
      { priority: true }
    );
    return () => {
      startupWork.cancel('java-status');
      javaStatusRevision++;
    };
  });
  const managedInstance = $derived<Instance | undefined>(
    launcher.instances.find((item) => item.id === managedInstanceId) ?? instance
  );
  const runningInstance = $derived<Instance | undefined>(
    launcher.instances.find((item) => item.id === launchInstanceId) ?? instance
  );
  const showLivePlaytime = $derived(
    !windowHidden &&
      !horizonMode &&
      !setupVisible &&
      !quickActionsOpen &&
      !libraryOrganizerOpen &&
      !stopRequest &&
      ((modal === null && instance?.id === playSession?.instanceId) ||
        (modal === 'manager' &&
          managerTab === 'activity' &&
          managedInstance?.id === playSession?.instanceId))
  );
  const liveRunningInstance = $derived(
    showLivePlaytime &&
      running &&
      playSession &&
      runningInstance?.id === playSession.instanceId
      ? previewPlaySession(runningInstance, playSession.id, sessionSeconds)
      : undefined
  );
  const displayInstance = $derived(
    liveRunningInstance?.id === instance?.id ? liveRunningInstance : instance
  );
  const displayManagedInstance = $derived(
    liveRunningInstance?.id === managedInstance?.id
      ? liveRunningInstance
      : managedInstance
  );
  $effect(() => {
    if (!running || !playSession || !showLivePlaytime) return;
    const update = () => {
      sessionSeconds = untrack(currentPlaySeconds);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  });
  $effect(() => {
    if (!running || !playSession) return;
    // Checkpoints continue while hidden. The exit event supplies the final duration.
    const timer = setInterval(() => checkpointPlaytime(), 15_000);
    const checkpointOnHide = () => {
      if (document.hidden) checkpointPlaytime();
    };
    document.addEventListener('visibilitychange', checkpointOnHide);
    window.addEventListener('beforeunload', checkpointPlaytime);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkpointOnHide);
      window.removeEventListener('beforeunload', checkpointPlaytime);
    };
  });
  const ACTIVE_ACCOUNT_CACHE_KEY = 'schema-active-account-preview-v1';
  function readCachedActiveAccount(): Account | undefined {
    if (
      typeof window === 'undefined' ||
      typeof window.localStorage === 'undefined'
    )
      return undefined;
    try {
      const raw = window.localStorage.getItem(ACTIVE_ACCOUNT_CACHE_KEY);
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Partial<Account>;
      if (
        !parsed ||
        typeof parsed.id !== 'string' ||
        typeof parsed.username !== 'string' ||
        (parsed.type !== 'microsoft' &&
          parsed.type !== 'elyby' &&
          parsed.type !== 'offline')
      )
        return undefined;
      return {
        id: parsed.id,
        username: parsed.username,
        type: parsed.type,
        uuid: typeof parsed.uuid === 'string' ? parsed.uuid : '',
      };
    } catch {
      return undefined;
    }
  }
  const cachedActiveAccount = readCachedActiveAccount();
  const activeAccount = $derived(
    (!configReady && cachedActiveAccount ? cachedActiveAccount : undefined) ??
      launcher.accounts.find(
        (account) => account.id === launcher.activeAccountId
      ) ??
      launcher.accounts[0]
  );
  $effect(() => {
    if (
      !configReady ||
      !activeAccount ||
      typeof window === 'undefined' ||
      typeof window.localStorage === 'undefined'
    )
      return;
    try {
      window.localStorage.setItem(
        ACTIVE_ACCOUNT_CACHE_KEY,
        JSON.stringify({
          id: activeAccount.id,
          username: activeAccount.username,
          type: activeAccount.type,
          uuid: activeAccount.uuid,
        })
      );
    } catch {
      // Ignore storage quota errors.
    }
  });
  const welcomeAccount = $derived(
    ((welcomeAccountMode === 'saved' || welcomeAccountMode === 'alternative') &&
    isAlternativeAccount(activeAccount)
      ? activeAccount
      : undefined) ??
      launcher.accounts.find(
        (account) =>
          account.id === welcomeMicrosoftAccountId &&
          account.type === 'microsoft'
      ) ??
      (activeAccount.type === 'microsoft' ? activeAccount : undefined) ??
      launcher.accounts.find((account) => account.type === 'microsoft') ??
      activeAccount
  );
  const manualLaunchConfigured = $derived(
    !!(
      launcher.settings.mainClass.trim() &&
      launcher.settings.classPath.trim() &&
      launcher.settings.gameDirectory.trim()
    )
  );
  const activeLocale = $derived(
    modal === 'settings' && !setupVisible
      ? settingsDraft.locale
      : launcher.settings.locale
  );
  // Welcome translates its own content; keep obscured desktop content stable
  // until setup is saved instead of updating every label behind the dialog.
  const welcomeText = $derived(createTranslator(setupLanguage));
  const languageOptions = locales.map((value) => ({
    value,
    label: languageNames[value],
  }));
  const t = $derived(createTranslator(activeLocale));
  const toolsText = $derived(minecraftToolsText(activeLocale));
  const newsText = $derived(createNewsTranslator(activeLocale));
  const passportText = $derived(
    createAdventurePassportTranslator(activeLocale)
  );
  const visualSettings = $derived(
    setupVisible
      ? welcomeSettingsDraft
      : modal === 'settings'
        ? settingsDraft
        : launcher.settings
  );
  const shellTheme = $derived(horizonMode ? 'dark' : visualSettings.theme);
  const sounds = new SoundRuntime(() => visualSettings.experience.sound);
  function playUiSound(
    event:
      | 'playClick'
      | 'gameStarted'
      | 'error'
      | 'profileSwitch'
      | 'welcomeComplete'
  ) {
    if (!visualSettings.experience.sound.enabled) return;
    void sounds.play(event);
  }
  $effect(() => {
    const sound = visualSettings.experience.sound;
    void sound.enabled;
    void sound.volume;
    void sound.theme;
    void sound.script;
    void sound.stylesheet;
    for (const clip of Object.values(sound.clips)) void clip;
    untrack(() => sounds.syncSettings());
  });
  const appearanceSync = new AppearanceSync(
    native,
    (error) => console.error('Native appearance:', error),
    180
  );
  const launcherStartedAt = Math.floor(Date.now() / 1000);
  let launchStartedAt = $state(launcherStartedAt);
  let horizonActivity = $state<HorizonPresenceContext | null>(null);
  let horizonPlayStartedAt = $state<number | null>(null);
  const horizonRunning = $derived(horizonActivity?.phase === 'playing');
  const activeHorizonPresence = $derived<HorizonPresenceContext | null>(
    running || launching
      ? null
      : horizonMode
        ? (horizonActivity ?? { phase: 'idle' })
        : horizonRunning
          ? horizonActivity
          : null
  );
  function handleHorizonActivityChange(next: HorizonPresenceContext | null) {
    if (
      next &&
      horizonActivity &&
      next.phase === horizonActivity.phase &&
      next.buildLabel === horizonActivity.buildLabel &&
      next.mcVersion === horizonActivity.mcVersion
    ) {
      return;
    }
    const wasPlaying = horizonActivity?.phase === 'playing';
    const isPlaying = next?.phase === 'playing';
    if (!wasPlaying && isPlaying) {
      horizonPlayStartedAt = Math.floor(Date.now() / 1000);
    } else if (wasPlaying && !isPlaying) {
      horizonPlayStartedAt = null;
    }
    horizonActivity = next;
  }
  const presence = new PresenceController(native, () => {});
  const presenceContext = $derived<PresenceContext>({
    phase: running ? 'playing' : launching ? 'launching' : 'launcher',
    instance: running || launching ? runningInstance : instance,
    horizon: activeHorizonPresence,
    locale: activeLocale,
    startedAt: running
      ? gameStartedAt ?? launchStartedAt
      : launching
        ? launchStartedAt
        : activeHorizonPresence?.phase === 'playing'
          ? horizonPlayStartedAt ?? launcherStartedAt
          : launcherStartedAt,
  });
  function copySettings(settings: Settings): Settings {
    return structuredClone($state.snapshot(settings));
  }
  function applyPreset(preset: SchemaPreset) {
    settingsDraft = {
      ...settingsDraft,
      ...JSON.parse(JSON.stringify(preset.appearance)),
    };
  }
  $effect(() => {
    if (configReady && !setupVisible) {
      const rpcActive =
        launcher.settings.discordRPCEnabled &&
        (running || horizonRunning || (!launcherInBackground && !windowHidden));
      const nextPresence = buildDiscordPresence(presenceContext, rpcActive);
      const startedAt = presenceContext.startedAt;
      if (!presenceStarted && !running && !launching && !horizonMode && !horizonRunning) {
        startupWork.enqueue('discord-rpc', async () => {
          presenceStarted = true;
          presence.update(nextPresence, startedAt);
        });
      } else {
        presenceStarted = true;
        startupWork.cancel('discord-rpc');
        presence.update(nextPresence, startedAt);
      }
    }
  });
  const persistence = new ConfigPersistence(
    native,
    undefined,
    (status, error) => {
      configStatus = status;
      if (error) console.error('Schema configuration:', error);
    },
    300,
    { immutableSnapshots: true }
  );
  function instanceName(item?: Instance) {
    return item
      ? translateInstanceName(item, activeLocale)
      : t('noSelectedInstance');
  }
  const instanceOptions = $derived(
    launcher.instances.map((item) => ({
      value: item.id,
      label: instanceName(item),
      description: `${item.loader}${item.loaderVersion ? ` ${item.loaderVersion}` : ''} · Minecraft ${item.version} · ${formatPlaytime(item.playtime?.totalSeconds ?? 0, activeLocale)}`,
      icon: getInstanceIcon(item),
      instance: item,
    }))
  );
  const instanceSearchIndex = $derived(
    createSelectSearchIndex(instanceOptions)
  );
  const filteredInstances = $derived(
    filterSelectOptionIndexes(
      instanceOptions,
      instanceSearch,
      instanceSearchIndex
    ).map((index) => launcher.instances[index])
  );
  const quickCommands = $derived<QuickAction[]>([
    ...launcher.instances.map((item) => ({
      id: `instance:${item.id}`,
      label: instanceName(item),
      description: `${item.loader} · Minecraft ${item.version}`,
      group: t('quickActionsGroupInstances'),
      keywords: t('quickActionsSwitchInstance', { name: instanceName(item) }),
      run: () => {
        selectInstance(item.id);
      },
    })),
    {
      id: 'settings',
      label: t('settings'),
      group: t('quickActionsGroupActions'),
      run: () => openSettings(),
    },
    {
      id: 'appearance',
      label: t('settingsLook'),
      group: t('quickActionsGroupActions'),
      run: () => openSettings('appearance'),
    },
    {
      id: 'optimization',
      label: t('autoTuneTitle'),
      description: t('autoTuneHelp'),
      group: t('quickActionsGroupActions'),
      run: () => openSettings('optimization'),
    },
    {
      id: 'developer',
      label: t('developerTitle'),
      description: t('developerShortcutLabel'),
      keywords: 'developer debug diagnostics разработчик отладка',
      group: t('quickActionsGroupActions'),
      run: () => openSettings('developer'),
    },
    {
      id: 'catalog',
      label: t('browseContent'),
      group: t('quickActionsGroupActions'),
      run: () => openModal('catalog'),
    },
    {
      id: 'instances',
      label: t('manageInstances'),
      group: t('quickActionsGroupActions'),
      run: () => openModal('instances'),
    },
    ...(instance
      ? [
          {
            id: 'console',
            label: t('gameConsole'),
            group: t('quickActionsGroupActions'),
            run: () =>
              openInstanceManager(running ? runningInstance : instance),
          },
          {
            id: 'activity',
            label: t('playtimeOpenDetails'),
            group: t('quickActionsGroupActions'),
            run: () => openInstanceManager(instance, 'activity'),
          },
          {
            id: 'passport',
            label: passportText('title'),
            description: passportText('commandDescription'),
            group: t('quickActionsGroupActions'),
            run: () => openInstanceManager(instance, 'passport'),
          },
          {
            id: 'worlds',
            label: t('worldBackupsQuickAction'),
            description: t('worldBackupsQuickHelp'),
            group: t('quickActionsGroupActions'),
            run: () => openInstanceManager(instance, 'worlds'),
          },
        ]
      : []),
    {
      id: 'widgets',
      label: t('pluginWidgets'),
      group: t('quickActionsGroupActions'),
      run: editPlugins,
    },
    {
      id: 'news',
      label: newsText('title'),
      description: newsText('quickActionDescription'),
      keywords:
        'news minecraft updates changelog snapshots launcher новости майнкрафт снапшоты обновления',
      group: t('quickActionsGroupActions'),
      run: () => openModal('news'),
    },
    {
      id: 'skins',
      label: t('skinsTitle'),
      group: t('quickActionsGroupActions'),
      run: () => openModal('skins'),
    },
    {
      id: 'help',
      label: t('aboutSchema'),
      group: t('quickActionsGroupActions'),
      run: () => openModal('help'),
    },
    {
      id: 'tools',
      label: toolsText('title'),
      description: `${toolsText('portals')} · ${toolsText('compare')} · ${toolsText('preflight')} · ${toolsText('resources')} · ${toolsText('chunks')}`,
      keywords: 'portal nether compare mods check java resources stacks shulker chunks coordinates порталы незер сравнение модов проверка ресурсы стаки шалкеры чанки координаты',
      group: t('quickActionsGroupActions'),
      run: () => openModal('tools'),
    },
  ]);
  async function setQuickActionsOpen(open: boolean) {
    const request = ++quickActionsRequest;
    if (!open) {
      quickActionsLoading = false;
      quickActionsOpen = false;
      return;
    }
    if (QuickActions) {
      quickActionsOpen = true;
      return;
    }
    const trigger = document.activeElement;
    quickActionsLoading = true;
    try {
      const module = await panelLoaders.quickActions();
      if (request !== quickActionsRequest) return;
      QuickActions = module.default;
      if (
        configReady &&
        !setupVisible &&
        !document.querySelector('dialog[open]') &&
        document.activeElement === trigger
      )
        quickActionsOpen = true;
    } catch {
      if (request === quickActionsRequest)
        notify(t('interfaceLoadFailed'), true);
    } finally {
      if (request === quickActionsRequest) quickActionsLoading = false;
    }
  }
  function quickActionsShortcut(event: KeyboardEvent) {
    if (
      suppressBrowserShortcuts(event, () => {
        if (!setupVisible && !modal && configReady) {
          document.querySelector<HTMLInputElement>('.desktop-search input')?.focus();
        }
      })
    )
      return;
    if (quickActionsLoading && event.key === 'Escape') {
      event.preventDefault();
      void setQuickActionsOpen(false);
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const editable =
      !!target?.closest(
        'input,textarea,select,[contenteditable]:not([contenteditable="false"])'
      ) ||
      (target instanceof HTMLElement && target.isContentEditable);
    if (
      isDeveloperShortcut(event, {
        blocked:
          !configReady ||
          setupVisible ||
          settingsSaving ||
          libraryOrganizerOpen ||
          (!!modal && modal !== 'settings'),
        editable,
      })
    ) {
      event.preventDefault();
      void setQuickActionsOpen(false);
      if (modal === 'settings') {
        settingsTab = 'developer';
        settingsContent?.scrollTo({ top: 0 });
      } else {
        openSettings('developer');
      }
      return;
    }
    const decision = getQuickActionShortcut(event, {
      open: quickActionsOpen || quickActionsLoading,
      blocked:
        !configReady ||
        setupVisible ||
        !!document.querySelector('dialog[open]:not(.quick-actions)'),
    });
    if (!decision) return;
    event.preventDefault();
    if (decision !== 'consume') void setQuickActionsOpen(decision === 'open');
  }
  const memoryFormatter = $derived(
    new Intl.NumberFormat(activeLocale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })
  );
  function memoryAmount(memoryMB: number) {
    return memoryFormatter.format(memoryMB / 1024);
  }
  $effect(() => {
    document.documentElement.lang = activeLocale;
  });

  $effect(() => {
    if (configReady && !setupVisible && !settingsSaving) {
      const snapshot = autosaveSnapshot.current;
      if (snapshot !== lastScheduledSnapshot) {
        lastScheduledSnapshot = snapshot;
        untrack(() => persistence.schedule(snapshot));
      }
    }
  });
  $effect(() => {
    const selection = {
      version: instanceDraft.version,
      loader: instanceDraft.loader,
      loaderVersion: instanceDraft.loaderVersion,
    };
    if (
      configReady &&
      (launcher.versionSelection.version !== selection.version ||
        launcher.versionSelection.loader !== selection.loader ||
        launcher.versionSelection.loaderVersion !== selection.loaderVersion)
    ) {
      launcher.versionSelection = selection;
    }
  });
  $effect(() => {
    if (!modal) return;
    if (modalElement && !modalElement.open) {
      modalElement.showModal();
      return;
    }
    void tick().then(() => {
      if (modal && modalElement && !modalElement.open) modalElement.showModal();
    });
  });
  $effect(() => {
    if (
      stopRequest &&
      (!running ||
        stopping ||
        launchInstanceId !== stopRequest.instanceId ||
        processId !== stopRequest.pid ||
        consoleSessions[stopRequest.instanceId] !== stopRequest.sessionId)
    )
      stopRequest = null;
  });

  $effect(() => {
    if (!native || !configReady) return;
    const request = {
      theme: visualSettings.theme,
      locale: setupVisible ? setupLanguage : activeLocale,
      accentColor: sanitizeColor(visualSettings.accentColor),
      windowControlStyle: visualSettings.interfaceAppearance.windowControlStyle,
    };
    untrack(() => appearanceSync.update(request));
  });

  async function initializeConfig() {
    try {
      const loaded = await persistence.load();
      launcher = loaded.state;
      instanceDraft = {
        name: '',
        icon: getInstanceIcon(launcher.versionSelection),
        ...launcher.versionSelection,
      };
      configPath = loaded.path;
      if (shouldShowWelcomeOnLaunch(loaded.firstRun, launcher.settings))
        prepareWelcome(launcher.settings, loaded.firstRun);
      if (setupVisible) {
        await Promise.all([
          panelLoaders.welcome().catch(() => {}),
          native?.SetWelcomeWindow(true),
        ]);
      }
      lastScheduledSnapshot = autosaveSnapshot.current;
      configReady = true;
      configLoadError = false;
      if (!setupVisible) {
        refreshInstallations();
        startupWork.enqueue('artwork', restoreCatalogArtwork);
      }
      if (loaded.recovered) notify(t('configRestored'));
    } catch (error) {
      configLoadError = true;
      notify(t('configLoadFailed'), true);
    }
  }

  function prepareWelcome(settings: Settings, firstRun = false) {
    panelLoaders.welcome.preload();
    setupLanguage = settings.locale;
    setupReopened = !firstRun;
    setupFailed = false;
    welcomeAccountMode = firstRun
      ? 'microsoft'
      : initialWelcomeAccountMode(launcher.accounts, launcher.activeAccountId);
    const savedAccount = launcher.accounts.find(
      (account) => account.id === launcher.activeAccountId
    );
    welcomeMicrosoftAccountId =
      (savedAccount?.type === 'microsoft'
        ? savedAccount.id
        : launcher.accounts.find((account) => account.type === 'microsoft')
            ?.id) ?? '';
    welcomeSettingsDraft = {
      ...copySettings(settings),
      username:
        (welcomeAccountMode === 'saved' ? savedAccount?.username : undefined) ??
        (savedAccount?.type === 'offline'
          ? settings.username
          : launcher.accounts.find((account) => account.type === 'offline')
              ?.username) ??
        'Player',
    };
    setupVisible = true;
  }

  async function reopenWelcome() {
    if (settingsSaving || closingModal) return;
    prepareWelcome(settingsDraft);
    modalElement?.close();
    modal = null;
    previouslyFocused = null;
    settingsDraft = createDefaultState().settings;
    setupSaving = true;
    try {
      await native?.SetWelcomeWindow(true);
    } finally {
      setupSaving = false;
    }
  }

  async function cancelWelcome() {
    if (setupSaving) return;
    setupSaving = true;
    try {
      await native?.SetWelcomeWindow(false);
    } finally {
      setupSaving = false;
    }
    setupVisible = false;
    setupReopened = false;
    welcomeSettingsDraft = createDefaultState().settings;
    tick().then(() =>
      document.querySelector<HTMLInputElement>('.desktop-search input')?.focus()
    );
  }

  async function completeSetup() {
    if (setupSaving) return;
    sounds.prepare();
    setupSaving = true;
    setupFailed = false;
    try {
      await tick();
      await yieldToPaint();
      const previousSnapshot = autosaveSnapshot.current;
      const state = createWelcomeState(launcher, {
        settings: welcomeSettingsDraft,
        locale: setupLanguage,
        accountMode: welcomeAccountMode,
        accountId: welcomeAccount.id,
      });
      await persistence.completeOnboarding(
        autosaveSnapshot.withChanges({
          accounts: state.accounts,
          activeAccountId: state.activeAccountId,
          settings: state.settings,
        })
      );
      // Only acknowledge the saved snapshot when nothing changed during I/O.
      // Otherwise normal autosave must persist those intervening edits.
      const unchangedDuringSave = autosaveSnapshot.current === previousSnapshot;
      // Preserve the workspace collections while committing only setup changes.
      launcher.accounts = state.accounts;
      launcher.activeAccountId = state.activeAccountId;
      launcher.settings = state.settings;
      if (unchangedDuringSave) lastScheduledSnapshot = autosaveSnapshot.current;
      // Finish saving before replacing setup with the desktop.
      await tick();
      await yieldToPaint();
      setupClosing = true;
      await tick();
      if (
        !document.hidden &&
        !(
          state.settings.developerMode &&
          state.settings.developer.disableAnimations
        ) &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        await new Promise<void>((resolve) => setTimeout(resolve, 160));
      await native?.SetWelcomeWindow(false);
      setupVisible = false;
      setupReopened = false;
      welcomeSettingsDraft = createDefaultState().settings;
      playUiSound('welcomeComplete');
      // Let the desktop paint before preparing background jobs.
      await tick();
      await yieldToPaint();
      refreshInstallations();
      startupWork.enqueue('artwork', restoreCatalogArtwork);
    } catch {
      setupFailed = true;
    } finally {
      setupClosing = false;
      setupSaving = false;
    }
  }

  function selectWelcomeAccount(account: Account) {
    if (account.type !== 'microsoft' && !isAlternativeAccount(account)) return;
    launcher.accounts = [
      ...launcher.accounts.filter((item) => item.id !== account.id),
      { ...account },
    ];
    launcher.activeAccountId = account.id;
    launcher.settings.username = account.username;
    if (account.type === 'microsoft') welcomeMicrosoftAccountId = account.id;
  }

  async function persistNow() {
    if (settingsSaving) return;
    persistence.schedule(autosaveSnapshot.current);
    try {
      await persistence.flush();
    } catch {
      notify(t('configSaveFailed'), true);
    }
  }

  function hasFullCatalogIcon(iconURL?: string): boolean {
    const normalized = catalogIconURL(iconURL);
    return Boolean(normalized) && !isThumbnailCatalogIcon(normalized);
  }
  const artworkLookups = new Set<string>();
  async function restoreCatalogArtwork() {
    // Prefer saved project IDs; older installs only persisted a title and
    // description, so their identity is recovered from exact catalog matches.
    const candidates = $state
      .snapshot(launcher.instances)
      .filter(
        (item) =>
          !artworkLookups.has(item.id) &&
          !hasFullCatalogIcon(item.catalog?.iconURL) &&
          (item.catalog ||
            (!!item.installation &&
              !!item.description &&
              item.description !== 'Your custom instance'))
      );
    if (!candidates.length) return;
    const sources: ('modrinth' | 'curseforge')[] = ['modrinth'];
    if (native && candidates.some((item) => !item.catalog)) {
      try {
        if ((await native.GetIntegrationStatus()).curseForgeConfigured)
          sources.push('curseforge');
      } catch {
        /* The public Modrinth catalog remains available. */
      }
    }
    let cursor = 0;
    let changedArtwork = false;
    const lookup = async () => {
      while (cursor < candidates.length) {
        const item = candidates[cursor++];
        if (artworkLookups.has(item.id)) continue;
        artworkLookups.add(item.id);
        if (item.catalog) {
          const savedCatalog = item.catalog;
          try {
            const project = await projectDetails(
              savedCatalog.source,
              savedCatalog.projectId,
              native
            );
            const artwork = projectArtwork(project);
            if (
              project.kind !== 'modpack' ||
              artwork.source !== savedCatalog.source ||
              artwork.projectId !== savedCatalog.projectId ||
              !artwork.iconURL
            )
              continue;
            let changed = false;
            launcher.instances = launcher.instances.map((current) => {
              const catalog = current.catalog;
              const currentIcon = catalog ? catalogIconURL(catalog.iconURL) : '';
              if (
                current.id !== item.id ||
                !catalog ||
                catalog.source !== savedCatalog.source ||
                catalog.projectId !== savedCatalog.projectId ||
                hasFullCatalogIcon(catalog.iconURL) ||
                currentIcon === artwork.iconURL
              )
                return current;
              changed = true;
              return {
                ...current,
                catalog: { ...catalog, iconURL: artwork.iconURL },
              };
            });
            changedArtwork ||= changed;
          } catch {
            /* Keep the selected block icon when details are unavailable. */
          }
          continue;
        }
        for (const source of sources) {
          try {
            const result = await searchProjects(
              {
                source,
                kind: 'modpack',
                query: item.name,
                gameVersion: '',
                loader: '',
                offset: 0,
                limit: 20,
              },
              native
            );
            const project = matchLegacyPack(item.name, result.projects);
            if (!project) continue;
            launcher.instances = launcher.instances.map((current) =>
              current.id === item.id &&
              !current.catalog &&
              current.name === item.name
                ? { ...current, catalog: projectArtwork(project) }
                : current
            );
            changedArtwork = true;
            break;
          } catch {
            /* An offline catalog leaves the selected block icon intact. */
          }
        }
      }
    };
    await Promise.all([lookup(), lookup()]);
    if (changedArtwork) await persistNow();
  }

  function exportConfiguration() {
    const blob = new Blob([serializeConfig(launcher)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'schema.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importConfiguration(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    if (running || launching || downloadJobId) {
      input.value = '';
      notify(t('installErrorBusy'));
      return;
    }
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('config.tooLarge');
      await restoreConfiguration(await file.text());
      if (configStatus === 'saved') notify(t('configImportSuccess'));
    } catch {
      formError = t('importInvalid');
    } finally {
      input.value = '';
    }
  }

  async function restoreConfiguration(document: string) {
    if (running || launching || downloadJobId || settingsSaving) throw new Error('config.busy');
    const next = parseConfig(document);
    const previous = autosaveSnapshot.current;
    settingsSaving = true;
    try {
      persistence.schedule(next);
      await persistence.flush();
      launcher = next;
      instanceDraft = { name: '', icon: getInstanceIcon(next.versionSelection), ...next.versionSelection };
      settingsDraft = copySettings(next.settings);
      closeModal();
      refreshInstallations();
      artworkLookups.clear();
      startupWork.enqueue('artwork', restoreCatalogArtwork);
    } catch (error) {
      persistence.schedule(previous);
      throw error;
    } finally { settingsSaving = false; }
  }

  onMount(() => {
    return installExternalLinkRouting(document, native ? openExternalURL : undefined);
  });

  onMount(() => {
    const updateVisibility = () => (windowHidden = document.hidden);
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    void initializeConfig();
    const unsubscribe = listenDesktopEvent<MinecraftExit>(
      'minecraft:exit',
      (data) => {
        if (
          data.pid === processId &&
          (!data.sessionId || data.sessionId === playSession?.id)
        )
          handleExit(data);
        else if (launching) pendingExits.set(data.pid, data);
      }
    );
    const unsubscribeDownloads = listenDesktopEvent<DownloadProgress>(
      'minecraft:download',
      (progress) => {
        if (progress.instanceId === downloadJobId) downloadProgress = progress;
      }
    );
    const unsubscribeCatalog = listenDesktopEvent<DownloadProgress>(
      'catalog:download',
      (progress) => {
        if (catalogJob && progress.instanceId === downloadJobId)
          downloadProgress = progress;
      }
    );
    const unsubscribeBackground = listenDesktopEvent<boolean>(
      'launcher:background',
      (inBg) => {
        launcherInBackground = inBg;
      }
    );
    const unsubscribeWidgetStudio = listenDesktopEvent<{
      title: string;
      content: string;
      reply: string;
    }>('widget-studio:add', async (payload) => {
      if (!/^widget-studio:result:[a-f0-9]{32}$/.test(payload.reply)) return;
      let error: string | null = null;
      try {
        await addCustomSchemaWidget(payload.title, payload.content);
      } catch (reason) {
        error = reason instanceof Error ? reason.message : String(reason);
      }
      await emit(payload.reply, error).catch((reason) => {
        console.error('Widget save confirmation:', reason);
      });
    });
    const unsubscribeHorizonExit = listenDesktopEvent<{ action: string }>(
      'horizon:exit',
      (payload) => {
        if (!horizonMode && payload.action === 'play') {
          horizonActivity = null;
          horizonPlayStartedAt = null;
        }
      }
    );
    return () => {
      unsubscribe?.();
      unsubscribeDownloads?.();
      unsubscribeCatalog?.();
      unsubscribeBackground?.();
      unsubscribeWidgetStudio?.();
      unsubscribeHorizonExit?.();
      clearTimeout(toastTimeout);
      clearTimeout(closeModalTimer);
      document.removeEventListener('visibilitychange', updateVisibility);
      startupWork.dispose();
      checkpointPlaytime();
      persistence.dispose();
      sounds.dispose();
      presence.dispose();
      appearanceSync.dispose();
    };
  });

  function currentPlaySeconds() {
    if (!playSession) return 0;
    return Math.max(
      sessionSeconds,
      Math.floor(
        playSession.initialSeconds +
          Math.max(0, performance.now() - playSession.clockStartedAt) / 1000
      )
    );
  }

  async function checkpointPlaytime() {
    if (!running || !playSession || !configReady || checkpointBusy) return;
    const target = playSession;
    checkpointBusy = true;
    try {
      // Ask for timing without downloading log entries. Java may already have
      // exited even if its exit event has not reached the WebView yet.
      const snapshot = await native?.GetGameConsole(
        target.id,
        Number.MAX_SAFE_INTEGER
      );
      if (!running || playSession?.id !== target.id) return;
      if (snapshot && !snapshot.running) {
        handleExit({
          exitCode: snapshot.exitCode ?? 0,
          stoppedByUser: snapshot.stoppedByUser,
          startedAt: snapshot.startedAt,
          endedAt: snapshot.endedAt,
          durationSeconds: snapshot.durationSeconds,
        });
        return;
      }
      const elapsed = snapshot?.durationSeconds ?? currentPlaySeconds();
      sessionSeconds = Math.max(0, elapsed);
      playSession = {
        ...target,
        initialSeconds: sessionSeconds,
        clockStartedAt: performance.now(),
      };
      launcher = recordPlaySession(
        launcher,
        target.instanceId,
        target.id,
        target.startedAt,
        sessionSeconds
      );
      await persistNow();
    } catch (error) {
      console.error('Playtime checkpoint:', error);
    } finally {
      checkpointBusy = false;
    }
  }

  function handleExit(
    data: Pick<
      MinecraftExit,
      'exitCode' | 'stoppedByUser' | 'startedAt' | 'endedAt' | 'durationSeconds'
    >
  ) {
    const stoppedByUser = data.stoppedByUser || stopping;
    if (playSession) {
      const elapsed =
        typeof data.durationSeconds === 'number' &&
        Number.isFinite(data.durationSeconds)
          ? data.durationSeconds
          : currentPlaySeconds();
      launcher = recordPlaySession(
        launcher,
        playSession.instanceId,
        playSession.id,
        data.startedAt || playSession.startedAt,
        elapsed,
        data.endedAt || Date.now(),
        stoppedByUser ? 'stopped' : data.exitCode === 0 ? 'closed' : 'crashed'
      );
      playSession = null;
      void persistNow();
    }
    running = false;
    stopping = false;
    processId = null;
    gameStartedAt = null;
    sessionSeconds = 0;
    notify(
      stoppedByUser
        ? t('minecraftStopped')
        : data.exitCode === 0
          ? t('minecraftClosed')
          : t('minecraftExited', { code: data.exitCode }),
      !stoppedByUser && data.exitCode !== 0
    );
    if (launcher.settings.closeLauncherAfterLaunch) {
      void native?.ShowLauncher?.();
    }
  }

  function stopMinecraft() {
    const sessionId = consoleSessions[launchInstanceId];
    if (!native || !running || stopping || !sessionId || stopRequest) return;
    stopRequest = { instanceId: launchInstanceId, sessionId, pid: processId };
  }

  async function confirmStopMinecraft() {
    const request = stopRequest;
    stopRequest = null;
    if (
      !request ||
      !native ||
      !running ||
      stopping ||
      launchInstanceId !== request.instanceId ||
      processId !== request.pid ||
      consoleSessions[request.instanceId] !== request.sessionId
    )
      return;
    const sessionId = request.sessionId;
    const targetPid = processId;
    const isCurrentSession = () =>
      running &&
      processId === targetPid &&
      launchInstanceId === request.instanceId &&
      consoleSessions[request.instanceId] === sessionId;
    stopping = true;
    try {
      await native.StopMinecraft(sessionId);
      // The exit event may already have fired; reconcile without showing a
      // second notification or marking a still-running process as stopped.
      const snapshot = await native
        .GetGameConsole(sessionId, 0)
        .catch(() => null);
      if (isCurrentSession() && snapshot && !snapshot.running)
        handleExit({
          exitCode: snapshot.exitCode ?? 0,
          stoppedByUser: snapshot.stoppedByUser,
          startedAt: snapshot.startedAt,
          endedAt: snapshot.endedAt,
          durationSeconds: snapshot.durationSeconds,
        });
    } catch {
      if (isCurrentSession()) {
        stopping = false;
        notify(t('minecraftStopFailed'), true);
      }
    }
  }

  function notify(message: string, error = false) {
    if (error) playUiSound('error');
    clearTimeout(toastTimeout);
    toast = message;
    toastTimeout = setTimeout(() => (toast = ''), 6000);
  }

  function openModal(next: typeof modal) {
    clearTimeout(closeModalTimer);
    closingModal = false;
    if (!modal) previouslyFocused = document.activeElement as HTMLElement;
    formError = '';
    if (next === 'instances') instanceSearch = '';
    else if (next === 'instance') panelLoaders.instance.preload();
    else if (next === 'catalog') panelLoaders.catalog.preload();
    else if (next === 'account') panelLoaders.account.preload();
    else if (next === 'news') panelLoaders.news.preload();
    else if (next === 'skins') panelLoaders.skins.preload();
    else if (next === 'tools') panelLoaders.minecraftTools.preload();
    modal = next;
  }

  function closeModal() {
    if (closingModal) return;
    const finish = () => {
      modalElement?.close();
      if (modal === 'catalog' && catalogReturnState) {
        const returnTarget = catalogReturnState;
        catalogReturnState = null;
        const targetInstance = launcher.instances.find(
          (item) => item.id === returnTarget.instanceId
        );
        if (targetInstance) {
          openInstanceManager(targetInstance, returnTarget.tab);
          closingModal = false;
          return;
        }
      }
      modal = null;
      settingsDraft = createDefaultState().settings;
      closingModal = false;
      previouslyFocused?.focus();
      // The origin may belong to a panel that was unmounted on modal changes.
      // Do not keep that detached DOM tree alive after restoring focus.
      previouslyFocused = null;
    };
    if (
      (visualSettings.developerMode &&
        visualSettings.developer.disableAnimations) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      finish();
    } else {
      closingModal = true;
      closeModalTimer = setTimeout(finish, 160);
    }
  }

  function addInstance(categoryId = '', versionOverride = '') {
    instanceDraftCategoryId = launcher.library.categories.some(
      (category) => category.id === categoryId
    )
      ? categoryId
      : '';
    const selection = versionOverride
      ? {
          version: versionOverride,
          loader: 'Vanilla' as const,
          loaderVersion: '',
        }
      : launcher.versionSelection;
    instanceDraft = {
      name: '',
      icon: getInstanceIcon(selection),
      ...selection,
    };
    openModal('instance');
  }

  function saveInstance(draft = instanceDraft, install = false) {
    if (closingModal) return;
    const version = draft.version.trim();
    if (!version) {
      formError = t('versionRequired');
      return;
    }
    const next: Instance = {
      id: crypto.randomUUID(),
      name: draft.name.trim() || `${draft.loader} ${version}`,
      version,
      loader: draft.loader,
      loaderVersion: draft.loaderVersion,
      description: 'Your custom instance',
      icon: getInstanceIcon(draft),
      iconImage: draft.iconImage,
      useCatalogIcon: draft.useCatalogIcon,
      ...(launcher.library.categories.some(
        (category) => category.id === instanceDraftCategoryId
      )
        ? { categoryId: instanceDraftCategoryId }
        : {}),
    };
    launcher = saveInstanceWithIcon(launcher, next);
    selectInstance(next.id);
    closeModal();
    void persistNow();
    if (install) void installInstance(next);
    notify(
      t('instanceAddedStandalone', {
        instance: instanceName(next),
      })
    );
  }

  function selectInstance(id: string) {
    if (
      instance?.id === id ||
      !launcher.instances.some((item) => item.id === id)
    )
      return;
    launcher = selectDesktopInstance(launcher, id);
    if (configReady && !setupVisible) playUiSound('profileSwitch');
  }

  function openInstanceManager(item = instance, tab: ManagerTab = 'console') {
    if (!item) return;
    InstanceManager ??= panelLoaders.manager.peek()?.default;
    panelLoaders.manager.preload();
    if (tab === 'mods' || tab === 'resourcepacks' || tab === 'shaderpacks')
      panelLoaders.managerContent.preload();
    else if (tab === 'version') panelLoaders.instance.preload();
    else if (tab === 'passport') panelLoaders.managerPassport.preload();
    else if (tab === 'activity') panelLoaders.managerActivity.preload();
    else if (tab === 'worlds') panelLoaders.managerWorlds.preload();
    managedInstanceId = item.id;
    managerTab = tab;
    openModal('manager');
  }

  async function applyInstanceVersion(draft: InstallerDraft) {
    if (running || launching || downloadJobId || !managedInstance) return;
    const previous = $state.snapshot(managedInstance);
    const next = updateInstanceDefinition(previous, draft);
    launcher = saveInstanceWithIcon(launcher, next);
    await persistNow();
    notify(t('managerVersionSaved'));
  }

  async function applyModpackTransfer(request: InstallRequest, token: string) {
    if (!native || !managedInstance || running || launching || downloadJobId) return;
    const source = $state.snapshot(managedInstance);
    const name = `${source.name} · ${request.version}`;
    transferSourceId = source.id;
    downloadJobId = request.instanceId;
    downloadName = name;
    downloadProgress = null;
    catalogJob = false;
    cancelRequested = false;
    try {
      const installation = await native.ApplyModpackTransfer(token);
      const next: Instance = {
        id: installation.instanceId,
        name,
        version: installation.version,
        loader: installation.loader,
        loaderVersion: installation.loaderVersion,
        rootDirectory: installation.rootDirectory,
        description: source.description,
        icon: source.icon,
        iconImage: source.iconImage,
        categoryId: source.categoryId,
        installation,
      };
      launcher = saveInstanceWithIcon(launcher, next);
      selectInstance(next.id);
      await persistNow();
      if (modal === 'manager' && managedInstanceId === source.id)
        openInstanceManager(next, 'mods');
      notify(t('downloadReady'));
    } catch (error) {
      const key = installErrorKey(error);
      const prefix = transferText(activeLocale)('applyError');
      notify(`${prefix} · ${t(key)}`, true);
    } finally {
      transferSourceId = '';
      downloadJobId = null;
      downloadName = '';
      downloadProgress = null;
      cancelRequested = false;
    }
  }

  function browseManagedMods(kind?: InstanceContentKind) {
    if (!managedInstance) return;
    const targetTab: ManagerTab =
      kind === 'resourcepacks'
        ? 'resourcepacks'
        : kind === 'shaderpacks'
          ? 'shaderpacks'
          : 'mods';
    catalogReturnState = {
      instanceId: managedInstance.id,
      tab: targetTab,
    };
    selectInstance(managedInstance.id);
    if (kind === 'resourcepacks') {
      catalogKind = 'resourcepack';
    } else if (kind === 'shaderpacks') {
      catalogKind = 'shader';
    } else {
      catalogKind = 'mod';
    }
    openModal('catalog');
  }

  let installationRefreshRevision = 0;
  function refreshInstallations() {
    if (!native) return;
    const revision = ++installationRefreshRevision;
    const selectedId = instance?.id;
    const items = $state
      .snapshot(launcher.instances)
      .sort(
        (left, right) =>
          Number(right.id === selectedId) - Number(left.id === selectedId)
      );
    for (const item of items) {
      const root = getInstanceRoot(item, launcher.settings.gameDirectory);
      startupWork.enqueue(`installation:${item.id}`, async () => {
        if (
          revision !== installationRefreshRevision ||
          item.id === downloadJobId
        )
          return;
        const result = await native.GetInstalledInstance(item.id, root);
        if (
          revision !== installationRefreshRevision ||
          item.id === downloadJobId
        )
          return;
        let changed = false;
        const instances = launcher.instances.map((current) => {
          const next = applyInstallationInspection(
            current,
            item,
            root,
            launcher.settings.gameDirectory,
            result
          );
          if (next !== current) changed = true;
          return next;
        });
        if (changed) launcher.instances = instances;
      });
    }
  }

  async function installInstance(item: Instance, replaceDefinition = false) {
    if (item.id === deletingInstanceId) return;
    if (!native) {
      notify(t('downloadDesktopOnly'));
      return;
    }
    if (downloadJobId) {
      notify(t('installErrorBusy'));
      return;
    }
    if (running || launching) return;
    const originalAppearance = launcher.instances.find(
      (current) => current.id === item.id
    );
    const originalIcon = originalAppearance?.icon;
    downloadJobId = item.id;
    catalogJob = false;
    downloadName = instanceName(item);
    cancelRequested = false;
    downloadProgress = {
      instanceId: item.id,
      phase: 'metadata',
      downloadedBytes: 0,
      totalBytes: 0,
      completedFiles: 0,
      totalFiles: 0,
      percent: 0,
    };
    try {
      const result = await native.InstallInstance({
        instanceId: item.id,
        version: item.version,
        loader: item.loader,
        loaderVersion: item.loaderVersion || '',
        gameDirectory: getInstanceRoot(item, launcher.settings.gameDirectory),
        javaPath: launcher.settings.javaPath.trim(),
      });
      const current = launcher.instances.find((entry) => entry.id === item.id);
      if (current)
        launcher = saveInstanceWithIcon(
          launcher,
          applyCompletedInstallation(
            current,
            item,
            result,
            replaceDefinition,
            originalIcon,
            originalAppearance
          )
        );
      await persistNow();
      notify(t('downloadReady'));
    } catch (error) {
      const key = installErrorKey(error);
      if (
        key === 'installErrorJavaMissing' ||
        key === 'installErrorJavaVersion'
      )
        openSettings('advanced', javaRecoveryTarget(item, replaceDefinition));
      notify(t(key), true);
    } finally {
      downloadJobId = null;
      downloadName = '';
      downloadProgress = null;
      cancelRequested = false;
    }
  }

  async function cancelDownload() {
    if (!native || !downloadJobId || cancelRequested) return;
    cancelRequested = true;
    try {
      if (catalogJob) await native.CancelCatalogInstall(downloadJobId);
      else await native.CancelInstall(downloadJobId);
    } catch (error) {
      cancelRequested = false;
      notify(t(installErrorKey(error)), true);
    }
  }

  function removeInstance(id: string) {
    if ((running || launching) && id === launchInstanceId) return;
    if (id === downloadJobId || deletingInstanceId) return;
    deleteRequest = launcher.instances.find((item) => item.id === id);
  }

  async function confirmRemoveInstance() {
    const item = deleteRequest;
    deleteRequest = undefined;
    if (!item || deletingInstanceId || item.id === downloadJobId ||
      ((running || launching) && item.id === launchInstanceId)) return;
    const id = item.id;
    deletingInstanceId = id;
    try {
      if (native) await native.DeleteManagedInstance(id, getInstanceRoot(item, launcher.settings.gameDirectory));
    } catch (error) {
      const key = installErrorKey(error);
      notify(t(key === 'installErrorBusy' ? key : 'instanceDeleteFailed'), true);
      return;
    } finally {
      deletingInstanceId = '';
    }
    launcher = withoutInstance(launcher, id);
    modReports = cacheModConflictReport(modReports, id, null);
    if (managedInstanceId === id && modal === 'manager') closeModal();
    void persistNow();
    notify(t(native ? 'instanceDeleted' : 'instanceRemoved'));
  }

  function editPlugins() {
    openModal('plugins');
  }

  function toggleWidget(id: WidgetId) {
    launcher.widgets = launcher.widgets.includes(id)
      ? launcher.widgets.filter((w) => w !== id)
      : [...launcher.widgets, id];
  }

  async function addCustomSchemaWidget(rawTitle: string, content: string) {
    const [{ compileSchemaWidget }, { STUDIO_I18N }] = await Promise.all([
      import('./lib/schema-xaml'),
      import('./lib/widget-studio.i18n'),
    ]);
    if (!configReady || setupVisible || settingsSaving) {
      throw new Error(STUDIO_I18N[activeLocale].addFailed);
    }
    const existing = launcher.widgetData.customWidgets ?? [];
    if (existing.length >= MAX_CUSTOM_WIDGETS) {
      throw new Error(STUDIO_I18N[activeLocale].limitReached);
    }
    const compiled = compileSchemaWidget(content);
    if (!compiled.ok) {
      const { line, column, message } = compiled.error;
      throw new Error(line ? `${line}:${column ?? 1} — ${message}` : message);
    }
    const title = (rawTitle || compiled.widget.title).trim().slice(0, 60);
    const id: WidgetId = `custom-schema-${crypto.randomUUID()}`;
    launcher.widgetData = {
      ...launcher.widgetData,
      customWidgets: [
        ...existing,
        {
          id,
          title,
          type: 'schema',
          content,
        },
      ],
    };
    launcher.widgets = [...launcher.widgets, id];
    persistence.schedule(autosaveSnapshot.current);
    try {
      await persistence.flush();
    } catch {
      launcher.widgetData = {
        ...launcher.widgetData,
        customWidgets: (launcher.widgetData.customWidgets ?? []).filter((widget) => widget.id !== id),
      };
      launcher.widgets = launcher.widgets.filter((widget) => widget !== id);
      lastScheduledSnapshot = autosaveSnapshot.current;
      persistence.schedule(lastScheduledSnapshot);
      throw new Error(t('configSaveFailed'));
    }
  }

  function toggleTheme() {
    const nextTheme = visualSettings.theme === 'dark' ? 'light' : 'dark';
    launcher.settings.theme = nextTheme;
    if (settingsDraft) {
      settingsDraft.theme = nextTheme;
    }
    persistence.schedule(autosaveSnapshot.current);
  }

  let HorizonMode = $state<
    (typeof import('./lib/HorizonMode.svelte'))['default'] | null
  >(null);
  let horizonButtonEl = $state<HTMLButtonElement>();
  let horizonTransitioning = $state(false);
  const ht = $derived(createHorizonTranslator(activeLocale));

  function updateHorizonPreferences(next: HorizonPreferences) {
    launcher.horizon = normalizeHorizonPreferences(next);
    persistence.schedule(autosaveSnapshot.current);
  }

  async function toggleHorizonMode(next: boolean, event?: MouseEvent) {
    if (next === horizonMode) return;
    if (next && !HorizonMode) {
      const cached = panelLoaders.horizon.peek();
      if (cached) {
        HorizonMode = cached.default;
      } else {
        try {
          HorizonMode = (await panelLoaders.horizon()).default;
        } catch {
          return;
        }
      }
    }
    if (next === horizonMode) return;
    const originEl = next
      ? horizonButtonEl
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    const originRect = originEl?.isConnected ? originEl.getBoundingClientRect() : undefined;
    const rawX = event && (event.clientX || event.clientY)
      ? event.clientX
      : originRect
        ? originRect.left + originRect.width / 2
        : next
          ? window.innerWidth - 180
          : 48;
    const rawY = event && (event.clientX || event.clientY)
      ? event.clientY
      : originRect
        ? originRect.top + originRect.height / 2
        : 52;
    const x = Math.max(0, Math.min(window.innerWidth, rawX));
    const y = Math.max(0, Math.min(window.innerHeight, rawY));
    const radius = Math.ceil(
      Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    );
    const applySwitch = async () => {
      if (next) modal = null;
      horizonMode = next;
      if (!next && !horizonRunning) horizonActivity = null;
      await tick();
    };
    const root = document.documentElement;
    const canAnimate =
      configReady &&
      typeof document.startViewTransition === 'function' &&
      !document.hidden &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !(visualSettings.developerMode && visualSettings.developer.disableAnimations);

    if (canAnimate) {
      horizonTransitioning = true;
      root.dataset.themeTransition = 'horizon';
      const fade = visualSettings.performanceMode === 'economy';
      let anim: Animation | undefined;
      try {
        const transition = document.startViewTransition(applySwitch);
        void transition.ready
          .then(() => {
            anim = root.animate(
              fade
                ? [{ opacity: 0 }, { opacity: 1 }]
                : [
                    { clipPath: `circle(0px at ${x}px ${y}px)` },
                    { clipPath: `circle(${radius}px at ${x}px ${y}px)` },
                  ],
              {
                duration: fade ? 160 : 400,
                easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
                pseudoElement: '::view-transition-new(root)',
                fill: 'both',
              }
            );
          })
          .catch(() => {});
        await transition.finished.catch(() => {});
      } catch {
        await applySwitch();
      } finally {
        anim?.cancel();
        if (root.dataset.themeTransition === 'horizon') {
          delete root.dataset.themeTransition;
        }
        horizonTransitioning = false;
      }
    } else {
      await applySwitch();
    }

    if (next !== horizonMode) return;
    const focusTarget = next
      ? document.getElementById('horizon-mode-heading')
      : horizonButtonEl;
    focusTarget?.focus({ preventScroll: true });
  }

  function openSettings(
    tab: typeof settingsTab = 'general',
    javaTarget?: Instance
  ) {
    settingsDraft = copySettings(launcher.settings);
    javaSettingsInstance = javaTarget;
    settingsTab = tab;
    openModal('settings');
  }

  async function refreshDeveloperCatalog(): Promise<number> {
    const catalog = await fetchMinecraftCatalog(native, true);
    if (catalog.cached || catalog.offline) throw new Error('catalog.offline');
    return catalog.versions.length;
  }

  async function saveSettings() {
    if (closingModal || settingsSaving) return;
    if (!settingsDraft.username.trim()) {
      formError = t('displayNameRequired');
      return;
    }
    if (
      activeAccount.type === 'offline' &&
      !/^[A-Za-z0-9_]{1,16}$/.test(settingsDraft.username.trim())
    ) {
      formError = t('accountNicknameError');
      return;
    }
    if (
      !Number.isInteger(settingsDraft.memoryMB) ||
      settingsDraft.memoryMB < 512 ||
      settingsDraft.memoryMB > 65536
    ) {
      formError = t('invalidMemory');
      return;
    }
    settingsDraft.accentColor = sanitizeColor(settingsDraft.accentColor);
    const nextSettings = {
      ...settingsDraft,
      username:
        activeAccount.type !== 'offline'
          ? activeAccount.username
          : settingsDraft.username.trim(),
    };
    const nextAccounts = launcher.accounts.map((account) =>
      account.id === activeAccount.id
        ? { ...account, username: nextSettings.username }
        : account
    );
    settingsSaving = true;
    try {
      await tick();
      await yieldToPaint();
      const nextState = normalizeState({
        ...autosaveSnapshot.current,
        settings: $state.snapshot(nextSettings),
        accounts: $state.snapshot(nextAccounts),
      });
      persistence.schedule(nextState);
      await persistence.flush();
      launcher.settings = nextState.settings;
      launcher.accounts = nextState.accounts;
      closeModal();
      notify(t('preferencesSaved'));
    } catch {
      // Cancel and later retries must retain the last committed preferences.
      persistence.schedule(autosaveSnapshot.current);
      formError = t('configSaveFailed');
    } finally {
      settingsSaving = false;
    }
  }

  async function browseDirectory() {
    if (!native) {
      formError = t('folderPickerDesktop');
      return;
    }
    try {
      const selected = await native.SelectGameDirectory();
      if (selected) settingsDraft.gameDirectory = selected;
    } catch (error) {
      formError = t('nativeError');
    }
  }

  async function browseJava() {
    if (!native) {
      formError = t('folderPickerDesktop');
      return;
    }
    try {
      const selected = await native.SelectJavaExecutable();
      if (selected) settingsDraft.javaPath = selected;
    } catch {
      formError = t('nativeError');
    }
  }

  function useInstalledJava(result: JavaRuntimeInstallResult) {
    launcher.settings.javaPath = result.path;
    settingsDraft.javaPath = result.path;
    javaStatus = {
      available: true,
      path: result.path,
      major: result.major,
      requiredMajor: result.major,
    };
    void persistNow();
    notify(t('javaRuntimeInstalled', { major: result.major }));
  }

  async function openFolder(item = instance) {
    if (!native) {
      notify(t('openFolderDesktop'));
      return;
    }
    try {
      if (item?.installation?.directory)
        await native.OpenGameDirectory(item.installation.directory);
      else if (item && (item.rootDirectory || !launcher.settings.mainClass))
        await native.OpenInstanceDirectory(
          item.id,
          getInstanceRoot(item, launcher.settings.gameDirectory)
        );
      else
        await native.OpenLauncherDirectory(
          getInstanceRoot(item, launcher.settings.gameDirectory)
        );
    } catch (error) {
      notify(t('nativeError'), true);
    }
  }

  // "Launch anyway?" prompt shown when the detector proves a blocking conflict.
  let launchAnywayPrompt = $state<{
    lines: string[];
    resolve: (launchIt: boolean) => void;
  } | null>(null);

  function askLaunchAnyway(report: ModConflictReport) {
    return new Promise<boolean>((resolve) => {
      launchAnywayPrompt = { lines: blockingConflictLines(report, t), resolve };
    });
  }

  function answerLaunchAnyway(launchIt: boolean) {
    const prompt = launchAnywayPrompt;
    launchAnywayPrompt = null;
    prompt?.resolve(launchIt);
  }

  async function launch(serverAddress = '', target = instance) {
    if (target?.id === deletingInstanceId) return;
    if (running || launching || !target) return;
    playUiSound('playClick');
    if (!native) {
      openModal('help');
      return;
    }
    const s = launcher.settings;
    const launchTarget = target;
    if (downloadJobId) {
      notify(t('downloading'));
      return;
    }
    if (
      !launchTarget.installation &&
      (!manualLaunchConfigured || launchTarget.rootDirectory)
    ) {
      void installInstance(launchTarget);
      return;
    }
    if (activeAccount.type !== 'microsoft') {
      openModal('account');
      notify(t('gameOwnershipRequired'), true);
      return;
    }
    launching = true;
    launchStartedAt = Math.floor(Date.now() / 1000);
    stopping = false;
    launchInstanceId = launchTarget.id;
    launchError = '';
    modReports = cacheModConflictReport(modReports, launchTarget.id, null);
    openInstanceManager(launchTarget, 'console');
    let ignoreModConflicts = false;
    try {
      // Commit a recent account switch before starting Java. Tokens are resolved
      // by the native backend; schema.json stores public account metadata and selection.
      if (!configReady) throw new Error('auth.accountMissing');
      persistence.schedule(autosaveSnapshot.current);
      await persistence.flush();
      if (launchTarget.installation && s.autoTune && s.autoTuneMods && launchTarget.loader !== 'Vanilla') {
          downloadJobId = launchTarget.id;
          catalogJob = true;
          cancelRequested = false;
          downloadName = t('autoTuneInstalling');
          downloadProgress = {
            instanceId: launchTarget.id,
            phase: 'metadata',
            percent: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            completedFiles: 0,
            totalFiles: 0,
          };
          let cancelledOptimization = false;
          try {
            const optimized = await native.InstallAutoTuneMods({
              instanceId: launchTarget.id,
              gameDirectory: getInstanceRoot(
                launchTarget,
                s.gameDirectory.trim()
              ),
              javaPath: s.javaPath.trim(),
              preferredGC: s.preferredGC,
            });
            if (optimized.warnings?.length) notify(t('autoTuneSkipped'));
          } catch {
            if (!cancelRequested) notify(t('autoTuneInstallFailed'), true);
          } finally {
            cancelledOptimization = cancelRequested;
            downloadJobId = null;
            catalogJob = false;
            downloadProgress = null;
            downloadName = '';
            cancelRequested = false;
          }
          if (cancelledOptimization) {
            notify(t('downloadCancelled'));
            return;
          }
      }
      {
        const reportId = launchTarget.installation ? launchTarget.id : '';
        const reportRoot = getInstanceRoot(
          launchTarget,
          s.gameDirectory.trim()
        );
        const report = await checkModsBeforeLaunch(
          () => native.AnalyzeModConflicts(reportId, reportRoot),
          reportId
        );
        modReports = cacheModConflictReport(
          modReports,
          launchTarget.id,
          report
        );
        if (report.blocking) {
          if (!(await askLaunchAnyway(report))) {
            launchError = t('modConflictBlocked');
            openInstanceManager(launchTarget, 'mods');
            notify(launchError, true);
            return;
          }
          ignoreModConflicts = true;
        } else if (report.issues.length) {
          const mods = [
            ...new Set(report.issues.flatMap((issue) => issue.mods)),
          ]
            .slice(0, 6)
            .join(', ');
          notify(
            t('modConflictLaunchWarning', { mods: mods || launchTarget.name })
          );
        }
      }
      const result = await launchWithWorldBackups(
        launchTarget,
        s,
        native,
        async () => {
          const javaArguments = parseArgumentList(s.javaArgs);
          if (
            visualSettings.developerMode &&
            visualSettings.developer.verboseGameConsole
          ) {
            javaArguments.push('-XshowSettings:vm');
          }
          return launchTarget.installation
            ? await native.LaunchInstalledMinecraft({
                closeLauncherAfterLaunch: s.closeLauncherAfterLaunch,
                autoTune: s.autoTune,
                preferredGC: s.preferredGC,
                serverAddress,
                accountId: launcher.activeAccountId,
                instanceId: launchTarget.id,
                gameDirectory: getInstanceRoot(
                  launchTarget,
                  s.gameDirectory.trim()
                ),
                javaPath: s.javaPath.trim(),
                username: s.username,
                memoryMB: s.memoryMB,
                gameArgs: parseArgumentList(s.gameArgs),
                javaArgs: javaArguments,
                ignoreModConflicts,
              })
            : await native.LaunchMinecraft({
                closeLauncherAfterLaunch: s.closeLauncherAfterLaunch,
                serverAddress,
                minecraftVersion: launchTarget.version,
                accountId: launcher.activeAccountId,
                username: activeAccount.username,
                javaPath: s.javaPath.trim(),
                gameDirectory: s.gameDirectory.trim(),
                memoryMB: s.memoryMB,
                mainClass: s.mainClass.trim(),
                classPath: parseArgumentList(s.classPath),
                args: parseArgumentList(s.gameArgs),
                javaArgs: javaArguments,
                ignoreModConflicts,
              });
        },
        (active) => {
          backingUpWorlds = active;
        }
      );
      processId = result.pid;
      const startedAt = result.startedAt || Date.now();
      const initialSeconds = Math.max(0, result.durationSeconds ?? 0);
      playSession = {
        id: result.sessionId,
        instanceId: launchTarget.id,
        startedAt,
        initialSeconds,
        clockStartedAt: performance.now(),
      };
      sessionSeconds = initialSeconds;
      launcher = recordPlaySession(
        launcher,
        launchTarget.id,
        result.sessionId,
        startedAt,
        initialSeconds,
        undefined,
        undefined,
        true
      );
      void persistNow();
      consoleSessions = Object.fromEntries([
        ...Object.entries(consoleSessions)
          .filter(([id]) => id !== launchTarget.id)
          .slice(-3),
        [launchTarget.id, result.sessionId],
      ]);
      const earlyExit = pendingExits.get(result.pid);
      pendingExits.clear();
      if (
        earlyExit &&
        (!earlyExit.sessionId || earlyExit.sessionId === result.sessionId)
      )
        handleExit(earlyExit);
      else {
        running = true;
        gameStartedAt = Math.floor(startedAt / 1000);
        playUiSound('gameStarted');
        notify(t('minecraftStarted', { pid: result.pid }));
        if (s.closeLauncherAfterLaunch) {
          try {
            persistence.schedule(autosaveSnapshot.current);
            await persistence.flush();
            await native.CloseLauncherAfterLaunch(result.sessionId);
          } catch {
            notify(t('launcherCloseFailed'), true);
          }
        }
      }
    } catch (error) {
      if (String(error).includes('launchBackups.failed')) {
        launchError = createLaunchBackupsTranslator(activeLocale)('error');
        openInstanceManager(launchTarget, 'worlds');
        notify(launchError, true);
        return;
      }
      if (/modConflicts\.blocking|launch\.modConflict/.test(String(error))) {
        launchError = t('modConflictBlocked');
        openInstanceManager(launchTarget, 'mods');
        notify(launchError, true);
        return;
      }
      const key = installErrorKey(error);
      launchError = t(key);
      if (key === 'notInstalled')
        launcher.instances = launcher.instances.map((item) =>
          item.id === launchTarget.id &&
          item.version === launchTarget.version &&
          item.loader === launchTarget.loader &&
          item.loaderVersion === launchTarget.loaderVersion
            ? { ...item, installation: undefined }
            : item
        );
      if (
        key === 'installErrorJavaMissing' ||
        key === 'installErrorJavaVersion' ||
        key === 'alternativeJavaRequired'
      )
        openSettings('advanced', launchTarget);
      if (
        key === 'accountReauth' ||
        key === 'accountAuthError' ||
        key === 'accountOwnership' ||
        key === 'gameOwnershipRequired'
      )
        openModal('account');
      notify(t(key), true);
    } finally {
      pendingExits.clear();
      backingUpWorlds = false;
      launching = false;
    }
  }

  function updateAccounts(accounts: Account[], activeId: string) {
    const account = accounts.find((item) => item.id === activeId);
    if (!account) return;
    const changed = launcher.activeAccountId !== activeId;
    if (!changed && accounts === launcher.accounts) return;
    launcher.accounts = accounts;
    launcher.activeAccountId = activeId;
    launcher.settings.username = account.username;
    if (changed && configReady && !setupVisible) playUiSound('profileSwitch');
  }

  async function importModpackFromFile() {
    if (!native || downloadJobId || closingModal) return;
    const id = crypto.randomUUID();
    downloadJobId = id;
    catalogJob = true;
    downloadName = activeLocale === 'uk' ? 'Імпорт збірки' : activeLocale === 'ru' ? 'Импорт сборки' : 'Import modpack';
    cancelRequested = false;
    downloadProgress = {
      instanceId: id,
      phase: 'metadata',
      downloadedBytes: 0,
      totalBytes: 0,
      completedFiles: 0,
      totalFiles: 0,
      percent: 0,
    };
    try {
      const result = await native.ImportModpackArchive(
        id,
        launcher.settings.gameDirectory,
        launcher.settings.javaPath
      );
      if (!result) return;
      const installed = result.installed;
      const next: Instance = {
        id: installed.instanceId,
        name: result.name,
        description: '',
        version: installed.version,
        loader: installed.loader,
        loaderVersion: installed.loaderVersion,
        rootDirectory: installed.rootDirectory,
        installation: installed,
      };
      launcher = saveInstanceWithIcon(launcher, next);
      selectInstance(next.id);
      closeModal();
      await persistNow();
      notify(t('contentInstalled'));
    } catch (reason) {
      notify(t(installErrorKey(reason)), true);
    } finally {
      downloadJobId = null;
      downloadProgress = null;
      catalogJob = false;
    }
  }

  async function installProject(
    project: CatalogProject,
    version: CatalogProjectVersion,
    targetInstanceId: string
  ) {
    if (!native) {
      notify(t('downloadDesktopOnly'));
      return;
    }
    const runningBlock =
      project.kind !== 'resourcepack' &&
      project.kind !== 'shader' &&
      (running || launching);
    if (downloadJobId || runningBlock) {
      notify(t('installErrorBusy'));
      return;
    }
    const selected = launcher.instances.find(
      (item) => item.id === targetInstanceId
    );
    if (project.kind !== 'modpack' && !selected) return;
    const id = project.kind === 'modpack' ? crypto.randomUUID() : selected!.id;
    downloadJobId = id;
    catalogJob = true;
    downloadName = project.title;
    cancelRequested = false;
    downloadProgress = {
      instanceId: id,
      phase: 'metadata',
      downloadedBytes: 0,
      totalBytes: 0,
      completedFiles: 0,
      totalFiles: 0,
      percent: 0,
    };
    try {
      const result = await native.InstallCatalogProject({
        source: project.source,
        projectId: project.id,
        versionId: version.id,
        kind: project.kind,
        instanceId: id,
        gameDirectory: getInstanceRoot(
          selected,
          launcher.settings.gameDirectory
        ),
        javaPath: launcher.settings.javaPath,
      });
      if (result.installed) {
        const installed = result.installed;
        const next: Instance = {
          id: installed.instanceId,
          name: project.title,
          catalog: projectArtwork(project),
          description: project.description,
          version: installed.version,
          loader: installed.loader,
          loaderVersion: installed.loaderVersion,
          rootDirectory: installed.rootDirectory,
          installation: installed,
        };
        launcher = saveInstanceWithIcon(launcher, next);
        selectInstance(next.id);
        catalogReturnState = null;
      } else if (
        selected &&
        (project.kind === 'mod' ||
          project.kind === 'resourcepack' ||
          project.kind === 'shader')
      ) {
        const targetTab: ManagerTab =
          project.kind === 'resourcepack'
            ? 'resourcepacks'
            : project.kind === 'shader'
              ? 'shaderpacks'
              : 'mods';
        catalogReturnState = null;
        openInstanceManager(selected, targetTab);
      }
      await persistNow();
      notify(t('contentInstalled'));
    } catch (reason) {
      const key = installErrorKey(reason);
      if (
        key === 'installErrorJavaMissing' ||
        key === 'installErrorJavaVersion'
      ) {
        openSettings(
          'advanced',
          selected ?? {
            id,
            name: project.title,
            description: project.description,
            version: version.gameVersions[0] ?? '',
            loader: 'Vanilla',
          }
        );
      }
      notify(t(key), true);
      throw reason;
    } finally {
      downloadJobId = null;
      downloadProgress = null;
      catalogJob = false;
      downloadName = '';
      cancelRequested = false;
    }
  }
</script>

<svelte:window
  onpointerdown={() => {
    if (!setupVisible && modal !== 'settings' && sounds.needsGestureUnlock())
      sounds.prepare();
  }}
  onkeydown={(event) => {
    if (!setupVisible && modal !== 'settings' && sounds.needsGestureUnlock())
      sounds.prepare();
    quickActionsShortcut(event);
  }}
  onwheel={(event) => {
    if (event.ctrlKey || event.metaKey) event.preventDefault();
  }}
/>

{#snippet widgetContent(widget: WidgetId, floorHidden = false)}
  {#if widget === 'notes'}<article class="widget">
      <h3><StickyNote size={16} />{t('quickNotes')}</h3>
      <textarea
        class="notes-input"
        aria-label={t('quickNotes')}
        bind:value={launcher.notes}
        placeholder={t('notesPlaceholder')}></textarea><span
        class="widget-footnote"
        ><CheckCheck size={12} />{t('savedAsYouType')}</span
      >
    </article>
  {:else if widget === 'instance'}<article class="widget">
      <h3><Instances size={16} />{t('instanceDetails')}</h3>
      {#if instance}<dl>
          <div>
            <dt>{t('version')}</dt>
            <dd>{instance.version}</dd>
          </div>
          <div>
            <dt>{t('modLoader')}</dt>
            <dd>{instance.loader}</dd>
          </div>
          <div>
            <dt>{t('memory')}</dt>
            <dd>
              {t('memoryGB', {
                amount: memoryAmount(launcher.settings.memoryMB),
              })}
            </dd>
          </div>
          <div>
            <dt>{t('managerTitle')}</dt>
            <dd>{instanceName(instance)}</dd>
          </div>
        </dl>{:else}<p class="widget-footnote">
          {t('noSelectedInstance')}
        </p>
        <button class="widget-action" onclick={() => addInstance()}
          ><Plus size={15} />{t('createInstance')}</button
        >{/if}
    </article>
  {:else if widget === 'shortcuts'}<article class="widget">
      <h3><FolderOpen size={16} />{t('quickActions')}</h3>
      <button class="widget-action" onclick={() => void openFolder()}
        ><FolderOpen size={15} />{t('openGameFolder')}<ArrowUpRight
          size={13}
        /></button
      ><button class="widget-action" onclick={() => openSettings()}
        ><SettingsIcon size={15} />{t('launcherSettings')}<ArrowUpRight
          size={13}
        /></button
      ><button class="widget-action" onclick={() => addInstance()}
        ><Plus size={15} />{t('createInstance')}<ArrowUpRight
          size={13}
        /></button
      >
      {#if instance}<button
          class="widget-action"
          title={passportText('quickActionDescription')}
          onclick={() => openInstanceManager(instance, 'passport')}
          ><BookOpen size={15} />{passportText('title')}<ArrowUpRight
            size={13}
          /></button
        >{/if}
    </article>
  {:else if widget === 'audio'}<DeferredPanel load={panelLoaders.widgetAudioVisualizer} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(AudioVisualizer)}
    <AudioVisualizer
      {native}
      {t}
      animate={visualSettings.performanceMode !== 'economy' &&
        !(
          visualSettings.developerMode &&
          visualSettings.developer.disableAnimations
        )}
      paused={floorHidden ||
        launcherInBackground ||
        windowHidden ||
        !configReady ||
        setupVisible ||
        !!modal ||
        (visualSettings.developerMode &&
          visualSettings.developer.pauseWidgets)}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'minigame'}<DeferredPanel load={panelLoaders.widgetCraftingMiniGame} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(CraftingMiniGame)}
    <CraftingMiniGame
      {t}
      locale={activeLocale}
      paused={floorHidden ||
        launcherInBackground ||
        windowHidden ||
        setupVisible ||
        !!modal}
      onsound={playUiSound}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'worldseed'}<DeferredPanel load={panelLoaders.widgetWorldSeed} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(WorldSeedWidget)}
    <WorldSeedWidget locale={activeLocale} />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'topservers'}<DeferredPanel load={panelLoaders.widgetTopServers} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(TopServersWidget)}
    <TopServersWidget
      {native}
      locale={activeLocale}
      {instance}
      {running}
      {launching}
      paused={floorHidden ||
        launcherInBackground ||
        windowHidden ||
        !configReady ||
        setupVisible ||
        libraryOrganizerOpen ||
        !!modal ||
        quickActionsOpen ||
        (visualSettings.developerMode &&
          visualSettings.developer.pauseWidgets)}
      savedServers={launcher.servers}
      onjoin={(address) => launch(address)}
      onnotify={notify}
      onaddserver={(s) => {
        if (
          launcher.servers.length < 24 &&
          !launcher.servers.some(
            (srv) => srv.address.toLowerCase() === s.address.toLowerCase()
          )
        ) {
          launcher.servers = [
            ...launcher.servers,
            { id: crypto.randomUUID(), name: s.name, address: s.address },
          ];
        }
      }}
      onremoveserver={(id) => {
        launcher.servers = launcher.servers.filter((srv) => srv.id !== id);
      }}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'paint'}<DeferredPanel load={panelLoaders.widgetPaint} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(Paint)}<Paint {t} />{/snippet}
    </DeferredPanel>
  {:else if widget === 'local-ai'}<DeferredPanel load={panelLoaders.widgetChat} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(Chat)}
      <Chat locale={activeLocale} />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'timer' || widget === 'links'}<DeferredPanel load={panelLoaders.widgetUtility} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(UtilityWidget)}
    <UtilityWidget
      widget={widget as 'timer' | 'links'}
      bind:data={launcher.widgetData}
      locale={activeLocale}
      {t}
      paused={floorHidden ||
        launcherInBackground ||
        windowHidden ||
        setupVisible ||
        !!modal}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'image'}<DeferredPanel load={panelLoaders.widgetImage} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(ImageWidget)}
    <ImageWidget
      bind:data={launcher.widgetData}
      imageBudget={() => {
        const state = autosaveSnapshot.current;
        const image = { ...getWidgetImage(state.widgetData), url: '' };
        const config = serializeConfig({ ...state, widgetData: { ...state.widgetData, image } });
        return 2 * 1024 * 1024 - new TextEncoder().encode(config).length;
      }}
      locale={activeLocale}
      {t}
      paused={floorHidden || launcherInBackground || windowHidden || (visualSettings.developerMode && visualSettings.developer.pauseWidgets)}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'browser' || widget === 'youtube'}<DeferredPanel load={panelLoaders.widgetBrowser} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(BrowserWidget)}
    <BrowserWidget
      youtube={widget === 'youtube'}
      locale={activeLocale}
      {t}
      theme={visualSettings.theme}
      paused={floorHidden || launcherInBackground || windowHidden ||
        (widget === 'youtube' && (!!modal || setupVisible || quickActionsOpen ||
          quickActionsLoading || !!stopRequest || libraryOrganizerOpen || horizonMode)) ||
        (visualSettings.developerMode && visualSettings.developer.pauseWidgets)}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget.startsWith('custom-') || launcher.widgetData.customWidgets?.some((cw) => cw.id === widget)}<DeferredPanel load={panelLoaders.widgetCustom} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(CustomWidget)}
    <CustomWidget
      widgetId={widget}
      bind:data={launcher.widgetData}
      locale={activeLocale}
      {floorHidden}
      paused={floorHidden || launcherInBackground || windowHidden || !configReady || setupVisible || !!modal || (visualSettings.developerMode && visualSettings.developer.pauseWidgets)}
      ondelete={(id) => {
        launcher.widgetData = {
          ...launcher.widgetData,
          customWidgets: (launcher.widgetData.customWidgets ?? []).filter((w) => w.id !== id),
        };
        launcher.widgets = launcher.widgets.filter((w) => w !== id);
      }}
    />
    {/snippet}
    </DeferredPanel>
  {:else if widget === 'resources' || widget === 'screenshots'}<DeferredPanel load={panelLoaders.widgetPlugin} {t} enabled={!floorHidden && startupReady && !launcherInBackground && !windowHidden}>
    {#snippet children(PluginWidget)}
    <PluginWidget
      widget={widget as 'resources' | 'screenshots'}
      settings={launcher.settings}
      {instance}
      {native}
      {processId}
      {running}
      paused={floorHidden ||
        launcherInBackground ||
        windowHidden ||
        !configReady ||
        setupVisible ||
        libraryOrganizerOpen ||
        !!modal ||
        quickActionsOpen ||
        (visualSettings.developerMode &&
          visualSettings.developer.pauseWidgets)}
      {t}
      onnotify={notify}
    />
    {/snippet}
    </DeferredPanel>{/if}
{/snippet}
<svelte:head
  ><title>Schema Launcher{instance ? ` — ${instanceName(instance)}` : ''}</title
  ></svelte:head
>

<div
  class="app-shell desktop-shell"
  onwheel={handleAppHorizontalWheel}
  class:horizon-active={horizonMode}
  class:startup-ready={configReady && !setupVisible}
  class:compact={!horizonMode && visualSettings.compact}
  class:glass-enabled={!horizonMode && visualSettings.glassEnabled}
  data-navigation-side={horizonMode ? undefined : visualSettings.interfaceAppearance.navigationSide}
  class:nav-icons-only={!horizonMode && !visualSettings.interfaceAppearance.navigationLabels}
  class:developer-outlines={visualSettings.developerMode &&
    visualSettings.developerOutlines}
  class:developer-no-motion={visualSettings.developerMode &&
    visualSettings.developer.disableAnimations}
  class:developer-no-blur={visualSettings.developerMode &&
    visualSettings.developer.disableBlur}
  data-performance={visualSettings.performanceMode}
  use:themeTransition={{
    variables: themeVariables(visualSettings, horizonMode),
    theme: shellTheme,
    accent: horizonMode ? HORIZON_ACCENT : sanitizeColor(visualSettings.accentColor),
    performanceMode: visualSettings.performanceMode,
    disabled:
      visualSettings.developerMode &&
      visualSettings.developer.disableAnimations,
    ready: configReady && !horizonMode && !horizonTransitioning,
  }}
  aria-busy={!configReady && !configLoadError}
  data-accent={horizonMode ? undefined : launcher.settings.accent}
>
  {#if native && !setupVisible && (configReady || configLoadError)}<WindowTitlebar
      {t}
      horizon={horizonMode}
      controlStyle={visualSettings.interfaceAppearance.windowControlStyle}
    />{/if}
  {#if !setupVisible && (configReady || configLoadError)}
    {#if !horizonMode}
      <GradientBackdrop
        enabled={visualSettings.experience.background.mode === 'gradient'}
        wallpaper={visualSettings.experience.background.wallpaper}
        motion={visualSettings.experience.background.motion}
        paused={!startupReady ||
          launcherInBackground ||
          running ||
          horizonRunning ||
          setupVisible ||
          quickActionsOpen ||
          libraryOrganizerOpen ||
          (visualSettings.developerMode &&
            visualSettings.developer.freezeBackground) ||
          (!!modal &&
            !(modal === 'settings' && settingsTab === 'personalization'))}
        performanceMode={visualSettings.performanceMode}
      />
      {#if snow.active && visualSettings.snowEnabled && !(visualSettings.developerMode && visualSettings.developer.disableAnimations)}
        <SnowOverlay
          dark={shellTheme === 'dark'}
          paused={launcherInBackground || running || horizonRunning}
          performanceMode={visualSettings.performanceMode}
        />
      {/if}
    {/if}
    {#if configReady && visualSettings.developerMode && visualSettings.developer.performanceOverlay}
      {#await import('./lib/DeveloperPerformance.svelte') then { default: DeveloperPerformance }}
        <DeveloperPerformance
          {t}
          {configStatus}
          intervalMS={visualSettings.developer.diagnosticsIntervalMS}
          paused={windowHidden || setupVisible || running}
        />
      {:catch}
        <!-- The optional monitor must not block the launcher if its chunk fails. -->
      {/await}
    {/if}
    {#if horizonMode && HorizonMode}
      <HorizonMode
        locale={activeLocale}
        preferences={normalizeHorizonPreferences(launcher.horizon)}
        schemaMcDir={launcher.settings.gameDirectory.trim()}
        account={activeAccount}
        {native}
        onUpdatePreferences={updateHorizonPreferences}
        onActivityChange={handleHorizonActivityChange}
        onOpenAccounts={() => openModal('account')}
        onBack={() => void toggleHorizonMode(false)}
      />
    {:else}
    <header class="app-header launcher-header" inert={!configReady || setupVisible}>
      <h1 class="launcher-page-title">{t('yourInstances')}</h1>
      <div class="launcher-header-actions">
        <button
          type="button"
          class="shell-icon-button horizon-switch-button"
          bind:this={horizonButtonEl}
          aria-label={ht('switchToHorizonHint')}
          title={ht('switchToHorizonHint')}
          onpointerenter={panelLoaders.horizon.preload}
          onfocus={panelLoaders.horizon.preload}
          onclick={(event) => void toggleHorizonMode(true, event)}
        >
          <HorizonLogo size={24} />
        </button>

        <div class="header-account">
          <button
            type="button"
            class="shell-icon-button account-button"
            class:active={modal === 'account'}
            aria-label={`${t('accountsTitle')} · ${activeAccount.username}`}
            title={`${t('accountsTitle')} · ${activeAccount.username}`}
            onpointerenter={panelLoaders.account.preload}
            onfocus={panelLoaders.account.preload}
            onclick={() => {
              settingsDraft = copySettings(launcher.settings);
              openModal('account');
            }}
          >
            <SteveAvatar size={24} account={activeAccount} {native} />
          </button>
          <span class="header-account-name">{activeAccount.username}</span>
        </div>
        <button
          type="button"
          class="shell-icon-button header-theme-toggle"
          aria-label={t(
            visualSettings.theme === 'dark' ? 'lightTheme' : 'darkTheme',
          )}
          title={t(visualSettings.theme === 'dark' ? 'lightTheme' : 'darkTheme')}
          onclick={toggleTheme}
        >
          {#if visualSettings.theme === 'dark'}
            <MaterialSymbol name="light_mode" />
          {:else}
            <MaterialSymbol name="dark_mode" />
          {/if}
        </button>
        {#if launcher.settings.developerMode}
          <button
            type="button"
            class="shell-icon-button header-developer-button"
            title={t('developerShortcutLabel')}
            aria-label={t('developerTitle')}
            class:active={modal === 'settings' && settingsTab === 'developer'}
            aria-keyshortcuts="Control+Shift+d Meta+Shift+d"
            onclick={() => openSettings('developer')}><MaterialSymbol name="code" /></button
          >
        {/if}
        <button
          class="shell-icon-button header-settings-button"
          class:active={modal === 'settings'}
          aria-label={t('settings')}
          title={t('settings')}
          onclick={() => openSettings()}
          ><MaterialSymbol name="settings" /></button
        >
      </div>
    </header>

    <LauncherNavigation
      label={t('minecraftLauncher')}
      searchLabel={t('quickActionsTitle')}
      searchTitle={t('quickActionsOpen')}
      blocked={!configReady || setupVisible}
      compact={visualSettings.compact}
      iconsOnly={!visualSettings.interfaceAppearance.navigationLabels}
      active={modal ?? 'home'}
      loadingSearch={quickActionsLoading}
      onSearch={() => void setQuickActionsOpen(true)}
      preloadSearch={panelLoaders.quickActions.preload}
      entries={[
        { id: 'home', title: t('yourInstances'), icon: 'stacks', open: () => { if (modal) closeModal(); } },
        { id: 'news', title: newsText('title'), icon: 'newspaper', open: () => openModal('news'), preload: panelLoaders.news.preload },
        { id: 'skins', title: t('skinsTitle'), icon: 'apparel', open: () => openModal('skins'), preload: panelLoaders.skins.preload },
        { id: 'tools', title: toolsText('title'), icon: 'construction', open: () => openModal('tools'), preload: panelLoaders.minecraftTools.preload },
      ]}
    />

    <main class="instance-workspace" inert={setupVisible || !configReady}>
      {#if updates.showOffer && updates.status}
        <div class="desktop-config-status" role="status">
          <span>{t(updates.status, { version: updates.version })}</span>
          {#if updates.status !== 'updateInstalled'}<button type="button" disabled={updates.busy} onclick={updates.install}>{t('updateInstall')}</button>{/if}
          <button type="button" disabled={updates.busy} onclick={updates.dismiss}>{t(updates.status === 'updateInstalled' ? 'dismissNotification' : 'updateLater')}</button>
        </div>
      {/if}
      {#if !configReady && !configLoadError}
        <div class="config-loading" role="status">
          <LoaderCircle class="spin" size={16} />{t('loadingConfig')}
        </div>
      {/if}
      {#if javaStatus && !javaStatus.available}
        <div class="desktop-config-status java-missing-status" role="status">
          <span
            >{javaStatus.major > 0
              ? t('javaRuntimeIncompatible', {
                  major: javaStatus.major,
                  required: javaStatus.requiredMajor,
                })
              : t('javaRuntimeMissing', { major: javaStatus.requiredMajor })}. {t(
              'javaRuntimeOffer'
            )}</span
          >
          <button type="button" onclick={() => openSettings('advanced')}
            ><Download size={14} />{t('javaRuntimeSetup')}</button
          >
        </div>
      {/if}
      {#if configReady}<InstanceDesktop
          widgets={launcher.widgets
            .filter((id) => !launcher.settings.disableAiFeatures || id !== 'local-ai')
            .map((id) => {
            const builtin = widgetCatalog.find((item) => item.id === id);
            const custom = launcher.widgetData.customWidgets?.find((cw) => cw.id === id);
            return builtin
              ? { id, title: t(builtin.title), icon: builtin.icon }
              : custom
                ? {
                    id,
                    title: custom.title,
                    icon:
                      custom.type === 'schema'
                        ? Code2
                        : custom.type === 'embed'
                          ? Globe2
                          : custom.type === 'image'
                            ? ImageIcon
                            : StickyNote,
                  }
                : { id, title: id, icon: LayoutGrid };
          })}
          {widgetContent}
          onwidgets={editPlugins}
          onwidgetclose={(id) => (launcher.widgets = launcher.widgets.filter((widget) => widget !== id))}
          instances={launcher.instances}
          selectedPreview={displayInstance}
          library={launcher.library}
          onorganizerchange={(open) => (libraryOrganizerOpen = open)}
          selectedInstanceId={instance?.id ?? ''}
          locale={activeLocale}
          runningInstanceId={running ? launchInstanceId : ''}
          {launching}
          {stopping}
          downloadInstanceId={downloadJobId ?? ''}
          downloadPercent={downloadProgress?.percent ?? 0}
          {manualLaunchConfigured}
          oniconsize={(size) => (launcher = setLibraryIconSize(launcher, size))}
          oncategoryadd={(name) =>
            (launcher = addInstanceCategory(launcher, name))}
          oncategoryrename={(id, name) =>
            (launcher = renameInstanceCategory(launcher, id, name))}
          oncategoryremove={(id) =>
            (launcher = removeInstanceCategory(launcher, id))}
          oncategoryassign={(id, categoryId) =>
            (launcher = assignInstanceCategory(launcher, id, categoryId))}
          onselect={selectInstance}
          onlaunch={(item) => {
            selectInstance(item.id);
            void launch('', item);
          }}
          onstop={stopMinecraft}
          onadd={addInstance}
          onmanage={(item) => openInstanceManager(item, 'version')}
          onmods={(item) => openInstanceManager(item, 'mods')}
          onconsole={(item) => openInstanceManager(item, 'console')}
          onpassport={(item) => openInstanceManager(item, 'passport')}
          onfolder={(item) => void openFolder(item)}
          onremove={(item) => removeInstance(item.id)}
        />{/if}
      {#if downloadProgress}
        <div class="desktop-download">
          <DownloadStatus
            progress={downloadProgress}
            name={downloadName}
            {t}
            cancelling={cancelRequested}
            oncancel={cancelDownload}
          />
        </div>
      {/if}
      {#if configStatus === 'error'}
        <div class="desktop-config-status" role="status">
          {#if configStatus === 'error'}<span
              >{t(
                configLoadError ? 'configLoadFailed' : 'configSaveFailed'
              )}</span
            ><button
              onclick={() => {
                if (configLoadError) void initializeConfig();
                else void persistNow();
              }}><RotateCcw size={13} />{t('retryConfig')}</button
            >{/if}
        </div>
      {/if}
    </main>
    {/if}
  {/if}

  {#if toast}<div class="toast" role="status">
      <Info size={18} /><span>{toast}</span><button
        aria-label={t('dismissNotification')}
        onclick={() => (toast = '')}><X size={15} /></button
      >
    </div>{/if}

  {#if modal}
    <dialog
      bind:this={modalElement}
      aria-labelledby="modal-title"
      class="modal"
      class:settings-modal={modal === 'settings'}
      class:skins-modal={modal === 'skins'}
      class:accounts-modal={modal === 'account'}
      class:closing={closingModal}
      inert={closingModal}
      class:wide-modal={modal === 'settings' ||
        modal === 'tools' ||
        modal === 'instance' ||
        modal === 'plugins' ||
        modal === 'instances' ||
        modal === 'account' ||
        modal === 'news' ||
        modal === 'skins'}
      class:catalog-modal={modal === 'catalog'}
      class:manager-modal={modal === 'manager'}
      class:installer-modal={modal === 'instance'}
      class:news-modal={modal === 'news'}
      class:tools-modal={modal === 'tools'}
      class:about-modal={modal === 'help'}
      oncancel={(event) => {
        event.preventDefault();
        closeModal();
      }}
      onclick={(event) => {
        if (modalElement && event.target === modalElement) {
          const rect = modalElement.getBoundingClientRect();
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            closeModal();
        }
      }}
    >
      <div class="modal-header">
        <div class="modal-heading">
            <h2 id="modal-title">
              {modal === 'tools' ? toolsText('title') : modal === 'news'
                  ? newsText('title')
                  : modal === 'manager'
                    ? t('managerTitle')
                    : modal === 'catalog'
                      ? t('browseContent')
                      : modal === 'instance'
                        ? t('addAnInstance')
                        : modal === 'instances'
                          ? t('yourInstances')
                          : modal === 'plugins'
                            ? t('pluginsTitle')
                            : modal === 'settings'
                              ? t('launcherSettings')
                                : modal === 'account'
                                  ? t('accountsTitle')
                                  : modal === 'skins'
                                    ? t('skinsTitle')
                                    : t('aboutLauncher')}
            </h2>
        </div>
        <button
          class="icon-button close-button"
          aria-label={t('closeDialog')}
          onclick={closeModal}><X size={20} /></button
        >
      </div>

      {#if modal === 'tools'}
        <div class="modal-body">
          <DeferredPanel load={panelLoaders.minecraftTools} {t}>
            {#snippet children(MinecraftTools)}
              <MinecraftTools instances={launcher.instances} settings={launcher.settings} {native} locale={activeLocale} initialInstanceId={instance?.id ?? ''} />
            {/snippet}
          </DeferredPanel>
        </div>
      {:else if modal === 'news'}
        <DeferredPanel load={panelLoaders.news} {t}>
          {#snippet children(NewsPanel)}
            <NewsPanel
              locale={activeLocale}
              {native}
              launcherVersion={LAUNCHER_VERSION}
              oncreateinstance={(version) => addInstance('', version ?? '')}
              onbrowsemodpacks={() => {
                catalogKind = 'modpack';
                openModal('catalog');
              }}
              onopenautotune={() => openSettings('optimization')}
              onclose={closeModal}
            />
          {/snippet}
        </DeferredPanel>
      {:else if modal === 'manager' && managedInstance && displayManagedInstance}
        {#if InstanceManager}
          <InstanceManager
            instance={displayManagedInstance}
            settings={launcher.settings}
            {native}
            {t}
            locale={activeLocale}
            bind:tab={managerTab}
            sessionId={consoleSessions[managedInstance.id] || ''}
            running={running && launchInstanceId === managedInstance.id}
            launching={launching && launchInstanceId === managedInstance.id}
            stopping={stopping && launchInstanceId === managedInstance.id}
            busy={!!downloadJobId ||
              (launching && launchInstanceId !== managedInstance.id) ||
              (running && launchInstanceId !== managedInstance.id)}
            progress={downloadJobId === managedInstance.id || transferSourceId === managedInstance.id
              ? downloadProgress
              : null}
            {downloadName}
            launchError={launchInstanceId === managedInstance.id
              ? launchError
              : ''}
            modReport={modReports[managedInstance.id] || null}
            onmodreport={(report) => {
              modReports = cacheModConflictReport(
                modReports,
                managedInstance.id,
                report
              );
            }}
            onlaunch={() => launch('', managedInstance)}
            launchPreparation={backingUpWorlds &&
            launchInstanceId === managedInstance.id
              ? createLaunchBackupsTranslator(activeLocale)('preparing')
              : ''}
            onbackupchange={(enabled) => {
              const id = managedInstance.id;
              launcher.instances = launcher.instances.map((item) =>
                item.id === id ? { ...item, backupBeforeLaunch: enabled } : item
              );
              void persistNow();
            }}
            onstop={stopMinecraft}
            onversion={applyInstanceVersion}
            ontransfer={applyModpackTransfer}
            onclose={closeModal}
            oncancelDownload={cancelDownload}
            onbrowsemods={browseManagedMods}
            onsettings={() => openSettings('advanced', managedInstance)}
            onnotify={notify}
          />
        {:else}
          <div class="modal-body deferred-panel" role="status">
            {#if managerLoadFailed}
              <p>{t('interfaceLoadFailed')}</p>
              <button
                class="secondary-button"
                onclick={() => (managerLoadFailed = false)}
                >{t('retryConfig')}</button
              >
            {:else}
              <LoaderCircle size={20} class="spin" aria-hidden="true" />
              <p>{t('interfaceLoading')}</p>
            {/if}
          </div>
        {/if}
      {:else if modal === 'catalog'}
        {#if downloadProgress}<div class="catalog-job">
            <DownloadStatus
              progress={downloadProgress}
              name={downloadName}
              {t}
              cancelling={cancelRequested}
              oncancel={cancelDownload}
            />
          </div>{/if}
        <DeferredPanel load={panelLoaders.catalog} {t}>
          {#snippet children(CatalogBrowser)}
            <CatalogBrowser
              {t}
              locale={activeLocale}
              {native}
              initialKind={catalogKind}
              initialSource={catalogSource}
              instances={launcher.instances}
              activeInstanceId={instance?.id ?? ''}
              busy={!!downloadJobId || (catalogKind === 'mod' || catalogKind === 'modpack' ? (running || launching) : false)}
              slowNetwork={visualSettings.developerMode && visualSettings.developer.simulateSlowNetwork}
              oninstall={installProject}
            />
          {/snippet}
        </DeferredPanel>
      {:else if modal === 'instance'}
        <DeferredPanel load={panelLoaders.instance} {t}>
          {#snippet children(InstanceInstaller)}
            <InstanceInstaller
              bind:draft={instanceDraft}
              {t}
              locale={activeLocale}
              {native}
              settings={launcher.settings}
              busy={closingModal || !!downloadJobId}
              error={formError}
              oncreate={(draft, install) => saveInstance(draft, install)}
              oncancel={closeModal}
              oncatalog={(source) => { catalogSource = source; catalogKind = 'modpack'; openModal('catalog'); }}
              onimport={importModpackFromFile}
            />
          {/snippet}
        </DeferredPanel>
      {:else if modal === 'instances'}
        <div class="modal-body">
          <p class="modal-intro">{t('instancesIntro')}</p>
          <div class="instance-search">
            <Search size={16} aria-hidden="true" />
            <input
              bind:this={instanceSearchInput}
              bind:value={instanceSearch}
              type="search"
              aria-label={t('searchInstances')}
              aria-controls="saved-instance-list"
              placeholder={t('searchInstances')}
            />
            {#if instanceSearch}<button
                type="button"
                class="icon-button"
                aria-label={t('clearInstanceSearch')}
                onclick={() => {
                  instanceSearch = '';
                  instanceSearchInput?.focus();
                }}><X size={14} /></button
              >{/if}
          </div>
          <div class="instance-list" id="saved-instance-list">
            {#each filteredInstances as item (item.id)}<div
                class="instance-list-row"
              >
                <InstanceIcon instance={item} size={36} />
                <div class="instance-list-copy">
                  <strong><OverflowText text={instanceName(item)} /></strong><span
                    >{item.loader} · Minecraft {item.version}</span
                  >
                  <span
                    >{item.installation
                      ? t('installed')
                      : t('notInstalled')}{item.loaderVersion
                      ? ` · ${item.loaderVersion}`
                      : ''}</span
                  >
                  <button
                    class="instance-playtime-link text-button"
                    onclick={() => openInstanceManager(item, 'activity')}
                    title={t('playtimeOpenDetails')}
                    ><Clock3 size={12} />{t('playtimeTotal')}: {formatPlaytime(
                      item.playtime?.totalSeconds ?? 0,
                      activeLocale
                    )}</button
                  >
                </div>
                <div class="instance-row-actions">
                  <button
                    class="icon-button"
                    aria-label={`${passportText('title')} · ${instanceName(item)}`}
                    title={passportText('title')}
                    onclick={() => openInstanceManager(item, 'passport')}
                    ><BookOpen size={15} /></button
                  >
                  <button
                    class="icon-button"
                    aria-label={`${t('managerOpen')} ${instanceName(item)}`}
                    onclick={() => openInstanceManager(item, 'version')}
                    ><SlidersHorizontal size={15} /></button
                  >
                  <button
                    class="icon-button"
                    disabled={!!downloadJobId || running || launching}
                    aria-label={`${t('downloadMinecraft')} ${instanceName(item)}`}
                    onclick={() => installInstance(item)}
                    ><Download size={15} /></button
                  >
                  {#if instance?.id === item.id}<span class="selected-badge"
                      ><Check size={12} />{t('selected')}</span
                    >{:else}<button
                      class="text-button"
                      onclick={() => {
                        selectInstance(item.id);
                        notify(
                          t('instanceSelectedStandalone', {
                            instance: instanceName(item),
                          })
                        );
                      }}>{t('select')}<ArrowRight size={13} /></button
                    >{/if}<button
                    class="icon-button delete-instance"
                    aria-label={t('removeNamed', { name: instanceName(item) })}
                    disabled={item.id === downloadJobId ||
                      ((running || launching) && item.id === launchInstanceId)}
                    onclick={() => removeInstance(item.id)}
                    ><Trash2 size={14} /></button
                  >
                </div>
              </div>{/each}
            {#if filteredInstances.length === 0}<p
                class="instance-search-empty"
                role="status"
              >
                {t(
                  launcher.instances.length
                    ? 'noInstancesFound'
                    : 'emptyInstancesTitle'
                )}
              </p>{/if}
          </div>
        </div>
        <div class="modal-footer">
          <span class="small-note">{t('gameFilesKept')}</span><button
            class="primary-button"
            onclick={() => addInstance()}
            ><Plus size={15} />{t('addInstance')}</button
          >
        </div>
      {:else if modal === 'plugins'}
        <div class="modal-body">
          <DeferredPanel load={panelLoaders.widgets} {t}>
            {#snippet children(WidgetCatalog)}
              <WidgetCatalog
                items={[
                  ...widgetCatalog
                    .filter((widget) => !launcher.settings.disableAiFeatures || widget.id !== 'local-ai')
                    .map((widget) => ({
                    ...widget,
                    title: t(widget.title),
                    description: t(widget.description),
                    groupLabel: t(widget.tag),
                  })),
                  ...(launcher.widgetData.customWidgets ?? []).map((cw) => ({
                    id: cw.id as WidgetId,
                    title: cw.title,
                    description:
                      cw.type === 'schema'
                        ? 'Schema XAML'
                        : cw.type === 'note'
                          ? cw.content.slice(0, 80) || 'Пользовательская заметка'
                          : cw.type === 'embed'
                            ? cw.content || 'Встроенная веб-страница'
                            : 'Пользовательский баннер / GIF',
                    icon:
                      cw.type === 'schema'
                        ? Code2
                        : cw.type === 'embed'
                          ? Globe2
                          : cw.type === 'image'
                            ? ImageIcon
                            : StickyNote,
                    tag: 'myWidgets',
                    groupLabel: t('myWidgets'),
                  })),
                ]}
                ondeletecustom={(id) => {
                  launcher.widgetData = {
                    ...launcher.widgetData,
                    customWidgets: (
                      launcher.widgetData.customWidgets ?? []
                    ).filter((w) => w.id !== id),
                  };
                  launcher.widgets = launcher.widgets.filter((w) => w !== id);
                }}
                enabled={launcher.widgets}
                ontoggle={toggleWidget}
                locale={activeLocale}
                {t}
              />
            {/snippet}
          </DeferredPanel>
        </div>
      {:else if modal === 'settings'}
        <form
          class="settings-form"
          onsubmit={(event) => {
            event.preventDefault();
            saveSettings();
          }}
        >
          <div class="settings-layout">
            <aside class="settings-sidebar">
              <nav
                class="settings-navigation"
                aria-label={t('settingsCategory')}
              >
                {#each Object.entries(settingsCategories) as [tab, category]}
                  <button
                    type="button"
                    aria-pressed={settingsTab === tab}
                    class:selected={settingsTab === tab}
                    onclick={() => {
                      settingsTab = tab as typeof settingsTab;
                      settingsContent?.scrollTo({ top: 0 });
                    }}
                  >
                    <category.icon size={18} aria-hidden="true" />
                    <span><strong>{t(category.label)}</strong></span>
                  </button>
                {/each}
              </nav>
              <div class="settings-sidebar-bottom">
                <span>Schema Launcher</span><small
                  >{LAUNCHER_VERSION}</small
                >
              </div>
            </aside>
            <div class="modal-body settings-body" bind:this={settingsContent}>
              {#key settingsTab}
                <div class="settings-pane">
                  {#if settingsTab !== 'about'}
                    <div class="settings-intro">
                      <div>
                        <h3>
                          {t(settingsCategories[settingsTab].label)}
                        </h3>
                        <p>
                          {t(settingsCategories[settingsTab].help)}
                        </p>
                      </div>
                    </div>
                  {/if}
                  {#if settingsTab === 'general'}
                    <section class="settings-section">
                      <h4>
                        <SettingsIcon size={16} aria-hidden="true" />{t(
                          'settingsLauncherSection'
                        )}
                      </h4>
                      <div class="field">
                        <span>{t('language')}</span>
                        <CustomSelect
                          label={t('language')}
                          value={settingsDraft.locale}
                          options={languageOptions}
                          onchange={(value) =>
                            (settingsDraft.locale = value as Locale)}
                        />
                      </div>
                      <div class="field">
                        <span>{t('webSearchEngine')}</span>
                        <CustomSelect label={t('webSearchEngine')} value={settingsDraft.searchEngine}
                          options={searchEngineOptions}
                          onchange={(value) => settingsDraft.searchEngine = normalizeSearchEngine(value)} />
                      </div>
                      <div class="launcher-setting-row">
                        <span
                          ><strong>{t('welcomeOpen')}</strong><small
                            >{t('welcomeOpenHint')}</small
                          ></span
                        ><button
                          type="button"
                          class="secondary-button"
                          aria-label={t('welcomeOpen')}
                          disabled={settingsSaving}
                          onclick={reopenWelcome}
                          ><ArrowRight size={16} aria-hidden="true" /></button
                        >
                      </div>
                      <label class="switch-row launcher-setting-row"
                        ><span
                          ><strong>{t('closeLauncherAfterLaunch')}</strong
                          ><small>{t('closeLauncherAfterLaunchHelp')}</small
                          ></span
                        ><input
                          type="checkbox"
                          role="switch"
                          bind:checked={settingsDraft.closeLauncherAfterLaunch}
                        /></label
                      >
                      <label class="switch-row launcher-setting-row">
                        <span><strong>{t('discordEnabled')}</strong><small>{t('discordRPCHelp')}</small></span>
                        <input type="checkbox" role="switch" bind:checked={settingsDraft.discordRPCEnabled} />
                      </label>
                      <label class="switch-row launcher-setting-row">
                        <span><strong>{aiSettingsText(activeLocale).label}</strong><small>{aiSettingsText(activeLocale).help}</small></span>
                        <input type="checkbox" role="switch" bind:checked={settingsDraft.disableAiFeatures} />
                      </label>
                      <p class="field-help">{t('backgroundHelp')}</p>
                    </section>
                    {#if !settingsDraft.disableAiFeatures}
                      <section class="settings-section">
                        <h4>
                          <Sparkles size={16} aria-hidden="true" />{aiApiSettingsText(
                            activeLocale
                          ).sectionTitle}
                        </h4>
                        <p class="field-help">
                          {aiApiSettingsText(activeLocale).sectionHelp}
                        </p>
                        <DeferredPanel load={panelLoaders.aiApiConfig} {t}>
                          {#snippet children(AiApiConfigForm)}
                            <AiApiConfigForm locale={activeLocale} />
                          {/snippet}
                        </DeferredPanel>
                      </section>
                    {/if}
                    <section class="settings-section">
                      <h4>
                        <UserRound size={16} aria-hidden="true" />{t(
                          'yourAccount'
                        )}
                      </h4>
                      <div class="settings-account-summary">
                        <SteveAvatar
                          size={32}
                          account={activeAccount}
                          {native}
                        /><span
                          ><strong>{activeAccount.username}</strong><small
                            >{activeAccount.type === 'elyby'
                              ? 'Ely.by'
                              : t(
                                  activeAccount.type === 'microsoft'
                                    ? 'accountMicrosoft'
                                    : 'accountOffline'
                                )}</small
                          ></span
                        >
                      </div>
                      <label class="field"
                        >{t('displayName')}<input
                          bind:value={settingsDraft.username}
                          readonly={activeAccount.type !== 'offline'}
                          maxlength="30"
                        />{#if activeAccount.type !== 'offline'}<span
                            class="field-help"
                            >{t('settingsAccountNameHelp')}</span
                          >{/if}</label
                      >
                    </section>
                    <section class="settings-section">
                      <h4><Instances size={16} aria-hidden="true" />Minecraft</h4>
                      <label class="field"
                        >{t('gameDirectory')}
                        <div class="input-with-button">
                          <input
                            bind:value={settingsDraft.gameDirectory}
                            placeholder={t('gameDirectoryPlaceholder')}
                          /><button
                            type="button"
                            aria-label={t('browseGameDirectory')}
                            onclick={browseDirectory}
                            ><FolderOpen size={17} /></button
                          >
                        </div>
                        <span class="field-help">{t('gameDirectoryHelp')}</span
                        ></label
                      ><label class="field memory-field"
                        >{t('allocatedMemory')}<span class="memory-value"
                          >{t('memoryGB', {
                            amount: memoryAmount(settingsDraft.memoryMB),
                          })}</span
                        ><input
                          type="range"
                          min="1024"
                          max="16384"
                          step="512"
                          style={`--range-progress:${((settingsDraft.memoryMB - 1024) / (16384 - 1024)) * 100}%`}
                          bind:value={settingsDraft.memoryMB}
                        />
                        <div class="range-labels">
                          <span>{t('memoryGB', { amount: 1 })}</span><span
                            >{t('memoryGB', { amount: 16 })}</span
                          >
                        </div></label
                      >
                      <div class="info-note">
                        <Info size={16} />
                        <p>
                          {t('memoryHelp')}
                        </p>
                      </div>
                    </section>
                    {#if native}
                      <section class="settings-section">
                        <h4><Download size={16} aria-hidden="true" />{t('updateHeading')}</h4>
                        <label class="switch-row launcher-setting-row">
                          <span><strong>{t('updateAuto')}</strong><small>{t('updateAutoHelp')}</small></span>
                          <input type="checkbox" role="switch" bind:checked={settingsDraft.autoUpdateLauncher} />
                        </label>
                        <div class="update-actions">
                          <button type="button" class="secondary-button" disabled={updates.busy || updates.status === 'updateInstalled'} onclick={updates.check}>{t('updateCheck')}</button>
                          {#if updates.version && updates.status !== 'updateInstalled'}<button type="button" class="primary-button" disabled={updates.busy} onclick={updates.install}>{t('updateInstall')}</button>{/if}
                        </div>
                        {#if updates.status}<p class="field-help" role="status">{t(updates.status, {version: updates.version})}</p>{/if}
                      </section>
                    {/if}
                    <DeferredPanel load={panelLoaders.maintenance} {t}>
                      {#snippet children(MaintenancePanel)}
                        <MaintenancePanel {native} locale={activeLocale}
                          locked={running || launching || !!downloadJobId || settingsSaving}
                          getconfig={() => serializeConfig(autosaveSnapshot.current)}
                          onrestore={restoreConfiguration} />
                      {/snippet}
                    </DeferredPanel>
                    <details class="settings-extra config-extra">
                      <summary>{t('settingsConfigFiles')}</summary>
                      <div class="config-file-card">
                        <strong>{t('configPath')}</strong><code
                          >{configPath}</code
                        >{#if !native}<p>{t('configBrowserHelp')}</p>{/if}
                        <div>
                          {#if !native}<button
                              type="button"
                              class="secondary-button"
                              onclick={exportConfiguration}
                              >{t('exportConfig')}</button
                            >{/if}<button
                            type="button"
                            class="secondary-button"
                            disabled={!configReady ||
                              running ||
                              launching ||
                              !!downloadJobId}
                            onclick={() => configFileInput?.click()}
                            >{t('importConfig')}</button
                          ><input
                            hidden
                            type="file"
                            bind:this={configFileInput}
                            accept=".json,application/json"
                            aria-label={t('importConfig')}
                            onchange={importConfiguration}
                          />
                        </div>
                      </div>
                    </details>
                  {:else if settingsTab === 'appearance'}
                    <DeferredPanel load={panelLoaders.appearance} {t}>
                      {#snippet children(AppearanceEditor)}
                        <AppearanceEditor
                          bind:settings={settingsDraft}
                          {t}
                          snowSeason={snow.active}
                        />
                      {/snippet}
                    </DeferredPanel>
                  {:else if settingsTab === 'personalization'}
                    <DeferredPanel load={panelLoaders.personalization} {t}>
                      {#snippet children(ExperienceEditor)}
                        <ExperienceEditor
                          bind:experience={settingsDraft.experience}
                          bind:accentColor={settingsDraft.accentColor}
                          appearance={settingsDraft}
                          {t}
                          onpreset={applyPreset}
                          loadPresetUrl={native
                            ? (url) => native.FetchSchemaPreset(url)
                            : undefined}
                        />
                      {/snippet}
                    </DeferredPanel>
                  {:else if settingsTab === 'optimization'}
                    <DeferredPanel load={panelLoaders.optimization} {t}>
                      {#snippet children(AutoTunePanel)}
                        <AutoTunePanel
                          bind:settings={settingsDraft}
                          {instance}
                          {native}
                          {t}
                          locale={activeLocale}
                          busy={running ||
                            launching ||
                            !!downloadJobId ||
                            catalogJob}
                        />
                      {/snippet}
                    </DeferredPanel>
                  {:else if settingsTab === 'developer'}
                    <DeferredPanel load={panelLoaders.developer} {t}>
                      {#snippet children(DeveloperPanel)}
                        <DeveloperPanel
                          bind:settings={settingsDraft}
                          savedEnabled={launcher.settings.developerMode &&
                            configStatus === 'saved'}
                          bind:widgetData={launcher.widgetData}
                          bind:widgets={launcher.widgets}
                          onaddschemawidget={addCustomSchemaWidget}
                          locale={activeLocale}
                          {instance}
                          {native}
                          {t}
                          busy={running ||
                            launching ||
                            !!downloadJobId ||
                            catalogJob}
                          onrefreshcatalog={refreshDeveloperCatalog}
                        />
                      {/snippet}
                    </DeferredPanel>
                  {:else if settingsTab === 'about'}
                    <DeferredPanel load={panelLoaders.about} {t}>
                      {#snippet children(AboutPanel)}
                        <AboutPanel
                          {t}
                          native={!!native}
                          version={LAUNCHER_VERSION}
                          onopenadvanced={() => (settingsTab = 'advanced')}
                        />
                      {/snippet}
                    </DeferredPanel>
                  {:else}
                    <section class="settings-section">
                      <h4>
                        <Terminal size={16} aria-hidden="true" />{t(
                          'settingsJavaSection'
                        )}
                      </h4>
                      <label class="field"
                        >{t('javaExecutable')}
                        <div class="input-with-button">
                          <input
                            bind:value={settingsDraft.javaPath}
                            placeholder="C:\Program Files\Java\bin\javaw.exe"
                          /><button
                            type="button"
                            aria-label={t('settingsJavaChoose')}
                            title={t('settingsJavaChoose')}
                            onclick={browseJava}
                            ><FolderOpen size={17} /></button
                          >
                        </div>
                        <span class="field-help">{t('settingsJavaHelp')}</span
                        ></label
                      >
                      <DeferredPanel load={panelLoaders.java} {t}>
                        {#snippet children(JavaRuntimePanel)}
                          <JavaRuntimePanel
                            settings={settingsDraft}
                            instance={javaSettingsInstance ?? instance}
                            {native}
                            {t}
                            busy={running ||
                              launching ||
                              !!downloadJobId ||
                              catalogJob}
                            oninstalled={useInstalledJava}
                          />
                        {/snippet}
                      </DeferredPanel>
                    </section>
                    <details class="settings-extra">
                      <summary>{t('settingsManualLaunch')}</summary>
                      <p class="field-help">{t('settingsManualLaunchHelp')}</p>
                      <label class="field"
                        >{t('mainClass')}<input
                          bind:value={settingsDraft.mainClass}
                          placeholder="net.minecraft.client.main.Main"
                        /></label
                      ><label class="field"
                        >{t('classpath')}<textarea
                          bind:value={settingsDraft.classPath}
                          placeholder={t('classpathPlaceholder')}
                          rows="3"></textarea></label
                      >
                      <div class="field-grid">
                        <label class="field"
                          >{t('gameArguments')}<textarea
                            bind:value={settingsDraft.gameArgs}
                            placeholder={t('argumentPlaceholder')}
                            rows="3"></textarea></label
                        ><label class="field"
                          >{t('javaArguments')}<span class="optional"
                            >{t('optional')}</span
                          ><textarea
                            bind:value={settingsDraft.javaArgs}
                            placeholder={t('argumentPlaceholder')}
                            rows="3"></textarea></label
                        >
                      </div>
                      <span class="field-help"
                        >{t('sharedConfigurationHelp')}</span
                      >
                    </details>{/if}{#if formError}<p
                      class="form-error"
                      role="alert"
                    >
                      {formError}
                    </p>{/if}
                </div>{/key}
            </div>
          </div>
          <div class="modal-footer settings-footer">
            <div class="settings-footer-info">
              <button
                class="text-button"
                type="button"
                disabled={settingsSaving}
                onclick={() => {
                  settingsDraft = { ...createDefaultState().settings };
                }}><RotateCcw size={13} />{t('resetPreferences')}</button
              >
              <span
                class="settings-save-status"
                class:has-changes={settingsChanged}
                role="status"
                >{t(
                  settingsSaving
                    ? 'savingConfig'
                    : configStatus === 'error'
                      ? 'configSaveFailed'
                      : settingsChanged
                        ? 'settingsUnsaved'
                        : 'settingsUpToDate'
                )}</span
              >
              {#if githubRepositoryUrl}
                <a class="settings-github" href={githubRepositoryUrl} target="_blank" rel="noreferrer">GitHub</a>
              {/if}
            </div>
            <div>
              <button
                type="button"
                class="plain-button"
                disabled={settingsSaving}
                onclick={closeModal}>{t('cancel')}</button
              ><button
                class="primary-button"
                type="submit"
                disabled={settingsSaving || !settingsChanged}
                >{t(
                  settingsSaving ? 'savingConfig' : 'saveChanges'
                )}{#if settingsSaving}<LoaderCircle
                    class="spin"
                    size={15}
                  />{:else}<Check size={15} />{/if}</button
              >
            </div>
          </div>
        </form>
      {:else if modal === 'account'}
        <DeferredPanel load={panelLoaders.account} {t}>
          {#snippet children(AccountManager)}
            <AccountManager
              {t}
              {native}
              accounts={launcher.accounts}
              activeAccountId={launcher.activeAccountId}
              onskins={() => openModal('skins')}
              onchange={updateAccounts}
            />
          {/snippet}
        </DeferredPanel>
      {:else if modal === 'skins'}
        <DeferredPanel load={panelLoaders.skins} {t}>
          {#snippet children(SkinManager)}
            <SkinManager
              {t}
              {native}
              account={activeAccount}
              onaccounts={() => openModal('account')}
            />
          {/snippet}
        </DeferredPanel>
      {:else}
        <div class="modal-body">
          <DeferredPanel load={panelLoaders.about} {t}>
            {#snippet children(AboutPanel)}
              <AboutPanel {t} native={!!native} version={LAUNCHER_VERSION} onopenadvanced={() => openSettings('advanced')} />
            {/snippet}
          </DeferredPanel>
        </div>
        <div class="modal-footer">
          <button class="primary-button" onclick={closeModal}
            >{t('gotIt')}<Check size={15} /></button
          >
        </div>
      {/if}
    </dialog>
  {/if}
  {#if configReady && setupVisible}
    <div class="welcome-shell">
      <DeferredPanel load={panelLoaders.welcome} t={welcomeText}>
        {#snippet children(WelcomeWizard)}
          <WelcomeWizard
            bind:settings={welcomeSettingsDraft}
            bind:language={setupLanguage}
            bind:accountMode={welcomeAccountMode}
            account={welcomeAccount}
            {native}
            nativeAvailable={!!native}
            onaccountselected={selectWelcomeAccount}
            onpickdirectory={() =>
              native?.SelectGameDirectory() ?? Promise.resolve('')}
            busy={setupSaving}
            closing={setupClosing}
            noDecorativeMotion={welcomeSettingsDraft.developerMode &&
              welcomeSettingsDraft.developer.disableAnimations}
            error={setupFailed ? welcomeText('wizardSaveError') : ''}
            oncomplete={completeSetup}
            oncancel={setupReopened ? cancelWelcome : undefined}
            onclose={native ? quitDesktopApp : undefined}
          />
        {/snippet}
      </DeferredPanel>
    </div>
  {/if}
  <AlertDialog
    open={!!stopRequest}
    title={t('stopMinecraft')}
    message={t('consoleStopConfirm')}
    confirmLabel={t('stopMinecraft')}
    cancelLabel={t('cancel')}
    closeLabel={t('closeDialog')}
    tone="danger"
    onconfirm={() => void confirmStopMinecraft()}
    oncancel={() => (stopRequest = null)}
  />
  <AlertDialog
    open={!!deleteRequest}
    title={t('removeNamed', { name: deleteRequest ? instanceName(deleteRequest) : '' })}
    message={t(native ? 'instanceDeleteConfirm' : 'instanceRemoveConfirm')}
    confirmLabel={t('instanceDeleteAction')}
    cancelLabel={t('cancel')}
    closeLabel={t('closeDialog')}
    tone="danger"
    onconfirm={() => void confirmRemoveInstance()}
    oncancel={() => (deleteRequest = undefined)}
  />
  <AlertDialog
    open={!!launchAnywayPrompt}
    title={t('modConflictLaunchAnywayTitle')}
    message={t('modConflictLaunchAnywayMessage', {
      issues: launchAnywayPrompt?.lines.join('\n') ?? '',
    })}
    confirmLabel={t('modConflictLaunchAnyway')}
    cancelLabel={t('modConflictDontLaunch')}
    closeLabel={t('closeDialog')}
    tone="danger"
    onconfirm={() => answerLaunchAnyway(true)}
    oncancel={() => answerLaunchAnyway(false)}
  />
  {#if quickActionsOpen && QuickActions}
    <QuickActions locale={activeLocale} searchEngine={launcher.settings.searchEngine} bind:open={quickActionsOpen} commands={quickCommands} {t} />
  {/if}
</div>

<style>
  .update-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .modal.tools-modal, .modal.about-modal {
    width: min(860px, calc(100vw - 32px));
  }
  .welcome-shell {
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  .welcome-shell :global(.deferred-panel) {
    height: 100%;
    background: var(--surface);
  }
  .desktop-shell:has(.welcome-shell) {
    padding: 0;
    gap: 0;
  }
  .modal.installer-modal {
    width: min(900px, calc(100vw - 32px));
    height: min(740px, calc(100dvh - 32px));
    max-width: none;
    max-height: calc(100dvh - 32px);
    overflow: hidden;
  }
  .modal.installer-modal[open] {
    display: flex;
    flex-direction: column;
  }
  .modal.accounts-modal {
    width: min(720px, calc(100vw - 32px));
    height: min(740px, calc(100dvh - 32px));
    overflow: hidden;
  }
  .modal.accounts-modal[open] {
    display: flex;
    flex-direction: column;
  }
  .accounts-modal .modal-header {
    flex: 0 0 auto;
  }
  .accounts-modal :global(.accounts-body) {
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
  .modal.skins-modal {
    width: min(880px, calc(100vw - 32px));
    height: min(740px, calc(100dvh - 32px));
    overflow: hidden;
  }
  .modal.skins-modal[open] {
    display: flex;
    flex-direction: column;
  }
  .skins-modal .modal-header {
    flex: 0 0 auto;
  }
  .skins-modal :global(.skins-body) {
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
  .modal.catalog-modal {
    height: min(740px, calc(100dvh - 32px));
    max-height: calc(100dvh - 32px);
    overflow: hidden;
  }
  .modal.catalog-modal[open] {
    display: flex;
    flex-direction: column;
  }
  .catalog-modal :global(.catalog-browser) {
    min-height: 0;
    overflow: auto;
    scrollbar-gutter: stable;
  }
  .modal:is(
      .catalog-modal,
      .accounts-modal,
      .skins-modal,
      .installer-modal,
      .news-modal
    )
    :global(.deferred-panel) {
    flex: 1;
    min-height: 0;
  }
  .instance-search {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
    padding: 0 11px;
    min-height: 42px;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--surface-soft);
    color: var(--muted);
  }
  .instance-search:focus-within {
    border-color: var(--accent);
  }
  .instance-search > :global(svg) {
    flex-shrink: 0;
  }
  .instance-search input {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 8px 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-size: 11px;
  }
  .instance-search input::placeholder {
    color: var(--muted);
  }
  .instance-search input::-webkit-search-cancel-button {
    -webkit-appearance: none;
  }
  .instance-search-empty {
    padding: 24px 12px;
    text-align: center;
    color: var(--muted);
    font-size: 11px;
  }
  .instance-list-row > .instance-row-actions {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    flex: 0 1 auto;
    max-width: 100%;
  }
  .instance-row-actions :global(button),
  .instance-row-actions .selected-badge {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  @media (max-width: 680px) {
    .instance-list-row {
      flex-wrap: wrap;
    }
    .instance-list-copy {
      flex-basis: calc(100% - 52px);
    }
    .instance-list-row > .instance-row-actions {
      flex-basis: 100%;
    }
  }
  .launcher-setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    border: 0;
    border-top: 1px solid var(--border-soft);
    border-radius: 0;
    background: transparent;
    padding: 16px 0;
    margin: 0;
  }
  .launcher-setting-row > span {
    display: grid;
    gap: 6px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .launcher-setting-row strong {
    font-size: 12px;
    font-weight: 500;
  }
  .launcher-setting-row small {
    font-size: 11px;
    line-height: 1.6;
    color: var(--muted);
  }
  .desktop-shell.app-shell {
    height: 100dvh;
    min-height: 0;
    overflow: hidden;
    position: relative;
    background: var(--page);
    color: var(--text);
  }
  .desktop-shell .app-header.launcher-header {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: 0 0 auto;
    min-width: 0;
    height: 64px;
    padding-block: 8px;
    padding-inline: calc(var(--workspace-dock-inset) + var(--workspace-padding)) calc(var(--workspace-edge-inset) + var(--workspace-padding));
    gap: 20px;
    margin: 0;
    border: 0;
    background: transparent;
    backdrop-filter: none;
    box-shadow: none;
  }
  .desktop-shell[data-navigation-side='right'] .app-header.launcher-header {
    padding-inline: calc(var(--workspace-edge-inset) + var(--workspace-padding)) calc(var(--workspace-dock-inset) + var(--workspace-padding));
  }
  .launcher-page-title { margin: 0; min-width: 0; font-size: calc(24px + var(--ui-text-offset)); line-height: 1.33; font-weight: 400; overflow-wrap: anywhere; }
  .launcher-header-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
  }
  .instance-workspace {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .desktop-download {
    padding: 8px 18px;
    border-top: 1px solid var(--win-border-soft, var(--border));
    background: var(--win-header, rgba(var(--surface-soft-rgb), 0.56));
    backdrop-filter: var(--glass-filter, blur(14px));
    flex-shrink: 0;
  }
  .desktop-config-status {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 18px;
    color: var(--danger);
    font-size: 11px;
    flex-shrink: 0;
  }
  .desktop-config-status button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent-dark);
  }

  @media (max-width: 700px) {
    .desktop-shell .app-header.launcher-header { gap: 8px; }
    .launcher-page-title { font-size: 20px; }
  }

</style>
