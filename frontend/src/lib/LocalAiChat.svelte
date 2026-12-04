<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ArrowUp, Check, Cloud, Cpu, ImagePlus, X, ChevronDown, ExternalLink, Globe2, History, MessageSquare, Plus, Trash2 } from './icons';
  import { isTauriRuntime, openExternalURL } from './desktop-runtime';
  import type { Locale } from './i18n';
  import { chatError, chatText } from './local-ai.i18n';
  import { renderChatMarkdown } from './chat-markdown';
  import AiApiConfigForm from './AiApiConfigForm.svelte';
  import {
    ai,
    changeInstallation,
    clearSavedChats,
    deleteChat,
    deleteCurrentChat,
    isExternalApiActive,
    loadModels,
    openChat,
    saveAiApiConfig,
    selectModel,
    sendMessage,
    setSaveHistory,
    startNewChat,
    stopOperation,
    type ChatSession,
  } from './local-ai.svelte';

  let { locale }: { locale: Locale } = $props();
  const t = (key: Parameters<typeof chatText>[1]) => chatText(locale, key);
  const recommendedRam = { quick: '8', balanced: '16', smart: '16–32' };
  const native = isTauriRuntime();
  let panel = $state<'chat' | 'models' | 'chats'>('chat');
  let providerTab = $state<'local' | 'api'>('local');
  let webSearch = $state(false);
  let log = $state<HTMLDivElement>();
  let composer = $state<HTMLTextAreaElement>();
  const apiActive = $derived(isExternalApiActive());
  const model = $derived(ai.status?.models.find(m => m.id === ai.selected));
  const hasReadyProvider = $derived(apiActive || !!model);
  const activePanel = $derived(!hasReadyProvider ? 'models' : panel);
  const activeTitle = $derived(apiActive ? (ai.status?.api?.model || 'API') : (model?.name ?? ''));
  const busy = $derived(!!ai.operation);

  async function switchBackToLocalIfNeeded() {
    const api = ai.status?.api;
    if (api?.mode === 'api') {
      await saveAiApiConfig({
        mode: 'local',
        preset: api.preset,
        baseUrl: api.baseUrl,
        model: api.model,
      }).catch(() => {});
    }
  }

  let picker = $state<HTMLInputElement>();
  let attachment = $state<{ data: string; name: string }>();
  let preparing = $state(false);

  async function attach(file?: File) {
    if (!file || busy || preparing) return;
    preparing = true;
    ai.error = '';
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12_000_000) throw Error();
      const bitmap = await createImageBitmap(file);
      try {
        const ratio = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        attachment = { data: canvas.toDataURL('image/jpeg', 0.85), name: file.name };
      } finally { bitmap.close(); }
    } catch { ai.error = 'image'; }
    finally { preparing = false; if (picker) picker.value = ''; }
  }

  async function submit() {
    if (busy || preparing || (!ai.draft.trim() && !attachment)) return;
    if (await sendMessage(webSearch ? locale : undefined, locale, attachment, t('describe'))) {
      attachment = undefined;
      webSearch = false;
    }
  }

  function size(bytes: number) {
    const gb = bytes >= 1e9;
    const number = new Intl.NumberFormat(locale, {
      style: 'unit', unit: gb ? 'gigabyte' : 'megabyte', maximumFractionDigits: gb ? 2 : 0,
    });
    return number.format(bytes / (gb ? 1e9 : 1e6));
  }

  function chatMeta(chat: ChatSession) {
    if (!chat.updatedAt) return String(chat.messages.length);
    const sameDay = new Date(chat.updatedAt).toDateString() === new Date().toDateString();
    const when = new Intl.DateTimeFormat(locale, sameDay
      ? { hour: '2-digit', minute: '2-digit' }
      : { day: 'numeric', month: 'short' }).format(chat.updatedAt);
    return `${when} · ${chat.messages.length}`;
  }

  onMount(() => { if (native) void loadModels(); });

  $effect(() => {
    if (activePanel === 'chat' && ai.messages.length && log) log.scrollTop = log.scrollHeight;
  });
</script>

