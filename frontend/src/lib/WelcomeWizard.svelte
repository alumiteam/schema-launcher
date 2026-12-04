<script lang="ts">
  import AccentPalette from './AccentPalette.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import type { TransitionConfig } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    FolderOpen,
    Globe2,
    LoaderCircle,
    Moon,
    Sun,
    X,
  } from './icons';
  import {
    createTranslator,
    languageNames,
    locales,
    type Locale,
  } from './i18n';
  import type { Settings } from './model';
  import type { PerformanceMode } from './performance';
  import type { Account, NativeApp } from './native';
  import WelcomeAccount from './WelcomeAccount.svelte';
  import GradientBackdrop from './GradientBackdrop.svelte';
  import {
    canUseSavedWelcomeAccount,
    type WelcomeAccountMode,
  } from './welcome-account';
  import { validateWelcomeGame, welcomeMemoryBounds } from './welcome';

  let {
    settings = $bindable(),
    language = $bindable<Locale>('en'),
    accountMode = $bindable<WelcomeAccountMode>('offline'),
    account,
    native,
    nativeAvailable = false,
    busy = false,
    noDecorativeMotion = false,
    closing = false,
    error = '',
    onpickdirectory,
    oncomplete,
    onaccountselected,
    oncancel,
    onclose,
  }: {
    settings: Settings;
    language?: Locale;
    accountMode?: WelcomeAccountMode;
    account?: Account;
    native?: NativeApp;
    nativeAvailable?: boolean;
    busy?: boolean;
    noDecorativeMotion?: boolean;
    closing?: boolean;
    error?: string;
    onpickdirectory?: () => Promise<string>;
    oncomplete: () => void | Promise<void>;
    onaccountselected?: (account: Account) => void;
    oncancel?: () => void;
    onclose?: () => void;
  } = $props();

  const accents = ['#5eaa91', '#78a95b', '#639fdd', '#bd62df', '#dd9970'];
  const modes = ['economy', 'balanced', 'quality'] as const;
  let activatedMode = $state<PerformanceMode>();
  const modeLabels = {
    economy: 'wizardEconomy',
    balanced: 'wizardBalanced',
    quality: 'wizardQuality',
  } as const;
  const modeDescriptions = {
    economy: 'wizardEconomyDescription',
    balanced: 'wizardBalancedDescription',
    quality: 'wizardQualityDescription',
  } as const;
  let heading = $state<HTMLHeadingElement>();
  let stageElement = $state<HTMLDivElement>();
  let step = $state(0);
  let highestStep = $state(0);
  let direction = $state(1);
  let pending = $state(false);
  let picking = $state(false);
  let saveFailed = $state(false);
  let directoryFailed = $state(false);
  let validateGame = $state(false);
  let validateAccount = $state(false);
  let authBusy = $state(false);
  let reducedMotion = $state(false);
  const t = $derived(createTranslator(language));
  const saving = $derived(busy || pending);
  const navigationBusy = $derived(saving || picking || authBusy);
  const noStepMotion = $derived(noDecorativeMotion || reducedMotion);
  const staticMotion = $derived(
    noDecorativeMotion ||
      reducedMotion ||
      settings.performanceMode === 'economy'
  );
  const steps = $derived([
    t('wizardLanguageStep'),
    t('wizardAccountStep'),
    t('wizardAppearanceStep'),
    t('wizardPerformanceStep'),
    t('wizardGameStep'),
    t('wizardReadyStep'),
  ]);
  // Editing a finished setup should lead straight back to its review.
  const nextStep = $derived(
    highestStep === steps.length - 1 ? steps.length - 1 : step + 1
  );
  const gameError = $derived(
    validateWelcomeGame(settings, accountMode === 'offline')
  );
  const accountReady = $derived(
    accountMode === 'offline'
      ? /^[A-Za-z0-9_]{1,16}$/.test(settings.username.trim())
      : accountMode === 'alternative'
        ? false
        : accountMode === 'saved'
          ? canUseSavedWelcomeAccount(account)
          : account?.type === 'microsoft' &&
            !!account.username &&
            !!account.uuid
  );
  const accountName = $derived(
    accountMode !== 'offline' && account ? account.username : settings.username
  );
  const accountLabel = $derived(
    accountMode === 'saved' || accountMode === 'alternative'
      ? 'Ely.by'
      : t(accountMode === 'microsoft' ? 'accountMicrosoft' : 'accountOffline')
  );
  const memoryFormatter = $derived(
    new Intl.NumberFormat(language, { maximumFractionDigits: 1 })
  );
  const memoryAmount = $derived(
    memoryFormatter.format(settings.memoryMB / 1024)
  );
  // Freeze these bounds for this setup session so adjusting the slider cannot shrink its range.
  const memoryBounds = untrack(() => welcomeMemoryBounds(settings.memoryMB));
  const memoryLimits = $derived(
    [memoryBounds.min, memoryBounds.max].map((value) =>
      memoryFormatter.format(value / 1024)
    )
  );

  function stepEntry(
    _node: Element,
    options: { x: number; y: number; duration: number }
  ): TransitionConfig {
    if (options.duration === 0) return { duration: 0 };
    return {
      duration: options.duration,
      easing: cubicOut,
      css: (amount) =>
        `opacity:${0.68 + amount * 0.32}` +
        (options.x || options.y
          ? `;transform:translate(${(1 - amount) * options.x}px,${(1 - amount) * options.y}px)`
          : ''),
    };
  }

  onMount(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = query.matches;
    const updateMotion = () => (reducedMotion = query.matches);
    query.addEventListener('change', updateMotion);
    heading?.focus({ preventScroll: true });
    return () => {
      query.removeEventListener('change', updateMotion);
    };
  });

  async function changeStep(nextStep: number) {
    if (navigationBusy || nextStep < 0 || nextStep >= steps.length) return;
    if (nextStep > 1 && !accountReady) {
      validateAccount = true;
      nextStep = 1;
    }
    if (nextStep > 4 && gameError) {
      validateGame = true;
      nextStep = gameError === 'nickname' ? 1 : 4;
    }
    direction = nextStep > step ? 1 : -1;
    activatedMode = undefined;
    step = nextStep;
    highestStep = Math.max(highestStep, step);
    await tick();
    stageElement?.scrollTo({ top: 0 });
    heading?.focus({ preventScroll: true });
  }

  async function pickDirectory() {
    if (!onpickdirectory || picking || saving) return;
    picking = true;
    directoryFailed = false;
    try {
      const path = await onpickdirectory();
      if (path) settings.gameDirectory = path;
    } catch {
      directoryFailed = true;
    } finally {
      picking = false;
    }
  }

  async function complete() {
    if (navigationBusy) return;
    if (!accountReady) {
      validateAccount = true;
      await changeStep(1);
      return;
    }
    if (gameError) {
      validateGame = true;
      await changeStep(gameError === 'nickname' ? 1 : 4);
      return;
    }
    if (accountMode === 'offline') settings.username = settings.username.trim();
    pending = true;
    saveFailed = false;
    try {
      await oncomplete();
    } catch {
      saveFailed = true;
    } finally {
      pending = false;
    }
  }
