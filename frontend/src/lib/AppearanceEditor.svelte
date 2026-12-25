<script lang="ts">
  import { Check, Moon, RotateCcw, Sun } from './icons';
  import CustomSelect from './CustomSelect.svelte';
  import AccentPalette from './AccentPalette.svelte';
  import WindowTitlebar from './WindowTitlebar.svelte';
  import {
    interfaceRanges,
    normalizeInterfaceAppearance,
  } from './interface-appearance';
  import type { Settings } from './model';
  import type { PerformanceMode } from './performance';
  import type { createTranslator } from './i18n';
  import { snowCopy } from './snow';
  import {
    DEFAULT_ACCENT,
    LAUNCHER_FONTS,
    contrastText,
    sanitizeColor,
  } from './theme';

  let {
    settings = $bindable<Settings>(),
    t,
    snowSeason = false,
  }: {
    settings: Settings;
    t: ReturnType<typeof createTranslator>;
    /** The snow switch is only offered while the winter-holiday window is open. */
    snowSeason?: boolean;
  } = $props();
  const snowText = $derived(snowCopy[settings.locale] ?? snowCopy.en);
  const windowStyleGroup = $props.id();

  const presets = [
    DEFAULT_ACCENT,
    '#618466',
    '#006a60',
    '#0061a4',
    '#9c4174',
    '#825500',
    '#6750a4',
    '#a34251',
    '#4d5a68',
  ];
  const appearanceSliders = [
    { key: 'textSize', label: 'interfaceTextSize', unit: ' px' },
    { key: 'cornerScale', label: 'interfaceCornerScale', unit: '%' },
    { key: 'surfaceTint', label: 'interfaceSurfaceTint', unit: '%' },
  ] as const;
  const navigationSides = $derived([
    { value: 'left', label: t('interfaceNavLeft') },
    { value: 'right', label: t('interfaceNavRight') },
  ]);
  const windowControlStyles = [
    { value: 'material', label: 'Material 3' },
    { value: 'macos', label: 'macOS' },
    { value: 'windows', label: 'Windows' },
  ] as const;
  const performanceModes = ['economy', 'balanced', 'quality'] as const;
  let activatedMode = $state<PerformanceMode>();
  const performanceLabels = {
    economy: 'wizardEconomy',
    balanced: 'wizardBalanced',
    quality: 'wizardQuality',
  } as const;
  const performanceDescriptions = {
    economy: 'wizardEconomyDescription',
    balanced: 'wizardBalancedDescription',
    quality: 'wizardQualityDescription',
  } as const;

  const fontHeading: Record<
    Settings['locale'],
    { title: string; hint: string }
  > = {
    en: {
      title: 'Launcher font',
      hint: 'Switch typography across the entire launcher interface.',
    },
    ru: {
      title: 'Шрифт лаунчера',
      hint: 'Меняет типографику во всём интерфейсе лаунчера.',
    },
    uk: {
      title: 'Шрифт лаунчера',
      hint: 'Змінює типографіку в усьому інтерфейсі лаунчера.',
    },
    es: {
      title: 'Fuente del lanzador',
      hint: 'Cambia la tipografía en toda la interfaz del lanzador.',
    },
    pl: {
      title: 'Czcionka launchera',
      hint: 'Zmienia typografię w całym interfejsie launchera.',
    },
    de: {
      title: 'Launcher-Schriftart',
      hint: 'Ändert die Typografie auf der gesamten Launcher-Oberfläche.',
    },
  };

  function resetAppearance() {
    Object.assign(settings, {
      theme: 'light',
      accentColor: DEFAULT_ACCENT,
      fontFamily: 'roboto',
      glassEnabled: false,
      glassBlur: 20,
      glassOpacity: 0.85,
      snowEnabled: true,
      compact: false,
      interfaceAppearance: normalizeInterfaceAppearance(null),
      performanceMode: 'balanced',
    });
  }
</script>

