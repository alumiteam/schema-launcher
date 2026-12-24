<script lang="ts">
  import {
    Volume2,
    Play,
    Upload,
    Download,
    Trash2,
    Pipette,
    Palette,
    Image,
    Image as ImageIcon,
  } from './icons';
  import { onDestroy } from 'svelte';
  import type { createTranslator } from './i18n';
  import {
    SOUND_EVENTS,
    extractPalette,
    normalizeExperience,
    readAudio,
    readImage,
    PRESET_MAX_BYTES,
    SOUND_SCRIPT_MAX_BYTES,
    SOUND_STYLE_MAX_BYTES,
    soundSource,
    type ExperienceSettings,
    type SoundEvent,
  } from './experience';
  import {
    builtinPresets,
    parsePreset,
    serializePreset,
    loadPresetURL,
    presetURL,
    type SchemaPreset,
  } from './presets';
  import { SoundRuntime } from './sound';
  import CustomSelect from './CustomSelect.svelte';
  import AccentPalette from './AccentPalette.svelte';

  let {
    experience = $bindable<ExperienceSettings>(),
    accentColor = $bindable<string>(),
    appearance,
    t,
    onpreset,
    loadPresetUrl = loadPresetURL,
  }: {
    experience: ExperienceSettings;
    accentColor: string;
    appearance: Omit<SchemaPreset['appearance'], 'experience'>;
    t: ReturnType<typeof createTranslator>;
    onpreset: (preset: SchemaPreset) => void;
    loadPresetUrl?: (url: string) => Promise<string>;
  } = $props();
  let palette = $state<string[]>([]),
    message = $state(''),
    error = $state(''),
    busy = $state(false);
  let url = $state(''),
    presetName = $state('My Schema');
  let includeWallpaper = $state(true);
  let scriptStatus = $state<'ready' | 'failed' | ''>('');
  const preview = new SoundRuntime(
    () => ({
      ...experience.sound,
      enabled: true,
    }),
    (status) => (scriptStatus = status),
    60_000
  );
  $effect(() => preview.syncSettings());
  onDestroy(() => preview.dispose());

  $effect(() => {
    const wp = experience.background.wallpaper;
    if (wp && palette.length === 0 && typeof window !== 'undefined') {
      const img = new window.Image();
      img.src = wp;
      img.decode().then(() => {
        const sample = document.createElement('canvas');
        sample.width = 128;
        sample.height = 128;
        const ctx = sample.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, 128, 128);
          palette = extractPalette(ctx.getImageData(0, 0, 128, 128).data);
          sample.width = 0;
          sample.height = 0;
        }
      }).catch(() => {});
    }
  });
  const eventLabels = {
    playClick: 'experiencePlayClick',
    gameStarted: 'experienceGameStarted',
    error: 'experienceError',
    profileSwitch: 'experienceProfileSwitch',
    welcomeComplete: 'experienceWelcomeComplete',
  } as const;
  const modeLabels = {
    off: 'experienceOff',
    gradient: 'experienceGradient',
  } as const;

  async function upload(
    event: Event,
    kind: 'audio' | 'wallpaper',
    soundEvent?: SoundEvent
  ) {
    const input = event.currentTarget as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = '';
    message = '';
    busy = true;
    try {
      if (kind === 'audio' && soundEvent) {
        experience.sound.clips[soundEvent] = await readAudio(file);
        experience.sound.theme = 'custom';
      } else if (kind !== 'audio') {
        const result = await readImage(file);
        experience.background[kind] = result.dataUrl;
        palette = result.palette;
        if (palette.length) accentColor = palette[0];
      }
    } catch (reason) {
      error =
        reason instanceof Error &&
        ['experienceAudioError', 'experienceImageError'].includes(
          reason.message
        )
          ? reason.message
          : 'experienceImageError';
    } finally {
      busy = false;
    }
  }
  function download(name: string, json: string) {
    const blob = new Blob([json], { type: 'application/json' }),
      objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download =
      name.replace(/[^\p{L}\p{N}_. -]/gu, '').slice(0, 80) + '.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  async function importFile(event: Event, soundOnly = false) {
    const input = event.currentTarget as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = '';
    message = '';
    busy = true;
    try {
      if (file.size > PRESET_MAX_BYTES)
        throw new Error('experiencePresetError');
      const json = await file.text();
      if (soundOnly) {
        const value = JSON.parse(json);
        if (
          value?.format !== 'schema-sound' ||
          value?.version !== 1 ||
          !value.sound
        )
          throw new Error();
        experience.sound = normalizeExperience({ sound: value.sound }).sound;
      } else onpreset(parsePreset(json));
      message = 'experienceImported';
    } catch {
      error = 'experiencePresetError';
    } finally {
      busy = false;
    }
  }
  async function importSource(event: Event, kind: 'script' | 'stylesheet') {
    const input = event.currentTarget as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = '';
    message = '';
    busy = true;
    try {
      const max =
        kind === 'script' ? SOUND_SCRIPT_MAX_BYTES : SOUND_STYLE_MAX_BYTES;
      const extension = kind === 'script' ? '.js' : '.css';
      if (!file.name.toLowerCase().endsWith(extension) || file.size > max)
        throw new Error();
      const source = await file.text();
      if (new TextEncoder().encode(source).byteLength > max) throw new Error();
      experience.sound[kind] = source;
      experience.sound.theme = 'custom';
      message = 'experienceImported';
    } catch {
      error = 'experienceSourceError';
    } finally {
      busy = false;
    }
  }
  function editSource(event: Event, kind: 'script' | 'stylesheet') {
    const input = event.currentTarget as HTMLTextAreaElement,
      value = input.value;
    const source = soundSource(value, kind);
    if (source !== value) {
      error = 'experienceSourceError';
      input.value = experience.sound[kind];
      return;
    }
    experience.sound[kind] = source;
    experience.sound.theme = 'custom';
    error = '';
    scriptStatus = '';
  }
  async function importUrl() {
    error = '';
    message = '';
    busy = true;
    try {
      const valid = presetURL(url);
      onpreset(parsePreset(await loadPresetUrl(valid.href)));
      message = 'experienceImported';
    } catch {
      error = 'experienceUrlError';
    } finally {
      busy = false;
    }
  }
