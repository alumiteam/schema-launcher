<script lang="ts">
  import {
    Image as ImageIcon,
    SlidersHorizontal,
    ArrowRight, ImageOff, Pause,
    Upload,
    Check,
    Trash2,
    Link as LinkIcon,
  } from './icons';
  import Scaling from '@lucide/svelte/icons/scaling';
  import { onDestroy } from 'svelte';
  import { isTauriRuntime, openExternalURL } from './desktop-runtime';
  import type { Translator, Locale } from './i18n';
  import {
    getWidgetImage, defaultWidgetImage, widgetLinkURL,
    type UtilityWidgetData,
    type WidgetImageData,
  } from './utility-widgets';

  let {
    data = $bindable<UtilityWidgetData>(),
    locale,
    t,
    imageBudget = () => 2 * 1024 * 1024,
    floorHidden = false,
    paused = false,
  }: {
    data: UtilityWidgetData;
    locale?: Locale;
    t: Translator;
    imageBudget?: () => number;
    floorHidden?: boolean;
    paused?: boolean;
  } = $props();

  let editing = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let urlInputVal = $state('');
  let isDragging = $state(false);

  const IMAGE_I18N = {
    en: {
      animPaused: 'Animation paused to save resources',
      openLink: 'Open link',
      fitCover: 'Cover',
      fitContain: 'Fit',
      remove: 'Remove',
      imageSettings: 'Image settings',
      done: 'Done',
      caption: 'Caption',
      clickLink: 'Click link',
      fitMode: 'Fit mode',
      changeFile: 'Change file',
      addTitle: 'Add image or GIF',
      chooseFile: 'Choose file',
      orLink: "Image URL",
      invalid: "Could not load this image or link",
      large: "The file is too large for this configuration. Use an image URL.",
    },
    uk: {
      animPaused: 'Анімація призупинена для економії ресурсів',
      openLink: 'Відкрити посилання',
      fitCover: 'Заповнити',
      fitContain: 'Вписати',
      remove: 'Видалити',
      imageSettings: 'Налаштування зображення',
      done: 'Готово',
      caption: 'Підпис',
      clickLink: 'Посилання при кліку',
      fitMode: 'Масштаб',
      changeFile: 'Змінити файл',
      addTitle: 'Додати зображення або GIF',
      chooseFile: 'Вибрати файл',
      orLink: "Посилання на зображення",
      invalid: "Не вдалося відкрити зображення або посилання",
      large: "Файл завеликий для цієї конфігурації. Встав посилання на зображення.",
    },
    ru: {
      animPaused: 'Анимация приостановлена для экономии ресурсов',
      openLink: 'Открыть ссылку',
      fitCover: 'Заполнить',
      fitContain: 'Вписать',
      remove: 'Удалить',
      imageSettings: 'Настройки изображения',
      done: 'Готово',
      caption: 'Подпись',
      clickLink: 'Ссылка при клике',
      fitMode: 'Масштаб',
      changeFile: 'Сменить файл',
      addTitle: 'Добавить изображение или GIF',
      chooseFile: 'Выбрать файл',
      orLink: "Ссылка на изображение",
      invalid: "Не удалось открыть изображение или ссылку",
      large: "Файл слишком большой для этой конфигурации. Вставь ссылку на изображение.",
    },
    pl: {
      animPaused: 'Animacja wstrzymana, aby oszczędzać zasoby',
      openLink: 'Otwórz link',
      fitCover: 'Wypełnij',
      fitContain: 'Dopasuj',
      remove: 'Usuń',
      imageSettings: 'Ustawienia obrazu',
      done: 'Gotowe',
      caption: 'Podpis',
      clickLink: 'Link po kliknięciu',
      fitMode: 'Dopasowanie',
      changeFile: 'Zmień plik',
      addTitle: 'Dodaj obraz lub GIF',
      chooseFile: 'Wybierz plik',
      orLink: "Adres obrazu",
      invalid: "Nie udało się otworzyć obrazu lub linku",
      large: "Plik jest za duży dla tej konfiguracji. Wklej adres obrazu.",
    },
    de: {
      animPaused: 'Animation pausiert, um Ressourcen zu sparen',
      openLink: 'Link öffnen',
      fitCover: 'Füllen',
      fitContain: 'Einpassen',
      remove: 'Entfernen',
      imageSettings: 'Bildeinstellungen',
      done: 'Fertig',
      caption: 'Beschriftung',
      clickLink: 'Link bei Klick',
      fitMode: 'Passmodus',
      changeFile: 'Datei ändern',
      addTitle: 'Bild oder GIF hinzufügen',
      chooseFile: 'Datei wählen',
      orLink: "Bild-URL",
      invalid: "Bild oder Link kann nicht geöffnet werden",
      large: "Die Datei ist für diese Konfiguration zu groß. Verwende eine Bild-URL.",
    },
    es: {
      animPaused: 'Animación pausada para ahorrar recursos',
      openLink: 'Abrir enlace',
      fitCover: 'Rellenar',
      fitContain: 'Ajustar',
      remove: 'Eliminar',
      imageSettings: 'Ajustes de imagen',
      done: 'Listo',
      caption: 'Leyenda',
      clickLink: 'Enlace al pulsar',
      fitMode: 'Escala',
      changeFile: 'Cambiar archivo',
      addTitle: 'Añadir imagen o GIF',
      chooseFile: 'Elegir archivo',
      orLink: "URL de imagen",
      invalid: "No se pudo abrir la imagen o el enlace",
      large: "El archivo es demasiado grande para esta configuración. Usa una URL de imagen.",
    },
  };

  const ui = $derived(IMAGE_I18N[locale ?? 'en']);
  const imgData = $derived(getWidgetImage(data));
  let caption = $state('');
  let link = $state('');
  let failed = $state('');
  let error = $state<'invalid' | 'large' | ''>('');
  let reader: FileReader | undefined;

  onDestroy(() => reader?.abort());

  function setImage(change: Partial<WidgetImageData>) {
    data = { ...data, image: { ...imgData, ...change } };
    error = '';
    failed = '';
  }

  function loadFile(file?: File) {
    if (!file) return;
    reader?.abort();
    if (!file.type.startsWith('image/')) { error = 'invalid'; return; }
    const length = 4 * Math.ceil(file.size / 3) + file.type.length + 13;
    if (length > imageBudget()) { error = 'large'; return; }
    reader = new FileReader();
    reader.onload = () => {
      if (typeof reader?.result === 'string') setImage({ url: reader.result });
    };
    reader.onerror = () => { error = 'invalid'; };
    reader.readAsDataURL(file);
  }

  function submitUrl(event: SubmitEvent) {
    event.preventDefault();
    const url = widgetLinkURL(urlInputVal);
    if (!url) { error = 'invalid'; return; }
    reader?.abort();
    setImage({ url });
    urlInputVal = '';
  }

  function edit() {
    caption = imgData.caption;
    link = imgData.linkUrl ?? '';
    error = '';
    editing = true;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const href = widgetLinkURL(link);
    if (link.trim() && !href) { error = 'invalid'; return; }
    setImage({ caption: caption.trim(), linkUrl: href ?? '' });
    editing = false;
  }

  function remove() {
    reader?.abort();
    setImage(defaultWidgetImage());
    editing = false;
  }
