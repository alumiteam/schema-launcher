<script lang="ts">
  import { untrack } from 'svelte';
  import {
    Activity,
    Cpu,
    MemoryStick,
    Monitor,
    LoaderCircle,
  } from './icons';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type { NativeApp } from './native';
  import type { Locale, Translator, TranslationKey } from './i18n';
  import {
    initializeHardwareBenchmark,
    rerunHardwareBenchmark,
    type AutoTuneProfile,
    type AutoTuneRequest,
    type HardwareBenchmark,
  } from './auto-tune';
  import CustomSelect from './CustomSelect.svelte';
  let {
    settings = $bindable(),
    instance,
    native,
    t,
    locale,
    busy = false,
  }: {
    settings: Settings;
    instance?: Instance;
    native?: NativeApp;
    t: Translator;
    locale: Locale;
    busy?: boolean;
  } = $props();
  let benchmark = $state<HardwareBenchmark | null>(null);
  let profile = $state<AutoTuneProfile | null>(null);
  let testing = $state(false);
  let checking = $state(false);
  let installing = $state(false);
  let installTargetId = '';
  let initialized = false;
  let profileRequested = false;
  let lastCheckedKey = '';
  let checkSeq = 0;
  let error = $state('');
  let resultMessage = $state('');
  let resultWarnings = $state<string[]>([]);
  let profileKey = $state('');
  const request = $derived<AutoTuneRequest>({
    instanceId: instance?.id ?? '',
    gameDirectory: getInstanceRoot(instance, settings.gameDirectory),
    javaPath: settings.javaPath.trim(),
    preferredGC: settings.preferredGC,
  });
  const requestKey = $derived(
    JSON.stringify([
      request,
      instance?.version,
      instance?.loader,
      instance?.loaderVersion,
      instance?.installation?.installedAt,
      instance?.installation?.javaMajor,
    ])
  );
  const currentProfile = $derived(profileKey === requestKey ? profile : null);
  const disabled = $derived(busy || testing || checking || installing);
  const number = (value: number, digits = 0) =>
    Number.isFinite(value) ? new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value) : '—';
  const memory = (mb: number) =>
    Number.isFinite(mb) && mb > 0 ? number(mb / 1024, 1) + ' GB' : '—';
  async function testHardware(repeat = false) {
    if (!native || testing || checking || installing || busy) return;
    testing = true;
    error = '';
    try {
      benchmark = await (repeat
        ? rerunHardwareBenchmark(native)
        : initializeHardwareBenchmark(native));
    } catch {
      error = t('autoTuneFailed');
    } finally {
      testing = false;
    }
  }
  async function checkProfile(silent = false) {
    if (!native || busy || testing || installing || !instance?.installation) return;
    const key = requestKey;
    const captured = { ...request };
    const requiredMajor = instance.installation.javaMajor;
    const seq = ++checkSeq;
    profileRequested = true;
    lastCheckedKey = key;
    checking = true;
    if (!silent) {
      error = '';
      resultMessage = '';
      resultWarnings = [];
    }
    try {
      const nextProfile = await native.GetAutoTuneProfile(captured);
      if (seq !== checkSeq || key !== requestKey) return;
      profile = nextProfile;
      profileKey = key;
      benchmark = nextProfile.benchmark;
      error = '';
    } catch (failure) {
      if (seq !== checkSeq || key !== requestKey) return;
      profile = null;
      error = requiredMajor && /\[(?:autotune\.javaMissing|launch\.javaVersion)\]/.test(String(failure))
        ? t('autoTuneNoJava', { major: requiredMajor })
        : t('autoTuneProfileFailed');
    } finally {
      if (seq === checkSeq) {
        checking = false;
      }
    }
  }
  async function installMods() {
    if (!native || disabled || !currentProfile) return;
    const captured = { ...request };
    const key = requestKey;
    installing = true;
    installTargetId = captured.instanceId;
    error = '';
    resultMessage = '';
    resultWarnings = [];
    try {
      const result = await native.InstallAutoTuneMods(captured);
      if (key !== requestKey) return;
      resultMessage = t('autoTuneInstalled', {
        count: result.installed.length,
        skipped: result.skipped.length,
      });
      resultWarnings = result.warnings || [];
    } catch (failure) {
      if (key !== requestKey) return;
      if (String(failure).includes('[download.cancelled]')) {
        resultMessage = t('downloadCancelled');
      } else {
        error = t('autoTuneInstallFailed');
      }
    } finally {
      installing = false;
      if (key === requestKey && resultMessage) void checkProfile(true);
    }
  }
  function modStatus(status: string): TranslationKey {
    return (
      (
        {
          installed: 'autoTuneModInstalled',
          blocked: 'autoTuneModBlocked',
          unsupported: 'autoTuneModUnsupported',
          unavailable: 'autoTuneModUnavailable',
        } as Record<string, TranslationKey>
      )[status] || 'autoTuneModRecommended'
    );
  }
  $effect(() => {
    if (!native || busy || initialized) return;
    initialized = true;
    untrack(() => {
      void testHardware();
    });
  });
  $effect(() => {
    const key = requestKey;
    const hasInstall = Boolean(instance?.installation);
    if (!native || busy || testing || installing || !hasInstall) return;
    if (!profileRequested || lastCheckedKey !== key) {
      untrack(() => {
        void checkProfile(true);
      });
    }
  });