</script>

<div class="experience-editor" aria-busy={busy}>
  <header>
    <h3>{t('experienceTitle')}</h3>
    <p>{t('experienceSubtitle')}</p>
  </header>
  <fieldset>
    <legend><Volume2 size={15} />{t('experienceSound')}</legend>
    <p class="help">{t('experienceSoundHelp')}</p>
    <label class="switch-row">
      <span>{t('experienceEnabled')}</span>
      <input type="checkbox" role="switch" bind:checked={experience.sound.enabled} />
    </label>
    <div class="row">
      <div class="field">
        <span>{t('experienceSound')}</span>
        <CustomSelect
          label={t('experienceSound')}
          value={experience.sound.theme}
          options={[
            { value: 'retro', label: t('experienceRetro') },
            { value: 'futuristic', label: t('experienceFuture') },
            { value: 'custom', label: t('experienceCustom') },
          ]}
          onchange={(value) =>
            (experience.sound.theme =
              value as ExperienceSettings['sound']['theme'])}
        />
      </div>
      <label class="field"
        >{t('experienceVolume')} · {Math.round(
          experience.sound.volume * 100
        )}%<input
          type="range"
          min="0"
          max="1"
          step="0.05"
          style={`--range-progress:${Math.round(experience.sound.volume * 100)}%`}
          bind:value={experience.sound.volume}
        /></label
      >
    </div>
    <details class="settings-extra sound-extra">
      <summary>{t('settingsSoundExtra')}</summary>
      <div class="sound-events">
        {#each SOUND_EVENTS as event}
          <div class="sound-row">
            <span>{t(eventLabels[event])}</span>
            <button
              type="button"
              class="icon-button"
              aria-label={`${t('experiencePreview')}: ${t(eventLabels[event])}`}
              onclick={() => {
                scriptStatus = '';
                void preview.play(event);
              }}><Play size={14} /></button
            >
            <label
              class="upload-button"
              class:uploaded={!!experience.sound.clips[event]}
              ><Upload size={14} /><span>{t('experienceUploadSound')}</span>
              <input
                type="file"
                accept="audio/*"
                disabled={busy}
                aria-label={`${t('experienceUploadSound')}: ${t(eventLabels[event])}`}
                onchange={(e) => upload(e, 'audio', event)}
              />
            </label>
            {#if experience.sound.clips[event]}<button
                type="button"
                class="icon-button"
                aria-label={`${t('experienceRemove')}: ${t(eventLabels[event])}`}
                onclick={() => (experience.sound.clips[event] = '')}
                ><Trash2 size={14} /></button
              >{/if}
          </div>
        {/each}
      </div>
      <p class="help">{t('experienceSoundLimit')}</p>
      <div class="source-imports">
        <div class="actions">
          <label
            class="upload-button"
            class:uploaded={!!experience.sound.script}
            ><Upload size={14} />{t('experienceScriptUpload')}
            <input
              type="file"
              accept=".js,text/javascript,application/javascript"
              disabled={busy}
              onchange={(e) => importSource(e, 'script')}
            />
          </label>
          {#if experience.sound.script}<button
              type="button"
              class="icon-button"
              aria-label={`${t('experienceRemove')}: JS`}
              onclick={() => (experience.sound.script = '')}
              ><Trash2 size={14} /></button
            >{/if}
          <label
            class="upload-button"
            class:uploaded={!!experience.sound.stylesheet}
            ><Upload size={14} />{t('experienceStyleUpload')}
            <input
              type="file"
              accept=".css,text/css"
              disabled={busy}
              onchange={(e) => importSource(e, 'stylesheet')}
            />
          </label>
          {#if experience.sound.stylesheet}<button
              type="button"
              class="icon-button"
              aria-label={`${t('experienceRemove')}: CSS`}
              onclick={() => (experience.sound.stylesheet = '')}
              ><Trash2 size={14} /></button
            >{/if}
        </div>
        <p class="help">{t('experienceScriptHelp')}</p>
        <details class="source-editor">
          <summary>{t('experienceSourceEditor')}</summary>
          <label class="field"
            >{t('experienceScriptCode')}
            <textarea
              value={experience.sound.script}
              maxlength={SOUND_SCRIPT_MAX_BYTES}
              spellcheck="false"
              aria-label={t('experienceScriptCode')}
              oninput={(e) => editSource(e, 'script')}></textarea>
          </label>
          <label class="field"
            >{t('experienceStyleCode')}
            <textarea
              value={experience.sound.stylesheet}
              maxlength={SOUND_STYLE_MAX_BYTES}
              spellcheck="false"
              aria-label={t('experienceStyleCode')}
              oninput={(e) => editSource(e, 'stylesheet')}></textarea>
          </label>
        </details>
        {#if scriptStatus}<p
            class="script-status"
            class:failed={scriptStatus === 'failed'}
            role={scriptStatus === 'failed' ? 'alert' : 'status'}
          >
            {t(
              scriptStatus === 'ready'
                ? 'experienceScriptReady'
                : 'experienceScriptFailed'
            )}
          </p>{/if}
        <div class="actions">
          <a href="/examples/schema-sound.js" download
            >{t('experienceExampleJS')}</a
          ><a href="/examples/schema-sound.css" download
            >{t('experienceExampleCSS')}</a
          >
        </div>
      </div>
      <div class="actions">
        <label class="upload-button"
          ><Upload size={14} />{t('experienceSoundImport')}<input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onchange={(e) => importFile(e, true)}
          /></label
        >
        <button
          type="button"
          onclick={() =>
            download(
              'Schema Sound Theme',
              JSON.stringify(
                {
                  format: 'schema-sound',
                  version: 1,
                  sound: normalizeExperience(experience).sound,
                },
                null,
                2
              )
            )}><Download size={14} />{t('experienceSoundExport')}</button
        >
      </div>
    </details>
  </fieldset>

  <fieldset>
    <legend><Image size={15} />{t('experienceBackground')}</legend>
    <div class="mode-options">
      {#each Object.entries(modeLabels) as [mode, key]}
        <button
          type="button"
          class:selected={experience.background.mode === mode}
          aria-pressed={experience.background.mode === mode}
          onclick={() =>
            (experience.background.mode =
              mode as ExperienceSettings['background']['mode'])}
          >{t(key)}</button
        >
      {/each}
    </div>
    <label class="switch-row">
      <span>{t('experienceMotion')}<small>{t('experienceMotionHelp')}</small></span>
      <input type="checkbox" role="switch" bind:checked={experience.background.motion} />
    </label>
    <div class="media-options">
      <div class="media-option">
        {#if experience.background.wallpaper}<img
            class="wallpaper-preview"
            src={experience.background.wallpaper}
            alt={t('experienceWallpaper')}
          />{:else}<div class="media-placeholder">
            <ImageIcon size={24} />
          </div>{/if}
        <label class="upload-button"
          ><Upload size={14} />{t('experienceWallpaper')}<input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onchange={(e) => upload(e, 'wallpaper')}
          /></label
        >
        {#if experience.background.wallpaper}<button
            type="button"
            class="small"
            onclick={() => (experience.background.wallpaper = '')}
            >{t('experienceRemove')}</button
          >{/if}
      </div>
    </div>
  </fieldset>

  <fieldset>
    <legend><Pipette size={15} />{t('experiencePalette')}</legend>
    <p class="help">{t('experiencePaletteHelp')}</p>
    <div class="palette-row">
      {#each palette as color}<button
          type="button"
          class="swatch"
          class:active={accentColor.toLowerCase() === color}
          style={`--swatch:${color}`}
          aria-label={`${t('accentColor')} ${color}`}
          aria-pressed={accentColor.toLowerCase() === color}
          onclick={() => (accentColor = color)}
        ></button>{/each}
    </div>
    <AccentPalette bind:value={accentColor} label={t('customColor')} />
  </fieldset>

  <fieldset>
    <legend><Palette size={15} />{t('experiencePresets')}</legend>
    <p class="help">{t('experiencePresetHelp')}</p>
    <div class="preset-options">
      {#each builtinPresets as preset}<button
          type="button"
          onclick={() => {
            onpreset(parsePreset(JSON.stringify(preset)));
            message = 'experienceImported';
          }}
        >
          <span
            class="preset-dot"
            style={`--swatch:${preset.appearance.accentColor}`}
          ></span>{preset.name}
        </button>{/each}
    </div>
    <label class="field"
      >{t('experiencePresetName')}<input
        bind:value={presetName}
        maxlength="80"
      /></label
    >
    {#if experience.background.wallpaper}
      <label class="switch-row">
        <span>{t('includeThemeWallpaper')}</span>
        <input type="checkbox" bind:checked={includeWallpaper} />
      </label>
    {/if}
    <div class="actions">
      <label class="upload-button"
        ><Upload size={14} />{t('experiencePresetImport')}<input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onchange={(e) => importFile(e)}
        /></label
      >
      <button
        type="button"
        onclick={() =>
          download(
            presetName || 'Schema Theme',
            serializePreset(presetName, {
              ...appearance,
              accentColor,
              experience,
            }, includeWallpaper)
          )}><Download size={14} />{t('experiencePresetExport')}</button
      >
    </div>
    <div class="url-row">
      <label class="field"
        >{t('experienceUrl')}<input
          type="url"
          bind:value={url}
          placeholder="https://…/theme.json"
        /></label
      >
      <button type="button" disabled={busy || !url.trim()} onclick={importUrl}
        >{busy ? t('experienceLoading') : t('experienceUrlImport')}</button
      >
    </div>
  </fieldset>
  {#if error}<p class="feedback error" role="alert">
      {t(error as Parameters<typeof t>[0])}
    </p>{:else if message}<p class="feedback" role="status">
      {t(message as Parameters<typeof t>[0])}
    </p>{/if}
</div>

<style>
  .experience-editor {
    display: grid;
    gap: 24px;
    min-width: 0;
    container-type: inline-size;
  }
  header h3 {
    margin: 0;
    font-size: 20px;
    color: var(--text);
  }
  header p,
  .help {
    margin: 7px 0 12px;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.65;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 20px;
    border: 0;
    border-radius: 24px;
    background: var(--m3-surface-container);
  }
  legend {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0 7px;
    color: var(--text);
    font-size: 16px;
    font-weight: 600;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  /* Keep each card title inside its card instead of straddling the top edge. */
  fieldset > legend {
    float: left;
    width: 100%;
    box-sizing: border-box;
    padding: 0;
    margin: 0 0 4px;
  }
  fieldset > legend + * {
    clear: both;
  }
  legend :global(svg),
  button :global(svg),
  .upload-button :global(svg) {
    flex-shrink: 0;
  }
  .row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
    margin: 13px 0;
  }
  .media-options {
    margin: 13px 0;
  }
  .field {
    display: grid;
    gap: 7px;
    min-width: 0;
    margin-top: 16px;
    font-size: 12px;
    color: var(--muted);
  }
  input:not([type='checkbox'], [type='range'], [type='file']) {
    width: 100%;
    box-sizing: border-box;
    height: 48px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--m3-surface-container-highest);
    color: var(--text);
    padding: 0 9px;
    font: inherit;
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
  }
  .switch-row {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    align-items: center;
    font-size: 14px;
    color: var(--text);
    margin: 12px 0;
  }
  .switch-row small {
    display: block;
    margin-top: 4px;
    font-size: 13px;
    color: var(--muted);
    line-height: 1.6;
  }
  .source-imports {
    padding: 10px 0;
    border-top: 1px solid var(--border-soft);
    border-bottom: 1px solid var(--border-soft);
  }
  .source-editor summary {
    cursor: pointer;
    color: var(--text);
    font-size: 12px;
    margin: 8px 0;
  }
  .source-editor .field {
    margin: 12px 0;
  }
  .source-editor textarea {
    min-height: 110px;
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    background: var(--surface-soft);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px;
    color: var(--text);
    font:
      11px/1.6 Consolas,
      monospace;
    tab-size: 2;
  }
  .source-editor textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .script-status {
    font-size: 11px;
    line-height: 1.6;
    color: var(--accent-dark);
    margin: 10px 0;
  }
  .script-status.failed {
    color: var(--danger);
  }
  .source-imports a {
    font-size: 11px;
    color: var(--accent-dark);
    text-underline-offset: 3px;
  }
  button,
  .upload-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 40px;
    box-sizing: border-box;
    border: 1px solid var(--border);
    border-radius: 20px;
    background: var(--m3-surface-container-high);
    color: var(--text-soft);
    font: inherit;
    font-size: 13px;
    padding: 8px 16px;
    cursor: pointer;
    transition:
      background 0.15s,
      border-color 0.15s;
    max-width: 100%;
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  button:hover,
  .upload-button:hover {
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible,
  .upload-button:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .upload-button {
    position: relative;
  }
  .upload-button input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .upload-button.uploaded,
  button.selected {
    color: var(--accent-dark);
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .sound-events {
    display: grid;
    gap: 7px;
  }
  .sound-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
    padding: 10px;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    background: var(--surface-soft);
  }
  .sound-row > span {
    flex: 1 1 120px;
    font-size: 12px;
    color: var(--text);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .icon-button {
    width: 32px;
    padding: 0;
    flex-shrink: 0;
  }
  .actions,
  .mode-options,
  .preset-options,
  .palette-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
    margin: 12px 0;
  }
  .media-option {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    min-width: 0;
  }
  .media-placeholder,
  .wallpaper-preview {
    width: 100%;
    height: 84px;
    border-radius: 9px;
    object-fit: cover;
    background: var(--accent-light);
  }
  .media-placeholder {
    display: grid;
    place-items: center;
    color: var(--accent-dark);
  }
  .small {
    font-size: 10px;
    min-height: 25px;
    padding: 3px 7px;
  }
  .swatch {
    width: 29px;
    min-height: 29px;
    padding: 0;
    background: var(--swatch);
    border-radius: 50%;
    border: 2px solid transparent;
  }
  .swatch.active {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .swatch:hover {
    background: var(--swatch);
  }
  .preset-dot {
    width: 9px;
    height: 9px;
    background: var(--swatch);
    border-radius: 50%;
    flex-shrink: 0;
  }
  .url-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px;
    margin: 12px 0;
  }
  .url-row .field {
    flex: 1 1 200px;
    margin: 0;
  }
  .url-row button {
    min-height: 35px;
  }
  .feedback {
    font-size: 12px;
    line-height: 1.6;
    color: var(--accent-dark);
    margin: 0;
    overflow-wrap: anywhere;
  }
  .feedback.error {
    color: var(--danger, #b35b56);
  }
  @media (max-width: 520px) {
    .row {
      grid-template-columns: 1fr;
    }
    .url-row {
      flex-direction: column;
      align-items: stretch;
    }
    .url-row .field {
      flex-basis: auto;
    }
    .sound-row .upload-button span {
      max-width: 85px;
    }
    fieldset {
      padding: 12px;
    }
  }
  @container (max-width: 430px) {
    .row {
      grid-template-columns: minmax(0, 1fr);
    }
    .url-row {
      flex-direction: column;
      align-items: stretch;
    }
    .url-row .field {
      flex-basis: auto;
    }
  }
</style>
