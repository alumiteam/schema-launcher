<script lang="ts">
  import {
    StickyNote,
    Globe2,
    Image as ImageIcon,
    Code2,
    Pencil,
    Check,
    Trash2,
    RefreshCw,
    RotateCcw,
    ExternalLink,
  } from './icons';
  import SchemaWidgetView from './SchemaWidgetView.svelte';
  import { compileSchemaWidget } from './schema-xaml';
  import {
    isTauriRuntime,
    openExternalURL,
  } from './desktop-runtime';
  import { customWidgetURL, type UtilityWidgetData } from './utility-widgets';
  import type { Locale } from './i18n';

  let {
    widgetId,
    data = $bindable<UtilityWidgetData>(),
    locale = 'en',
    floorHidden = false,
    paused = false,
    ondelete,
  }: {
    widgetId: string;
    data: UtilityWidgetData;
    locale?: Locale;
    floorHidden?: boolean;
    paused?: boolean;
    ondelete?: (id: string) => void;
  } = $props();

  const CUSTOM_I18N = {
    en: {
      refresh: 'Refresh',
      openInBrowser: 'Open in browser',
      save: 'Save',
      edit: 'Edit',
      deleteWidget: 'Delete widget',
      titleLabel: 'Title:',
      noteTextLabel: 'Note text:',
      htmlCodeLabel: 'HTML code:',
      schemaCodeLabel: 'Schema XAML:',
      urlLabel: 'URL address:',
      notePlaceholder: 'Write something here...',
      htmlSuspended: 'HTML widget paused',
      schemaSuspended: 'Schema widget paused',
      resetState: 'Reset state',
      htmlEmpty: "No HTML content",
      webPaused: "Web preview paused",
      webInvalid: "Enter a public website address",
      webEmpty: "Choose a website to display",
      imageEmpty: "Choose an image or GIF",
      paused: "Paused",
    },
    uk: {
      refresh: 'Оновити',
      openInBrowser: 'Відкрити в браузері',
      save: 'Зберегти',
      edit: 'Редагувати',
      deleteWidget: 'Видалити віджет',
      titleLabel: 'Заголовок:',
      noteTextLabel: 'Текст нотатки:',
      htmlCodeLabel: 'HTML-код:',
      schemaCodeLabel: 'Код Schema XAML:',
      urlLabel: 'URL адреса:',
      notePlaceholder: 'Напиши що-небудь тут...',
      htmlSuspended: 'HTML-віджет призупинено',
      schemaSuspended: 'Schema-віджет призупинено',
      resetState: 'Скинути стан',
      htmlEmpty: "HTML-код порожній",
      webPaused: "Перегляд сайту призупинено",
      webInvalid: "Введи публічну адресу сайту",
      webEmpty: "Вибери сайт для перегляду",
      imageEmpty: "Вибери зображення або GIF",
      paused: "Призупинено",
    },
    ru: {
      refresh: 'Обновить',
      openInBrowser: 'Открыть в браузере',
      save: 'Сохранить',
      edit: 'Редактировать',
      deleteWidget: 'Удалить виджет',
      titleLabel: 'Заголовок:',
      noteTextLabel: 'Текст заметки:',
      htmlCodeLabel: 'HTML-код:',
      schemaCodeLabel: 'Код Schema XAML:',
      urlLabel: 'URL адрес:',
      notePlaceholder: 'Напиши что-нибудь здесь...',
      htmlSuspended: 'HTML-виджет приостановлен',
      schemaSuspended: 'Schema-виджет приостановлен',
      resetState: 'Сбросить состояние',
      htmlEmpty: "HTML-код пуст",
      webPaused: "Просмотр сайта приостановлен",
      webInvalid: "Введи публичный адрес сайта",
      webEmpty: "Выбери сайт для просмотра",
      imageEmpty: "Выбери изображение или GIF",
      paused: "Приостановлено",
    },
    pl: {
      refresh: 'Odśwież',
      openInBrowser: 'Otwórz w przeglądarce',
      save: 'Zapisz',
      edit: 'Edytuj',
      deleteWidget: 'Usuń widżet',
      titleLabel: 'Tytuł:',
      noteTextLabel: 'Tekst notatki:',
      htmlCodeLabel: 'Kod HTML:',
      schemaCodeLabel: 'Kod Schema XAML:',
      urlLabel: 'Adres URL:',
      notePlaceholder: 'Napisz coś tutaj...',
      htmlSuspended: 'Widżet HTML wstrzymany',
      schemaSuspended: 'Widżet Schema wstrzymany',
      resetState: 'Resetuj stan',
      htmlEmpty: "Brak kodu HTML",
      webPaused: "Podgląd strony wstrzymany",
      webInvalid: "Podaj publiczny adres strony",
      webEmpty: "Wybierz stronę do wyświetlenia",
      imageEmpty: "Wybierz obraz lub GIF",
      paused: "Wstrzymano",
    },
    de: {
      refresh: 'Aktualisieren',
      openInBrowser: 'Im Browser öffnen',
      save: 'Speichern',
      edit: 'Bearbeiten',
      deleteWidget: 'Widget löschen',
      titleLabel: 'Titel:',
      noteTextLabel: 'Notiztext:',
      htmlCodeLabel: 'HTML-Code:',
      schemaCodeLabel: 'Schema-XAML-Code:',
      urlLabel: 'URL-Adresse:',
      notePlaceholder: 'Schreibe hier etwas...',
      htmlSuspended: 'HTML-Widget pausiert',
      schemaSuspended: 'Schema-Widget pausiert',
      resetState: 'Zustand zurücksetzen',
      htmlEmpty: "Kein HTML-Inhalt",
      webPaused: "Webvorschau pausiert",
      webInvalid: "Öffentliche Webadresse eingeben",
      webEmpty: "Webseite zur Anzeige wählen",
      imageEmpty: "Bild oder GIF auswählen",
      paused: "Pausiert",
    },
    es: {
      refresh: 'Actualizar',
      openInBrowser: 'Abrir en navegador',
      save: 'Guardar',
      edit: 'Editar',
      deleteWidget: 'Eliminar widget',
      titleLabel: 'Título:',
      noteTextLabel: 'Texto de la nota:',
      htmlCodeLabel: 'Código HTML:',
      schemaCodeLabel: 'Código Schema XAML:',
      urlLabel: 'Dirección URL:',
      notePlaceholder: 'Escribe algo aquí...',
      htmlSuspended: 'Widget HTML pausado',
      schemaSuspended: 'Widget Schema pausado',
      resetState: 'Restablecer estado',
      htmlEmpty: "Sin contenido HTML",
      webPaused: "Vista web en pausa",
      webInvalid: "Introduce una dirección web pública",
      webEmpty: "Elige un sitio para mostrar",
      imageEmpty: "Elige una imagen o GIF",
      paused: "En pausa",
    },
  };

  const ui = $derived(CUSTOM_I18N[locale ?? 'en'] ?? CUSTOM_I18N.en);

  const customWidgets = $derived(data.customWidgets ?? []);
  const def = $derived(customWidgets.find((w) => w.id === widgetId));

  let editing = $state(false);
  let editTitle = $state('');
  let editContent = $state('');
  let iframeKey = $state(0);
  let resetToken = $state(0);

  const schemaEditCompile = $derived(
    editing && def?.type === 'schema' ? compileSchemaWidget(editContent) : null
  );
  const editedUrl = $derived.by(() => {
    if (!editing || !editContent.trim() || (def?.type !== 'embed' && def?.type !== 'image')) return '';
    const text = editContent.trim();
    return customWidgetURL(/^[\w.-]+\.[\w-]+(?:[/?#]|$)/.test(text) ? 'https://' + text : text, def.type === 'image');
  });
  const invalidUrl = $derived(!!editContent.trim() && (def?.type === 'embed' || def?.type === 'image') && !editedUrl);
  const invalidEdit = $derived(invalidUrl || (schemaEditCompile && !schemaEditCompile.ok));

  function startEdit() {
    if (!def) return;
    editTitle = def.title;
    editContent = def.content;
    editing = true;
  }

  function saveEdit() {
    if (!def) return;
    let finalContent = editContent.trim();
    if (invalidEdit) return;
    if (def.type === 'embed' || def.type === 'image') {
      finalContent = editedUrl;
    } else if (def.type === 'schema') {
      finalContent = finalContent.slice(0, 262144);
    } else if (def.type === 'html') {
      finalContent = finalContent.slice(0, 100000);
    }
    const nextTitle =
      def.type === 'schema' && schemaEditCompile?.ok && editTitle.trim() === def.title
        ? schemaEditCompile.widget.title
        : editTitle.trim() || def.title;
    const nextWidgets = customWidgets.map((w) =>
      w.id === widgetId
        ? {
            ...w,
            title: nextTitle,
            content: finalContent,
          }
        : w
    );
    data = {
      ...data,
      customWidgets: nextWidgets,
    };
    editing = false;
    iframeKey++;
  }

  function updateNoteContent(text: string) {
    if (!def) return;
    const nextWidgets = customWidgets.map((w) =>
      w.id === widgetId ? { ...w, content: text } : w
    );
    data = {
      ...data,
      customWidgets: nextWidgets,
    };
  }

  const safeEmbedUrl = $derived(
    def?.type === 'embed' ? customWidgetURL(def.content) : ''
  );
  const safeImageUrl = $derived(def?.type === 'image' ? customWidgetURL(def.content, true) : '');
  const htmlPolicy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">`;

  function openEmbedExternal(rawUrl: string) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      if (isTauriRuntime()) {
        openExternalURL(parsed.href);
      } else {
        window.open(parsed.href, '_blank', 'noreferrer');
      }
    } catch {
      // Ignore malformed URLs.
    }
  }
</script>

{#if def}
  <article class="widget custom-widget">
    <div class="custom-header">
      <h3>
        {#if def.type === 'note'}
          <StickyNote size={15} />
        {:else if def.type === 'embed'}
          <Globe2 size={15} />
        {:else if def.type === 'schema' || def.type === 'html'}
          <Code2 size={15} />
        {:else}
          <ImageIcon size={15} />
        {/if}
        <span>{def.title}</span>
      </h3>
      <div class="custom-actions">
        {#if def.type === 'schema'}
          <button
            type="button"
            class="icon-button"
            title={ui.resetState}
            onclick={() => {
              resetToken++;
            }}
          >
            <RotateCcw size={13} />
          </button>
        {:else if def.type === 'embed' || def.type === 'html'}
          <button
            type="button"
            class="icon-button"
            title={ui.refresh}
            onclick={() => {
              iframeKey++;
            }}
          >
            <RefreshCw size={13} />
          </button>
          {#if safeEmbedUrl}
            <button
              type="button"
              class="icon-button"
              title={ui.openInBrowser}
              onclick={() => openEmbedExternal(safeEmbedUrl)}
            >
              <ExternalLink size={13} />
            </button>
          {/if}
        {/if}
        <button
          type="button"
          class="icon-button"
          title={editing ? ui.save : ui.edit}
          aria-label={editing ? ui.save : ui.edit}
          disabled={editing && !!invalidEdit}
          onclick={() => {
            if (editing) saveEdit();
            else startEdit();
          }}
        >
          {#if editing}<Check size={14} />{:else}<Pencil size={13} />{/if}
        </button>
        {#if ondelete}
          <button
            type="button"
            class="icon-button danger"
            title={ui.deleteWidget}
            onclick={() => ondelete(widgetId)}
          >
            <Trash2 size={13} />
          </button>
        {/if}
      </div>
    </div>

    {#if editing}
      <div class="custom-editor">
        <label>
          <span>{ui.titleLabel}</span>
          <input type="text" bind:value={editTitle} maxlength="60" />
        </label>
        <label>
          <span>{def.type === 'note' ? ui.noteTextLabel : def.type === 'schema' ? ui.schemaCodeLabel : def.type === 'html' ? ui.htmlCodeLabel : ui.urlLabel}</span>
          {#if def.type === 'note' || def.type === 'schema' || def.type === 'html'}
            <textarea bind:value={editContent} rows={def.type === 'schema' ? 8 : 6} class:code-font={def.type === 'schema' || def.type === 'html'}></textarea>
          {:else}
            <input type="text" bind:value={editContent} />
          {/if}
        </label>
        {#if invalidUrl}<p class="schema-edit-error" role="alert">{ui.webInvalid}</p>
        {:else if schemaEditCompile && !schemaEditCompile.ok}
          <p class="schema-edit-error">
            {#if schemaEditCompile.error.line}{schemaEditCompile.error.line}:{schemaEditCompile.error.column ?? 1} — {/if}{schemaEditCompile.error.message}
          </p>
        {/if}
        <button type="button" class="save-btn" disabled={!!invalidEdit} onclick={saveEdit}>
          <Check size={13} /> {ui.save}
        </button>
      </div>
    {:else if def.type === 'note'}
      <div class="custom-note-body">
        <textarea
          class="custom-textarea"
          value={def.content}
          placeholder={ui.notePlaceholder}
          oninput={(e) => updateNoteContent((e.target as HTMLTextAreaElement).value)}
        ></textarea>
      </div>
    {:else if def.type === 'schema'}
      <div class="custom-schema-body">
        <SchemaWidgetView
          source={def.content}
          paused={floorHidden || paused}
          pausedLabel={ui.schemaSuspended}
          {resetToken}
        />
      </div>
    {:else if def.type === 'html'}
      <div class="custom-html-body">
        {#if floorHidden || paused}
          <div class="custom-standby">
            <Code2 size={24} />
            <p>{ui.htmlSuspended}</p>
          </div>
        {:else if def.content}
          {#key iframeKey}
            <iframe
              srcdoc={htmlPolicy + def.content}
              title={def.title}
              loading="lazy"
              referrerpolicy="no-referrer"
              sandbox=""
              class="custom-sandbox-frame"
            ></iframe>
          {/key}
        {:else}
          <div class="custom-empty">
            <p>{ui.htmlEmpty}</p>
          </div>
        {/if}
      </div>
    {:else if def.type === 'embed'}
      <div class="custom-embed-body">
        {#if floorHidden || paused}
          <div class="custom-standby">
            <Globe2 size={24} />
            <p>{ui.webPaused}</p>
          </div>
        {:else if safeEmbedUrl}
          {#key iframeKey}
            <iframe
              src={safeEmbedUrl}
              title={def.title}
              loading="lazy"
              referrerpolicy="no-referrer"
              sandbox=""
              class="embed-frame"
            ></iframe>
          {/key}
        {:else if def.content}
          <button type="button" class="custom-empty" onclick={startEdit}>
            <p>{ui.webInvalid}</p>
          </button>
        {:else}
          <button type="button" class="custom-empty" onclick={startEdit}>
            <p>{ui.webEmpty}</p>
          </button>
        {/if}
      </div>
    {:else if def.type === 'image'}
      <div class="custom-image-body">
        {#if floorHidden || paused}
          <div class="custom-standby">
            <span>{ui.paused}</span>
          </div>
        {:else if safeImageUrl}
          <img
            src={safeImageUrl}
            referrerpolicy="no-referrer"
            alt={def.title}
            loading="lazy"
            decoding="async"
            class:contain={def.fit === 'contain'}
          />
        {:else}
          <button type="button" class="custom-empty" onclick={startEdit}>
            <ImageIcon size={28} />
            <p>{ui.imageEmpty}</p>
          </button>
        {/if}
      </div>
    {/if}
  </article>
{/if}

<style>
  .custom-widget {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 220px;
    gap: 8px;
    contain: content;
  }
  .custom-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .custom-header h3 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 550;
    color: var(--text);
  }
  .custom-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .icon-button {
    background: transparent;
    border: none;
    cursor: pointer;
    border-radius: var(--m3-shape-full, 9999px);
    padding: 6px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease);
  }
  .icon-button:hover {
    background: var(--surface-soft, rgba(255, 255, 255, 0.08));
    color: var(--text);
  }
  .icon-button.danger:hover {
    color: var(--danger, #ef4444);
  }
  .custom-editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    background: var(--m3-surface-container-low, rgba(255, 255, 255, 0.04));
    border-radius: var(--m3-shape-large, 18px);
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    font-size: 13px;
  }
  .custom-editor label {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .custom-editor span {
    color: var(--text-soft);
  }
  .custom-editor input,
  .custom-editor textarea {
    background: var(--surface, rgba(0, 0, 0, 0.2));
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
    border-radius: var(--m3-shape-medium, 14px);
    padding: 8px 12px;
    color: var(--text);
    font-size: 13px;
    outline: none;
  }
  .custom-editor textarea.code-font {
    font-family: ui-monospace, 'Cascadia Code', monospace;
    font-size: 12px;
  }
  .schema-edit-error {
    margin: 0;
    color: var(--danger);
    font-size: 11px;
    line-height: 1.45;
  }
  .custom-schema-body {
    flex: 1;
    min-height: 0;
  }
  .save-btn {
    align-self: flex-end;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 18px;
    border-radius: var(--m3-shape-full, 9999px);
    background: var(--accent);
    color: var(--accent-contrast, #fff);
    border: none;
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    box-shadow: none;
  }
  .save-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .custom-note-body {
    flex: 1;
    display: flex;
  }
  .custom-textarea {
    flex: 1;
    width: 100%;
    min-height: 160px;
    border: none;
    background: transparent;
    color: var(--text);
    resize: none;
    outline: none;
    font-family: inherit;
    font-size: 12px;
    line-height: 1.5;
  }
  .custom-html-body,
  .custom-embed-body,
  .custom-image-body {
    flex: 1;
    min-height: 180px;
    border-radius: var(--m3-shape-large, 18px);
    overflow: hidden;
    position: relative;
    background: var(--m3-surface-container-low, rgba(0, 0, 0, 0.15));
    border: 1px solid var(--m3-outline-variant, var(--border-soft));
  }
  .custom-sandbox-frame,
  .embed-frame {
    width: 100%;
    height: 100%;
    min-height: 180px;
    border: none;
    display: block;
    background: transparent;
  }
  .custom-image-body img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .custom-image-body img.contain {
    object-fit: contain;
  }
  .custom-standby {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--muted);
    font-size: 13px;
    text-align: center;
    padding: 16px;
  }
  .custom-empty {
    width: 100%;
    height: 100%;
    min-height: 140px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--muted);
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 16px;
    text-align: center;
    font-size: 13px;
  }
  .custom-empty:hover {
    color: var(--text);
  }
</style>
