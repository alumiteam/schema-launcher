<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import {
    getDesktopPlatform,
    listenDesktopEvent,
    type DesktopPlatform,
  } from './desktop-runtime';
  import { Check, Coffee, Download, LoaderCircle, RefreshCw } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import DownloadStatus from './DownloadStatus.svelte';
  import {
    availableJavaProviders,
    downloadableJavaMajor,
    javaRuntimeRequest,
    requiredJavaMajor,
  } from './java-runtime';
  import type { Instance, Settings } from './model';
  import type {
    DownloadProgress,
    JavaRuntimeInstallResult,
    JavaRuntimeProvider,
    JavaRuntimeStatus,
    NativeApp,
  } from './native';
  import type { Translator } from './i18n';

  let {
    settings,
    instance,
    native,
    t,
    busy = false,
    oninstalled,
  }: {
    settings: Settings;
    instance?: Instance;
    native?: NativeApp;
    t: Translator;
    busy?: boolean;
    oninstalled: (result: JavaRuntimeInstallResult) => void;
  } = $props();
  let status = $state<JavaRuntimeStatus | null>(null);
  let checking = $state(false);
  let installing = $state(false);
  let cancelling = $state(false);
  let progress = $state<DownloadProgress | null>(null);
  let desktopPlatform = $state<DesktopPlatform>('windows');
  let provider = $state<JavaRuntimeProvider>('temurin');
  let selectedMajor = $state('21');
  let error = $state('');
  let alive = true;
  let revision = 0;
  const required = $derived(requiredJavaMajor(instance));
  const request = $derived(
    javaRuntimeRequest(settings.javaPath, settings.gameDirectory, instance)
  );
  const requestKey = $derived(JSON.stringify(request));
  const versions = $derived(
    [...new Set([8, 17, 21, 25, downloadableJavaMajor(required)])]
      .filter((major) => major >= required)
      .sort((a, b) => a - b)
      .map((major) => ({ value: String(major), label: `Java ${major}` }))
  );
  const allProviders = [
    {
      id: 'temurin' as const,
      title: 'Eclipse Temurin',
      help: 'javaRuntimeTemurin' as const,
    },
    {
      id: 'zulu' as const,
      title: 'Azul Zulu',
      help: 'javaRuntimeZulu' as const,
    },
    {
      id: 'mojang' as const,
      title: 'Mojang',
      help: 'javaRuntimeMojang' as const,
    },
  ];
  const providers = $derived.by(() => {
    const allowed = new Set(availableJavaProviders(desktopPlatform));
    return allProviders.filter((item) => allowed.has(item.id));
  });
  $effect(() => {
    selectedMajor = String(downloadableJavaMajor(required));
  });
  $effect(() => {
    const key = requestKey;
    const captured = { ...request };
    untrack(() => {
      status = null;
    });
    const timer = setTimeout(() => {
      untrack(() => {
        if (!installing) void check(captured, key);
      });
    }, 200);
    return () => {
      clearTimeout(timer);
      revision++;
    };
  });
  onMount(() => {
    void getDesktopPlatform().then((platform) => {
      if (!alive) return;
      desktopPlatform = platform;
      const supported = availableJavaProviders(platform);
      if (!supported.includes(provider)) provider = supported[0] ?? 'mojang';
    });
    return listenDesktopEvent<DownloadProgress>(
      'java:download',
      (update) => {
        if (alive && installing) progress = update;
      }
    );
  });
  onDestroy(() => {
    alive = false;
    revision++;
    if (installing && native)
      void native.CancelJavaRuntimeInstall().catch(() => {});
  });
  async function check(captured = { ...request }, key = requestKey) {
    if (!native || installing) return;
    const attempt = ++revision;
    checking = true;
    error = '';
    try {
      const result = await native.GetJavaStatus(captured);
      if (alive && attempt === revision && key === requestKey) status = result;
    } catch {
      if (alive && attempt === revision) error = t('javaRuntimeCheckFailed');
    } finally {
      if (alive && attempt === revision) checking = false;
    }
  }
  async function install(id: JavaRuntimeProvider) {
    if (!native || busy || installing || checking) return;
    revision++;
    provider = id;
    installing = true;
    cancelling = false;
    error = '';
    progress = null;
    try {
      const result = await native.InstallJavaRuntime({
        provider: id,
        requiredMajor: Number(selectedMajor),
      });
      if (!alive) return;
      status = {
        available: true,
        path: result.path,
        major: result.major,
        requiredMajor: required,
      };
      oninstalled(result);
    } catch (reason) {
      if (!alive) return;
      const message = String(reason);
      error = t(
        /cancelled|canceled/i.test(message)
          ? 'downloadCancelled'
          : /checksum|integrity|hash/i.test(message)
            ? 'javaRuntimeIntegrity'
            : /unsupported|unavailable|notFound|java\.(platform|version)/i.test(
                  message
                )
              ? 'javaRuntimeUnavailable'
              : 'javaRuntimeInstallFailed'
      );
    } finally {
      if (alive) {
        installing = false;
        cancelling = false;
        progress = null;
      }
    }
  }
  async function cancel() {
    if (!native || cancelling) return;
    cancelling = true;
    try {
      await native.CancelJavaRuntimeInstall();
    } catch {
      if (alive) cancelling = false;
    }
  }
</script>