<div class="appearance-editor">
  <fieldset class="appearance-group appearance-card">
    <legend>{t('theme')}</legend>
    <div class="theme-options">
      <button
        type="button"
        class:selected={settings.theme === 'light'}
        aria-pressed={settings.theme === 'light'}
        onclick={() => (settings.theme = 'light')}
        ><span class="theme-preview preview-light" aria-hidden="true"
          ><span></span><span></span><span></span></span
        ><span class="theme-label"
          ><Sun size={15} aria-hidden="true" />{t(
            'lightTheme'
          )}{#if settings.theme === 'light'}<Check
              size={14}
              class="theme-check"
              aria-hidden="true"
            />{/if}</span
        ></button
      >
      <button
        type="button"
        class:selected={settings.theme === 'dark'}
        aria-pressed={settings.theme === 'dark'}
        onclick={() => (settings.theme = 'dark')}
        ><span class="theme-preview preview-dark" aria-hidden="true"
          ><span></span><span></span><span></span></span
        ><span class="theme-label"
          ><Moon size={15} aria-hidden="true" />{t(
            'darkTheme'
          )}{#if settings.theme === 'dark'}<Check
              size={14}
              class="theme-check"
              aria-hidden="true"
            />{/if}</span
        ></button
      >
    </div>
    <fieldset class="appearance-group accent-group">
      <legend>{t('accentColor')}</legend>
      <div class="appearance-colors">
        {#each presets as color}
          <button
            type="button"
            class="color-swatch"
            class:selected={sanitizeColor(settings.accentColor) === color}
            style={`--swatch:${color};--swatch-contrast:${contrastText(color)}`}
            aria-label={`${t('accentColor')} ${color}`}
            aria-pressed={sanitizeColor(settings.accentColor) === color}
            title={color}
            onclick={() => (settings.accentColor = color)}
            >{#if sanitizeColor(settings.accentColor) === color}<Check
                size={13}
                strokeWidth={2.5}
              />{/if}</button
          >
        {/each}
      </div>
      <AccentPalette
        bind:value={settings.accentColor}
        label={t('customColor')}
      />
    </fieldset>
  </fieldset>

  <fieldset class="appearance-group appearance-card font-group">
    <legend
      >{fontHeading[settings.locale]?.title ?? fontHeading.en.title}</legend
    >
    <p class="font-group-hint">
      {fontHeading[settings.locale]?.hint ?? fontHeading.en.hint}
    </p>
    <div class="font-options">
      {#each LAUNCHER_FONTS as font (font.id)}
        {@const active = (settings.fontFamily ?? 'roboto') === font.id}
        <button
          type="button"
          class="font-option"
          class:selected={active}
          style={`font-family:${font.stack}`}
          aria-pressed={active}
          onclick={() => (settings.fontFamily = font.id)}
        >
          <span class="font-sample" aria-hidden="true">{font.sample}</span>
          <span class="font-copy">
            <strong>{font.label[settings.locale] ?? font.label.en}</strong>
            <small>{font.hint[settings.locale] ?? font.hint.en}</small>
          </span>
          {#if active}
            <span class="font-check" aria-hidden="true"
              ><Check size={13} /></span
            >
          {/if}
        </button>
      {/each}
    </div>
  </fieldset>

  <fieldset class="appearance-group appearance-card">
    <legend>{t('wizardPerformanceStep')}</legend>
    <div class="appearance-performance-options">
      {#each performanceModes as mode}
        <label
          class="appearance-performance-option performance-mode-card"
          class:selected={settings.performanceMode === mode}
        >
          <input
            class="sr-only"
            type="radio"
            name="appearance-performance"
            value={mode}
            bind:group={settings.performanceMode}
            onchange={() => (activatedMode = mode)}
          />
          {#if mode !== 'balanced' && activatedMode === mode && settings.performanceMode === mode}
            <span
              class="performance-mode-effect"
              data-mode={mode}
              aria-hidden="true"
            ></span>
          {/if}
          <span class="performance-indicator" aria-hidden="true"
            >{#if settings.performanceMode === mode}<Check
                size={12}
              />{/if}</span
          >
          <span class="performance-copy">
            <strong>{t(performanceLabels[mode])}</strong>
            <span>{t(performanceDescriptions[mode])}</span>
          </span>
        </label>
      {/each}
    </div>
  </fieldset>

  <div class="appearance-card effects-card">
    <div class="toggle-row">
      <div>
        <strong>{t('glassEffect')}</strong>
        <p id="glass-effect-help">{t('glassHelp')}</p>
      </div>
      <button
        type="button"
        class="switch"
        class:on={settings.glassEnabled}
        role="switch"
        aria-checked={settings.glassEnabled}
        aria-label={t('glassEffect')}
        aria-describedby="glass-effect-help"
        onclick={() => (settings.glassEnabled = !settings.glassEnabled)}
        ><span></span></button
      >
    </div>

    {#if settings.glassEnabled}
      <div class="glass-controls">
        <label class="field">
          <span class="range-heading"
            ><span>{t('glassBlur')}</span><span class="range-value"
              >{Math.round(settings.glassBlur)} px</span
            ></span
          >
          <input
            type="range"
            min="0"
            max="60"
            step="1"
            style={`--range-progress:${(settings.glassBlur / 60) * 100}%`}
            bind:value={settings.glassBlur}
          />
          <span class="range-labels"><span>0 px</span><span>60 px</span></span>
        </label>
        <label class="field">
          <span class="range-heading"
            ><span>{t('glassOpacity')}</span><span class="range-value"
              >{Math.round(settings.glassOpacity * 100)}%</span
            ></span
          >
          <input
            type="range"
            min="0.15"
            max="1"
            step="0.01"
            style={`--range-progress:${((settings.glassOpacity - 0.15) / 0.85) * 100}%`}
            bind:value={settings.glassOpacity}
          />
          <span class="range-labels"><span>15%</span><span>100%</span></span>
        </label>
      </div>
    {/if}
  </div>

  {#if snowSeason}
    <div class="appearance-card effects-card">
      <div class="toggle-row">
        <div>
          <strong>{snowText.title}</strong>
          <p id="snow-effect-help">{snowText.help}</p>
        </div>
        <button
          type="button"
          class="switch"
          class:on={settings.snowEnabled}
          role="switch"
          aria-checked={settings.snowEnabled}
          aria-label={snowText.title}
          aria-describedby="snow-effect-help"
          onclick={() => (settings.snowEnabled = !settings.snowEnabled)}
          ><span></span></button
        >
      </div>
    </div>
  {/if}

  <fieldset class="appearance-group appearance-card layout-appearance">
    <legend>{t('interfaceLayout')}</legend>
    <div class="interface-sliders">
      {#each appearanceSliders as slider (slider.key)}
        {@const range = interfaceRanges[slider.key]}
        {@const value = settings.interfaceAppearance[slider.key]}
        <label class="field">
          <span class="interface-range-label">
            <span>{t(slider.label)}</span>
            <span class="range-value">{value}{slider.unit}</span>
          </span>
          <input
            type="range"
            min={range.min}
            max={range.max}
            step={range.step}
            style:--range-progress={`${((value - range.min) / (range.max - range.min)) * 100}%`}
            bind:value={settings.interfaceAppearance[slider.key]}
          />
        </label>
      {/each}
    </div>
    <div class="toggle-row">
      <strong>{t('interfaceNavSide')}</strong>
      <CustomSelect
        label={t('interfaceNavSide')}
        value={settings.interfaceAppearance.navigationSide}
        options={navigationSides}
        onchange={(value) =>
          (settings.interfaceAppearance.navigationSide =
            value === 'right' ? 'right' : 'left')}
      />
    </div>
    <fieldset class="window-style-picker">
      <legend>{t('windowControlStyle')}</legend>
      <div class="window-style-options">
        {#each windowControlStyles as style (style.value)}
          <label class="window-style-option">
            <input
              class="sr-only"
              type="radio"
              name={windowStyleGroup}
              value={style.value}
              bind:group={settings.interfaceAppearance.windowControlStyle}
            />
            <WindowTitlebar {t} controlStyle={style.value} preview />
            <span class="window-style-label">
              {style.label}
              <Check size={14} aria-hidden="true" />
            </span>
          </label>
        {/each}
      </div>
    </fieldset>
    <div class="toggle-row">
      <strong>{t('interfaceNavLabels')}</strong>
      <button
        type="button"
        class="switch"
        class:on={settings.interfaceAppearance.navigationLabels}
        role="switch"
        aria-checked={settings.interfaceAppearance.navigationLabels}
        aria-label={t('interfaceNavLabels')}
        onclick={() =>
          (settings.interfaceAppearance.navigationLabels =
            !settings.interfaceAppearance.navigationLabels)}
        ><span></span></button
      >
    </div>
    <div class="toggle-row">
      <div>
        <strong>{t('compactWorkspace')}</strong>
        <p id="compact-workspace-help">{t('compactHelp')}</p>
      </div>
      <button
        type="button"
        class="switch"
        class:on={settings.compact}
        role="switch"
        aria-checked={settings.compact}
        aria-label={t('compactWorkspace')}
        aria-describedby="compact-workspace-help"
        onclick={() => (settings.compact = !settings.compact)}
        ><span></span></button
      >
    </div>
  </fieldset>

  <button type="button" class="appearance-reset" onclick={resetAppearance}
    ><RotateCcw size={12} />{t('resetAppearance')}</button
  >
</div>

<style>
  .appearance-editor {
    min-width: 0;
    container-type: inline-size;
    gap: 18px;
  }
  .appearance-card {
    min-width: 0;
    padding: 18px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
  }
  .appearance-group.appearance-card {
    padding-top: 12px;
  }
  .layout-appearance {
    display: grid;
    gap: 16px;
  }
  .interface-sliders {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 172px), 1fr));
    gap: 12px 16px;
  }
  .interface-range-label {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .interface-range-label .range-value {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .layout-appearance :global(.custom-select) {
    width: min(42%, 200px);
  }
  .appearance-card > legend {
    padding: 0 6px;
    margin: 0 -6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }
  .theme-options,
  .glass-controls {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .theme-options button {
    display: grid;
    gap: 10px;
    justify-content: stretch;
    min-width: 0;
    padding: 10px;
    border-radius: 12px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .theme-options button :global(svg) {
    flex-shrink: 0;
  }
  .theme-preview {
    position: relative;
    display: block;
    height: 56px;
    overflow: hidden;
    border: 1px solid var(--preview-border);
    border-radius: 8px;
    background: var(--preview-background);
  }
  .preview-light {
    --preview-background: #f3f5f0;
    --preview-surface: #fff;
    --preview-border: #dbe1d7;
  }
  .preview-dark {
    --preview-background: #23272b;
    --preview-surface: #30363b;
    --preview-border: #414a50;
  }
  .theme-preview > span {
    position: absolute;
    display: block;
    border: 1px solid var(--preview-border);
    background: var(--preview-surface);
  }
  .theme-preview > span:nth-child(1) {
    top: 0;
    left: 0;
    right: 0;
    height: 12px;
    border-width: 0 0 1px;
  }
  .theme-preview > span:nth-child(2) {
    top: 18px;
    bottom: 6px;
    left: 6px;
    width: calc(28% - 6px);
    border-radius: 3px;
  }
  .theme-preview > span:nth-child(3) {
    top: 18px;
    bottom: 6px;
    left: calc(28% + 5px);
    right: 6px;
    width: auto;
    border-radius: 3px;
    border-left: 3px solid var(--accent);
  }
  .theme-label {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    text-align: left;
  }
  .theme-label :global(.theme-check) {
    margin-left: auto;
  }
  .accent-group {
    margin-top: 18px;
  }
  .accent-group > legend {
    color: var(--text-soft);
    font-size: 11px;
  }
  .appearance-colors {
    gap: 12px;
    margin-bottom: 15px;
  }
  .appearance-performance-option {
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    border-radius: 11px;
    background: var(--surface-soft);
  }
  .performance-indicator {
    width: 18px;
    height: 18px;
  }
  .performance-copy {
    gap: 3px;
  }
  .performance-copy > span {
    line-height: 1.55;
  }
  .appearance-editor .toggle-row {
    margin: 0;
    padding: 0;
    border: 0;
    gap: 14px;
    align-items: flex-start;
  }
  .toggle-row > .switch {
    flex-shrink: 0;
    margin-top: 2px;
  }
  .appearance-editor .toggle-row:has(> strong) {
    align-items: center;
  }
  .toggle-row:has(> strong) > .switch {
    margin-top: 0;
  }
  .window-style-picker {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .window-style-picker legend {
    margin-bottom: 8px;
    padding: 0;
    font-size: 12px;
    font-weight: 600;
  }
  .window-style-options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 112px), 1fr));
    gap: 8px;
  }
  .window-style-option {
    display: grid;
    gap: 8px;
    min-width: 0;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-soft);
    cursor: pointer;
  }
  .window-style-option:hover {
    border-color: var(--accent-dark);
  }
  .window-style-option:has(input:checked) {
    border-color: var(--accent-dark);
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .window-style-option:has(input:focus-visible) {
    outline: 2px solid var(--accent-dark);
    outline-offset: 2px;
  }
  .window-style-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    font-size: 12px;
    font-weight: 500;
  }
  .window-style-label :global(svg) {
    flex: none;
    visibility: hidden;
  }
  input:checked ~ .window-style-label :global(svg) {
    visibility: visible;
  }
  .appearance-editor .toggle-row strong {
    font-size: 12px;
    font-weight: 600;
  }
  .appearance-editor .toggle-row p {
    margin: 5px 0 0;
    font-size: 11px;
    line-height: 1.55;
  }
  .glass-controls {
    margin-top: 16px;
    gap: 14px;
  }
  .effects-card .field {
    min-width: 0;
    margin-bottom: 0;
    padding: 11px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-soft);
  }
  .range-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
    font-size: 11px;
  }
  .range-heading > span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .range-value {
    flex-shrink: 0;
    min-width: 42px;
    padding: 3px 6px;
    border-radius: 5px;
    background: var(--accent-light);
    color: var(--accent-dark);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .effects-card .field > input[type='range'] {
    width: 100%;
    margin-top: 4px;
  }
  .range-labels {
    font-size: 9px;
    color: var(--muted);
  }
  .toggle-row > div,
  .performance-copy {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .color-swatch {
    flex-shrink: 0;
  }
  .appearance-reset {
    max-width: 100%;
    padding: 9px 11px;
    border: 1px solid var(--border);
    border-radius: 7px;
    color: var(--text-soft);
    background: var(--surface);
    font-size: 11px;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .appearance-reset :global(svg) {
    flex-shrink: 0;
  }
  .font-group-hint {
    margin: 2px 0 12px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .font-options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 10px;
  }
  .font-option {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 62px;
    padding: 11px 14px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: 16px;
    background: var(--m3-surface-container-low, var(--surface));
    color: var(--text);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--motion-fast) var(--motion-ease),
      border-color var(--motion-fast) var(--motion-ease),
      transform var(--motion-fast) var(--motion-ease);
  }
  .font-option:hover {
    background: var(--m3-surface-container-high, var(--surface-soft));
    border-color: var(--accent-border, var(--border-strong));
  }
  .font-option:active {
    opacity: 0.9;
  }
  .font-option.selected {
    background: var(--m3-primary-container, var(--accent-light));
    color: var(--m3-on-primary-container, var(--accent-dark));
    border-color: var(--accent);
  }
  .font-sample {
    flex: none;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 12px;
    background: var(--m3-surface-container-highest, var(--surface-soft));
    color: var(--accent-dark);
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }
  .font-option.selected .font-sample {
    background: var(--accent);
    color: var(--accent-contrast, #fff);
  }
  .font-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .font-copy strong {
    font-size: 13px;
    font-weight: 650;
    color: inherit;
    line-height: 1.25;
  }
  .font-copy small {
    font-size: 11px;
    color: var(--muted);
    line-height: 1.35;
  }
  .font-option.selected .font-copy small {
    color: inherit;
    opacity: 0.82;
  }
  .font-check {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-contrast, #fff);
  }
  @container (min-width: 560px) {
    .appearance-performance-options {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .appearance-performance-option {
      flex-direction: column;
    }
  }
  @container (max-width: 400px) {
    .glass-controls {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @container (max-width: 300px) {
    .appearance-card {
      padding: 12px;
    }
    .theme-options button {
      padding: 8px;
    }
    .theme-preview {
      height: 42px;
    }
  }
</style>
