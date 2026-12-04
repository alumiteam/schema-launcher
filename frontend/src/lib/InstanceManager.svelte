<script lang="ts">
  import OverflowText from './OverflowText.svelte';
  import {
    Terminal,
    VersionFile,
    Package,
    Texture,
    Shader,
    Camera,
    Play,
    X,
    LoaderCircle,
    FolderOpen,
    World,
    Clock3,
    Journal,
    Copy,
  } from './icons';
  import type { Instance, Settings } from './model';
  import { getInstanceIcon, getInstanceRoot } from './model';
  import InstanceIcon from './InstanceIcon.svelte';
  import type {
    NativeApp,
    InstallRequest,
    DownloadProgress,
    InstanceContentKind,
  } from './native';
  import type { Locale, Translator, TranslationKey } from './i18n';
  import type { InstallerDraft } from './catalog';
  import GameConsole from './GameConsole.svelte';
  import ModConflicts from './ModConflicts.svelte';
  import type { ModConflictReport } from './mod-conflicts';
  import PluginWidget from './PluginWidget.svelte';
  import DownloadStatus from './DownloadStatus.svelte';
  import DeferredPanel from './DeferredPanel.svelte';
  import { panelLoaders } from './panel-loaders';
  import { createAdventurePassportTranslator } from './adventure-passport.i18n';
  import { transferText } from './modpack-transfer.i18n';
  export type ManagerTab =
    | 'console'
    | 'version'
    | 'transfer'
    | 'mods'
    | 'resourcepacks'
    | 'shaderpacks'
    | 'worlds'
    | 'activity'
    | 'passport'
    | 'screenshots';
  const deferredTabs = {
    passport: panelLoaders.managerPassport,
    activity: panelLoaders.managerActivity,
    version: panelLoaders.instance,
    mods: panelLoaders.managerContent,
    resourcepacks: panelLoaders.managerContent,
    shaderpacks: panelLoaders.managerContent,
    worlds: panelLoaders.managerWorlds,
  };
  function preloadTab(tab: ManagerTab) {
    if (tab !== 'console' && tab !== 'screenshots' && tab !== 'transfer') deferredTabs[tab].preload();
  }
  let {
    instance,
    settings,
    native,
    t,
    locale,
    tab = $bindable<ManagerTab>('console'),
    sessionId = '',
    running,
    launching,
    stopping = false,
    busy,
    progress,
    downloadName,
    launchError = '',
    launchPreparation = '',
    modReport = null,
    onmodreport,
    onlaunch,
    onstop,
    onversion,
    ontransfer,
    onclose,
    oncancelDownload,
    onbrowsemods,
    onsettings,
    onnotify,
    onbackupchange,
  }: {
    instance: Instance;
    settings: Settings;
    native?: NativeApp;
    t: Translator;
    locale: Locale;
    tab?: ManagerTab;
    sessionId?: string;
    running: boolean;
    launching: boolean;
    stopping?: boolean;
    busy: boolean;
    progress?: DownloadProgress | null;
    downloadName: string;
    launchError?: string;
    launchPreparation?: string;
    modReport?: ModConflictReport | null;
    onmodreport?: (report: ModConflictReport) => void;
    onlaunch: () => void;
    onstop: () => void;
    onversion: (draft: InstallerDraft) => void | Promise<void>;
    ontransfer?: (request: InstallRequest, token: string) => Promise<void>;
    onclose: () => void;
    oncancelDownload: () => void;
    onbrowsemods: (kind?: InstanceContentKind) => void;
    onsettings: () => void;
    onnotify: (message: string, error?: boolean) => void;
    onbackupchange?: (enabled: boolean) => void;
  } = $props();
  let versionDraft = $state<InstallerDraft>({
    name: '',
    icon: 'grass',
    version: '',
    loader: 'Vanilla',
    loaderVersion: '',
  });
  $effect(() => {
    versionDraft = {
      name: instance.name,
      icon: getInstanceIcon(instance),
      iconImage: instance.iconImage,
      useCatalogIcon: instance.useCatalogIcon,
      version: instance.version,
      loader: instance.loader,
      loaderVersion: instance.loaderVersion || '',
    };
  });
  const launchActionLabel = $derived<TranslationKey>(
    stopping
      ? 'stoppingMinecraft'
      : running
        ? 'stopMinecraft'
        : launching
          ? 'startingMinecraft'
          : 'managerLaunch'
  );
  const tabs: {
    id: ManagerTab;
    label?: TranslationKey;
    icon: typeof Terminal;
  }[] = $derived([
    { id: 'version', label: 'managerVersion', icon: VersionFile },
    ...(native && ontransfer ? [{ id: 'transfer' as const, icon: Copy }] : []),
    { id: 'mods', label: 'managerMods', icon: Package },
    { id: 'resourcepacks', label: 'managerResources', icon: Texture },
    { id: 'shaderpacks', label: 'managerShaders', icon: Shader },
    { id: 'worlds', label: 'managerWorlds', icon: World },
    { id: 'console', label: 'managerConsole', icon: Terminal },
    { id: 'activity', label: 'playtimeActivity', icon: Clock3 },
    { id: 'passport', icon: Journal },
    { id: 'screenshots', label: 'managerScreenshots', icon: Camera },
  ]);
  const passportText = $derived(createAdventurePassportTranslator(locale));
  function tabLabel(item: (typeof tabs)[number]) {
    if (item.id === 'transfer') return transferText(locale)('title');
    return item.id === 'passport' ? passportText('title') : t(item.label!);
  }
  async function openFolder() {
    const path =
      instance.installation?.directory ||
      getInstanceRoot(instance, settings.gameDirectory);
    if (!native) {
      onnotify(t('openFolderDesktop'));
      return;
    }
    if (!path) {
      onsettings();
      return;
    }
    try {
      await native.OpenGameDirectory(path);
    } catch {
      onnotify(t('nativeError'), true);
    }
  }