<section
  class="java-runtime-panel"
  aria-label={t('javaRuntimeTitle')}
  aria-busy={checking || installing}
>
  <div class="java-heading">
    <Coffee size={18} /><strong>{t('javaRuntimeTitle')}</strong>
    <button
      type="button"
      class="icon-button"
      aria-label={t('javaRuntimeRefresh')}
      title={t('javaRuntimeRefresh')}
      disabled={!native || busy || installing || checking}
      onclick={() => check()}><RefreshCw size={15} /></button
    >
  </div>
  {#if instance}<p class="field-help java-context">
      {instance.name} · Minecraft {instance.version}
    </p>{/if}
  {#if !native}<p class="field-help">{t('javaRuntimeDesktop')}</p>
  {:else if checking}<p class="java-status" role="status">
      <LoaderCircle size={15} class="spin" />{t('javaRuntimeChecking')}
    </p>
  {:else if status?.available}<p class="java-status ready" role="status">
      <Check size={15} />{t('javaRuntimeFound', { major: status.major })}
    </p>
    <code class="java-path">{status.path}</code>
  {:else if status && status.major > 0}<p class="java-status" role="status">
      <Coffee size={15} />{t('javaRuntimeIncompatible', {
        major: status.major,
        required: status.requiredMajor,
      })}
    </p>
    <code class="java-path">{status.path}</code>
  {:else if status}<p class="java-status" role="status">
      <Coffee size={15} />{t('javaRuntimeMissing', {
        major: status.requiredMajor,
      })}
    </p>{/if}
  <details
    class="java-download-options"
    open={!!native && status?.available === false}
  >
    <summary
      >{t(status?.available ? 'javaRuntimeOther' : 'javaRuntimeOffer')}</summary
    >
    <div class="java-version">
      <label
        ><span>{t('javaRuntimeVersion')}</span><CustomSelect
          label={t('javaRuntimeVersion')}
          value={selectedMajor}
          options={versions}
          disabled={!native || busy || installing || checking}
          onchange={(value) => (selectedMajor = value)}
        /></label
      >
      <p class="field-help">{t('javaRuntimeRequired', { major: required })}</p>
    </div>
    <div class="java-provider-grid">
      {#each providers as item (item.id)}<article>
          <strong>{item.title}</strong>
          <p>{t(item.help)}</p>
          <button
            class="secondary-button"
            type="button"
            disabled={!native || busy || installing || checking}
            onclick={() => install(item.id)}
            >{#if installing && provider === item.id}<LoaderCircle
                size={14}
                class="spin"
              />{t('javaRuntimeInstalling')}{:else}<Download size={14} />{t(
                'javaRuntimeInstall'
              )}{/if}</button
          >
        </article>{/each}
    </div>
    <p class="field-help">{t('javaRuntimePrivate')}</p>
  </details>
  {#if installing}{#if progress}<DownloadStatus
        {progress}
        name={providers.find((item) => item.id === provider)?.title ?? 'Java'}
        {t}
        {cancelling}
        oncancel={cancel}
      />{:else}<div class="java-install-wait" role="status">
        <LoaderCircle size={15} class="spin" /><span
          >{t('javaRuntimeInstalling')}</span
        ><button
          class="text-button"
          type="button"
          disabled={cancelling}
          onclick={cancel}>{t('cancel')}</button
        >
      </div>{/if}{/if}
  {#if error}<p class="form-error" role="alert">{error}</p>{/if}
</section>

<style>
  .java-runtime-panel {
    min-width: 0;
    margin: 0 0 24px;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
  }
  .java-heading,
  .java-status,
  .java-install-wait {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .java-heading {
    margin-bottom: 12px;
  }
  .java-context {
    overflow-wrap: anywhere;
    margin-bottom: 10px;
  }
  .java-heading strong {
    flex: 1;
    font-size: 12px;
  }
  .java-heading > :global(svg),
  .java-status > :global(svg) {
    flex: none;
  }
  .java-status {
    font-size: 11px;
    line-height: 1.6;
    margin-bottom: 8px;
    overflow-wrap: anywhere;
  }
  .ready {
    color: var(--accent-dark);
  }
  .java-path {
    display: block;
    font-size: 10px;
    line-height: 1.6;
    overflow-wrap: anywhere;
    word-break: break-word;
    color: var(--muted);
  }
  summary {
    font-size: 11px;
    cursor: pointer;
    padding: 12px 0;
  }
  .java-version {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: end;
    gap: 12px;
    margin: 4px 0 12px;
  }
  .java-version label {
    display: grid;
    gap: 7px;
    min-width: 0;
    font-size: 10px;
  }
  .java-provider-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 10px;
  }
  article {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: 11px;
    padding: 12px;
    background: var(--surface-soft);
  }
  article strong {
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  article p {
    flex: 1;
    font-size: 10px;
    line-height: 1.6;
    color: var(--muted);
  }
  article button {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: 10px;
  }
  .java-install-wait {
    font-size: 11px;
    margin-top: 14px;
  }
  .java-install-wait span {
    flex: 1;
  }
  .form-error {
    margin-top: 12px;
  }
  @container (max-width:580px) {
    .java-provider-grid {
      grid-template-columns: 1fr;
    }
    .java-version {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 650px) {
    .java-provider-grid {
      grid-template-columns: 1fr;
    }
    .java-version {
      grid-template-columns: 1fr;
    }
  }
</style>