</script>

<article class="widget image-widget" aria-label={t('imageWidgetTitle')}>
  <input type="file" accept="image/*" hidden bind:this={fileInput}
    onchange={(e) => { loadFile(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
  {#if paused || floorHidden}
    <div class="image-standby"><Pause size={20} />{ui.animPaused}</div>
  {:else if editing}
    <form class="picture-editor" onsubmit={save}>
      <h4>{ui.imageSettings}</h4>
      <label>{ui.caption}<input type="text" maxlength="120" bind:value={caption} /></label>
      <label>{ui.clickLink}<input type="url" placeholder="https://…" bind:value={link} /></label>
      <div class="fit" role="group" aria-label={ui.fitMode}>
        {#each ['cover', 'contain'] as fit}
          <button type="button" aria-pressed={imgData.fit === fit} onclick={() => setImage({ fit: fit as WidgetImageData['fit'] })}>
            {fit === 'cover' ? ui.fitCover : ui.fitContain}
          </button>
        {/each}
      </div>
      <div class="edit-actions">
        <button type="button" onclick={() => fileInput?.click()}><Upload size={16} />{ui.changeFile}</button>
        <button type="submit" class="primary"><Check size={16} />{ui.done}</button>
      </div>
    </form>
  {:else if imgData.url}
    {#snippet picture()}
      <img src={imgData.url} alt={imgData.caption || t('imageWidgetTitle')} style:object-fit={imgData.fit}
        loading="lazy" decoding="async" onerror={() => failed = imgData.url} />
    {/snippet}
    <figure>
      <div class="picture">
        {#if failed === imgData.url}
          <span role="status"><ImageOff size={24} />{ui.invalid}</span>
        {:else if imgData.linkUrl}
          <a href={imgData.linkUrl} target="_blank" rel="noreferrer" aria-label={imgData.caption || ui.openLink}
            onclick={(e) => { if (isTauriRuntime()) { e.preventDefault(); openExternalURL(imgData.linkUrl!); } }}>
            {@render picture()}
          </a>
        {:else}
          {@render picture()}
        {/if}
        <div class="picture-actions">
          <button type="button" title={imgData.fit === 'cover' ? ui.fitContain : ui.fitCover}
            aria-label={imgData.fit === 'cover' ? ui.fitContain : ui.fitCover}
            onclick={() => setImage({ fit: imgData.fit === 'cover' ? 'contain' : 'cover' })}><Scaling size={18} /></button>
          <button type="button" aria-label={ui.imageSettings} title={ui.imageSettings} onclick={edit}><SlidersHorizontal size={18} /></button>
          <button type="button" aria-label={ui.remove} title={ui.remove} onclick={remove}><Trash2 size={18} /></button>
        </div>
      </div>
      {#if imgData.caption}<figcaption class="caption" title={imgData.caption}>{imgData.caption}</figcaption>{/if}
    </figure>
  {:else}
    <div class="import-image" role="region" aria-label={ui.addTitle} class:dragging={isDragging}
      ondragover={(e) => { e.preventDefault(); isDragging = true; }}
      ondragleave={(e) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) isDragging = false; }}
      ondrop={(e) => { e.preventDefault(); isDragging = false; loadFile(e.dataTransfer?.files[0]); }}>
      <button type="button" class="file-tile" onclick={() => fileInput?.click()}>
        <ImageIcon size={32} strokeWidth={1.6} />
        <strong>{ui.chooseFile}</strong>
        <small>PNG · JPEG · WebP · GIF</small>
      </button>
      <form class="url-entry" onsubmit={submitUrl}>
        <LinkIcon size={16} aria-hidden="true" />
        <input type="url" bind:value={urlInputVal} aria-label={ui.orLink} placeholder={ui.orLink} required />
        <button type="submit" disabled={!urlInputVal.trim()} title={ui.addTitle} aria-label={ui.addTitle}><ArrowRight size={18} /></button>
      </form>
    </div>
  {/if}
  {#if error}<small class="error" role="alert">{ui[error]}</small>{/if}
</article>

<style>
  .image-widget { display: flex; flex-direction: column; gap: 8px; height: 100%; min-width: 0; box-sizing: border-box; container-type: inline-size; }
  figure, .import-image, .picture-editor { flex: 1; min-width: 0; min-height: 0; margin: 0; }
  figure, .import-image, .picture-editor { display: flex; flex-direction: column; gap: 8px; }
  .picture, .file-tile, .image-standby { flex: 1; min-height: 96px; border-radius: var(--m3-shape-medium); background: var(--m3-surface-container); }
  .picture { position: relative; overflow: hidden; }
  .picture :is(img, a) { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .picture a:focus-visible { outline-offset: -3px; }
  .picture span, .image-standby { display: grid; align-content: center; justify-items: center; gap: 8px; text-align: center; padding: 12px; color: var(--text-soft); }
  .picture span { height: 100%; }
  .edit-actions, .picture-actions, .url-entry, .fit { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .caption { min-width: 0; overflow-wrap: anywhere; padding-inline: 4px; max-height: 3em; overflow: auto; color: var(--text); line-height: 1.5; }
  .picture-actions { position: absolute; inset-block-start: 8px; inset-inline-end: 8px; }
  @media (hover: hover) {
    .picture:not(:hover):not(:focus-within) .picture-actions { opacity: 0; pointer-events: none; }
  }
  button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 0 12px; min-height: 36px; font: inherit; border: 0; border-radius: var(--m3-shape-full); color: var(--text-soft); background: var(--m3-surface-container); cursor: pointer; }
  .picture-actions button, .url-entry button { width: 36px; height: 36px; padding: 0; }
  button:hover:enabled { background: var(--m3-surface-container-highest); }
  button:disabled { opacity: .38; cursor: default; }
  .file-tile { flex-direction: column; padding: 16px; color: var(--m3-on-secondary-container); background: var(--m3-secondary-container); min-height: 120px; }
  .file-tile strong { font-size: 16px; font-weight: 500; }
  .file-tile small { font-size: 12px; }
  .dragging .file-tile, :is(button,input,a):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .url-entry { padding: 4px 4px 4px 12px; border: 1px solid var(--m3-outline-variant); border-radius: var(--m3-shape-full); color: var(--text-soft); }
  .url-entry input { min-width: 0; flex: 1; border: 0; background: transparent; color: var(--text); font: inherit; }
  .url-entry input:focus-visible { outline: none !important; }
  .url-entry:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
  .picture-editor { gap: 12px; padding: 16px; background: var(--m3-surface-container); border-radius: var(--m3-shape-medium); overflow: auto; }
  .picture-editor h4 { margin: 0; font-size: 16px; font-weight: 500; }
  .picture-editor label { display: grid; gap: 4px; font-size: 13px; color: var(--text-soft); }
  .picture-editor input { min-width: 0; width: 100%; box-sizing: border-box; padding: 8px 12px; font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--m3-outline-variant); border-radius: var(--m3-shape-small); }
  .fit { flex-wrap: wrap; }
  .fit button[aria-pressed=true], .primary { color: var(--m3-on-primary-container); background: var(--m3-primary-container); }
  .edit-actions { margin-top: auto; justify-content: space-between; flex-wrap: wrap; }
  .error { color: var(--danger); }
</style>
