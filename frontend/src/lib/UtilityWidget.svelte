<script lang="ts">
  import {
    ExternalLink,
    Link,
    Pause,
    Play,
    Plus,
    RotateCcw,
    Trash2,
  } from './icons';
  import type { Locale, Translator } from './i18n';
  import { createUtilityWidgetTranslator } from './utility-widgets.i18n';
  import {
    timerRemaining,
    widgetLinkURL,
    type UtilityWidgetData,
  } from './utility-widgets';

  let {
    widget,
    data = $bindable<UtilityWidgetData>(),
    locale,
    t,
    paused = false,
  }: {
    widget: 'timer' | 'links';
    data: UtilityWidgetData;
    locale: Locale;
    t: Translator;
    paused?: boolean;
  } = $props();
  const u = $derived(createUtilityWidgetTranslator(locale));
  let linkName = $state('');
  let linkURL = $state('');
  let error = $state(false);
  let linkComposer = $state<HTMLDetailsElement>();
  let clock = $state(Date.now());
  const remaining = $derived(timerRemaining(data.timer, clock));
  const time = $derived(
    `${Math.floor(remaining / 60)
      .toString()
      .padStart(2, '0')}:${(remaining % 60).toString().padStart(2, '0')}`
  );

  $effect(() => {
    if (widget !== 'timer' || paused || data.timer.endsAt === null) return;
    const tick = () => {
      const now = Date.now();
      clock = now;
      if (timerRemaining(data.timer, now) === 0)
        data.timer = { ...data.timer, endsAt: null, remaining: 0 };
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });

  function toggleTimer() {
    clock = Date.now();
    const seconds = timerRemaining(data.timer, clock);
    data.timer =
      data.timer.endsAt === null
        ? {
            ...data.timer,
            remaining: seconds || data.timer.minutes * 60,
            endsAt: clock + (seconds || data.timer.minutes * 60) * 1000,
          }
        : { ...data.timer, remaining: seconds, endsAt: null };
  }
  function resetTimer(minutes = data.timer.minutes) {
    const valid = Number.isFinite(minutes)
      ? Math.max(1, Math.min(180, Math.round(minutes)))
      : 25;
    data.timer = { minutes: valid, remaining: valid * 60, endsAt: null };
  }
  function addLink(event: SubmitEvent) {
    event.preventDefault();
    const url = widgetLinkURL(linkURL);
    if (!url || !linkName.trim()) {
      error = true;
      return;
    }
    if (data.links.length >= 12) return;
    data.links = [
      ...data.links,
      { id: crypto.randomUUID(), label: linkName.trim().slice(0, 60), url },
    ];
    linkName = linkURL = '';
    error = false;
    if (linkComposer) {
      linkComposer.open = false;
      linkComposer.querySelector('summary')?.focus();
    }
  }
</script>

<article class="widget utility-widget" class:links-widget={widget === 'links'}>
  {#if widget === 'timer'}
    <h3>{t('timerWidgetTitle')}</h3>
    <p class="widget-footnote">{u('timerHint')}</p>
    <div
      class="timer-display"
      role="timer"
      aria-label={t('timerWidgetTitle')}
      aria-live="off"
    >
      {time}
    </div>
    <p role="status" class="timer-status">{remaining === 0 ? u('done') : ''}</p>
    <label class="field"
      ><span>{u('minutes')}</span><input
        type="number"
        min="1"
        max="180"
        step="1"
        value={data.timer.minutes}
        onchange={(event) => resetTimer(event.currentTarget.valueAsNumber)}
      /></label
    >
    <div class="timer-actions">
      <button type="button" class="primary-button" onclick={toggleTimer}>
        {#if data.timer.endsAt === null}<Play size={15} />{u(
            'start'
          )}{:else}<Pause size={15} />{u('pause')}{/if}
      </button>
      <button
        type="button"
        class="secondary-button"
        onclick={() => resetTimer()}><RotateCcw size={15} />{u('reset')}</button
      >
    </div>
  {:else}
    {#if data.links.length < 12}
      <details class="link-composer" bind:this={linkComposer}>
        <summary><Plus size={16} />{u('add')}</summary>
        <form class="link-form" onsubmit={addLink}>
          <label class="field"
            ><span>{u('label')}</span><input
              bind:value={linkName}
              maxlength="60"
              required
            /></label
          >
          <label class="field"
            ><span>{u('url')}</span><input
              bind:value={linkURL}
              maxlength="2048"
              placeholder="https://…"
              inputmode="url"
              required
            /></label
          >
          {#if error}<p role="alert" class="link-error">
              {u('invalidLink')}
            </p>{/if}
          <button type="submit" class="primary-button"
            ><Plus size={16} />{u('add')}</button
          >
        </form>
      </details>
    {:else}
      <p class="widget-footnote">{u('linksLimit')}</p>
    {/if}
    {#if data.links.length}
      <ul aria-label={t('linksWidgetTitle')}>
        {#each data.links as link (link.id)}
          <li>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              title={link.url}
            >
              <Link size={16} />
              <span class="link-label">
                <strong>{link.label}</strong>
                <small>{new URL(link.url).host}</small>
              </span>
              <ExternalLink size={16} />
            </a>
            <button
              type="button"
              class="remove-link"
              aria-label={t('removeNamed', { name: link.label })}
              title={t('removeNamed', { name: link.label })}
              onclick={() =>
                (data = { ...data, links: data.links.filter((item) => item.id !== link.id) })}
              ><Trash2 size={16} /></button
            >
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty">{u('linksEmpty')}</p>
    {/if}
  {/if}
</article>

<style>
  .utility-widget {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .utility-widget h3,
  .utility-widget p {
    margin: 0;
  }
  .timer-display {
    text-align: center;
    font-size: clamp(36px, 5vw, 64px);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: -2px;
    color: var(--accent-dark);
    margin-top: 12px;
  }
  .timer-status {
    min-height: 18px;
    text-align: center;
    color: var(--accent-dark);
    font-size: 12px;
  }
  .timer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    background: var(--surface-soft);
  }
  li {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 4px;
    padding: 4px;
  }
  li + li {
    border-top: 1px solid var(--border-soft);
  }
  a {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 6px;
    color: var(--text);
    font-size: 13px;
    text-decoration: none;
  }
  a:hover {
    background: var(--surface);
  }
  a :global(svg) {
    flex: none;
    color: var(--muted);
  }
  .remove-link {
    display: grid;
    place-items: center;
    flex: 0 0 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: var(--m3-shape-full);
    color: var(--text-soft);
    background: var(--m3-surface-container);
    cursor: pointer;
  }
  .remove-link:hover { color: var(--danger); background: var(--m3-surface-container-highest); }
  .link-label {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 4px;
  }
  .link-label :is(strong, small) {
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .link-label strong {
    font-weight: 500;
  }
  .link-label small {
    font-size: 11px;
    color: var(--muted);
  }
  .links-widget {
    gap: 12px;
  }
  .link-composer summary {
    display: flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    cursor: pointer;
    color: var(--text);
  }
  .link-composer summary::-webkit-details-marker {
    display: none;
  }
  .link-composer summary:hover,
  .link-composer[open] summary {
    background: var(--surface-soft);
  }
  .empty {
    padding: 12px;
    border: 1px solid var(--border-soft);
    border-radius: 10px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
  }
  .link-form {
    margin-top: 12px;
  }
  .link-error {
    color: var(--danger);
    font-size: 12px;
    margin-bottom: 12px !important;
  }
  :is(input, button, a, summary):focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
</style>