</script>

<section
  class="auto-tune-panel"
  aria-label={t('autoTuneTitle')}
  aria-busy={testing || checking || installing}
>
  {#if !native}<p class="info-note">{t('autoTuneDesktop')}</p>{/if}
  <label class="tune-switch"
    ><span
      ><strong>{t('autoTuneEnabled')}</strong><small
        >{t('autoTuneEnabledHelp')}</small
      ></span
    ><input
      type="checkbox"
      role="switch"
      bind:checked={settings.autoTune}
      {disabled}
    /></label
  >
  <label class="tune-switch"
    ><span
      ><strong>{t('autoTuneMods')}</strong><small>{t('autoTuneModsHelp')}</small
      ></span
    ><input
      type="checkbox"
      role="switch"
      bind:checked={settings.autoTuneMods}
      disabled={disabled || !settings.autoTune}
    /></label
  >
  <div class="benchmark-heading">
    <span
      ><Activity size={16} /><strong>{t('autoTuneBenchmarkHeading')}</strong
      ></span
    ><button
      type="button"
      class="secondary-button"
      disabled={!native || disabled}
      onclick={() => testHardware(true)}
      >{#if testing}<LoaderCircle size={15} class="spin" />{t(
          'autoTuneTesting'
        )}{:else}{t('autoTuneBenchmark')}{/if}</button
    >
  </div>
  {#if benchmark}
    <div class="benchmark-grid">
      <article>
        <Cpu size={19} /><span>{t('autoTuneCPU')}</span><strong
          >{benchmark.cpuName || '—'}</strong
        ><small>{t('autoTuneThreads', { count: benchmark.cpuThreads })}</small
        ><small
          >{t('autoTuneCPUHelp', {
            score: number(benchmark.cpuScore * 1000),
          })}</small
        >
      </article>
      <article>
        <MemoryStick size={19} /><span>{t('autoTuneRAM')}</span><strong
          >{memory(benchmark.totalMemoryMB)}</strong
        ><small
          >{t('autoTuneRAMHelp', {
            speed: number(benchmark.memoryBandwidthMBps),
          })}</small
        >
      </article>
      <article>
        <Monitor size={19} /><span>{t('autoTuneGPU')}</span><strong
          >{benchmark.gpuName || '—'}</strong
        ><small>{t('autoTuneGPUInstalledHelp')}</small>
      </article>
    </div>
    {#if benchmark.gpuAdapters?.length}
      <div class="gpu-adapters" aria-label={t('autoTuneGPUInstalled')}>
        {#each benchmark.gpuAdapters as adapter (adapter.id)}
          <div>
            <strong>{adapter.name}</strong>
            <span
              >{t(
                adapter.kind === 'discrete'
                  ? 'autoTuneGPUDiscrete'
                  : adapter.kind === 'integrated'
                    ? 'autoTuneGPUIntegrated'
                    : 'autoTuneGPUUnknown'
              )}</span
            >
            <small
              >{adapter.source === 'dxgi'
                ? t('autoTuneGPUMemory', {
                    dedicated: number(adapter.dedicatedMemoryMB / 1024, 1),
                    shared: number(adapter.sharedMemoryMB / 1024, 1),
                  })
                : t('autoTuneGPUMemoryUnknown')}</small
            >
          </div>
        {/each}
      </div>
    {/if}
    <div class="gpu-renderer">
      <strong>{t('autoTuneGPURenderer')}</strong>
      <span>{benchmark.gpuRendererName || '—'}</span>
      <small
        >{benchmark.gpuStatus === 'measured'
          ? t('autoTuneGPUHelp', { ms: number(benchmark.gpuFrameMs, 2) })
          : t('autoTuneGPUUnavailable')}</small
      >
      <small>{t('autoTuneGPURendererHelp')}</small>
    </div>
    {#if benchmark.measuredAt}<p class="field-help">
        {t('autoTuneMeasured', {
          date: new Date(benchmark.measuredAt).toLocaleString(locale),
        })}
      </p>{/if}
  {/if}
  <div class="field">
    <span>{t('autoTuneGC')}</span><CustomSelect
      label={t('autoTuneGC')}
      value={settings.preferredGC}
      options={[
        { value: 'auto', label: t('autoTuneGCAuto') },
        { value: 'g1', label: 'G1' },
        { value: 'zgc', label: 'ZGC' },
        { value: 'shenandoah', label: 'Shenandoah' },
      ]}
      {disabled}
      onchange={(value) => {
        if (!disabled) settings.preferredGC = value as Settings['preferredGC'];
      }}
    /><small class="field-help">{t('autoTuneGCHelp')}</small>
  </div>
  <div class="benchmark-heading">
    <strong
      >{instance
        ? t('autoTuneProfile', { name: instance.name })
        : t('noSelectedInstance')}</strong
    ><button
      type="button"
      class="secondary-button"
      disabled={!native || disabled || !instance?.installation}
      onclick={() => checkProfile(false)}
      >{#if checking}<LoaderCircle size={15} class="spin" />{t(
          'autoTuneAnalyzing'
        )}{:else}<Cpu size={15} />{t('autoTuneAnalyze')}{/if}</button
    >
  </div>
  {#if !instance?.installation}<p class="field-help">
      {t('autoTuneNeedInstall')}
    </p>{/if}
  {#if currentProfile}
    <div class="profile-summary">
      <strong
        >Java {currentProfile.javaMajor ||
          currentProfile.requiredJavaMajor}</strong
      ><strong>{memory(currentProfile.memoryMB)}</strong><strong
        >{currentProfile.collector === 'shenandoah'
          ? 'Shenandoah'
          : currentProfile.collector?.toUpperCase() || 'G1'}</strong
      >
    </div>
    {#if currentProfile.javaPath}<code class="java-path"
        >{currentProfile.javaPath}</code
      >{:else}<p class="form-error">
        {t('autoTuneNoJava', { major: currentProfile.requiredJavaMajor })}
      </p>{/if}
    {#if currentProfile.javaArgs?.length}<code class="java-path"
        >{currentProfile.javaArgs.join(' ')}</code
      >{/if}
    {#if currentProfile.mods?.length}
      <div class="tune-mods">
        {#each currentProfile.mods as mod}<div>
            <strong title={mod.reason}>{mod.name}</strong><span
              class="tune-mod-status"
              data-status={mod.status}
              title={mod.reason}
              ><i aria-hidden="true"></i>{t(modStatus(mod.status))}</span
            >
          </div>{/each}
      </div>
    {/if}
    <button
      type="button"
      class="primary-button"
      disabled={disabled ||
        !currentProfile.mods?.some((mod) => mod.status === 'recommended')}
      onclick={installMods}
      >{#if installing}<LoaderCircle size={15} class="spin" />{t(
          'autoTuneInstalling'
        )}{:else}{t('autoTuneInstall')}{/if}</button
    >
  {/if}
  {#if installing}<button
        type="button"
        class="plain-button"
        onclick={() =>
          native?.CancelCatalogInstall(installTargetId).catch(() => {
            error = t('autoTuneInstallFailed');
          })}>{t('cancel')}</button
      >{/if}
  {#if resultMessage}<p role="status">{resultMessage}</p>{/if}
  {#if error}<p class="form-error" role="alert">{error}</p>{/if}
  {#if benchmark?.warnings?.length || currentProfile?.warnings?.length || resultWarnings.length}<details
    >
      <summary>{t('autoTuneWarnings')}</summary>
      <ul>
        {#each [...new Set( [...(benchmark?.warnings || []), ...(currentProfile?.warnings || []), ...resultWarnings] )] as warning}<li
          >
            {warning}
          </li>{/each}
      </ul>
    </details>{/if}
</section>

<style>
  .auto-tune-panel {
    display: grid;
    gap: 16px;
  }
  .tune-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .tune-switch span {
    display: grid;
    gap: 4px;
  }
  .tune-switch strong {
    font-size: 13px;
  }
  .tune-switch small {
    color: var(--muted);
    line-height: 1.5;
  }
  .tune-switch input {
    flex-shrink: 0;
    accent-color: var(--accent);
  }
  .benchmark-heading {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: center;
    flex-wrap: wrap;
    font-size: 13px;
  }
  .benchmark-heading > span {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .benchmark-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    font-variant-numeric: tabular-nums;
  }
  article {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  article span,
  article small {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.5;
  }
  article strong {
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .profile-summary {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    font-variant-numeric: tabular-nums;
  }
  .gpu-adapters {
    display: grid;
    gap: 8px;
    font-variant-numeric: tabular-nums;
  }
  .gpu-adapters > div {
    display: flex;
    align-items: baseline;
    gap: 8px 12px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    font-size: 12px;
  }
  .gpu-adapters strong,
  .gpu-renderer span {
    overflow-wrap: anywhere;
  }
  .gpu-adapters span,
  .gpu-adapters small,
  .gpu-renderer small {
    color: var(--muted);
    line-height: 1.5;
    font-size: 11px;
  }
  .gpu-renderer {
    display: grid;
    gap: 4px;
    padding: 8px 12px;
    border-left: 2px solid var(--border);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .profile-summary strong {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 12px;
  }
  .java-path {
    font-size: 11px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .tune-mods {
    display: grid;
    gap: 8px;
  }
  .tune-mods > div {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    font-size: 12px;
  }
  .tune-mod-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    flex-shrink: 0;
  }
  .tune-mod-status i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--muted);
  }
  .tune-mod-status[data-status='recommended'] i,
  .tune-mod-status[data-status='installed'] i {
    background: var(--accent);
  }
  .tune-mod-status[data-status='blocked'] i,
  .tune-mod-status[data-status='unavailable'] i {
    background: var(--danger, #c64646);
  }
  details {
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  li {
    margin-top: 8px;
  }
  :global(.auto-tune-panel .spin) {
    animation: rotate 1s linear infinite;
  }
  @keyframes rotate {
    to {
      transform: rotate(360deg);
    }
  }
  @media (max-width: 560px) {
    .benchmark-grid {
      grid-template-columns: 1fr;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.auto-tune-panel .spin) {
      animation: none;
    }
  }
</style>