</script>

<section
  class="welcome-window"
  class:no-step-motion={noStepMotion}
  class:economy-motion={settings.performanceMode === 'economy'}
  class:closing
  inert={closing}
  lang={language}
  aria-labelledby="welcome-title"
  aria-describedby="welcome-description"
  aria-busy={saving || closing}
>
  <GradientBackdrop
    embedded
    motion={settings.experience.background.motion}
    paused={closing || noStepMotion}
    performanceMode={settings.performanceMode}
  />
  <div class="welcome-inner">
    <header class="welcome-header" data-tauri-drag-region>
      <div class="welcome-brand">
        <img src="/branding/schema-map.png" alt="" /><strong>Schema</strong>
      </div>
      <span class="welcome-progress"
        >{t('wizardStepCount', { step: step + 1, total: steps.length })}</span
      >
      {#if oncancel || onclose}<button
          type="button"
          class="icon-button"
          disabled={navigationBusy}
          aria-label={t(oncancel ? 'closeDialog' : 'windowClose')}
          onclick={oncancel ?? onclose}><X size={17} /></button
        >{/if}
    </header>
    <nav class="welcome-navigation" aria-label={t('wizardSteps')}>
      {#each steps as label, index}
        <button
          type="button"
          class:current={step === index}
          class:completed={highestStep > index}
          disabled={index > highestStep || navigationBusy}
          aria-label={label}
          title={label}
          aria-current={step === index ? 'step' : undefined}
          onclick={() => changeStep(index)}
          ><span class="step-number" aria-hidden="true">{#if highestStep > index && step !== index}<Check size={14} />{:else}{index + 1}{/if}</span>
          <span class="step-label">{label}</span></button
        >
      {/each}
    </nav>
    <div class="welcome-stage" bind:this={stageElement}>
      {#key step}
        <section
          class="welcome-step"
          in:stepEntry={{
            x: staticMotion ? 0 : direction * 12,
            y: staticMotion ? 0 : 4,
            duration: noStepMotion
              ? 0
              : settings.performanceMode === 'economy'
                ? 120
                : 220,
          }}
        >
          <h1 id="welcome-title" bind:this={heading} tabindex="-1">
            {#if step === 0}{t('wizardSetupLabel')}{:else if step === 1}{t(
                'wizardAccountTitle'
              )}{:else if step === 2}{t(
                'wizardAppearanceTitle'
              )}{:else if step === 3}{t(
                'wizardPerformanceTitle'
              )}{:else if step === 4}{t('wizardGameTitle')}{:else}{t(
                'wizardReadyTitle'
              )}{/if}
          </h1>
          <p id="welcome-description" class="welcome-description">
            {#if step === 0}{t('wizardIntro')}{:else if step === 1}{t(
                'wizardAccountIntro'
              )}{:else if step === 2}{t(
                'wizardAppearanceIntro'
              )}{:else if step === 3}{t(
                'wizardPerformanceIntro'
              )}{:else if step === 4}{t('wizardGameIntro')}{:else}{t(
                'wizardReadyIntro'
              )}{/if}
          </p>
          {#if step === 0}
            <fieldset class="control-group" disabled={saving}>
              <legend><Globe2 size={16} />{t('wizardChooseLanguage')}</legend>
              <div class="language-options">
                {#each locales as locale (locale)}
                  <label class="choice-card" class:selected={language === locale} lang={locale}>
                    <input class="choice-radio" type="radio" name="setup-language" value={locale} bind:group={language} />
                    <span>{languageNames[locale]}</span>
                    {#if language === locale}<Check class="choice-check" size={16} aria-hidden="true" />{/if}
                  </label>
                {/each}
              </div>
              <p class="hint">{t('wizardLanguageHint')}</p>
            </fieldset>
          {:else if step === 1}
            <WelcomeAccount
              bind:mode={accountMode}
              bind:nickname={settings.username}
              bind:authBusy
              {account}
              {native}
              {t}
              disabled={saving}
              validate={validateAccount}
              {onaccountselected}
              noDecorativeMotion={noStepMotion}
              economyMotion={settings.performanceMode === 'economy'}
            />
          {:else if step === 2}
            <fieldset class="control-group" disabled={saving}>
              <legend>{t('theme')}</legend>
              <div class="theme-options">
                {#each ['light', 'dark'] as theme}
                  <label
                    class="choice-card"
                    class:selected={settings.theme === theme}
                  >
                    <input
                      class="choice-radio"
                      type="radio"
                      name="welcome-theme"
                      value={theme}
                      bind:group={settings.theme}
                    />
                    <span
                      class="theme-sample"
                      class:dark={theme === 'dark'}
                      aria-hidden="true"><i></i><i></i><i></i></span
                    >
                    {#if theme === 'light'}<Sun size={19} />{:else}<Moon
                        size={19}
                      />{/if}<span
                      >{t(theme === 'light' ? 'lightTheme' : 'darkTheme')}</span
                    ><span class="choice-check" aria-hidden="true"
                      >{#if settings.theme === theme}<Check
                          size={16}
                        />{/if}</span
                    >
                  </label>
                {/each}
              </div>
            </fieldset>
            <fieldset class="control-group accent-group" disabled={saving}>
              <legend>{t('accentColor')}</legend>
              <div class="accent-options">
                {#each accents as accent, index}
                  <button
                    type="button"
                    class="accent-swatch"
                    class:chosen={settings.accentColor.toLowerCase() === accent}
                    style:--swatch={accent}
                    aria-label={t('wizardAccentNumber', { number: index + 1 })}
                    aria-pressed={settings.accentColor.toLowerCase() === accent}
                    onclick={() => (settings.accentColor = accent)}
                    >{#if settings.accentColor.toLowerCase() === accent}<Check
                        size={16}
                      />{/if}</button
                  >
                {/each}
              </div>
              <AccentPalette bind:value={settings.accentColor} label={t('customColor')} disabled={saving} />
            </fieldset>
            <div class="appearance-switches">

              <label class="switch-row"
                ><span
                  >{t('glassEffect')}<small>{t('wizardGlassHint')}</small></span
                ><input
                  type="checkbox"
                  role="switch"
                  bind:checked={settings.glassEnabled}
                  disabled={saving}
                /></label
              >
            </div>
          {:else if step === 3}
            <fieldset
              class="control-group performance-options"
              disabled={saving}
            >
              <legend class="sr-only">{t('wizardPerformanceStep')}</legend>
              {#each modes as mode}
                <label
                  class="choice-card performance-card performance-mode-card"
                  class:selected={settings.performanceMode === mode}
                >
                  <input
                    class="choice-radio"
                    type="radio"
                    name="welcome-performance"
                    value={mode}
                    bind:group={settings.performanceMode}
                    onchange={() => (activatedMode = mode)}
                  />
                  {#if !noStepMotion && mode !== 'balanced' && activatedMode === mode && settings.performanceMode === mode}
                    <span class="performance-mode-effect" data-mode={mode} aria-hidden="true"></span>
                  {/if}
                  <span class="mode-glyph" aria-hidden="true"
                    >{#each Array(mode === 'economy' ? 1 : mode === 'balanced' ? 2 : 3) as _}<i
                      ></i>{/each}</span
                  >
                  <span class="mode-copy"
                    ><strong
                      >{t(modeLabels[mode])}{#if mode === 'balanced'}<em
                          >{t('wizardRecommended')}</em
                        >{/if}</strong
                    ><small>{t(modeDescriptions[mode])}</small></span
                  >
                  <span class="choice-check" aria-hidden="true"
                    >{#if settings.performanceMode === mode}<Check
                        size={16}
                      />{/if}</span
                  >
                </label>
              {/each}
            </fieldset>
            <p class="hint info-hint">{t('wizardPerformanceHint')}</p>
          {:else if step === 4}
            <div class="game-profile">
              <span>{accountLabel}</span><strong>{accountName}</strong><button
                type="button"
                onclick={() => changeStep(1)}
                disabled={saving}>{t('wizardEdit')}</button
              >
            </div>
            <label class="range-field memory-field"
              ><span
                >{t('allocatedMemory')}<strong
                  >{t('memoryGB', { amount: memoryAmount })}</strong
                ></span
              ><input
                type="range"
                min={memoryBounds.min}
                max={memoryBounds.max}
                step="512"
                style={`--range-progress:${memoryBounds.max > memoryBounds.min ? Math.min(100, Math.max(0, ((settings.memoryMB - memoryBounds.min) / (memoryBounds.max - memoryBounds.min)) * 100)) : 50}%`}
                bind:value={settings.memoryMB}
                disabled={saving}
                aria-invalid={validateGame && gameError === 'memory'}
                aria-describedby={validateGame && gameError === 'memory'
                  ? 'wizard-memory-error'
                  : 'wizard-memory-hint'}
              /><span class="range-limits"
                ><span>{t('memoryGB', { amount: memoryLimits[0] })}</span><span
                  >{t('memoryGB', { amount: memoryLimits[1] })}</span
                ></span
              ></label
            >
            {#if validateGame && gameError === 'memory'}<p
                id="wizard-memory-error"
                class="field-error"
                role="alert"
              >
                {t('wizardMemoryError')}
              </p>{/if}
            <p id="wizard-memory-hint" class="hint">{t('wizardMemoryHint')}</p>
            <label class="text-field directory-field"
              >{t('wizardGameDirectory')}<span
                ><input
                  type="text"
                  bind:value={settings.gameDirectory}
                  placeholder={t('wizardDefaultDirectory')}
                  disabled={saving || picking}
                /><button
                  type="button"
                  class="browse-button"
                  disabled={saving ||
                    picking ||
                    !nativeAvailable ||
                    !onpickdirectory}
                  onclick={pickDirectory}
                  aria-label={t('wizardBrowse')}
                  title={t('wizardBrowse')}
                  >{#if picking}<LoaderCircle
                      class="saving-spinner"
                      size={18}
                    />{:else}<FolderOpen size={18} />{/if}</button
                ></span
              ></label
            >
            <p class="hint">
              {t(
                nativeAvailable
                  ? 'wizardDirectoryHint'
                  : 'wizardDirectoryPreviewHint'
              )}
            </p>
            {#if directoryFailed}<p class="field-error" role="alert">
                {t('wizardDirectoryError')}
              </p>{/if}
          {:else}
            <dl class="setup-summary">
              <div>
                <dt>{t('wizardLanguageSummary')}</dt>
                <dd lang={language}>{languageNames[language]}</dd>
                <button
                  type="button"
                  aria-label={t('wizardEditStep', { step: steps[0] })}
                  onclick={() => changeStep(0)}
                  disabled={saving}>{t('wizardEdit')}</button
                >
              </div>
              <div>
                <dt>{t('wizardAccountStep')}</dt>
                <dd>
                  {accountName}<small class="summary-account-mode"
                    >{accountLabel}</small
                  >
                </dd>
                <button
                  type="button"
                  aria-label={t('wizardEditStep', { step: steps[1] })}
                  onclick={() => changeStep(1)}
                  disabled={saving}>{t('wizardEdit')}</button
                >
              </div>
              <div>
                <dt>{t('theme')}</dt>
                <dd>
                  <span
                    class="summary-accent"
                    style:background={settings.accentColor}
                  ></span>{t(
                    settings.theme === 'dark' ? 'darkTheme' : 'lightTheme'
                  )}
                </dd>
                <button
                  type="button"
                  aria-label={t('wizardEditStep', { step: steps[2] })}
                  onclick={() => changeStep(2)}
                  disabled={saving}>{t('wizardEdit')}</button
                >
              </div>
              <div>
                <dt>{t('wizardPerformanceStep')}</dt>
                <dd>{t(modeLabels[settings.performanceMode])}</dd>
                <button
                  type="button"
                  aria-label={t('wizardEditStep', { step: steps[3] })}
                  onclick={() => changeStep(3)}
                  disabled={saving}>{t('wizardEdit')}</button
                >
              </div>
              <div>
                <dt>{t('wizardGameStep')}</dt>
                <dd>
                  {t('memoryGB', {
                    amount: memoryAmount,
                  })}
                </dd>
                <button
                  type="button"
                  aria-label={t('wizardEditStep', { step: steps[4] })}
                  onclick={() => changeStep(4)}
                  disabled={saving}>{t('wizardEdit')}</button
                >
              </div>
            </dl>
          {/if}
        </section>
      {/key}
    </div>
    {#if error || saveFailed}<p class="welcome-error" role="alert">
        {error || t('wizardSaveError')}
      </p>{/if}
    <footer class="welcome-footer">
      {#if step > 0}<button
          type="button"
          class="wizard-back"
          disabled={navigationBusy}
          onclick={() => changeStep(step - 1)}
          ><ArrowLeft size={15} aria-hidden="true" />{t('wizardBack')}</button
        >{/if}
      {#if step < steps.length - 1}<button
          type="button"
          class="wizard-primary"
          disabled={navigationBusy}
          onclick={() => changeStep(nextStep)}
          >{t('wizardNext')}<ArrowRight size={16} aria-hidden="true" /></button
        >{:else}<button
          type="button"
          class="wizard-primary"
          disabled={saving}
          onclick={complete}
          >{#if saving}<LoaderCircle
              class="saving-spinner"
              size={16}
              aria-hidden="true"
            />{t('wizardSaving')}{:else}{t('wizardFinish')}<ArrowRight
              size={16}
              aria-hidden="true"
            />{/if}</button
        >{/if}
    </footer>
  </div>
</section>

<style>
  .welcome-window {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    color: var(--text);
    overflow: hidden;
    background: var(--win-panel, var(--surface));
  }
  .welcome-inner {
    position: relative;
    z-index: 1;
    height: 100%;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .welcome-header {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 22px 28px 10px;
    flex: none;
  }
  .welcome-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 18px;
    letter-spacing: -0.5px;
  }
  .welcome-brand img {
    width: 30px;
    height: 30px;
  }
  .welcome-brand strong {
    font-weight: 650;
  }
  .welcome-header button {
    position: relative;
  }
  .welcome-progress {
    margin-left: auto;
    color: var(--muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .welcome-navigation {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
    padding: 0 20px;
  }
  .welcome-navigation button {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 4px 8px;
    border: 0;
    border-radius: 12px;
    color: var(--text-soft);
    background: transparent;
    font: inherit;
    font-size: 12px;
    text-align: start;
  }
  .welcome-navigation button:disabled { cursor: default; color: var(--muted); opacity: 1; }
  .welcome-navigation button:not(:disabled):hover { background: var(--surface-soft); }
  .welcome-navigation button.current {
    background: var(--m3-primary-container, var(--accent-light));
    color: var(--m3-on-primary-container, var(--text));
    font-weight: 600;
  }
  .step-number {
    flex: 0 0 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border: 1px solid var(--border);
    border-radius: 50%;
    font-variant-numeric: tabular-nums;
  }
  .current .step-number, .completed .step-number { background: var(--surface); }
  .step-label { min-width: 0; overflow-wrap: anywhere; }
  .welcome-stage {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    overscroll-behavior: contain;
    margin: 24px 28px 0;
  }
  .welcome-step {
    width: 100%;
    max-width: 560px;
    margin: auto;
    min-width: 0;
    max-height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 24px;
    border: 1px solid rgba(var(--surface-rgb), 0.35);
    border-radius: 28px;
    background: rgba(var(--surface-rgb), 0.94);
    box-shadow: none;
  }
  h1 {
    margin: 0;
    font-size: clamp(24px, 3vw, 32px);
    line-height: 1.18;
    font-weight: 650;
    letter-spacing: -1px;
    text-wrap: balance;
  }
  h1:focus {
    outline: none;
  }
  .welcome-description {
    font-size: 12px;
    line-height: 1.7;
    color: var(--muted);
    margin: 14px 0 28px;
  }
  .control-group {
    border: 0;
    padding: 0;
    margin: 0 0 24px;
    min-width: 0;
  }
  .control-group legend {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 13px;
    padding: 0;
  }
  .language-options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, max(132px, 30%)), 1fr));
    gap: 8px;
  }
  .language-options .choice-card { min-height: 44px; padding: 8px 12px; font-size: 14px; }
  .hint {
    margin: 10px 0 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.65;
  }
  .theme-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .choice-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 14px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--surface-soft);
    cursor: pointer;
    font-size: 12px;
  }
  .theme-options .choice-card {
    flex-wrap: wrap;
  }
  .choice-card.selected {
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .choice-card:hover {
    border-color: var(--accent);
  }
  .choice-radio {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
    margin: 0;
  }
  .choice-card :global(.choice-check) {
    display: flex;
    width: 16px;
    margin-left: auto;
    flex: none;
    color: var(--accent-dark);
  }
  .theme-sample {
    display: grid;
    grid-template-columns: 1fr 1.8fr;
    grid-template-rows: 13px 1fr;
    gap: 7px;
    flex-basis: 100%;
    height: 88px;
    padding: 8px;
    border-radius: 8px;
    border: 1px solid #d9dfe1;
    background: #edf0f1;
  }
  .theme-sample i {
    border-radius: 4px;
    background: #fff;
    border: 1px solid #d9dfe1;
  }
  .theme-sample i:first-child {
    grid-column: 1/-1;
  }
  .theme-sample i:last-child {
    border-top: 3px solid var(--accent);
  }
  .theme-sample.dark {
    background: #202329;
    border-color: #353a42;
  }
  .theme-sample.dark i {
    background: #2b2f36;
    border-color: #40464f;
  }
  .theme-sample.dark i:last-child {
    border-top-color: var(--accent);
  }
  .accent-options {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }
  .accent-swatch {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 3px solid transparent;
    border-radius: 50%;
    background: var(--swatch);
    color: #111;
  }
  .accent-swatch.chosen {
    outline: 2px solid var(--swatch);
    outline-offset: -2px;
    border-color: var(--surface);
  }
  .appearance-switches {
    border-top: 1px solid var(--border-soft);
  }
  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 15px 0;
    font-size: 12px;
  }
  .switch-row small {
    display: block;
    margin-top: 5px;
    font-size: 10px;
    color: var(--muted);
    line-height: 1.5;
  }
  .performance-options {
    display: grid;
    gap: 12px;
  }
  .performance-card {
    min-height: 80px;
  }
  .mode-glyph {
    display: flex;
    align-items: center;
    gap: 3px;
    width: 32px;
    flex: none;
    color: var(--accent-dark);
  }
  .mode-glyph i {
    width: 6px;
    height: 12px;
    background: currentColor;
    border-radius: 3px;
    opacity: 0.55;
  }
  .mode-glyph i:nth-child(2) {
    height: 20px;
    opacity: 0.8;
  }
  .mode-glyph i:nth-child(3) {
    height: 28px;
    opacity: 1;
  }
  .mode-copy {
    min-width: 0;
  }
  .mode-copy strong {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    font-size: 12px;
  }
  .mode-copy em {
    font-style: normal;
    font-size: 9px;
    font-weight: 450;
    color: var(--accent-dark);
  }
  .mode-copy small {
    display: block;
    font-size: 11px;
    line-height: 1.5;
    color: var(--muted);
    margin-top: 6px;
  }
  .game-profile {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px;
    border: 1px solid var(--border-soft);
    border-radius: 12px;
    background: var(--surface-soft);
    font-size: 11px;
  }
  .game-profile > span {
    color: var(--muted);
  }
  .game-profile strong {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .game-profile button,
  .setup-summary button {
    color: var(--accent-dark);
    background: transparent;
    border: 0;
    padding: 6px;
    font-size: 11px;
  }
  .range-field,
  .text-field {
    display: grid;
    gap: 12px;
    margin-top: 25px;
    font-size: 12px;
    font-weight: 550;
  }
  .range-field > span {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .range-field strong {
    font-size: 14px;
    color: var(--accent-dark);
  }
  .range-field input {
    width: 100%;
    min-width: 0;
    padding: 0;
    margin: 0;
    height: 18px;
    accent-color: var(--accent);
  }
  .range-limits {
    color: var(--muted);
    font-size: 10px;
    font-weight: 400;
  }
  .directory-field > span {
    display: flex;
    gap: 8px;
    min-width: 0;
  }
  .text-field input {
    width: 100%;
    min-width: 0;
    border: 1px solid var(--border);
    background: var(--surface-soft);
    border-radius: 11px;
    color: var(--text);
    padding: 12px;
    font-size: 12px;
  }
  .browse-button {
    flex: none;
    width: 42px;
    display: grid;
    place-items: center;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: var(--surface-soft);
    color: var(--text-soft);
  }
  .setup-summary {
    margin: 0;
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 4px 18px;
    background: var(--surface-soft);
  }
  .setup-summary > div {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) auto;
    align-items: center;
    gap: 10px;
    padding: 15px 0;
  }
  .setup-summary > div + div {
    border-top: 1px solid var(--border-soft);
  }
  .setup-summary dt {
    color: var(--muted);
    font-size: 11px;
  }
  .setup-summary dd {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: 12px;
    font-weight: 550;
  }
  .summary-accent {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .summary-account-mode {
    color: var(--muted);
    font-size: 9px;
    font-weight: 400;
    width: 100%;
  }
  .welcome-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    gap: 14px;
    width: min(560px, calc(100% - 56px));
    margin: 0 auto;
    padding: 16px 0 24px;
  }
  .wizard-back,
  .wizard-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    min-height: 48px;
    margin: 0;
    flex: none;
    padding: 10px 24px;
    font-size: 14px;
    font-weight: 550;
    white-space: nowrap;
    border: 1px solid var(--border);
    border-radius: 24px;
    color: var(--text-soft);
    background: var(--surface-soft);
  }
  .wizard-primary {
    background: var(--accent);
    margin-inline-start: auto;
    color: var(--accent-contrast);
    border-color: var(--accent);
    min-width: 136px;
  }
  .wizard-primary:hover:not(:disabled) {
    filter: brightness(1.07);
  }
  .field-error,
  .welcome-error {
    color: var(--danger, #bc675f);
    font-size: 11px;
    line-height: 1.5;
  }
  .welcome-error {
    margin: 0 32px 14px;
    max-height: 65px;
    overflow-y: auto;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible,
  .choice-card:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  :global(.welcome-window .saving-spinner) {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .closing {
    animation: leave 160ms ease both;
    pointer-events: none;
  }
  @keyframes leave {
    to {
      opacity: 0;
      transform: translateY(-5px);
    }
  }
  .no-step-motion.closing {
    animation: none;
  }
  .no-step-motion .switch-row input::before {
    transition: none;
  }
  .economy-motion.closing {
    animation-name: fade;
  }
  @keyframes fade {
    to {
      opacity: 0;
    }
  }
  @media (min-width: 680px) {
    .welcome-inner {
      display: grid;
      grid-template-columns: minmax(184px, 22%) minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
      gap: 16px;
      max-width: 960px;
      margin-inline: auto;
      padding: 0 24px;
    }
    .welcome-header { grid-column: 1 / -1; padding: 20px 0 0; }
    .welcome-navigation {
      grid-template-columns: 1fr;
      align-content: start;
      padding: 8px 0;
    }
    .welcome-stage { margin: 0; }
    .welcome-step { margin: 0; max-width: none; }
    .welcome-error { grid-column: 2; margin: 0; }
    .welcome-footer { grid-column: 2; width: 100%; max-width: none; margin: 0; padding: 0 0 20px; }
  }
  @media (max-width: 560px) {
    .welcome-header {
      padding: 18px 22px 10px;
    }
    .welcome-navigation {
      padding-inline: 22px;
    }
    .welcome-stage {
      margin: 16px 22px 0;
    }
    .welcome-footer {
      padding: 16px 0;
    }
    .welcome-description {
      margin-bottom: 20px;
    }
    .setup-summary {
      padding-inline: 12px;
    }
    .setup-summary > div {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .setup-summary dt {
      grid-column: 1/-1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .closing,
    :global(.welcome-window .saving-spinner) {
      animation: none;
    }
    .switch-row input::before {
      transition: none;
    }
  }
  @media (max-width: 680px) {
    .welcome-stage {
      margin-inline: 20px;
    }
    .welcome-step {
      padding: 24px;
    }
    .welcome-header {
      padding-inline: 20px;
    }
  }
</style>