<article class="widget chat-widget">
  {#if !native}
    <p>{t('unavailable')}</p>
  {:else if !ai.status}
    {#if busy}
      <p role="status">{t('loading')}</p>
    {:else}
      <button class="action-btn" type="button" onclick={loadModels}>{t('retry')}</button>
    {/if}
  {:else}
    {#if hasReadyProvider}
      <header>
        <button class="model-trigger" type="button" aria-expanded={activePanel === 'models'}
          disabled={ai.operation === 'generate'} title={t('models')}
          onclick={() => {
            providerTab = apiActive ? 'api' : 'local';
            panel = activePanel === 'models' ? 'chat' : 'models';
          }}>
          {#if apiActive}
            <Cloud size={14} aria-hidden="true" />
            <span class="model-name">{activeTitle}</span>
            <small>{t('providerApi')}</small>
          {:else if model}
            <span class="model-name">{model.name}</span>
            <small>{t(model.id)}</small>
          {/if}
          <ChevronDown size={14} />
        </button>
        <div class="header-actions">
          <button class="ghost-btn" class:is-active={activePanel === 'chats'} type="button"
            title={t('chats')} aria-label={t('chats')} aria-expanded={activePanel === 'chats'}
            onclick={() => panel = activePanel === 'chats' ? 'chat' : 'chats'}>
            <History size={15} />
            {#if ai.chats.length}<span class="badge-count">{ai.chats.length}</span>{/if}
          </button>
          <button class="ghost-btn" type="button" title={t('fresh')} aria-label={t('fresh')}
            disabled={busy || (activePanel === 'chat' && !ai.messages.length)}
            onclick={async () => { startNewChat(); panel = 'chat'; await tick(); composer?.focus(); }}>
            <Plus size={15} />
          </button>
          {#if activePanel === 'chat' && ai.messages.length}
            <button class="ghost-btn danger-hover" type="button" title={t('deleteChat')} aria-label={t('deleteChat')}
              disabled={busy}
              onclick={async () => { deleteCurrentChat(); await tick(); composer?.focus(); }}>
              <Trash2 size={15} />
            </button>
          {/if}
        </div>
      </header>
    {/if}

    {#if activePanel === 'models'}
      <div class="subpanel">
        <div class="provider-tabs" role="tablist">
          {#if ai.status.supported}
            <button type="button" role="tab" aria-selected={providerTab === 'local'}
              class:active={providerTab === 'local'} onclick={() => (providerTab = 'local')}>
              <Cpu size={13} aria-hidden="true" /><span>{t('providerLocal')}</span>
            </button>
          {/if}
          <button type="button" role="tab" aria-selected={providerTab === 'api' || !ai.status.supported}
            class:active={providerTab === 'api' || !ai.status.supported} onclick={() => (providerTab = 'api')}>
            <Cloud size={13} aria-hidden="true" /><span>{t('apiTag')}</span>
          </button>
        </div>

        {#if providerTab === 'api' || !ai.status.supported}
          <AiApiConfigForm
            {locale}
            showModeToggle={false}
            forceApiMode={true}
            compact={true}
            onsaved={async () => { panel = 'chat'; await tick(); composer?.focus(); }}
          />
        {:else}
          {#if !model}<p>{t('choose')}</p>{/if}
          <ul class="model-list" aria-label={t('models')}>
            {#each ai.status.models as item (item.id)}
              {@const isRecommended = (ai.status.recommendedId ?? 'balanced') === item.id}
              <li class:current-row={!apiActive && item.id === ai.selected} class:recommended-row={isRecommended}>
                <div class="model-info">
                  <div class="model-title-line">
                    <strong>{t(item.id)}</strong>
                    {#if isRecommended}
                      <span class="hw-rec-badge">
                        {t('recommendedForPc')}{#if ai.status.totalRamGb} · {ai.status.totalRamGb} {t('ram')}{/if}
                      </span>
                    {/if}
                  </div>
                  <small>{item.name} · {size(item.bytes)}{item.installed ? ' · ' + t('installed') : ''}</small>
                  <small>{recommendedRam[item.id]} {t('ram')}</small>
                </div>
                <div class="model-actions">
                  {#if item.installed}
                    {#if !apiActive && item.id === ai.selected}<small class="selected-label">{t('active')}</small>
                    {:else}
                      <button class="action-btn subtle" type="button" disabled={busy}
                        onclick={async () => { await switchBackToLocalIfNeeded(); selectModel(item.id); panel = 'chat'; await tick(); composer?.focus(); }}>
                        {t('use')}
                      </button>
                    {/if}
                    <button class="ghost-btn danger-hover" type="button" disabled={busy} title={t('remove')}
                      aria-label={t('remove') + ' ' + item.name} onclick={() => changeInstallation(item.id, 'remove')}>
                      <Trash2 size={15} />
                    </button>
                  {:else if ai.operation === 'download' && ai.workingModel === item.id}
                    <button class="action-btn subtle" type="button" onclick={stopOperation}>{t('cancel')}</button>
                  {:else}
                    <button class="action-btn" type="button" disabled={busy}
                      onclick={async () => { if (await changeInstallation(item.id, 'download')) { await switchBackToLocalIfNeeded(); panel = 'chat'; await tick(); composer?.focus(); } }}>
                      {t('download')}
                    </button>
                  {/if}
                </div>
                {#if ai.operation === 'download' && ai.workingModel === item.id}
                  <div class="model-progress">
                    <progress aria-label={t('download') + ' ' + item.name}
                      value={ai.progress?.bytes} max={ai.progress?.total ?? 1}></progress>
                    {#if ai.progress}<small>{size(ai.progress.bytes)} / {size(ai.progress.total)}</small>{/if}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
          {#if ai.status.engineBytes > 0}
            <small class="subpanel-note">{t('engineSize')} · +{size(ai.status.engineBytes)}</small>
          {/if}
        {/if}
      </div>
    {:else if activePanel === 'chats'}
      <div class="subpanel">
        <div class="chats-bar">
          <button type="button" class="chip-toggle" aria-pressed={ai.saveHistory} disabled={busy}
            onclick={() => setSaveHistory(!ai.saveHistory)}>
            {#if ai.saveHistory}<Check size={14} />{/if}{t('saveChats')}
          </button>
          {#if ai.chats.length}
            <button type="button" class="link-btn clear-all" disabled={busy} onclick={clearSavedChats}>
              {t('clearChats')}
            </button>
          {/if}
        </div>
        {#if ai.chats.length}
          <ul class="chat-list" aria-label={t('chats')}>
            {#each ai.chats as chat (chat.id)}
              <li class:current-row={chat.id === ai.activeChatId}>
                <button type="button" class="chat-item" disabled={ai.operation === 'generate'}
                  onclick={async () => { openChat(chat.id); panel = 'chat'; await tick(); composer?.focus(); }}>
                  <span class="chat-title">{chat.title}</span>
                  <small>{chatMeta(chat)}</small>
                </button>
                <button type="button" class="ghost-btn danger-hover row-delete" title={t('deleteChat')}
                  aria-label={t('deleteChat') + ': ' + chat.title}
                  disabled={ai.operation === 'generate' && chat.id === ai.activeChatId}
                  onclick={() => deleteChat(chat.id)}>
                  <Trash2 size={15} />
                </button>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="empty-chats">{t('noChats')}</p>
        {/if}
      </div>
    {:else if hasReadyProvider}
      <div class="messages" role="log" aria-label={activeTitle} bind:this={log}>
        {#each ai.messages as m}
          {#if m.role === 'assistant'}
            <div class="message">
              <span class="sr-only">{activeTitle}:</span>
              <div class="answer">{@html renderChatMarkdown(m.content)}</div>
              {#if m.reply?.sources.length}
                <div class="sources" role="group" aria-label={t('sources')}>
                  {#each m.reply.sources as source (source.url)}
                    <button type="button" class="source-link" title={source.title}
                      onclick={() => openExternalURL(source.url)}>
                      <ExternalLink size={12} /><span>{source.title}</span>
                    </button>
                  {/each}
                </div>
              {:else if m.reply?.searchStatus}
                <small class="search-note">{t(m.reply.searchStatus)}</small>
              {/if}
            </div>
          {:else}
            <div class="message mine">
              <span class="sr-only">{t('you')}:</span>
              {#if m.imageName}<small>{m.imageName}</small>{/if}
              <div class="user-text">{m.content}</div>
            </div>
          {/if}
        {:else}
          <p class="empty"><MessageSquare size={18} />{t('start')}</p>
        {/each}
      </div>
      {#if ai.operation === 'generate'}
        <div class="waiting">
          <small role="status">{t(ai.searching ? 'searchWaiting' : apiActive ? 'waitingApi' : 'waiting')}</small>
          <button class="action-btn subtle" type="button" onclick={stopOperation}>{t('stop')}</button>
        </div>
      {/if}
      <form class="composer" onsubmit={(event) => { event.preventDefault(); submit(); }}>
        <input hidden type="file" bind:this={picker} accept="image/png,image/jpeg,image/webp" onchange={() => attach(picker?.files?.[0])} />
        {#if attachment}
          <div class="attachment"><img src={attachment.data} alt={attachment.name} /><span>{attachment.name}</span>
            <button class="ghost-btn" type="button" disabled={busy || preparing} aria-label={t('detach')} onclick={() => attachment = undefined}><X size={16} /></button>
          </div>
        {/if}
        <textarea rows="1" maxlength="2000" bind:this={composer} bind:value={ai.draft}
          aria-label={t('question')} placeholder={t('question')} readonly={busy}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              submit();
            }
          }}></textarea>
        <div class="composer-actions">
          <div class="composer-left">
            <button class="ghost-btn" type="button" disabled={busy || preparing} title={t('attach')} aria-label={t('attach')} onclick={() => picker?.click()}><ImagePlus size={16} /></button>
            <button type="button" class="chip-toggle" aria-pressed={webSearch} disabled={busy}
              title={t('searchHint')} onclick={() => webSearch = !webSearch}>
              <Globe2 size={14} />{t('webSearch')}
            </button>
            {#if !ai.saveHistory}<small class="temp-tag">{t('notSaved')}</small>{/if}
          </div>
          <button class="send-btn" type="submit" disabled={busy || preparing || (!attachment && !ai.draft.trim())} title={t('send')} aria-label={t('send')}>
            <ArrowUp size={16} />
          </button>
        </div>
      </form>
      {#if webSearch}<small class="search-hint">{t('searchHint')}</small>{/if}
    {/if}
  {/if}
  {#if ai.error}<p role="alert">{chatError(locale, ai.error)}</p>{/if}
</article>

<style>
  .attachment { display: flex; align-items: center; gap: 8px; }
  .attachment img { width: 56px; height: 48px; object-fit: contain; border-radius: 4px; }
  .attachment span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chat-widget {
    display: flex; flex-direction: column; gap: 8px;
    min-width: 0; height: 100%; box-sizing: border-box;
    font-size: calc(13px + var(--ui-text-offset, 0px));
  }
  header, .header-actions, .waiting, .model-actions, .chats-bar, .composer-left {
    display: flex; align-items: center; gap: 4px;
  }
  header { justify-content: space-between; gap: 8px; min-height: 32px; }
  .model-trigger {
    display: inline-flex; align-items: center; gap: 6px; min-width: 0;
    height: 32px; padding: 0 8px; border: 0; border-radius: 8px;
    background: transparent; color: var(--text); font: inherit; cursor: pointer;
    transition: background-color 150ms;
  }
  .model-trigger:hover:not(:disabled) { background: var(--surface-soft); }
  .model-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .model-name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .model-trigger small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ghost-btn {
    min-width: 32px; height: 32px; padding: 0 6px; gap: 4px;
    display: inline-flex; align-items: center; justify-content: center;
    border: 0; border-radius: 8px; background: transparent; color: var(--muted);
    font: inherit; cursor: pointer; transition: background-color 150ms, color 150ms;
  }
  .ghost-btn:hover:not(:disabled) { background: var(--surface-soft); color: var(--text); }
  .ghost-btn.danger-hover:hover:not(:disabled) { color: var(--danger); }
  .ghost-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .ghost-btn:disabled { opacity: 0.4; cursor: default; }
  .ghost-btn.is-active { background: var(--surface-soft); color: var(--text); }
  .badge-count { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--muted); }

  .action-btn {
    display: inline-flex; align-items: center; justify-content: center;
    height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 8px;
    background: var(--m3-primary-container); color: var(--m3-on-primary-container);
    font: inherit; font-size: 12px; font-weight: 500; white-space: nowrap; cursor: pointer;
    transition: background-color 150ms, border-color 150ms, opacity 150ms;
  }
  .action-btn:hover:not(:disabled) { opacity: 0.9; }
  .action-btn.subtle {
    background: transparent; color: var(--text-soft);
    border-color: var(--m3-outline-variant, var(--border));
  }
  .action-btn.subtle:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--text); opacity: 1;
  }
  .action-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .action-btn:disabled { opacity: 0.4; cursor: default; }

  .link-btn {
    height: 28px; padding: 0 6px; border: 0; border-radius: 6px;
    background: transparent; color: var(--muted); font: inherit; font-size: 12px;
    cursor: pointer; transition: color 150ms, background-color 150ms;
  }
  .link-btn:hover:not(:disabled) { color: var(--text); background: var(--surface-soft); }
  .link-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .link-btn:disabled { opacity: 0.4; cursor: default; }

  .waiting { gap: 8px; min-height: 32px; }
  .waiting small { flex: 1; }
  strong { font-weight: 500; }
  p { margin: 0; line-height: 1.45; color: var(--text-soft); }

  .subpanel { display: grid; align-content: start; gap: 8px; min-height: 0; flex: 1; overflow: auto; }
  .provider-tabs {
    display: inline-flex; align-self: flex-start; padding: 3px; gap: 3px;
    border-radius: 999px; background: var(--surface-soft);
  }
  .provider-tabs button {
    display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px;
    border: 0; border-radius: 999px; background: transparent; color: var(--text-soft);
    font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .provider-tabs button:hover:not(.active) { color: var(--text); }
  .provider-tabs button.active {
    background: var(--m3-primary-container); color: var(--m3-on-primary-container);
  }
  .provider-tabs button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .model-list, .chat-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .model-list li {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
    gap: 8px; padding: 10px 12px;
    border: 1px solid transparent; border-radius: 12px;
    transition: background-color 150ms;
  }
  .model-list li:not(.current-row):hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
  .model-info { display: grid; min-width: 0; gap: 2px; }
  .model-title-line { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .model-info strong { color: var(--text); }
  .hw-rec-badge {
    display: inline-flex; align-items: center;
    padding: 2px 8px; border-radius: 999px;
    background: var(--m3-primary-container); color: var(--m3-on-primary-container);
    font-size: 10.5px; font-weight: 600; line-height: 1.3;
  }
  .recommended-row:not(.current-row) {
    background: color-mix(in srgb, var(--m3-primary-container) 16%, transparent);
  }
  .model-actions { gap: 8px; flex-shrink: 0; }
  .selected-label { padding-inline: 4px; color: var(--muted); }
  .current-row {
    background: var(--surface-soft);
    border-color: var(--m3-outline-variant, var(--border)) !important;
  }
  .model-progress { display: grid; gap: 4px; flex-basis: 100%; }
  .model-progress progress { width: 100%; height: 6px; accent-color: var(--accent); }
  .subpanel-note { padding-inline: 4px; }

  .chats-bar {
    justify-content: space-between; gap: 8px;
    padding-bottom: 8px; border-bottom: 1px solid var(--m3-outline-variant, var(--border-soft));
  }
  .clear-all { color: var(--danger); }
  .clear-all:hover:not(:disabled) { color: var(--danger); }
  .chat-list li {
    display: flex; align-items: center; gap: 4px; padding: 2px 4px 2px 2px;
    border: 1px solid transparent; border-radius: 10px;
  }
  .chat-list li:hover { background: var(--surface-soft); }
  .chat-item {
    flex: 1; min-width: 0; display: grid; gap: 2px; padding: 6px 8px;
    border: 0; border-radius: 8px; background: transparent; color: var(--text);
    text-align: start; font: inherit; cursor: pointer;
  }
  .chat-item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .chat-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .row-delete { flex-shrink: 0; }
  .empty-chats { padding: 16px 4px; text-align: center; color: var(--muted); }

  .messages { min-height: 60px; flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-inline-end: 2px; }
  .empty { margin: auto; display: grid; justify-items: center; gap: 8px; text-align: center; color: var(--muted); }
  .message { min-width: 0; overflow-wrap: anywhere; line-height: 1.45; }
  .mine {
    align-self: flex-end; max-width: 88%; padding: 8px 12px;
    border-radius: 14px 14px 4px 14px; background: var(--surface-soft);
    color: var(--text);
  }
  .user-text { white-space: pre-wrap; }
  .answer { min-width: 0; color: var(--text); }
  .answer :global(.md-heading) {
    display: block; font-size: 1em; font-weight: 600; color: var(--text);
    margin: 10px 0 4px; line-height: 1.35;
  }
  .answer :global(.md-heading:first-child) { margin-top: 0; }
  .answer :global(p), .answer :global(pre), .answer :global(ul),
  .answer :global(ol), .answer :global(blockquote), .answer :global(table) { margin: 0 0 6px; }
  .answer :global(:last-child) { margin-bottom: 0; }
  .answer :global(strong) { font-weight: 600; color: var(--text); }
  .answer :global(hr) { border: 0; border-top: 1px solid var(--m3-outline-variant, var(--border-soft)); margin: 8px 0; }
  .answer :global(ul), .answer :global(ol) { padding-inline-start: 20px; }
  .answer :global(li + li) { margin-top: 2px; }
  .answer :global(blockquote) {
    border-inline-start: 2px solid var(--m3-outline-variant, var(--border-soft));
    padding-inline-start: 10px; color: var(--text-soft);
  }
  .answer :global(code) {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.9em;
    background: var(--surface-soft); border-radius: 4px; padding: 1px 4px;
  }
  .answer :global(pre) {
    background: var(--surface-soft); border-radius: 8px; padding: 8px 10px;
    overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .answer :global(pre code) { padding: 0; background: transparent; }
  .answer :global(table) { display: block; overflow-x: auto; max-width: 100%; border-collapse: collapse; }
  .answer :global(td), .answer :global(th) {
    border: 1px solid var(--m3-outline-variant, var(--border-soft)); padding: 4px 8px;
  }

  .sources {
    display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; padding-top: 8px;
    border-top: 1px solid var(--m3-outline-variant, var(--border-soft));
  }
  .source-link {
    display: inline-flex; align-items: center; gap: 4px; max-width: 100%;
    height: 24px; padding: 0 8px; border: 1px solid var(--m3-outline-variant, var(--border-soft));
    border-radius: 6px; background: transparent; color: var(--text-soft);
    font: inherit; font-size: 11px; cursor: pointer;
    transition: background-color 150ms, color 150ms;
  }
  .source-link:hover { background: var(--surface-soft); color: var(--text); }
  .source-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .source-link span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .source-link :global(svg) { flex-shrink: 0; }
  .search-note, .search-hint { display: block; margin-top: 4px; }
  .search-hint { padding-inline: 12px; margin-top: -4px; }
  small { color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }

  .composer {
    display: flex; flex-direction: column; gap: 8px;
    padding: 12px 12px 8px;
    background: var(--surface-soft);
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: 16px;
    transition: border-color 150ms;
  }
  .composer:has(textarea:focus-visible) { border-color: var(--accent); }
  .composer textarea {
    width: 100%; box-sizing: border-box; min-width: 0;
    border: 0; outline: 0; resize: none; padding: 0 2px;
    color: var(--text); background: transparent; font: inherit;
    line-height: 1.45; field-sizing: content; min-height: 22px; max-height: 112px;
  }
  .composer-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .composer-left { gap: 8px; min-width: 0; flex-wrap: wrap; }
  .temp-tag { white-space: nowrap; }
  .chip-toggle {
    display: inline-flex; align-items: center; gap: 6px;
    height: 32px; padding: 0 10px;
    border: 1px solid var(--m3-outline-variant, var(--border));
    border-radius: 8px; background: transparent;
    color: var(--text-soft); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
    transition: background-color 150ms, color 150ms, border-color 150ms;
  }
  .chip-toggle:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--text);
  }
  .chip-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .chip-toggle:disabled { opacity: 0.4; cursor: default; }
  .chip-toggle[aria-pressed='true'] {
    background: var(--m3-primary-container); color: var(--m3-on-primary-container); border-color: transparent;
  }
  .send-btn {
    width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; flex-shrink: 0;
    display: inline-grid; place-items: center;
    background: var(--accent); color: var(--accent-contrast); cursor: pointer;
    transition: background-color 150ms, opacity 150ms;
  }
  .send-btn:hover:not(:disabled) { background: var(--accent-hover, var(--accent)); }
  .send-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .send-btn:disabled { opacity: 0.35; cursor: default; }
  [role='alert'] { color: var(--danger); font-size: 12px; }
</style>
