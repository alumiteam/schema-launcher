<script lang="ts">
  import { displayVersion } from './app-meta';
  import { onDestroy, tick, untrack } from 'svelte';
  import { copyDesktopText } from './desktop-runtime';
  import {
    Check,
    Copy,
    Download,
    FolderOpen,
    Info,
    LoaderCircle,
    Play,
    RefreshCw,
    ScanLine,
    ShieldCheck,
    Terminal,
    Code2,
    Upload,
    Trash2,
  } from './icons';
  import {
    MAX_SCHEMA_SOURCE_BYTES,
    SCHEMA_XAML_EXAMPLES,
  } from './schema-xaml';
  import WidgetStudio from './WidgetStudio.svelte';
  import type { Translator, TranslationKey, Locale } from './i18n';
  import type { Instance, Settings, WidgetId } from './model';
  import type { UtilityWidgetData } from './utility-widgets';
  import {
    createDefaultDeveloperPreferences,
    type DeveloperPreferences,
  } from './developer-settings';
  import type {
    DeveloperDiagnostics,
    DeveloperDirectory,
    DeveloperIssueCode,
    DeveloperLaunchPreview,
    DeveloperVerification,
    NativeApp,
  } from './native';
  import {
    developerLaunchRequest,
    developerRequest,
    DeveloperRequestGuard,
    sanitizeDeveloperLaunch,
    serializeDeveloperReport,
  } from './developer';
  import CustomSelect from './CustomSelect.svelte';

  let {
    settings = $bindable(),
    savedEnabled,
    native,
    instance,
    t,
    busy = false,
    onrefreshcatalog,
    onaddschemawidget,
    widgetData = $bindable<UtilityWidgetData>({
      timer: { minutes: 30, remaining: 1800, endsAt: null },
      links: [],
    }),
    widgets = $bindable<WidgetId[]>([]),
    locale = 'ru' as Locale,
  }: {
    settings: Settings;
    savedEnabled: boolean;
    native?: NativeApp;
    instance?: Instance;
    t: Translator;
    busy?: boolean;
    onrefreshcatalog?: () => Promise<number>;
    onaddschemawidget: (title: string, content: string) => Promise<void>;
    widgetData?: UtilityWidgetData;
    widgets?: WidgetId[];
    locale?: Locale;
  } = $props();

  const uid = $props.id();
  let diagnostics = $state<DeveloperDiagnostics | null>(null);
  let verification = $state<DeveloperVerification | null>(null);
  let preview = $state<DeveloperLaunchPreview | null>(null);
  let pending = $state('');
  let error = $state('');
  let status = $state('');
  let alive = true;
  const guard = new DeveloperRequestGuard();
  const enabled = $derived(settings.developerMode && savedEnabled && !!native);
  const selected = $derived(!!instance);
  const installed = $derived(!!instance?.installation);
  const request = $derived(developerRequest(settings, instance));
  const requestKey = $derived(
    JSON.stringify({
      request,
      enabled,
      instance: instance?.installation,
      memoryMB: settings.memoryMB,
      javaArgs: settings.javaArgs,
      gameArgs: settings.gameArgs,
    })
  );
  const folders: {
    target: DeveloperDirectory;
    label: TranslationKey;
    instanceOnly?: boolean;
  }[] = [
    { target: 'config', label: 'developerFolderConfig' },
    {
      target: 'instance',
      label: 'developerFolderInstance',
      instanceOnly: true,
    },
    { target: 'mods', label: 'developerFolderMods', instanceOnly: true },
    {
      target: 'game-config',
      label: 'developerFolderGameConfig',
      instanceOnly: true,
    },
    { target: 'logs', label: 'developerFolderLogs', instanceOnly: true },
    {
      target: 'crash-reports',
      label: 'developerFolderCrashes',
      instanceOnly: true,
    },
    { target: 'libraries', label: 'developerFolderLibraries' },
    { target: 'versions', label: 'developerFolderVersions' },
  ];
  const issueLabels: Record<DeveloperIssueCode, TranslationKey> = {
    missing: 'developerIssueMissing',
    sizeMismatch: 'developerIssueSize',
    hashMismatch: 'developerIssueHash',
    pathUnsafe: 'developerIssueUnsafe',
    unreadable: 'developerIssueUnreadable',
    notRegular: 'developerIssueNotRegular',
    metadataInvalid: 'developerIssueMetadata',
  };
  const performanceControls: {
    key: Exclude<
      keyof DeveloperPreferences,
      'diagnosticsIntervalMS' | 'showWelcomeOnLaunch'
    >;
    label: TranslationKey;
    help: TranslationKey;
  }[] = [
    {
      key: 'performanceOverlay',
      label: 'developerPerformanceOverlay',
      help: 'developerPerformanceOverlayHelp',
    },
    {
      key: 'disableAnimations',
      label: 'developerDisableAnimations',
      help: 'developerDisableAnimationsHelp',
    },
    {
      key: 'disableBlur',
      label: 'developerDisableBlur',
      help: 'developerDisableBlurHelp',
    },
    {
      key: 'freezeBackground',
      label: 'developerFreezeBackground',
      help: 'developerFreezeBackgroundHelp',
    },
    {
      key: 'pauseWidgets',
      label: 'developerPauseWidgets',
      help: 'developerPauseWidgetsHelp',
    },
    {
      key: 'pauseBackgroundTasks',
      label: 'developerPauseBackgroundTasks',
      help: 'developerPauseBackgroundTasksHelp',
    },
  ];

  const advancedDebugControls: {
    key: 'simulateSlowNetwork' | 'verboseGameConsole' | 'showDebugBadges';
    label: TranslationKey;
    help: TranslationKey;
  }[] = [
    {
      key: 'simulateSlowNetwork',
      label: 'developerSimulateSlowNetwork',
      help: 'developerSimulateSlowNetworkHelp',
    },
    {
      key: 'verboseGameConsole',
      label: 'developerVerboseGameConsole',
      help: 'developerVerboseGameConsoleHelp',
    },
    {
      key: 'showDebugBadges',
      label: 'developerShowDebugBadges',
      help: 'developerShowDebugBadgesHelp',
    },
  ];

  let stateInspectorOpen = $state(false);
  let stateCopied = $state(false);
  let stateCopyTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyStateJson() {
    if (stateCopyTimer) clearTimeout(stateCopyTimer);
    const json = JSON.stringify(
      {
        settings,
        instance: instance
          ? {
              id: instance.id,
              name: instance.name,
              version: instance.version,
              loader: instance.loader,
              installation: instance.installation,
            }
          : null,
      },
      null,
      2
    );
    try {
      if (await copyDesktopText(json)) {
        stateCopied = true;
        stateCopyTimer = setTimeout(() => (stateCopied = false), 2500);
      }
    } catch {
      // fallback
    }
  }

  function resetPerformanceControls() {
    settings.developer = {
      ...createDefaultDeveloperPreferences(),
      showWelcomeOnLaunch: settings.developer.showWelcomeOnLaunch,
    };
    settings.developerOutlines = false;
  }

  let widgetFileInput = $state<HTMLInputElement>();
  let studioDialog = $state<HTMLDialogElement>();
  let studioModalOpen = $state(false);
  let widgetUploadError = $state('');
  let templateCopied = $state(false);
  let templateCopyTimer: ReturnType<typeof setTimeout> | undefined;

  const customDevWidgets = $derived(
    (widgetData?.customWidgets ?? []).filter(
      (w) => w.type === 'schema' || w.type === 'html'
    )
  );

  const DEV_WIDGET_I18N: Record<
    Locale,
    {
      fileTooBig: string;
      title: string;
      help: string;
      openStudioBtn: string;
      copyTemplate: string;
      copied: string;
      templateBtn: string;
      addWidgetBtn: string;
      studioFailed: string;
      deleteLabel: string;
      legacyBadge: string;
      readFailed: string;
    }
  > = {
    en: {
      fileTooBig: 'File exceeds the 256 KB Schema XAML limit',
      title: 'Developer widgets (Schema XAML)',
      help: 'Build lightweight declarative .sxml / .xaml widgets styled natively by the launcher. Zero HTML or JS — executes strictly in a data-only sandbox.',
      openStudioBtn: 'Open Testing Studio',
      copyTemplate: 'Copy starter Schema XAML template',
      copied: 'Copied',
      templateBtn: 'Example .sxml',
      addWidgetBtn: 'Import .sxml',
      studioFailed: 'Could not open the Testing Studio window',
      deleteLabel: 'Remove widget',
      legacyBadge: 'LEGACY HTML',
      readFailed: 'Could not read widget file',
    },
    uk: {
      fileTooBig: 'Файл перевищує ліміт 256 КБ для Schema XAML',
      title: 'Віджети розробника (Schema XAML)',
      help: 'Створюйте легкі декларативні віджети .sxml / .xaml у стилі лаунчера. Жодного HTML чи JS — код працює у чистій пісочниці та не навантажує ПК.',
      openStudioBtn: 'Вікно тестування',
      copyTemplate: 'Скопіювати приклад Schema XAML',
      copied: 'Скопійовано',
      templateBtn: 'Зразок .sxml',
      addWidgetBtn: 'Імпорт .sxml',
      studioFailed: 'Не вдалося відкрити вікно тестування',
      deleteLabel: 'Видалити',
      legacyBadge: 'ЗАСТАРІЛИЙ HTML',
      readFailed: 'Не вдалося прочитати файл віджета',
    },
    ru: {
      fileTooBig: 'Файл превышает лимит 256 КБ для Schema XAML',
      title: 'Виджеты разработчика (Schema XAML)',
      help: 'Создавайте лёгкие декларативные виджеты .sxml / .xaml в стиле лаунчера. Без HTML и JS — чистая безопасная песочница без лишней нагрузки на ПК.',
      openStudioBtn: 'Окно тестирования',
      copyTemplate: 'Скопировать пример Schema XAML',
      copied: 'Скопировано',
      templateBtn: 'Пример .sxml',
      addWidgetBtn: 'Импорт .sxml',
      studioFailed: 'Не удалось открыть окно тестирования',
      deleteLabel: 'Удалить',
      legacyBadge: 'УСТАРЕВШИЙ HTML',
      readFailed: 'Не удалось прочитать файл виджета',
    },
    pl: {
      fileTooBig: 'Plik przekracza limit 256 KB dla Schema XAML',
      title: 'Widżety deweloperskie (Schema XAML)',
      help: 'Twórz lekkie deklaratywne widżety .sxml / .xaml w stylu launchera. Bez HTML i JS — czysta, lekka piaskownica.',
      openStudioBtn: 'Okno testowe',
      copyTemplate: 'Skopiuj przykład Schema XAML',
      copied: 'Skopiowano',
      templateBtn: 'Wzór .sxml',
      addWidgetBtn: 'Importuj .sxml',
      studioFailed: 'Nie udało się otworzyć okna testowego',
      deleteLabel: 'Usuń',
      legacyBadge: 'STARY HTML',
      readFailed: 'Nie udało się odczytać pliku widżetu',
    },
    de: {
      fileTooBig: 'Datei überschreitet das 256-KB-Limit für Schema XAML',
      title: 'Entwickler-Widgets (Schema XAML)',
      help: 'Erstelle schlanke deklarative .sxml / .xaml-Widgets direkt im Launcher-Design. Ohne HTML oder JS — reine Sandbox ohne Overhead.',
      openStudioBtn: 'Testfenster öffnen',
      copyTemplate: 'Schema-XAML-Beispiel kopieren',
      copied: 'Kopiert',
      templateBtn: 'Beispiel .sxml',
      addWidgetBtn: '.sxml importieren',
      studioFailed: 'Das Testfenster konnte nicht geöffnet werden',
      deleteLabel: 'Entfernen',
      legacyBadge: 'VERALTETES HTML',
      readFailed: 'Widget-Datei konnte nicht gelesen werden',
    },
    es: {
      fileTooBig: 'El archivo supera el límite de 256 KB para Schema XAML',
      title: 'Widgets de desarrollador (Schema XAML)',
      help: 'Crea widgets declarativos .sxml / .xaml ligeros con la estética del launcher. Sin HTML ni JS — sandbox pura sin carga extra.',
      openStudioBtn: 'Estudio de pruebas',
      copyTemplate: 'Copiar plantilla Schema XAML',
      copied: 'Copiado',
      templateBtn: 'Ejemplo .sxml',
      addWidgetBtn: 'Importar .sxml',
      studioFailed: 'No se pudo abrir la ventana del estudio',
      deleteLabel: 'Eliminar',
      legacyBadge: 'HTML LEGADO',
      readFailed: 'No se pudo leer el archivo del widget',
    },
  };

  const devW = $derived(DEV_WIDGET_I18N[locale] ?? DEV_WIDGET_I18N.en);

  function handleWidgetFile(e: Event) {
    widgetUploadError = '';
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;

    if (file.size > MAX_SCHEMA_SOURCE_BYTES) {
      widgetUploadError = devW.fileTooBig;
      if (widgetFileInput) widgetFileInput.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') {
        widgetUploadError = devW.readFailed;
        return;
      }
      try {
        await onaddschemawidget('', reader.result);
      } catch (error) {
        widgetUploadError = error instanceof Error ? error.message : devW.readFailed;
      }
    };
    reader.onerror = () => {
      widgetUploadError = devW.readFailed;
    };
    reader.readAsText(file);
    if (widgetFileInput) widgetFileInput.value = '';
  }

  function deleteDevWidget(id: string) {
    widgetData = {
      ...widgetData,
      customWidgets: (widgetData?.customWidgets ?? []).filter((w) => w.id !== id),
    };
    widgets = (widgets ?? []).filter((w) => w !== id);
  }

  async function copySampleTemplate() {
    if (templateCopyTimer) clearTimeout(templateCopyTimer);
    try {
      if (await copyDesktopText(SCHEMA_XAML_EXAMPLES[0].code)) {
        templateCopied = true;
        templateCopyTimer = setTimeout(() => (templateCopied = false), 2500);
      }
    } catch {
      // Ignore clipboard failure.
    }
  }

  async function openTestingStudio() {
    widgetUploadError = '';
    if (native?.OpenWidgetStudio) {
      try {
        await native.OpenWidgetStudio(locale);
        return;
      } catch {
        widgetUploadError = devW.studioFailed;
        return;
      }
    }
    studioModalOpen = true;
    await tick();
    if (studioDialog && !studioDialog.open) {
      studioDialog.showModal();
    }
  }

  function closeTestingStudioModal() {
    studioDialog?.close();
    studioModalOpen = false;
  }

  $effect(() => {
    const key = requestKey;
    untrack(() => {
      guard.setContext(key);
      diagnostics = null;
      verification = null;
      preview = null;
      pending = '';
      error = '';
      status = '';
    });
  });
  onDestroy(() => {
    alive = false;
    guard.invalidate();
    if (stateCopyTimer) clearTimeout(stateCopyTimer);
    if (templateCopyTimer) clearTimeout(templateCopyTimer);
  });

  async function run<T>(
    action: string,
    operation: () => Promise<T>,
    apply: (result: T) => void,
    failure: TranslationKey = 'developerFailed'
  ) {
    if (!enabled || pending) return;
    const key = requestKey;
    const attempt = guard.begin(key);
    pending = action;
    error = '';
    status = '';
    const current = () =>
      alive && enabled && key === requestKey && guard.current(attempt, key);
    try {
      const result = await operation();
      if (current()) apply(result);
    } catch (reason) {
      if (current())
        error = t(
          /install\.notInstalled/.test(String(reason))
            ? 'developerNotInstalled'
            : failure
        );
    } finally {
      if (current()) pending = '';
    }
  }
  function refresh() {
    const api = native;
    if (!api) return;
    const captured = { ...request };
    void run(
      'diagnostics',
      () => api.GetDeveloperDiagnostics(captured),
      (result) => {
        diagnostics = result;
      }
    );
  }
  function verify() {
    const api = native;
    if (!api || busy || !selected) return;
    const captured = { ...request };
    verification = null;
    void run(
      'verify',
      () => api.VerifyDeveloperInstance(captured),
      (result) => {
        verification = { ...result, issues: result.issues ?? [] };
      }
    );
  }
  function previewLaunch() {
    const api = native;
    if (!api || busy || !instance || !installed) return;
    const captured = developerLaunchRequest(settings, instance);
    preview = null;
    void run(
      'preview',
      () => api.PreviewDeveloperLaunch(captured),
      (result) => {
        preview = sanitizeDeveloperLaunch(result);
      }
    );
  }
  function openFolder(target: DeveloperDirectory) {
    const api = native;
    if (!api || busy) return;
    const captured = { ...request };
    void run(
      `folder:${target}`,
      () => api.OpenDeveloperDirectory(captured, target),
      () => {},
      'developerFolderFailed'
    );
  }
  function refreshCatalog() {
    const refresh = onrefreshcatalog;
    if (!refresh || busy) return;
    void run(
      'catalog',
      refresh,
      (count) => {
        status = t('developerCatalogRefreshed', { count });
      },
      'developerCatalogFailed'
    );
  }
  function copyCommand() {
    if (!preview) return;
    const command = sanitizeDeveloperLaunch(preview).command;
    void run(
      'copy',
      async () => {
        if (!(await copyDesktopText(command))) {
          throw new Error('clipboard');
        }
      },
      () => {
        status = t('developerCopied');
      },
      'developerCopyFailed'
    );
  }
  function exportReport() {
    if (!enabled || !diagnostics || pending) return;
    try {
      const blob = new Blob(
        [serializeDeveloperReport(diagnostics, verification, preview)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'schema-diagnostics.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      error = '';
      status = t('developerExported');
    } catch {
      error = t('developerFailed');
    }
  }
</script>

<div class="developer-panel" aria-busy={!!pending}>
  <section class="settings-section developer-mode-card">
    <label class="developer-toggle main-dev-toggle">
      <span>
        <span class="dev-title-line">
          <strong>{t('developerEnable')}</strong>
          <span class="dev-badge">{t('developerBadge')}</span>
        </span>
        <small>
          {t(
            settings.developerMode ? 'developerShortcutHelp' : 'developerDisabled'
          )}
        </small>
      </span>
      <input
        type="checkbox"
        role="switch"
        bind:checked={settings.developerMode}
      />
    </label>
    {#if settings.developerMode}
      <label class="developer-toggle outlines-toggle">
        <span
          ><strong>{t('developerOutlines')}</strong><small
            >{t('developerOutlinesHelp')}</small
          ></span
        >
        <input
          type="checkbox"
          role="switch"
          bind:checked={settings.developerOutlines}
        />
      </label>
      <label class="developer-toggle welcome-startup-toggle">
        <span>
          <strong id={`${uid}-welcome-label`}
            >{t('developerShowWelcomeOnLaunch')}</strong
          >
          <small id={`${uid}-welcome-help`}
            >{t('developerShowWelcomeOnLaunchHelp')}</small
          >
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-labelledby={`${uid}-welcome-label`}
          aria-describedby={`${uid}-welcome-help`}
          bind:checked={settings.developer.showWelcomeOnLaunch}
        />
      </label>
    {/if}
  </section>

  {#if settings.developerMode}
    <section class="settings-section performance-controls">
      <div class="card-heading">
        <h4>{t('developerPerformanceTitle')}</h4>
        <button
          type="button"
          class="secondary-button"
          onclick={resetPerformanceControls}
          >{t('developerResetPreferences')}</button
        >
      </div>
      <p class="help">{t('developerPerformanceHelp')}</p>
      <div class="performance-toggles">
        {#each performanceControls as control (control.key)}
          <label class="developer-toggle performance-toggle">
            <span
              ><strong>{t(control.label)}</strong><small
                >{t(control.help)}</small
              ></span
            >
            <input
              type="checkbox"
              role="switch"
              bind:checked={settings.developer[control.key]}
            />
          </label>
        {/each}
      </div>
      <div class="sampling-control">
        <span
          ><strong>{t('developerSamplingLabel')}</strong><small
            >{t('developerSamplingHelp')}</small
          ></span
        >
        <div class="sampling-select-wrap">
          <CustomSelect
            label={t('developerSamplingLabel')}
            value={String(settings.developer.diagnosticsIntervalMS)}
            options={[1000, 2000, 5000].map((interval) => ({
              value: String(interval),
              label: t('developerSamplingSeconds', {
                seconds: interval / 1000,
              }),
            }))}
            onchange={(value) => {
              settings.developer.diagnosticsIntervalMS = Number(value) as
                | 1000
                | 2000
                | 5000;
            }}
          />
        </div>
      </div>
    </section>

    <section class="settings-section advanced-debug-controls">
      <div class="card-heading">
        <h4>{t('developerAdvancedTitle')}</h4>
      </div>
      <p class="help">{t('developerAdvancedHelp')}</p>
      <div class="performance-toggles">
        {#each advancedDebugControls as control (control.key)}
          <label class="developer-toggle performance-toggle">
            <span
              ><strong>{t(control.label)}</strong><small
                >{t(control.help)}</small
              ></span
            >
            <input
              type="checkbox"
              role="switch"
              bind:checked={settings.developer[control.key]}
            />
          </label>
        {/each}
      </div>

      <div class="inspector-action-row">
        <span>
          <strong>{t('developerStateInspector')}</strong>
          <small>{t('developerStateInspectorHelp')}</small>
        </span>
        <button
          type="button"
          class="secondary-button"
          onclick={() => (stateInspectorOpen = !stateInspectorOpen)}
        >
          {t(stateInspectorOpen ? 'developerStateClose' : 'developerInspectBtn')}
        </button>
      </div>

      {#if stateInspectorOpen}
        <div class="state-inspector-view">
          <div class="inspector-toolbar">
            <button
              type="button"
              class="secondary-button inspector-copy-btn"
              onclick={copyStateJson}
            >
              {#if stateCopied}
                <Check size={14} class="copied-check" aria-hidden="true" />
                <span>{t('developerStateCopied')}</span>
              {:else}
                <Copy size={14} aria-hidden="true" />
                <span>{t('developerCopyJson')}</span>
              {/if}
            </button>
          </div>
          <pre class="state-json-display"><code>{JSON.stringify(
            {
              settings,
              instance: instance
                ? {
                    id: instance.id,
                    name: instance.name,
                    version: instance.version,
                    loader: instance.loader,
                    installation: instance.installation,
                  }
                : null,
            },
            null,
            2
          )}</code></pre>
        </div>
      {/if}
    </section>
    {#if !native}
      <div class="developer-note">
        <Info size={16} aria-hidden="true" />
        <p>{t('developerBrowserOnly')}</p>
      </div>
    {:else if !savedEnabled}
      <div class="developer-note">
        <Info size={16} aria-hidden="true" />
        <p>{t('developerSaveFirst')}</p>
      </div>
    {/if}
    {#if busy}<div class="developer-note">
        <Info size={16} aria-hidden="true" />
        <p>{t('developerBusy')}</p>
      </div>{/if}
    {#if error}<p class="developer-feedback error" role="alert">{error}</p>{/if}
    {#if status}<p class="developer-feedback" role="status">
        <Check size={15} aria-hidden="true" />{status}
      </p>{/if}

    <section class="settings-section">
      <div class="card-heading">
        <h4>
          <ScanLine size={16} aria-hidden="true" />{t('developerDiagnostics')}
        </h4>
        <button
          type="button"
          class="secondary-button"
          disabled={!enabled || !!pending}
          onclick={refresh}
        >
          {#if pending === 'diagnostics'}<LoaderCircle
              size={14}
              class="spin"
              aria-hidden="true"
            />{:else}<RefreshCw size={14} aria-hidden="true" />{/if}{t(
            'developerRefresh'
          )}
        </button>
      </div>
      <p class="help">{t('developerRefreshHelp')}</p>
      {#if diagnostics}
        <dl class="diagnostic-grid">
          <div>
            <dt>{t('developerLauncher')}</dt>
            <dd>
              Schema {displayVersion(diagnostics.launcherVersion)}<small
                >{diagnostics.runtimeVersion}</small
              >
            </dd>
          </div>
          <div>
            <dt>{t('developerPlatform')}</dt>
            <dd>{diagnostics.platform} / {diagnostics.arch}</dd>
          </div>
          <div>
            <dt>Java</dt>
            <dd>
              {diagnostics.java.available
                ? `Java ${diagnostics.java.major}`
                : t('developerJavaMissing')}
              {#if diagnostics.java.requiredMajor > 0}
                <small
                  >{t('developerJavaRequired', {
                    major: diagnostics.java.requiredMajor,
                  })}</small
                >
              {/if}
              <code>{diagnostics.java.path}</code>
            </dd>
          </div>
          <div>
            <dt>{t('developerSelectedInstance')}</dt>
            <dd>
              {diagnostics.instance
                ? `${diagnostics.instance.version} · ${diagnostics.instance.loader}`
                : '—'}{#if diagnostics.instance}<small
                  >{diagnostics.instance.versionId}</small
                >{/if}
            </dd>
          </div>
          <div class="path-row">
            <dt>{t('developerRoot')}</dt>
            <dd><code>{diagnostics.rootDirectory}</code></dd>
          </div>
          <div class="path-row">
            <dt>{t('developerConfigPath')}</dt>
            <dd><code>{diagnostics.configPath}</code></dd>
          </div>
        </dl>
        <div class="metrics">
          <div>
            <strong>{diagnostics.classPathCount}</strong><span
              >{t('developerClassPath')}</span
            >
          </div>
          <div>
            <strong>{diagnostics.trackedFiles}</strong><span
              >{t('developerTrackedFiles')}</span
            >
          </div>
          <div>
            <strong>{diagnostics.consoleSessions}</strong><span
              >{t('developerSessions')}</span
            >
          </div>
        </div>
        <div class="export-row">
          <button
            type="button"
            class="secondary-button"
            disabled={!enabled || !!pending}
            onclick={exportReport}
            ><Download size={14} aria-hidden="true" />{t(
              'developerExport'
            )}</button
          >
          <p class="help">{t('developerExportHelp')}</p>
        </div>
      {/if}
    </section>

    {#if !selected}<p class="help instance-note">
        {t('developerNoInstance')}
      </p>{/if}
    <section class="settings-section">
      <h4>
        <ShieldCheck size={16} aria-hidden="true" />{t('developerVerify')}
      </h4>
      <p class="help">{t('developerVerifyHelp')}</p>
      <button
        type="button"
        class="secondary-button"
        disabled={!enabled || !selected || busy || !!pending}
        onclick={verify}
      >
        {#if pending === 'verify'}<LoaderCircle
            size={14}
            class="spin"
            aria-hidden="true"
          />{:else}<ShieldCheck size={14} aria-hidden="true" />{/if}{t(
          'developerVerify'
        )}
      </button>
      {#if verification}
        <div class="verification-result" role="status">
          <strong
            >{t('developerVerifyCount', {
              checked: verification.checkedFiles,
              total: verification.totalFiles,
            })}</strong
          >
          {#if !verification.complete}<p class="help incomplete">
              {t('developerVerifyPartial')}
            </p>{/if}
          {#if verification.issues.length}
            <p>
              {t('developerVerifyIssues', {
                count: verification.issues.length,
              })}
            </p>
            <ul class="issue-list">
              {#each verification.issues as issue}
                <li>
                  <span
                    >{t(
                      issueLabels[issue.code] ?? 'developerIssueUnknown'
                    )}</span
                  ><code>{issue.path}</code>
                </li>
              {/each}
            </ul>
          {:else if verification.complete}<p class="verification-clean">
              <Check size={14} aria-hidden="true" />{t('developerVerifyClean')}
            </p>{/if}
        </div>
      {/if}
    </section>

    <section class="settings-section">
      <h4><Terminal size={16} aria-hidden="true" />{t('developerLaunch')}</h4>
      <p class="help">{t('developerLaunchHelp')}</p>
      <button
        type="button"
        class="secondary-button"
        disabled={!enabled || !installed || busy || !!pending}
        onclick={previewLaunch}
      >
        {#if pending === 'preview'}<LoaderCircle
            size={14}
            class="spin"
            aria-hidden="true"
          />{:else}<Terminal size={14} aria-hidden="true" />{/if}{t(
          'developerPreview'
        )}
      </button>
      {#if preview}
        <dl class="launch-details">
          <div>
            <dt>{t('developerMainClass')}</dt>
            <dd><code>{preview.mainClass}</code></dd>
          </div>
          <div>
            <dt>{t('developerWorkingDirectory')}</dt>
            <dd><code>{preview.workingDirectory}</code></dd>
          </div>
        </dl>
        <p class="help">{t('developerMemory', { memory: preview.memoryMB })}</p>
        <pre class="launch-command" aria-label={t('developerLaunch')}><code
            >{preview.command}</code
          ></pre>
        <div class="command-actions">
          <button
            type="button"
            class="secondary-button"
            disabled={!enabled || !!pending}
            onclick={copyCommand}
            ><Copy size={14} aria-hidden="true" />{t(
              'developerCopyCommand'
            )}</button
          >
          <p class="help">{t('developerCommandHelp')}</p>
        </div>
      {/if}
    </section>

    <section class="settings-section">
      <h4>
        <FolderOpen size={16} aria-hidden="true" />{t('developerDirectories')}
      </h4>
      <div class="folder-actions">
        {#each folders as folder}
          <button
            type="button"
            class="secondary-button"
            disabled={!enabled ||
              busy ||
              !!pending ||
              (folder.instanceOnly && !selected)}
            onclick={() => openFolder(folder.target)}
          >
            {#if pending === `folder:${folder.target}`}<LoaderCircle
                size={14}
                class="spin"
                aria-hidden="true"
              />{:else}<FolderOpen size={14} aria-hidden="true" />{/if}{t(
              folder.label
            )}
          </button>
        {/each}
      </div>
    </section>
    <section class="settings-section catalog-card">
      <div>
        <h4><RefreshCw size={16} aria-hidden="true" />{t('refreshCatalog')}</h4>
        <p class="help">{t('developerCatalogHelp')}</p>
      </div>
      <button
        type="button"
        class="secondary-button"
        disabled={!enabled || busy || !!pending || !onrefreshcatalog}
        onclick={refreshCatalog}
      >
        {#if pending === 'catalog'}<LoaderCircle
            size={14}
            class="spin"
            aria-hidden="true"
          />{:else}<RefreshCw size={14} aria-hidden="true" />{/if}{t(
          'refreshCatalog'
        )}
      </button>
    </section>
    <section class="settings-section dev-widgets-section">
      <div class="section-title-row">
        <div>
          <h4><Code2 size={16} aria-hidden="true" />{devW.title}</h4>
          <p class="help">
            {devW.help}
          </p>
        </div>
        <div class="dev-widgets-actions">
          <input
            type="file"
            accept=".sxml,.xaml,.xml"
            class="hidden-file-input"
            bind:this={widgetFileInput}
            onchange={handleWidgetFile}
          />
          <button
            type="button"
            class="secondary-button studio-launch-btn"
            onclick={openTestingStudio}
          >
            <Play size={14} />
            {devW.openStudioBtn}
          </button>
          <button
            type="button"
            class="secondary-button"
            onclick={copySampleTemplate}
            title={devW.copyTemplate}
          >
            {#if templateCopied}<Check size={14} />{:else}<Copy size={14} />{/if}
            {templateCopied ? devW.copied : devW.templateBtn}
          </button>
          <button
            type="button"
            class="secondary-button add-widget-btn"
            onclick={() => widgetFileInput?.click()}
          >
            <Upload size={14} />
            {devW.addWidgetBtn}
          </button>
        </div>
      </div>

      {#if widgetUploadError}
        <p class="widget-error">{widgetUploadError}</p>
      {/if}

      {#if customDevWidgets.length > 0}
        <div class="dev-widgets-list">
          {#each customDevWidgets as w (w.id)}
            <div class="dev-widget-item">
              <div class="dev-widget-info">
                <Code2 size={16} class="widget-icon" />
                <span class="widget-title">{w.title}</span>
                <span class="widget-badge" class:legacy={w.type === 'html'}>
                  {w.type === 'html' ? devW.legacyBadge : 'SCHEMA XAML'}
                </span>
                <span class="widget-size">{(w.content.length / 1024).toFixed(1)} KB</span>
              </div>
              <button
                type="button"
                class="icon-button danger"
                title={devW.deleteLabel}
                aria-label={devW.deleteLabel}
                onclick={() => deleteDevWidget(w.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <dialog
      bind:this={studioDialog}
      class="widget-studio-dialog"
      closedby="any"
      aria-label={devW.openStudioBtn}
      onclose={() => (studioModalOpen = false)}
    >
      {#if studioModalOpen}
        <WidgetStudio
          {locale}
          theme={settings.theme}
          accentColor={settings.accentColor}
          onaddwidget={({ title, content }) => onaddschemawidget(title, content)}
          onclose={closeTestingStudioModal}
        />
      {/if}
    </dialog>
  {/if}
</div>

<style>
  .developer-panel {
    min-width: 0;
  }
  .developer-panel :global(.settings-section h4) {
    margin: 0 0 10px;
  }
  .help {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.65;
    margin: 0 0 14px;
  }
  .dev-title-line {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .dev-badge {
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 2px 6px;
    color: var(--accent-dark);
    background: var(--surface-soft);
    font: 600 12px ui-monospace, 'Cascadia Code', monospace;
  }
  .developer-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    cursor: pointer;
    font-size: 12px;
  }
  .developer-toggle > span {
    min-width: 0;
    flex: 1;
  }
  .developer-toggle strong {
    font-weight: 550;
  }
  .developer-toggle small {
    display: block;
    color: var(--muted);
    font-size: 11px;
    line-height: 1.6;
    margin-top: 4px;
  }
  .outlines-toggle,
  .welcome-startup-toggle {
    border-top: 1px solid var(--border);
    padding-top: 14px;
    margin-top: 14px;
  }
  .performance-toggles {
    display: grid;
    gap: 14px;
  }
  .performance-toggle {
    padding-top: 12px;
    border-top: 1px solid var(--border-soft);
  }
  .performance-toggle:first-child {
    padding-top: 0;
    border-top: 0;
  }
  .sampling-control {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    font-size: 12px;
  }
  .sampling-control > span {
    min-width: 0;
    flex: 1;
  }
  .sampling-control strong {
    font-weight: 550;
  }
  .sampling-control small {
    display: block;
    margin-top: 4px;
    color: var(--muted);
    font-size: 11px;
    line-height: 1.6;
  }
  .sampling-select-wrap {
    width: 126px;
    flex-shrink: 0;
  }
  .developer-note {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 12px 14px;
    margin: 0 0 14px;
    border: 1px solid var(--border);
    border-radius: 9px;
    color: var(--text-soft, var(--text));
    background: var(--surface-soft);
  }
  .developer-note :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
    color: var(--accent-dark);
  }
  .developer-note p {
    margin: 0;
    font-size: 11px;
    line-height: 1.6;
  }
  .developer-feedback {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--accent-dark);
    margin: 0 0 14px;
  }
  .developer-feedback.error {
    color: var(--danger);
  }
  .card-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 10px;
  }
  .card-heading h4 {
    margin: 0 !important;
  }
  .secondary-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 33px;
    font-size: 11px;
    padding: 8px 12px;
    border-radius: 9px;
  }
  .secondary-button :global(svg) {
    flex-shrink: 0;
  }
  .diagnostic-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 14px;
    margin: 16px 0;
  }
  .diagnostic-grid > div,
  .launch-details > div {
    min-width: 0;
  }
  dt {
    color: var(--muted);
    font-size: 12px;
    margin-bottom: 5px;
  }
  dd {
    color: var(--text);
    font-size: 12px;
    line-height: 1.6;
    margin: 0;
  }
  dd small {
    display: block;
    font-size: 12px;
    color: var(--muted);
    margin: 4px 0;
  }
  code {
    font-family: ui-monospace, 'Cascadia Code', monospace;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  dd code {
    display: block;
  }
  .path-row {
    grid-column: 1 / -1;
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin: 16px 0;
  }
  .metrics > div {
    padding: 12px 8px;
    border-radius: 8px;
    background: var(--surface-soft);
    text-align: center;
    min-width: 0;
  }
  .metrics strong {
    display: block;
    font:
      600 17px ui-monospace,
      monospace;
    color: var(--accent-dark);
    margin-bottom: 5px;
  }
  .metrics span {
    font-size: 12px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .export-row,
  .command-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin-top: 15px;
  }
  .export-row .help,
  .command-actions .help {
    flex: 1 1 170px;
    margin: 0;
  }
  .instance-note {
    padding: 0 2px;
  }
  .verification-result {
    border-top: 1px solid var(--border);
    padding-top: 14px;
    margin-top: 15px;
    font-size: 11px;
  }
  .verification-result strong {
    font-weight: 550;
  }
  .verification-result p {
    margin: 9px 0 0;
  }
  .verification-clean {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--accent-dark);
  }
  .incomplete {
    color: var(--warning);
  }
  .issue-list {
    max-height: 230px;
    overflow: auto;
    list-style: none;
    padding: 0;
    margin: 12px 0 0;
  }
  .issue-list li {
    border-top: 1px solid var(--border);
    padding: 10px 0;
  }
  .issue-list span {
    display: block;
    font-size: 11px;
    margin-bottom: 5px;
    color: var(--danger);
  }
  .issue-list code {
    display: block;
    color: var(--text-soft, var(--text));
  }
  .launch-details {
    display: grid;
    gap: 13px;
    margin: 17px 0 12px;
  }
  .launch-command {
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 260px;
    overflow: auto;
    padding: 14px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-soft);
    color: var(--text);
    line-height: 1.8;
    margin: 12px 0 0;
  }
  .folder-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .catalog-card {
    display: flex;
    align-items: center;
    gap: 16px;
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .catalog-card h4 {
    margin: 0 0 6px !important;
  }
  .catalog-card > div {
    flex: 1 1 220px;
    min-width: 0;
  }
  .catalog-card .help {
    margin: 0;
  }
  .inspector-action-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 18px;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    font-size: 12px;
  }
  .inspector-action-row span {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }
  .inspector-action-row strong {
    font-weight: 550;
  }
  .inspector-action-row small {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.6;
  }
  .state-inspector-view {
    margin-top: 12px;
    background: var(--surface-soft);
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
  }
  .inspector-toolbar {
    display: flex;
    justify-content: flex-end;
    padding: 8px 10px;
    background: var(--surface);
    border-bottom: 1px solid var(--border-soft);
  }
  .inspector-copy-btn {
    min-height: 28px;
    padding: 5px 10px;
    font-size: 11px;
  }
  .state-json-display {
    max-height: 280px;
    overflow: auto;
    margin: 0;
    padding: 12px 14px;
    font-family: ui-monospace, 'Cascadia Code', monospace;
    font-size: 11px;
    line-height: 1.6;
    color: var(--text);
  }
  :global(.developer-panel .copied-check) {
    color: var(--accent-dark);
  }
  :global(.developer-panel .spin) {
    animation: developer-spin 0.85s linear infinite;
  }
  @keyframes developer-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (max-width: 480px) {
    .diagnostic-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .card-heading .secondary-button,
    .catalog-card > .secondary-button {
      width: 100%;
    }
    .metrics {
      gap: 5px;
    }
    .metrics > div {
      padding: 10px 5px;
    }
  }
  .hidden-file-input {
    display: none;
  }
  .section-title-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }
  .section-title-row > div:first-child {
    min-width: 0;
    flex: 1 1 220px;
  }
  .section-title-row h4 {
    margin: 0 0 6px !important;
  }
  .section-title-row .help {
    margin: 0;
  }
  .dev-widgets-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    flex-wrap: wrap;
  }
  .add-widget-btn {
    background: var(--accent-light);
    border-color: var(--accent-border);
    color: var(--accent-dark);
  }
  .studio-launch-btn {
    background: var(--accent);
    border-color: transparent;
    color: var(--accent-contrast, #ffffff);
    font-weight: 650;
  }
  .studio-launch-btn:hover {
    filter: brightness(1.06);
  }
  .widget-badge.legacy {
    background: color-mix(in srgb, var(--warning) 16%, transparent);
    color: var(--warning);
  }
  dialog.widget-studio-dialog {
    width: min(1100px, calc(100vw - 32px));
    height: min(760px, calc(100dvh - 32px));
    max-width: calc(100vw - 32px);
    max-height: calc(100dvh - 32px);
    margin: auto;
    padding: 0;
    border: 0;
    border-radius: 28px;
    background: var(--m3-surface-container-low, var(--surface));
    color: var(--text);
    overflow: hidden;
    box-shadow: 0 20px 80px rgba(0, 0, 0, 0.24);
  }
  dialog.widget-studio-dialog:modal {
    overscroll-behavior: contain;
  }
  dialog.widget-studio-dialog::backdrop {
    background: rgba(0, 0, 0, 0.45);
    backdrop-filter: var(--overlay-filter, blur(8px));
    overscroll-behavior: contain;
  }
  .widget-error {
    color: var(--danger, #ef4444);
    font-size: 11px;
    margin: 8px 0;
  }
  .dev-widgets-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--border-soft);
  }
  .dev-widget-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background: var(--surface-soft);
    border-radius: 9px;
    border: 1px solid var(--border);
  }
  .dev-widget-info {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    min-width: 0;
  }
  .widget-title {
    font-weight: 550;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .widget-badge {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--accent-light);
    color: var(--accent-dark);
    flex-shrink: 0;
  }
  .widget-size {
    font-size: 12px;
    color: var(--muted);
    flex-shrink: 0;
  }
  .dev-widget-item .icon-button.danger:hover {
    background: var(--danger-surface);
    border-color: var(--danger-border);
    color: var(--danger);
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.developer-panel .spin) {
      animation: none;
    }
  }
</style>
