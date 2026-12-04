<script module lang="ts">
  import { createHorizonReleaseCache } from './horizon';
  const fetchDesktopReleases = createHorizonReleaseCache();
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    ArrowLeft,
    Blocks,
    Camera,
    Check,
    ChevronRight,
    Download,
    ExternalLink,
    FolderOpen,
    Package,
    Play,
    RefreshCw,
    Shader,
    RotateCcw,
    SlidersHorizontal,
    ShieldCheck,
    Square,
    Trash2,
    Texture,
    UserRound,
    Wrench,
    X,
  } from './icons';
  import { listenDesktopEvent, openExternalURL } from './desktop-runtime';
  import type { Account, DownloadProgress, NativeApp } from './native';
  import type { Locale } from './i18n';
  import {
    formatHorizonBytes,
    formatHorizonDate,
    normalizeHorizonPreferences,
    type HorizonExitEvent,
    type HorizonInstalledBuild,
    type HorizonLogEvent,
    type HorizonPreferences,
    type HorizonPrepareProgress,
    type HorizonReleaseInfo,
    type HorizonStatus,
  } from './horizon';
  import { createHorizonTranslator } from './horizon.i18n';
  import { createContentTranslator } from './content.i18n';
  import { createTranslator } from './i18n';
  import type { HorizonPresenceContext } from './presence';
  import HorizonLogo from './HorizonLogo.svelte';
  import HorizonContent from './HorizonContent.svelte';
  import CustomSelect from './CustomSelect.svelte';

  interface Props {
    locale: Locale;
    preferences: HorizonPreferences;
    schemaMcDir: string;
    account?: Account | null;
    native?: NativeApp;
    onUpdatePreferences: (next: HorizonPreferences) => void;
    onActivityChange?: (activity: HorizonPresenceContext | null) => void;
    onOpenAccounts?: () => void;
    onBack: () => void;
  }

  type HorizonView = 'play' | 'versions' | 'content' | 'settings';

  const HORIZON_WEBSITE = 'https://playhorizon.dev';
  const MINECRAFT_LICENSE_HELP = 'https://help.minecraft.net/hc/en-us/articles/6657208607501';
  const HORIZON_GITHUB_API =
    'https://api.github.com/repos/horizon-rust/horizon/releases?per_page=40';
  const HORIZON_DOWNLOAD_JOB = '__schema_horizon_client__';

  let {
    locale,
    preferences,
    schemaMcDir,
    account = null,
    native,
    onUpdatePreferences,
    onActivityChange,
    onOpenAccounts,
    onBack,
  }: Props = $props();

  const ht = $derived(createHorizonTranslator(locale));
  const ct = $derived(createContentTranslator(locale));
  const t = $derived(createTranslator(locale));
  const shelves = [
    { kind: 'mods', icon: Blocks },
    { kind: 'shaderpacks', icon: Shader },
    { kind: 'resourcepacks', icon: Texture },
    { kind: 'screenshots', icon: Camera },
  ] as const;
  let contentKind = $state<(typeof shelves)[number]['kind']>('mods');

  let activeView = $state<HorizonView>('play');
  let status = $state.raw<HorizonStatus | null>(null);
  let statusLoading = $state(false);
  let releases = $state.raw<HorizonReleaseInfo[]>([]);
  let releasesLoading = $state(false);
  let releasesError = $state(false);
  let logs = $state.raw<string[]>([]);
  let pendingLogs: string[] = [];
  let logFrame = 0;
  let statusRevision = 0;
  let exitRevision = 0;
  let noticeText = $state('');
  let noticeTone = $state<'neutral' | 'ok' | 'error'>('neutral');

  let downloadingBuildId = $state('');
  let downloadPhase = $state<'download' | 'extract'>('download');
  let downloadPercent = $state(0);
  let downloadFile = $state('');

  let preparing = $state(false);
  let prepareMessage = $state('');
  let prepareFraction = $state<number | null>(null);
  let busy = $state(false);
  let handlingPreparePromise = false;
  let prepareStarted = $state(false);

  let logScrollEl = $state<HTMLDivElement>();
  let stageEl: HTMLElement;

  const normalizedPrefs = $derived(normalizeHorizonPreferences(preferences));
  const effectiveMcDir = $derived(
    normalizedPrefs.mcDir || status?.minecraftDir || schemaMcDir || ''
  );

  const installedBuilds = $derived<HorizonInstalledBuild[]>(
    status?.installedBuilds ?? []
  );
  const selectedBuild = $derived<HorizonInstalledBuild | null>(
    installedBuilds.find((b) => b.id === normalizedPrefs.selectedBuildId) ??
      installedBuilds[0] ??
      null
  );
  const installedIds = $derived(new Set(installedBuilds.map((b) => b.id)));
  const buildOptions = $derived(installedBuilds.map((build) => ({
    value: build.id,
    label: build.label,
    description: `Minecraft ${build.mcVersion} · Java ${build.javaMajor}`,
  })));

  const nightlyOrFirstRelease = $derived(
    releases.find((r) => r.nightly) ?? releases[0] ?? null
  );

  const updateAvailable = $derived(
    selectedBuild &&
      nightlyOrFirstRelease &&
      !installedIds.has(nightlyOrFirstRelease.buildId)
      ? nightlyOrFirstRelease
      : null
  );

  const extraLocalBuilds = $derived(
    installedBuilds.filter((b) => !releases.some((r) => r.buildId === b.id))
  );

  const runningProcess = $derived(prepareStarted || Boolean(status?.running));
  const isDownloading = $derived(downloadingBuildId.length > 0);
  const isBusy = $derived(busy || isDownloading || preparing);
  const downloadingRelease = $derived(
    downloadingBuildId
      ? (releases.find((r) => r.buildId === downloadingBuildId) ?? null)
      : null
  );
  const horizonRpcActivity = $derived<HorizonPresenceContext>({
    phase: isDownloading
      ? 'downloading'
      : preparing || status?.activeAction === 'prepare'
        ? 'preparing'
        : runningProcess &&
            (!status?.activeAction || status.activeAction === 'play')
          ? 'playing'
          : activeView === 'versions'
            ? 'versions'
            : activeView === 'settings'
              ? 'settings'
              : 'idle',
    buildLabel: isDownloading
      ? downloadingRelease?.title || downloadingBuildId
      : selectedBuild?.label || undefined,
    mcVersion: selectedBuild?.mcVersion || '26.3',
  });

  $effect(() => {
    onActivityChange?.(horizonRpcActivity);
  });

  const eyebrowLabel = $derived(
    !selectedBuild
      ? ht('eyebrowNotInstalled')
      : selectedBuild.prepared
        ? ht('eyebrowPrepared')
        : ht('eyebrowNeedsPrepare')
  );

  const summaryText = $derived(
    !selectedBuild
      ? ht('playSummaryNeedBuild')
      : !selectedBuild.prepared
        ? ht('playSummaryNeedPrepare')
        : ht('playSummaryReady')
  );

  const accountSummary = $derived(
    !account
      ? ht('accountNone')
      : account.type === 'microsoft'
        ? ht('accountMicrosoft', { name: account.username })
        : ht('accountOffline', { name: account.username })
  );

  function patchPrefs(patch: Partial<HorizonPreferences>) {
    onUpdatePreferences({
      ...normalizedPrefs,
      ...patch,
    });
  }

  function appendLog(line: string) {
    if (!line) return;
    if (pendingLogs.length === 300) pendingLogs.shift();
    pendingLogs.push(line);
    if (activeView === 'settings' && !logFrame)
      logFrame = requestAnimationFrame(flushLogs);
  }

  function flushLogs() {
    cancelAnimationFrame(logFrame);
    logFrame = 0;
    if (!pendingLogs.length) return;
    logs = [...logs, ...pendingLogs].slice(-300);
    pendingLogs = [];
    if (logScrollEl) {
      void tick().then(() => {
        if (logScrollEl) logScrollEl.scrollTop = logScrollEl.scrollHeight;
      });
    }
  }

  function setNotice(tone: 'neutral' | 'ok' | 'error', text: string) {
    noticeTone = tone;
    noticeText = text;
  }

  function showView(view: HorizonView) {
    if (view === activeView) return;
    activeView = view;
    stageEl.scrollTop = 0;
    if (view === 'settings') flushLogs();
  }

  async function refreshStatus() {
    if (!native) return;
    const ticket = ++statusRevision;
    statusLoading = true;
    await tick();
    try {
      const next = await native.GetHorizonStatus(
        normalizedPrefs.gameDir,
        normalizedPrefs.mcDir,
        schemaMcDir,
        normalizedPrefs.selectedBuildId
      );
      if (ticket !== statusRevision) return;
      if (!status && pendingLogs.length === 0 && logs.length === 0) logs = next.logs;
      status = next;
      if (
        next.installedBuilds.length > 0 &&
        !next.installedBuilds.some(
          (b) => b.id === normalizedPrefs.selectedBuildId
        )
      ) {
        patchPrefs({ selectedBuildId: next.installedBuilds[0].id });
      }
    } catch (error) {
      if (ticket === statusRevision)
        setNotice('error', ht('actionFailed', { error: String(error) }));
    } finally {
      if (ticket === statusRevision) statusLoading = false;
    }
  }

  async function loadReleases(refresh = false) {
    if (releasesLoading) return;
    releasesLoading = true;
    releasesError = false;
    try {
      const desktop = native;
      if (desktop) {
        releases = await fetchDesktopReleases(() => desktop.FetchHorizonReleases(), refresh);
      } else {
        const res = await fetch(HORIZON_GITHUB_API);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = (await res.json()) as Array<{
          tag_name: string;
          name?: string;
          draft?: boolean;
          published_at?: string;
          html_url: string;
          assets: Array<{
            name: string;
            size: number;
            browser_download_url: string;
          }>;
        }>;
        const parsed: HorizonReleaseInfo[] = [];
        for (const rel of raw) {
          if (rel.draft || rel.tag_name.startsWith('launcher@')) continue;
          const asset =
            rel.assets.find((a) => a.name === 'horizon-windows-x64.zip') ??
            rel.assets.find(
              (a) => a.name.endsWith('.zip') || a.name.endsWith('.tar.gz')
            );
          if (!asset) continue;
          const title = (rel.name ?? rel.tag_name).trim();
          const publishedAt = rel.published_at ?? '';
          const nightly = rel.tag_name === 'nightly';
          const shaPart = title.split('·')[1]?.trim() ?? '';
          const commitSha = /^[0-9a-f]{6,16}$/i.test(shaPart) ? shaPart : '';
          const datePart = formatHorizonDate(publishedAt);
          const buildId =
            nightly && commitSha && datePart
              ? `nightly-${datePart}-${commitSha}`
              : rel.tag_name.replace(/[^a-zA-Z0-9._-]/g, '_');
          parsed.push({
            buildId,
            tag: rel.tag_name,
            title,
            nightly,
            publishedAt,
            commitSha,
            htmlUrl: rel.html_url,
            asset: {
              name: asset.name,
              size: asset.size,
              downloadUrl: asset.browser_download_url,
            },
          });
        }
        releases = parsed;
      }
    } catch {
      releasesError = true;
    } finally {
      releasesLoading = false;
    }
  }

  async function installBuild(release: HorizonReleaseInfo) {
    if (!native || isBusy) return;
    noticeText = '';
    downloadingBuildId = release.buildId;
    downloadPhase = 'download';
    downloadPercent = 0;
    downloadFile = release.asset.name;
    try {
      const installedId = await native.InstallHorizonBuild(release.buildId);
      patchPrefs({ selectedBuildId: installedId });
      await refreshStatus();
      setNotice('ok', ht('buildInstalled', { build: installedId }));
    } catch (error) {
      setNotice('error', ht('actionFailed', { error: String(error) }));
    } finally {
      downloadingBuildId = '';
    }
  }

  async function removeBuild(buildId: string) {
    if (!native || isBusy || runningProcess) return;
    busy = true;
    noticeText = '';
    try {
      await native.RemoveHorizonBuild(buildId);
      if (normalizedPrefs.selectedBuildId === buildId) {
        patchPrefs({ selectedBuildId: '' });
      }
      await refreshStatus();
      setNotice('neutral', ht('buildRemoved', { build: buildId }));
    } catch (error) {
      setNotice('error', ht('actionFailed', { error: String(error) }));
    } finally {
      busy = false;
    }
  }

  async function prepareResources(buildId: string) {
    if (!native || isBusy || runningProcess) return;
    handlingPreparePromise = true;
    preparing = true;
    prepareMessage = ht('preparingProgress');
    prepareFraction = null;
    noticeText = '';
    try {
      await native.PrepareHorizonResources({
        buildId,
        minecraftDir: normalizedPrefs.mcDir,
        schemaMcDir,
        accountId: account?.id ?? '',
        username: account?.username ?? '',
      });
      await refreshStatus();
      setNotice('ok', ht('prepareDone'));
    } catch (error) {
      await refreshStatus();
      const message = String(error);
      if (!message.includes('horizon.cancelled')) {
        setNotice('error', ht('actionFailed', { error: message }));
      }
    } finally {
      handlingPreparePromise = false;
      preparing = false;
      prepareStarted = false;
      prepareFraction = null;
      prepareMessage = '';
    }
  }

  async function launchClient() {
    if (!native || !selectedBuild || statusLoading || isBusy || runningProcess) return;
    busy = true;
    noticeText = '';
    try {
      const ticket = exitRevision;
      const pid = await native.LaunchHorizonClient({
        buildId: selectedBuild.id,
        gameDir: normalizedPrefs.gameDir,
        quickPlay: normalizedPrefs.quickPlay,
        fullscreen: normalizedPrefs.fullscreen,
        accountId: account?.id ?? '',
        username: account?.username ?? '',
      });
      if (status && ticket === exitRevision)
        status = { ...status, running: true, activeAction: 'play', pid };
    } catch (error) {
      setNotice('error', ht('actionFailed', { error: String(error) }));
    } finally {
      busy = false;
    }
  }

  async function handlePrimaryAction() {
    if (runningProcess) {
      await stopProcess();
      return;
    }
    if (statusLoading) return;
    if (!selectedBuild) {
      if (nightlyOrFirstRelease) {
        await installBuild(nightlyOrFirstRelease);
      }
      return;
    }
    if (!selectedBuild.prepared) {
      await prepareResources(selectedBuild.id);
      return;
    }
    await launchClient();
  }

  async function stopProcess() {
    if (!native) return;
    try {
      await native.StopHorizonProcess();
    } catch (error) {
      setNotice('error', ht('actionFailed', { error: String(error) }));
    }
  }

  async function chooseFolder(kind: 'game' | 'minecraft') {
    if (!native) return;
    try {
      const picked = await native.SelectHorizonFolder(kind);
      if (!picked) return;
      if (kind === 'game') {
        patchPrefs({ gameDir: picked });
      } else {
        patchPrefs({ mcDir: picked });
      }
      await refreshStatus();
    } catch (error) {
      setNotice('error', ht('actionFailed', { error: String(error) }));
    }
  }

  async function openFolder(path: string) {
    if (!native || !path) return;
    try {
      await native.OpenHorizonFolder(path);
    } catch (error) {
      setNotice('error', ht('actionFailed', { error: String(error) }));
    }
  }

  onMount(() => {
    void refreshStatus();
    void loadReleases();

    const cleanups: Array<() => void> = [
      listenDesktopEvent<DownloadProgress>('horizon:download', (payload) => {
        if (payload.instanceId !== HORIZON_DOWNLOAD_JOB) return;
        if (
          payload.phase === 'complete' ||
          payload.phase === 'cancelled' ||
          payload.phase === 'error'
        ) {
          return;
        }
        downloadPhase = payload.phase === 'extract' ? 'extract' : 'download';
        downloadPercent = Math.round(payload.percent ?? 0);
        if (payload.file) {
          downloadFile = payload.file;
        }
      }),
      listenDesktopEvent<HorizonPrepareProgress>(
        'horizon:prepare',
        (payload) => {
          if (payload.message) {
            prepareMessage = payload.message;
          }
          if (typeof payload.fraction === 'number') {
            prepareFraction = Math.max(0, Math.min(1, payload.fraction));
          }
          if (preparing) prepareStarted = true;
        }
      ),
      listenDesktopEvent<HorizonLogEvent>('horizon:log', (payload) => {
        appendLog(payload.line);
      }),
      listenDesktopEvent<HorizonExitEvent>('horizon:exit', (payload) => {
        exitRevision++;
        flushLogs();
        if (status) status = { ...status, running: false, activeAction: '', pid: undefined };
        if (payload.action === 'prepare') {
          prepareStarted = false;
          preparing = false;
          prepareFraction = null;
          prepareMessage = '';
        }
        if (payload.action !== 'prepare' || !handlingPreparePromise)
          void refreshStatus();
        if (payload.stoppedByUser) {
          setNotice('neutral', ht('actionStopped'));
        } else if (
          payload.exitCode !== 0 &&
          (payload.action === 'play' ||
            (payload.action === 'prepare' && !handlingPreparePromise))
        ) {
          const lastLine = logs[logs.length - 1]?.trim();
          setNotice(
            'error',
            lastLine
              ? `${ht('actionFinished', { code: payload.exitCode })} · ${lastLine}`
              : ht('actionFinished', { code: payload.exitCode })
          );
        }
      }),
    ];

    return () => {
      statusRevision++;
      cancelAnimationFrame(logFrame);
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  });
</script>

<div class="hz-shell">
  <header class="hz-sidebar">
    <div class="hz-brand">
      <HorizonLogo size={22} />
      <span class="hz-brand-name">Horizon</span>
    </div>

    <nav class="hz-nav" aria-label="Horizon">
      <button
        type="button"
        class="hz-nav-item"
        class:active={activeView === 'play'}
        aria-current={activeView === 'play' ? 'page' : undefined}
        onclick={() => showView('play')}
      >
        <Play size={16} />
        <span>{ht('navPlay')}</span>
      </button>

      <button
        type="button"
        class="hz-nav-item"
        class:active={activeView === 'versions'}
        aria-current={activeView === 'versions' ? 'page' : undefined}
        onclick={() => showView('versions')}
      >
        <Download size={16} />
        <span>{ht('navVersions')}</span>
      </button>

      <button
        type="button"
        class="hz-nav-item"
        class:active={activeView === 'content'}
        aria-current={activeView === 'content' ? 'page' : undefined}
        onclick={() => showView('content')}
      >
        <Package size={16} />
        <span>{ht('navContent')}</span>
      </button>

      <button
        type="button"
        class="hz-nav-item"
        class:active={activeView === 'settings'}
        aria-current={activeView === 'settings' ? 'page' : undefined}
        onclick={() => showView('settings')}
      >
        <SlidersHorizontal size={16} />
        <span>{ht('navSettings')}</span>
      </button>
    </nav>

    <div class="hz-sidebar-foot">
      {#if account && onOpenAccounts}
        <button type="button" class="hz-back-btn hz-account" title={accountSummary}
          aria-label={`${t('accountsTitle')} · ${account.username}`}
          onclick={onOpenAccounts}>
          <UserRound size={16} />
          <span>{account.username}</span>
        </button>
      {/if}
      <button
        type="button"
        class="hz-back-btn"
        onclick={onBack}
      >
        <ArrowLeft size={14} />
        <span>{ht('backToSchema')}</span>
      </button>

    </div>
  </header>

  <main class="hz-stage" bind:this={stageEl}>
    <div class="hz-content">
      <aside class="hz-license" aria-labelledby="horizon-license-heading">
        <ShieldCheck size={18} />
        <div>
          <strong id="horizon-license-heading">{ht('licenseTitle')}</strong>
          <p>{ht('licenseHint')}</p>
        </div>
        {#if onOpenAccounts && account?.type !== 'microsoft'}
          <button type="button" class="hz-secondary-btn" onclick={onOpenAccounts}>
            {t('accountsTitle')}
          </button>
        {:else if native}
          <button type="button" class="hz-link-btn inline" onclick={() => openExternalURL(MINECRAFT_LICENSE_HELP)}>
            {ht('licenseHelp')} <ExternalLink size={14} />
          </button>
        {/if}
      </aside>
      {#if activeView === 'play'}
        <section class="hz-play">
          <div class="hz-hero">
          <div class="hz-eyebrow">
            <span
              class="hz-status-dot"
              class:ok={Boolean(selectedBuild?.prepared)}
              class:warn={Boolean(selectedBuild && !selectedBuild.prepared)}
            ></span>
            <span>{eyebrowLabel}</span>
          </div>

          <h1 id="horizon-mode-heading" tabindex="-1" class="hz-title">
            Horizon
          </h1>
          <p class="hz-subtitle">{summaryText}</p>

          {#if updateAvailable}
            <div class="hz-update-line">
              <span class="hz-update-dot"></span>
              <span>{updateAvailable.title}</span>
              <button
                type="button"
                class="hz-link-btn"
                disabled={!native || isBusy}
                onclick={() => void installBuild(updateAvailable)}
              >
                {ht('install')}
              </button>
            </div>
          {/if}

          <div class="hz-action-bar">
            {#if selectedBuild}
              <div class="hz-build-picker">
                <CustomSelect
                  value={selectedBuild.id}
                  options={buildOptions}
                  label={ht('versionsTitle')}
                  disabled={statusLoading || isBusy || runningProcess}
                  onchange={(id) => {
                    if (id === selectedBuild?.id) return;
                    patchPrefs({ selectedBuildId: id });
                    void refreshStatus();
                  }}
                />
              </div>
            {/if}

            <button
              type="button"
              class="hz-primary-btn"
              class:stop={runningProcess}
              aria-describedby={runningProcess ? undefined : 'horizon-license-heading'}
              disabled={!runningProcess &&
                (statusLoading || isBusy || (!selectedBuild && (!native || !nightlyOrFirstRelease)))}
              onclick={() => void handlePrimaryAction()}
            >
              {#if runningProcess}
                <Square size={14} />
                <span>{ht('stop')}</span>
              {:else if statusLoading}
                <span>{ht('checkingResources')}</span>
              {:else if !selectedBuild}
                <Download size={14} />
                <span>{ht('installNightly')}</span>
              {:else if !selectedBuild.prepared}
                <Wrench size={14} />
                <span>{ht('prepareResources')}</span>
              {:else}
                <Play size={14} />
                <span>{ht('play')}</span>
              {/if}
            </button>

            {#if !selectedBuild}
              <button
                type="button"
                class="hz-secondary-btn large"
                onclick={() => showView('versions')}
              >
                <span>{ht('navVersions')}</span>
              </button>
            {/if}
          </div>

          {#if isDownloading}
            <div class="hz-progress">
              <div class="hz-progress-label">
                <span>
                  {downloadPhase === 'extract'
                    ? ht('extractingPackage', { file: downloadFile })
                    : ht('downloadingProgress', {
                        file: downloadFile,
                        percent: downloadPercent,
                      })}
                </span>
                {#if downloadPhase === 'download'}
                  <span class="hz-mono">{downloadPercent}%</span>
                {/if}
              </div>
              <div class="hz-progress-track">
                <div
                  class="hz-progress-fill"
                  style:--hz-progress={downloadPhase === 'extract' ? 1 : downloadPercent / 100}
                ></div>
              </div>
            </div>
          {:else if preparing || status?.activeAction === 'prepare'}
            <div class="hz-progress">
              <div class="hz-progress-label">
                <span>{prepareMessage || ht('preparingProgress')}</span>
                {#if prepareFraction !== null}
                  <span class="hz-mono">{Math.round(prepareFraction * 100)}%</span>
                {/if}
              </div>
              <div class="hz-progress-track">
                <div
                  class="hz-progress-fill"
                  style:--hz-progress={prepareFraction ?? 0.25}
                ></div>
              </div>
            </div>
          {/if}

          {#if noticeText}
            <p
              class="hz-notice"
              class:ok={noticeTone === 'ok'}
              class:error={noticeTone === 'error'}
            >
              {noticeText}
            </p>
          {/if}

          </div>

          <div class="hz-row hz-quick-launch">
            <label class="hz-row-label" for="hz-quickplay-input">
              {ht('rowQuickPlay')}
            </label>
            <div class="hz-row-body">
              <div class="hz-input-wrap">
                <input
                  id="hz-quickplay-input"
                  class="hz-input"
                  type="text"
                  list="hz-worlds-datalist"
                  placeholder={ht('quickPlayPlaceholder')}
                  value={normalizedPrefs.quickPlay}
                  oninput={(event) =>
                    patchPrefs({
                      quickPlay: (event.currentTarget as HTMLInputElement).value,
                    })}
                />
                {#if normalizedPrefs.quickPlay}
                  <button
                    type="button"
                    class="hz-input-clear"
                    aria-label={ht('reset')}
                    onclick={() => patchPrefs({ quickPlay: '' })}
                  >
                    <X size={13} />
                  </button>
                {/if}
              </div>
              {#if status && status.worlds.length > 0}
                <datalist id="hz-worlds-datalist">
                  {#each status.worlds as world (world.folderName)}
                    <option value={world.folderName}>{world.name}</option>
                  {/each}
                </datalist>
                <div class="hz-world-pills">
                  {#each status.worlds as world (world.folderName)}
                    <button
                      type="button"
                      class="hz-world-pill"
                      class:active={normalizedPrefs.quickPlay === world.folderName}
                      onclick={() =>
                        patchPrefs({
                          quickPlay:
                            normalizedPrefs.quickPlay === world.folderName
                              ? ''
                              : world.folderName,
                        })}
                    >
                      {world.name}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          </div>

          <nav class="hz-shelves" aria-label={ht('navContent')}>
            {#each shelves as shelf (shelf.kind)}
              <button type="button" onclick={() => {
                contentKind = shelf.kind;
                showView('content');
              }}>
                <shelf.icon size={22} />
                <span>{shelf.kind === 'screenshots' ? t('screenshotsTitle') : ct(shelf.kind)}</span>
                <ChevronRight size={14} />
              </button>
            {/each}
          </nav>
          <div class="hz-rows hz-play-details">
            <div class="hz-row">
              <span class="hz-row-label">{ht('rowResources')}</span>
              <div class="hz-row-body">
                <span
                  class="hz-row-value"
                  class:ok={Boolean(selectedBuild?.prepared)}
                  class:warn={Boolean(selectedBuild && !selectedBuild.prepared)}
                >
                  {selectedBuild?.prepared
                    ? ht('resourcesReady')
                    : ht('resourcesMissing')}
                </span>
              </div>
              <div class="hz-row-actions">
                {#if selectedBuild?.prepared}
                  <button
                    type="button"
                    class="hz-secondary-btn"
                    disabled={!native || statusLoading || isBusy || runningProcess}
                    onclick={() => void prepareResources(selectedBuild.id)}
                  >
                    {ht('prepareResources')}
                  </button>
                {/if}
                {#if status?.resourcesDir}
                  <button
                    type="button"
                    class="hz-link-btn"
                    onclick={() => void openFolder(status?.resourcesDir ?? '')}
                  >
                    {ht('open')}
                  </button>
                {/if}
              </div>
            </div>

            <div class="hz-row">
              <span class="hz-row-label">{ht('rowMinecraftFolder')}</span>
              <div class="hz-row-body">
                <span
                  class="hz-row-sub"
                  class:ok={status?.minecraftHasVersion}
                  class:warn={status && !status.minecraftHasVersion}
                >
                  {status?.minecraftHasVersion
                    ? ht('minecraft263Found')
                    : ht('minecraft263Missing')}
                </span>
                {#if effectiveMcDir}
                  <span class="hz-path">{effectiveMcDir}</span>
                {/if}
              </div>
              <div class="hz-row-actions">
                <button
                  type="button"
                  class="hz-secondary-btn"
                  disabled={!native}
                  onclick={() => void chooseFolder('minecraft')}
                >
                  {ht('browse')}
                </button>
                {#if normalizedPrefs.mcDir}
                  <button
                    type="button"
                    class="hz-link-btn"
                    onclick={() => {
                      patchPrefs({ mcDir: '' });
                      void refreshStatus();
                    }}
                  >
                    {ht('reset')}
                  </button>
                {/if}
              </div>
            </div>

          </div>

          <footer class="hz-footer">
            <span>{ht('footerCredit')}</span>
            <button
              type="button"
              class="hz-link-btn inline"
              onclick={() => void openExternalURL(HORIZON_WEBSITE)}
            >
              <span>{ht('openWebsite')}</span>
              <ExternalLink size={12} />
            </button>
          </footer>
        </section>
      {:else if activeView === 'content'}
        <HorizonContent
          bind:kind={contentKind}
          {locale}
          {native}
          gameDir={status?.gameDir ?? ''}
          locked={runningProcess}
        />
      {:else if activeView === 'versions'}
        <section class="hz-section">
          <div class="hz-section-head">
            <div>
              <h2>{ht('versionsTitle')}</h2>
              <p class="hz-section-sub">{ht('versionsSubtitle')}</p>
            </div>
            <button
              type="button"
              class="hz-secondary-btn"
              disabled={releasesLoading}
              onclick={() => void loadReleases(true)}
            >
              <RefreshCw size={16} />
              <span>{releasesLoading ? ht('loading') : ht('refresh')}</span>
            </button>
          </div>

          {#if noticeText}
            <p
              class="hz-notice"
              class:ok={noticeTone === 'ok'}
              class:error={noticeTone === 'error'}
            >
              {noticeText}
            </p>
          {/if}

          <div class="hz-list">
            {#each extraLocalBuilds as localBuild (localBuild.id)}
              <div class="hz-list-row">
                <div class="hz-list-meta">
                  <div class="hz-list-title-line">
                    <span class="hz-list-title">{localBuild.label}</span>
                    <span class="hz-badge">{ht('installed')}</span>
                  </div>
                  <div class="hz-list-sub hz-mono">
                    Minecraft {localBuild.mcVersion} · Java {localBuild.javaMajor}
                  </div>
                </div>
                <div class="hz-row-actions">
                  {#if selectedBuild?.id === localBuild.id}
                    <span class="hz-selected-tag">
                      <Check size={13} />
                      <span>{ht('inUse')}</span>
                    </span>
                  {:else}
                    <button
                      type="button"
                      class="hz-secondary-btn"
                      onclick={() =>
                        patchPrefs({ selectedBuildId: localBuild.id })}
                    >
                      {ht('use')}
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="hz-icon-btn danger"
                    title={ht('remove')}
                    disabled={isBusy || runningProcess}
                    onclick={() => void removeBuild(localBuild.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            {/each}

            {#if releases.length === 0 && !releasesLoading}
              <p class="hz-empty">
                {releasesError ? ht('releasesEmpty') : ht('loading')}
              </p>
            {:else}
              {#each releases as rel (rel.tag + ':' + rel.buildId)}
                {@const installed = installedIds.has(rel.buildId)}
                {@const current = selectedBuild?.id === rel.buildId}
                {@const busyThis = downloadingBuildId === rel.buildId}
                <div class="hz-list-row">
                  <div class="hz-list-meta">
                    <div class="hz-list-title-line">
                      <span class="hz-list-title">{rel.title}</span>
                      {#if rel.nightly}
                        <span class="hz-badge">{ht('nightly')}</span>
                      {/if}
                      {#if installed}
                        <span class="hz-badge ok">{ht('installed')}</span>
                      {/if}
                    </div>
                    <div class="hz-list-sub hz-mono">
                      <span>{rel.tag}</span>
                      {#if rel.commitSha}
                        <span>· {rel.commitSha}</span>
                      {/if}
                      {#if rel.publishedAt}
                        <span>· {formatHorizonDate(rel.publishedAt)}</span>
                      {/if}
                      <span>· {formatHorizonBytes(rel.asset.size)}</span>
                    </div>
                  </div>

                  <div class="hz-row-actions">
                    <button
                      type="button"
                      class="hz-icon-btn"
                      title="GitHub"
                      aria-label={`GitHub ${rel.tag}`}
                      onclick={() => void openExternalURL(rel.htmlUrl)}
                    >
                      <ExternalLink size={14} />
                    </button>
                    {#if installed}
                      {#if current}
                        <span class="hz-selected-tag">
                          <Check size={13} />
                          <span>{ht('inUse')}</span>
                        </span>
                      {:else}
                        <button
                          type="button"
                          class="hz-secondary-btn"
                          onclick={() => {
                            patchPrefs({ selectedBuildId: rel.buildId });
                            showView('play');
                            void refreshStatus();
                          }}
                        >
                          {ht('use')}
                        </button>
                      {/if}
                      <button
                        type="button"
                        class="hz-icon-btn danger"
                        title={ht('remove')}
                        disabled={isBusy || runningProcess}
                        onclick={() => void removeBuild(rel.buildId)}
                      >
                        <Trash2 size={14} />
                      </button>
                    {:else}
                      <button
                        type="button"
                        class="hz-secondary-btn"
                        disabled={isBusy || (native !== undefined && busyThis)}
                        onclick={() => void installBuild(rel)}
                      >
                        <Download size={13} />
                        <span>
                          {busyThis
                            ? downloadPhase === 'extract'
                              ? '...'
                              : `${downloadPercent}%`
                            : ht('install')}
                        </span>
                      </button>
                    {/if}
                  </div>
                </div>
              {/each}
            {/if}
          </div>
        </section>
      {:else}
        <section class="hz-section">
          <div class="hz-section-head">
            <div>
              <h2>{ht('settingsTitle')}</h2>
              <p class="hz-section-sub">{ht('settingsSubtitle')}</p>
            </div>
          </div>

          <div class="hz-rows compact-top">
            <div class="hz-row">
              <span class="hz-row-label">{ht('gameDirLabel')}</span>
              <div class="hz-row-body">
                <span class="hz-path">
                  {status?.gameDir || normalizedPrefs.gameDir || '—'}
                </span>
              </div>
              <div class="hz-row-actions">
                <button
                  type="button"
                  class="hz-secondary-btn"
                  disabled={!status?.gameDir}
                  onclick={() => void openFolder(status?.gameDir ?? '')}
                >
                  <FolderOpen size={13} />
                  <span>{ht('open')}</span>
                </button>
                <button
                  type="button"
                  class="hz-secondary-btn"
                  disabled={!native}
                  onclick={() => void chooseFolder('game')}
                >
                  {ht('browse')}
                </button>
                {#if normalizedPrefs.gameDir}
                  <button
                    type="button"
                    class="hz-link-btn"
                    onclick={() => {
                      patchPrefs({ gameDir: '' });
                      void refreshStatus();
                    }}
                  >
                    <RotateCcw size={12} />
                    <span>{ht('reset')}</span>
                  </button>
                {/if}
              </div>
            </div>

            <div class="hz-row">
              <span class="hz-row-label">{ht('mcDirLabel')}</span>
              <div class="hz-row-body">
                <span class="hz-path">{effectiveMcDir || '—'}</span>
              </div>
              <div class="hz-row-actions">
                <button
                  type="button"
                  class="hz-secondary-btn"
                  disabled={!native}
                  onclick={() => void chooseFolder('minecraft')}
                >
                  {ht('browse')}
                </button>
                {#if normalizedPrefs.mcDir}
                  <button
                    type="button"
                    class="hz-link-btn"
                    onclick={() => {
                      patchPrefs({ mcDir: '' });
                      void refreshStatus();
                    }}
                  >
                    {ht('reset')}
                  </button>
                {/if}
              </div>
            </div>

            <div class="hz-row">
              <span class="hz-row-label">{ht('accountLabel')}</span>
              <div class="hz-row-body">
                <span class="hz-row-value">{accountSummary}</span>
              </div>
            </div>

            <div class="hz-row">
              <span class="hz-row-label">{ht('fullscreenLabel')}</span>
              <div class="hz-row-body">
                <label class="hz-toggle">
                  <input
                    class="hz-checkbox-input"
                    type="checkbox"
                    checked={normalizedPrefs.fullscreen}
                    onchange={(event) =>
                      patchPrefs({
                        fullscreen: (event.currentTarget as HTMLInputElement)
                          .checked,
                      })}
                  />
                  <span class="hz-checkbox-box" aria-hidden="true">
                    {#if normalizedPrefs.fullscreen}
                      <Check size={12} />
                    {/if}
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div class="hz-logs-block">
            <div class="hz-logs-head">
              <span>{ht('logsLabel')}</span>
              {#if logs.length > 0}
                <button
                  type="button"
                  class="hz-link-btn"
                  onclick={() => {
                    pendingLogs = [];
                    logs = [];
                  }}
                >
                  {ht('clearLog')}
                </button>
              {/if}
            </div>
            <div class="hz-logs" bind:this={logScrollEl}>
              {#if logs.length === 0}
                <span class="hz-logs-empty">{ht('logsEmpty')}</span>
              {:else}
                {#each logs as line, index (index)}
                  <div class="hz-log-line">{line}</div>
                {/each}
              {/if}
            </div>
          </div>
        </section>
      {/if}
    </div>
  </main>
</div>

<style>
  .hz-shell {
    --hz-side: var(--surface, #171522);
    --hz-page: var(--page, #0e0d15);
    --hz-control: var(--surface-soft, #1f1c2d);
    --hz-control-hi: var(--m3-surface-container-high);
    --hz-stroke: var(--m3-outline-variant);
    --hz-rule: rgba(255, 255, 255, 0.08);
    --hz-ink: var(--text, #f4f2ff);
    --hz-ink-soft: var(--text-soft, #b8b3cc);
    --hz-muted: var(--muted, #aaa4bd);
    --hz-accent: var(--accent, #6948df);
    --hz-accent-hover: var(--accent-hover, #7453e7);
    --hz-accent-hi: #c2afff;
    --hz-ok: #5fd39a;
    --hz-warn: #f0b35c;
    --hz-danger: #f28574;

    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    background: var(--hz-page);
    color: var(--hz-ink);
    color-scheme: dark;
    accent-color: var(--hz-accent);
  }

  .hz-sidebar {
    flex-shrink: 0;
    background: var(--win-header, #12101c);
    border-bottom: 1px solid var(--hz-rule);
    padding: 8px clamp(12px, 3vw, 40px);
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 24px;
  }

  .hz-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
  }
  :global(.horizon-active:has(.window-titlebar-space)) .hz-brand {
    display: none;
  }

  .hz-brand-name {
    font-size: 16px;
    font-weight: 600;
    color: var(--hz-ink);
  }

  .hz-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    flex: 1 1 auto;
  }

  .hz-nav-item {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 12px;
    border: none;
    border-radius: var(--m3-shape-full);
    background: transparent;
    color: var(--hz-muted);
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .hz-nav-item:hover {
    color: var(--hz-ink-soft);
    background: rgba(255, 255, 255, 0.04);
  }

  .hz-nav-item.active {
    color: var(--m3-on-secondary-container);
    background: var(--m3-secondary-container);
  }

  .hz-sidebar-foot {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-inline-start: auto;
  }
  .hz-account {
    max-width: 180px;
  }
  .hz-account span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hz-muted);
  }

  .hz-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--hz-stroke);
    border-radius: var(--m3-shape-full);
    background: transparent;
    color: var(--hz-ink-soft);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 0.14s ease,
      border-color 0.14s ease,
      color 0.14s ease;
  }

  .hz-back-btn:hover {
    color: var(--hz-ink);
    background: rgba(255, 255, 255, 0.05);
    border-color: rgba(255, 255, 255, 0.22);
  }

  .hz-stage {
    flex: 1 1 auto;
    min-width: 0;
    overflow-y: auto;
    scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
    padding: clamp(16px, 2.5vw, 32px);
  }

  .hz-content {
    max-width: 1280px;
    width: 100%;
    margin: 0 auto;
  }

  .hz-license {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-bottom: 16px;
    padding: 12px 16px;
    border: 1px solid var(--hz-rule);
    border-radius: 10px;
    background: var(--hz-side);
    color: var(--hz-accent-hi);
  }
  .hz-license > div { flex: 1 1 240px; min-width: 0; }
  .hz-license strong { color: var(--hz-ink); font-size: 13px; font-weight: 600; }
  .hz-license p { margin: 4px 0 0; color: var(--hz-ink-soft); font-size: 12px; line-height: 1.45; }

  .hz-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--hz-muted);
    margin-bottom: 8px;
  }

  .hz-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--hz-muted);
    flex-shrink: 0;
  }

  .hz-status-dot.ok {
    background: var(--hz-ok);
  }

  .hz-status-dot.warn {
    background: var(--hz-warn);
  }

  .hz-title {
    margin: 0;
    font-size: clamp(36px, 4vw, 52px);
    font-weight: 600;
    line-height: 1.15;
    letter-spacing: -0.025em;
    color: var(--hz-ink);
  }

  .hz-title:focus {
    outline: none;
  }

  .hz-subtitle {
    margin: 8px 0 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--hz-ink-soft);
    max-width: 560px;
  }

  .hz-update-line {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
    font-size: 12.5px;
    color: var(--hz-ink-soft);
  }

  .hz-update-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--hz-accent-hi);
  }

  .hz-action-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 16px;
  }

  .hz-build-picker {
    width: min(100%, 260px);
  }

  .hz-primary-btn {
    height: 38px;
    padding: 0 20px;
    border: none;
    border-radius: var(--m3-shape-full);
    background: var(--hz-accent);
    color: var(--accent-contrast, white);
    font-size: 13.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    transition: background-color 0.14s ease;
  }

  .hz-primary-btn:hover:not(:disabled) {
    background: var(--hz-accent-hover);
  }

  .hz-primary-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .hz-primary-btn.stop {
    background: #c94c4c;
  }

  .hz-primary-btn.stop:hover:not(:disabled) {
    background: #d85c5c;
  }

  .hz-secondary-btn {
    height: 32px;
    padding: 0 12px;
    border-radius: var(--m3-shape-full);
    border: 1px solid var(--hz-stroke);
    background: var(--hz-control);
    color: var(--hz-ink);
    font-size: 12.5px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    transition:
      background-color 0.14s ease,
      border-color 0.14s ease;
  }

  .hz-secondary-btn.large {
    height: 38px;
    padding: 0 16px;
    font-size: 13.5px;
  }

  .hz-secondary-btn:hover:not(:disabled) {
    background: var(--hz-control-hi);
    border-color: rgba(255, 255, 255, 0.24);
  }

  .hz-secondary-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .hz-progress {
    margin-top: 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .hz-progress-label {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--hz-ink-soft);
  }

  .hz-progress-track {
    height: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }

  .hz-progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--hz-accent-hi);
    transform: scaleX(var(--hz-progress, 0));
    transform-origin: left;
  }

  .hz-notice {
    margin: 16px 0 0;
    font-size: 13px;
    color: var(--hz-ink-soft);
  }

  .hz-notice.ok {
    color: var(--hz-ok);
  }

  .hz-notice.error {
    color: var(--hz-danger);
  }

  .hz-rows {
    margin-top: 32px;
    border-bottom: 1px solid var(--hz-rule);
  }

  .hz-rows.compact-top {
    margin-top: 8px;
  }

  .hz-row {
    display: grid;
    grid-template-columns: 152px minmax(0, 1fr) auto;
    align-items: center;
    gap: 16px;
    min-height: 56px;
    padding: 14px 0;
    border-top: 1px solid var(--hz-rule);
  }

  .hz-row-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--hz-muted);
  }

  .hz-row-body {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .hz-row-value {
    font-size: 13px;
    color: var(--hz-ink-soft);
  }

  .hz-row-value.ok {
    color: var(--hz-ok);
  }

  .hz-row-value.warn {
    color: var(--hz-warn);
  }

  .hz-row-sub {
    font-size: 13px;
    color: var(--hz-muted);
  }

  .hz-row-sub.ok {
    color: var(--hz-ok);
  }

  .hz-row-sub.warn {
    color: var(--hz-warn);
  }

  .hz-path {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    color: var(--hz-muted);
    overflow-wrap: anywhere;
  }

  .hz-mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-variant-numeric: tabular-nums;
  }

  .hz-row-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .hz-link-btn {
    border: none;
    background: transparent;
    padding: 4px 6px;
    border-radius: 6px;
    color: var(--hz-accent-hi);
    font-size: 12.5px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    transition:
      color 0.14s ease,
      background-color 0.14s ease;
  }

  .hz-link-btn.inline {
    padding: 0;
  }

  .hz-link-btn:hover:not(:disabled) {
    color: var(--hz-ink);
    background: rgba(255, 255, 255, 0.05);
  }

  .hz-link-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .hz-input-wrap {
    position: relative;
    max-width: 420px;
    width: 100%;
    display: flex;
    align-items: center;
  }

  .hz-input {
    width: 100%;
    height: 34px;
    padding: 0 32px 0 12px;
    border-radius: 8px;
    border: 1px solid var(--hz-stroke);
    background: var(--hz-control);
    color: var(--hz-ink);
    font-size: 13px;
    font-family: inherit;
    transition: border-color 0.14s ease;
  }

  .hz-input:hover {
    border-color: rgba(255, 255, 255, 0.22);
  }

  .hz-input::placeholder {
    color: var(--hz-muted);
  }

  .hz-input-clear {
    position: absolute;
    right: 6px;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--hz-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .hz-input-clear:hover {
    color: var(--hz-ink);
    background: rgba(255, 255, 255, 0.08);
  }

  .hz-world-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }

  .hz-world-pill {
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--hz-stroke);
    background: var(--hz-control);
    color: var(--hz-ink-soft);
    font-size: 12px;
    cursor: pointer;
    transition:
      background-color 0.14s ease,
      border-color 0.14s ease;
  }

  .hz-world-pill.active,
  .hz-world-pill:hover {
    background: rgba(118, 86, 250, 0.18);
    border-color: rgba(160, 140, 255, 0.45);
    color: var(--hz-ink);
  }

  .hz-footer {
    margin-top: 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--hz-muted);
  }

  .hz-section-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
  }

  .hz-section-head h2 {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--hz-ink);
  }

  .hz-section-sub {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--hz-ink-soft);
  }

  .hz-list {
    border-bottom: 1px solid var(--hz-rule);
  }

  .hz-list-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 0;
    border-top: 1px solid var(--hz-rule);
  }

  .hz-list-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .hz-list-title-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .hz-list-title {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--hz-ink);
  }

  .hz-list-sub {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 12px;
    color: var(--hz-muted);
  }

  .hz-badge {
    padding: 2px 7px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.06);
    color: var(--hz-ink-soft);
    font-size: 11px;
    font-weight: 500;
  }

  .hz-badge.ok {
    background: rgba(95, 211, 154, 0.14);
    color: var(--hz-ok);
  }

  .hz-selected-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--hz-ok);
  }

  .hz-icon-btn {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--hz-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      color 0.14s ease,
      background-color 0.14s ease;
  }

  .hz-icon-btn:hover:not(:disabled) {
    color: var(--hz-ink);
    background: rgba(255, 255, 255, 0.06);
  }

  .hz-icon-btn.danger:hover:not(:disabled) {
    color: var(--hz-danger);
    background: rgba(242, 133, 116, 0.12);
  }

  .hz-icon-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .hz-empty {
    padding: 20px 0;
    font-size: 13px;
    color: var(--hz-muted);
    border-top: 1px solid var(--hz-rule);
    margin: 0;
  }

  .hz-toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    width: fit-content;
  }

  .hz-checkbox-input {
    position: absolute;
    opacity: 0;
    width: 18px;
    height: 18px;
    margin: 0;
    cursor: pointer;
  }

  .hz-checkbox-box {
    width: 18px;
    height: 18px;
    border-radius: 5px;
    border: 1px solid var(--hz-stroke);
    background: var(--hz-control);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color 0.14s ease,
      border-color 0.14s ease;
  }

  .hz-checkbox-input:checked + .hz-checkbox-box {
    background: var(--hz-accent);
    border-color: var(--hz-accent);
  }

  .hz-checkbox-input:focus-visible + .hz-checkbox-box {
    outline: 2px solid var(--hz-accent-hi);
    outline-offset: 2px;
  }

  .hz-logs-block {
    margin-top: 28px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .hz-logs-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--hz-muted);
  }

  .hz-logs {
    height: 200px;
    overflow-y: auto;
    scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--hz-rule);
    background: #08070d;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--hz-ink-soft);
  }

  .hz-logs-empty {
    color: var(--hz-muted);
  }

  .hz-log-line {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .hz-shell :is(button, input):focus-visible {
    outline: 2px solid var(--hz-accent-hi);
    outline-offset: 2px;
  }

  .hz-hero {
    box-sizing: border-box;
    min-height: 224px;
    padding: clamp(20px, 2.5vw, 32px);
    border-radius: 16px;
    background: linear-gradient(90deg, rgb(10 15 24 / 88%), rgb(10 15 24 / 65%) 34%, transparent 80%),
      #101926 url('/horizon-night.jpg') center 30% / cover no-repeat;
  }
  .hz-hero .hz-subtitle { max-width: min(400px, 100%); color: var(--hz-ink); }
  .hz-hero .hz-eyebrow { color: var(--hz-ink-soft); }
  .hz-hero .hz-primary-btn { min-height: 44px; padding-inline: 20px; }
  .hz-quick-launch {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    min-height: 0;
    margin-top: 12px;
    padding: 12px 16px;
    border: 1px solid var(--hz-rule);
    border-radius: 12px;
    background: var(--hz-side);
  }
  .hz-quick-launch .hz-row-label {
    display: flex;
    align-items: center;
    min-height: 36px;
    color: var(--hz-ink);
  }
  .hz-quick-launch .hz-input-wrap { max-width: 540px; }
  .hz-quick-launch .hz-input { height: 36px; }
  .hz-world-pills { max-height: 80px; overflow-y: auto; scrollbar-width: thin; }
  .hz-shelves {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(155px, 100%), 1fr));
    gap: 1px;
    margin: 12px 0 16px;
    border: 1px solid var(--hz-rule);
    border-radius: 10px;
    overflow: hidden;
    background: var(--hz-rule);
  }
  .hz-shelves button {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 8px 16px;
    border: 0;
    border-radius: 0;
    background: var(--hz-side);
    color: var(--hz-ink);
    font: inherit;
    font-size: 14px;
    text-align: start;
    cursor: pointer;
  }
  .hz-shelves button:hover { background: var(--hz-control-hi); }
  .hz-shelves button:focus-visible { outline-offset: -3px; }
  .hz-shelves button > :global(svg:first-child) { color: var(--hz-accent-hi); flex: none; }
  .hz-shelves button > :global(svg:last-child) { color: var(--hz-muted); margin-inline-start: auto; flex: none; }
  .hz-play-details {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1px;
    margin: 0;
    border: 1px solid var(--hz-rule);
    border-radius: 12px;
    overflow: hidden;
    background: var(--hz-rule);
  }
  .hz-play-details .hz-row {
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 8px;
    padding: 16px 20px;
    border: 0;
    background: var(--hz-side);
  }
  .hz-play-details .hz-row-label { font-size: 16px; color: var(--hz-ink); }
  .hz-play-details .hz-row-actions { justify-content: flex-start; }
  .hz-play-details .hz-row-actions:empty { display: none; }
  .hz-section, .hz-content > :global(section[aria-labelledby="horizon-content-title"]) {
    background: var(--hz-side);
    border: 1px solid var(--hz-rule);
    border-radius: 12px;
    padding: clamp(16px, 3vw, 32px);
  }

  @media (max-width: 720px) {
    .hz-play-details { grid-template-columns: minmax(0, 1fr); }
    .hz-nav { order: 1; flex-basis: 100%; }
    .hz-hero {
      background-image: linear-gradient(90deg, rgb(14 13 21 / 95%), rgb(14 13 21 / 65%)),
        url('/horizon-night.jpg');
      background-position: 60% 30%;
    }
    .hz-hero .hz-subtitle { max-width: 340px; }

    .hz-row {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
    }

    .hz-quick-launch .hz-row-label { min-height: 0; }
  }
</style>