</script>

<div class="instance-manager">
  <nav class="manager-nav" aria-label={t('managerTitle')}>
    <div class="instance-identity">
      <InstanceIcon {instance} size={32} />
      <div>
        <strong title={instance.name}
          ><OverflowText text={instance.name} /></strong
        ><span>{instance.loader} · {instance.version}</span>
      </div>
    </div>
    {#each tabs as item}
      {#if item.id === 'mods' || item.id === 'console'}<hr />{/if}
      <button
        class:active={tab === item.id}
        aria-current={tab === item.id ? 'page' : undefined}
        onpointerenter={() => preloadTab(item.id)}
        onfocus={() => preloadTab(item.id)}
        onclick={() => (tab = item.id)}
        ><item.icon size={18} /><span>{tabLabel(item)}</span></button
      >{/each}
    <button class="folder-button" onclick={openFolder}
      ><FolderOpen size={17} /><span>{t('openFolder')}</span></button
    >
  </nav>
  <section
    class="manager-content"
    class:console-content={tab === 'console'}
    class:version-content={tab === 'version'}
    aria-label={tabLabel(tabs.find((item) => item.id === tab)!)}
  >
    {#if progress}<DownloadStatus
        {progress}
        name={downloadName}
        {t}
        oncancel={oncancelDownload}
      />{/if}
    {#if launchPreparation}
      <p class="launch-preparation" role="status">
        <LoaderCircle size={17} class="spin" />{launchPreparation}
      </p>
    {/if}
    {#key tab}<div
        class="manager-pane"
        class:console-pane={tab === 'console'}
        class:version-pane={tab === 'version'}
      >
        {#if tab === 'console'}
          {#if modReport && (modReport.issues.length || !modReport.complete)}<ModConflicts
              report={modReport}
              {locale}
            />{/if}
          <GameConsole
            {locale}
            {native}
            {t}
            {sessionId}
            {launching}
            {stopping}
            {launchError}
            activity={progress &&
            !['complete', 'cancelled', 'error'].includes(progress.phase)
              ? 'installing'
              : launching
                ? 'launching'
                : 'idle'}
            performanceMode={settings.performanceMode}
            aiDisabled={!!settings.disableAiFeatures}
            title={instance.name}
          />
        {:else if tab === 'passport'}
          <DeferredPanel load={panelLoaders.managerPassport} {t}>
            {#snippet children(AdventurePassport)}
              <AdventurePassport
                {instance}
                {settings}
                {native}
                {locale}
                {running}
                {onnotify}
                onworlds={() => (tab = 'worlds')}
              />
            {/snippet}
          </DeferredPanel>
        {:else if tab === 'activity'}
          <DeferredPanel load={panelLoaders.managerActivity} {t}>
            {#snippet children(PlaytimeStats)}
              <PlaytimeStats
                {instance}
                {locale}
                {t}
                activeSessionId={running ? sessionId : ''}
              />
            {/snippet}
          </DeferredPanel>
        {:else if tab === 'version'}
          <h3>{t('managerVersion')}</h3>
          <p class="manager-help">{t('managerVersionHelp')}</p>
          {#if running}<p class="manager-message">
              {t('managerContentLocked')}
            </p>{/if}
          <DeferredPanel load={panelLoaders.instance} {t}>
            {#snippet children(InstanceInstaller)}
              <InstanceInstaller
                bind:draft={versionDraft}
                catalogImage={instance.catalog?.iconURL}
                {native}
                {t}
                {locale}
                settings={{
                  gameDirectory: getInstanceRoot(
                    instance,
                    settings.gameDirectory
                  ),
                  javaPath: settings.javaPath,
                }}
                oncreate={onversion}
                oncancel={onclose}
                busy={busy || running || launching}
                existing={instance}
              />
            {/snippet}
          </DeferredPanel>
        {:else if tab === 'transfer' && native && ontransfer}
          <DeferredPanel load={panelLoaders.managerTransfer} {t}>
            {#snippet children(ModpackTransfer)}
              <ModpackTransfer {instance} {settings} {native} {t} {locale} busy={busy || running || launching} onapply={ontransfer!} />
            {/snippet}
          </DeferredPanel>
        {:else if tab === 'mods' || tab === 'resourcepacks' || tab === 'shaderpacks'}
          {@const contentKind = tab}
          <DeferredPanel load={panelLoaders.managerContent} {t}>
            {#snippet children(InstanceContent)}
              <InstanceContent
                {instance}
                {settings}
                {native}
                {locale}
                running={running || launching || busy}
                kind={contentKind}
                {onmodreport}
                {onnotify}
                {onbrowsemods}
              />
            {/snippet}
          </DeferredPanel>
        {:else if tab === 'worlds'}
          <DeferredPanel load={panelLoaders.managerWorlds} {t}>
            {#snippet children(InstanceWorlds)}
              <InstanceWorlds
                {instance}
                {settings}
                {native}
                {t}
                {locale}
                running={running || launching || busy}
                {onnotify}
                {onbackupchange}
              />
            {/snippet}
          </DeferredPanel>
        {:else}
          <PluginWidget
            widget="screenshots"
            {settings}
            {instance}
            {native}
            processId={null}
            {running}
            {t}
            {onnotify}
          />
        {/if}
      </div>{/key}
  </section>
</div>
{#if tab !== 'version' || running || launching || stopping}
  <div class="manager-footer">
    <span class="manager-status" class:error={!!launchError}
      ><i class:running class:error={!!launchError}></i>{launchPreparation ||
        t(
          launchError
            ? 'consolePhaseError'
            : stopping
              ? 'stoppingMinecraft'
              : progress &&
                  !['complete', 'cancelled', 'error'].includes(progress.phase)
                ? 'downloading'
                : running
                  ? 'minecraftRunning'
                  : launching
                    ? 'startingMinecraft'
                    : 'readyToLaunch'
        )}</span
    >
    <div>
      <button class="secondary-button" onclick={onclose}
        >{t('closeDialog')}</button
      ><button
        class="primary-button"
        class:stop-game={running}
        disabled={stopping || (!running && (launching || busy))}
        aria-label={t(launchActionLabel)}
        onclick={running ? onstop : onlaunch}
        >{#if stopping}<LoaderCircle size={15} class="spin" />
        {:else if running}<X size={15} />
        {:else if launching}<LoaderCircle size={15} class="spin" />
        {:else}<Play size={15} />{/if}{t(launchActionLabel)}</button
      >
    </div>
  </div>
{/if}

<style>
  .instance-manager {
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    gap: 8px;
    padding: 8px;
    background: var(--m3-surface-container-low);
  }
  .manager-nav {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 16px 12px;
    background: transparent;
    overflow: auto;
  }
  .instance-identity {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    flex-shrink: 0;
    padding: 3px 8px 17px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--border-soft);
  }
  .manager-nav hr {
    flex-shrink: 0;
    width: 100%;
    border: 0;
    border-top: 1px solid var(--border);
    margin: 8px 0;
  }
  .instance-identity :global(.block-icon) {
    flex-shrink: 0;
  }
  .instance-identity > div {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 5px;
    min-width: 0;
    flex: 1;
  }
  .instance-identity strong {
    display: block;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text);
  }
  .instance-identity span:not(.overflow-text) {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .manager-nav button {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
    min-height: 48px;
    padding: 12px 16px;
    border: 0;
    border-radius: 24px;
    background: transparent;
    color: var(--text-soft);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
    transition:
      background-color 160ms ease,
      color 160ms ease;
  }
  .manager-nav button:hover {
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .manager-nav button.active {
    color: var(--m3-on-primary-container);
    background: var(--m3-primary-container);
  }
  .manager-nav button :global(svg) {
    flex-shrink: 0;
  }
  .manager-nav button span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .manager-nav .folder-button {
    margin-top: auto;
    background: var(--surface-soft);
  }
  .manager-content {
    min-height: 0;
    min-width: 0;
    overflow: auto;
    padding: 24px;
    border-radius: 24px;
    background: var(--m3-surface-container);
    overscroll-behavior: contain;
    contain: layout style;
  }
  .manager-content.console-content {
    display: flex;
    flex-direction: column;
  }
  .manager-pane {
    min-width: 0;
    will-change: opacity, transform;
    animation: manager-pane-enter var(--motion-base, 220ms)
      var(--motion-ease-out, ease-out) both;
  }
  .launch-preparation {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    margin: 0 0 14px;
    padding: 11px 13px;
    border: 1px solid var(--border);
    border-radius: 16px;
    color: var(--accent-dark);
    background: var(--accent-light);
    font-size: 12px;
    line-height: 1.6;
    overflow-wrap: anywhere;
    flex-shrink: 0;
  }
  .launch-preparation :global(svg) {
    flex-shrink: 0;
  }
  .manager-pane.console-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    gap: 16px;
  }
  .manager-content.version-content,
  .manager-pane.version-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .manager-pane.version-pane > h3,
  .manager-pane.version-pane > .manager-help,
  .manager-pane.version-pane > .manager-message {
    flex-shrink: 0;
  }
  @keyframes manager-pane-enter {
    from {
      opacity: 0;
      transform: translate3d(0, 7px, 0);
    }
    to {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }
  :global(.app-shell[data-performance='economy']) .manager-pane {
    animation: none;
  }
  h3 {
    margin: 0 0 14px;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.3px;
    color: var(--text);
  }
  .manager-help {
    color: var(--text-soft);
    font-size: 12px;
    line-height: 1.65;
    margin: 0 0 18px;
  }
  .manager-message {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text-soft);
    font-size: 12px;
  }
  .manager-footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 15px 20px;
    background: var(--m3-surface-container-low);
    flex: 0 0 auto;
  }
  .manager-footer > div {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 9px;
    min-width: 0;
    margin-left: auto;
    max-width: 100%;
  }
  .manager-footer button {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .manager-footer button :global(svg) {
    flex-shrink: 0;
  }
  .manager-footer .stop-game {
    color: var(--danger);
    border-color: var(--danger);
    background: var(--surface-floating-soft);
  }
  .manager-status {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--muted);
    font-size: 11px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .manager-status i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--icon);
    flex-shrink: 0;
  }
  .manager-status i.running {
    background: var(--accent);
  }
  .manager-status.error {
    color: var(--danger);
  }
  .manager-status i.error {
    background: var(--danger);
  }
  .manager-content :global(.advanced-widget) {
    background: transparent;
    padding: 0;
    border: 0;
    box-shadow: none;
  }
  @media (max-width: 760px) {
    .instance-manager {
      grid-template-columns: 176px minmax(0, 1fr);
    }
    .manager-content {
      padding: 14px;
    }
    .manager-nav button {
      gap: 7px;
      padding: 10px 6px;
      font-size: 11px;
    }
    .manager-footer {
      padding: 12px 14px;
    }
    .manager-footer .manager-status {
      display: none;
    }
  }
  @media (max-width: 520px) {
    .instance-manager {
      display: flex;
      flex-direction: column;
    }
    .manager-nav {
      flex-direction: row;
      flex-shrink: 0;
      padding: 7px;
      border-right: 0;
      border-bottom: 1px solid var(--border);
      overflow-x: auto;
      overflow-y: hidden;
    }
    .instance-identity {
      display: none;
    }
    .manager-nav hr {
      width: 1px;
      height: 22px;
      border-top: 0;
      border-left: 1px solid var(--border);
      margin: 6px 4px;
    }
    .manager-nav button {
      white-space: nowrap;
      flex: 0 0 auto;
    }
    .manager-nav .folder-button {
      margin-top: 0;
    }
    .manager-content {
      flex: 1;
      min-height: 0;
    }
    .manager-footer {
      justify-content: flex-end;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .manager-pane {
      animation: none;
    }
  }
</style>
