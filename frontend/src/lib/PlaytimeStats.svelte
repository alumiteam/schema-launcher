<script lang="ts">
  import {
    Clock3,
    CalendarDays,
    History,
    Trophy,
  } from './icons';
  import type { Instance } from './model';
  import type { Locale, Translator, TranslationKey } from './i18n';
  import { formatPlaytime } from './playtime';

  let {
    instance,
    locale,
    t,
    activeSessionId = '',
  }: {
    instance: Instance;
    locale: Locale;
    t: Translator;
    activeSessionId?: string;
  } = $props();

  const stats = $derived(instance.playtime);
  const totalSeconds = $derived(stats?.totalSeconds || 0);
  const sessions = $derived(stats?.recentSessions.slice(0, 8) || []);
  const playing = $derived(
    sessions.some((session) => session.id === activeSessionId)
  );
  const dateFormatter = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  );
  const shortDateFormatter = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  );
  const countFormatter = $derived(new Intl.NumberFormat(locale));
  const milestones: { seconds: number; title: TranslationKey }[] = [
    { seconds: 0, title: 'playtimeMilestoneNewcomer' },
    { seconds: 3600, title: 'playtimeMilestoneExplorer' },
    { seconds: 18000, title: 'playtimeMilestoneBuilder' },
    { seconds: 36000, title: 'playtimeMilestoneAdventurer' },
    { seconds: 90000, title: 'playtimeMilestoneTrailblazer' },
    { seconds: 180000, title: 'playtimeMilestoneVeteran' },
    { seconds: 360000, title: 'playtimeMilestoneLegend' },
  ];
  const milestone = $derived(
    [...milestones].reverse().find((item) => totalSeconds >= item.seconds)!
  );
  const nextMilestone = $derived(
    milestones.find((item) => item.seconds > totalSeconds)
  );

  function dateLabel(value?: string, short = false) {
    if (!value) return t('playtimeNeverPlayed');
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? t('playtimeNeverPlayed')
      : (short ? shortDateFormatter : dateFormatter).format(date);
  }
</script>

<section class="playtime-stats" aria-label={t('playtimeActivity')}>
  <div class="playtime-hero">
    <div class="hero-topline">
      <span class="eyebrow"><Clock3 size={15} />{t('playtimeTotal')}</span>
      {#if playing}<span class="playing-badge"
          ><i></i>{t('playtimePlaying')}</span
        >{/if}
    </div>
    <strong class="total-time">{formatPlaytime(totalSeconds, locale)}</strong>
    <p>{t('playtimeTotalHelp')}</p>
  </div>

  <div class="summary-grid">
    <div class="summary-card">
      <span><History size={15} />{t('playtimeSessions')}</span>
      <strong>{countFormatter.format(stats?.sessionCount || 0)}</strong>
    </div>
    <div class="summary-card">
      <span><Trophy size={15} />{t('playtimeLongest')}</span>
      <strong
        >{formatPlaytime(stats?.longestSessionSeconds || 0, locale)}</strong
      >
    </div>
    <div class="summary-card last-played">
      <span><CalendarDays size={15} />{t('playtimeLastPlayed')}</span>
      <strong title={dateLabel(stats?.lastPlayedAt)}
        >{dateLabel(stats?.lastPlayedAt, true)}</strong
      >
    </div>
  </div>

  {#if stats?.sessionCount}
    <div class="milestone-card">
      <div class="milestone-heading">
        <span class="milestone-icon"><Trophy size={21} /></span>
        <div>
          <span class="eyebrow">{t('playtimeMilestone')}</span>
          <strong>{t(milestone.title)}</strong>
        </div>
        {#if nextMilestone}<span class="milestone-target"
            >{formatPlaytime(nextMilestone.seconds, locale)}</span
          >{/if}
      </div>
      {#if nextMilestone}
        <progress
          value={totalSeconds}
          max={nextMilestone.seconds}
          aria-label={t('playtimeMilestoneProgress', {
            played: formatPlaytime(totalSeconds, locale),
            target: formatPlaytime(nextMilestone.seconds, locale),
          })}
        ></progress>
        <p>
          {t('playtimeMilestoneNext', {
            duration: formatPlaytime(
              nextMilestone.seconds - totalSeconds,
              locale
            ),
          })}
        </p>
      {:else}
        <p>{t('playtimeMilestoneComplete')}</p>
      {/if}
    </div>

    <div class="recent-heading">
      <h3>{t('playtimeRecent')}</h3>
      <p>{t('playtimeRecentHelp')}</p>
    </div>
    <ol class="session-list">
      {#each sessions as session (session.id)}
        <li class:current={session.id === activeSessionId}>
          <span class="session-icon"><Clock3 size={16} /></span>
          <div class="session-info">
            <time datetime={session.startedAt}
              >{dateLabel(session.startedAt)}</time
            >
            <span
              class:current-label={session.id === activeSessionId}
              title={!session.endedAt && session.id !== activeSessionId
                ? t('playtimeInterruptedHelp')
                : undefined}
              >{t(
                session.id === activeSessionId
                  ? 'playtimePlaying'
                  : !session.endedAt || session.endedReason === 'interrupted'
                    ? 'playtimeInterrupted'
                    : 'playtimeFinished'
              )}</span
            >
          </div>
          <strong>{formatPlaytime(session.durationSeconds, locale)}</strong>
        </li>
      {/each}
    </ol>
  {:else}
    <div class="playtime-empty">
      <span><History size={26} /></span>
      <h3>{t('playtimeEmpty')}</h3>
      <p>{t('playtimeEmptyHelp')}</p>
    </div>
  {/if}
  <p class="tracking-hint">{t('playtimeTrackingHint')}</p>
</section>

<style>
  .playtime-stats {
    display: grid;
    gap: 16px;
    min-width: 0;
    color: var(--text);
    container-type: inline-size;
    container-name: playtime-panel;
  }
  .tracking-hint {
    margin: 0;
    color: var(--muted);
    font-size: 10px;
    line-height: 1.6;
  }
  .playtime-hero {
    padding: 22px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--m3-surface-container-low, var(--surface-soft));
  }
  .hero-topline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 15px;
  }
  .eyebrow {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--text-soft);
    font-size: 11px;
    font-weight: 500;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .eyebrow :global(svg) {
    flex-shrink: 0;
  }
  .total-time {
    display: block;
    font-size: clamp(27px, 4vw, 38px);
    line-height: 1.2;
    letter-spacing: -0.04em;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .playtime-hero p {
    margin: 8px 0 0;
    color: var(--text-soft);
    font-size: 12px;
  }
  .playing-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border: 1px solid var(--accent-border);
    border-radius: 20px;
    background: var(--surface-floating);
    color: var(--accent-dark);
    font-size: 10px;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .playing-badge i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }
  .summary-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .summary-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
    padding: 15px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-floating-soft);
  }
  .summary-card > span {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-soft);
    font-size: 11px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .summary-card :global(svg) {
    flex-shrink: 0;
    color: var(--icon);
  }
  .summary-card strong {
    font-size: 17px;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .last-played strong {
    font-size: 13px;
  }
  .milestone-card {
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-floating-soft);
  }
  .milestone-heading {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .milestone-icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 39px;
    height: 39px;
    border: 1px solid var(--accent-border);
    border-radius: 10px;
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .milestone-heading > div {
    display: grid;
    gap: 5px;
    min-width: 0;
    flex: 1 1 140px;
  }
  .milestone-heading strong {
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .milestone-target {
    margin-left: auto;
    color: var(--text-soft);
    font-size: 11px;
    text-align: right;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  progress {
    display: block;
    width: 100%;
    height: 5px;
    margin-top: 16px;
    appearance: none;
    border: 0;
    border-radius: 9px;
    overflow: hidden;
    background: var(--border);
    accent-color: var(--accent);
  }
  progress::-webkit-progress-bar {
    border-radius: 9px;
    background: var(--border);
  }
  progress::-webkit-progress-value {
    border-radius: 9px;
    background: var(--accent);
  }
  progress::-moz-progress-bar {
    border-radius: 9px;
    background: var(--accent);
  }
  .milestone-card p {
    margin: 10px 0 0;
    color: var(--text-soft);
    font-size: 11px;
    line-height: 1.5;
  }
  .recent-heading {
    margin-top: 4px;
  }
  .recent-heading h3,
  .playtime-empty h3 {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
  }
  .recent-heading p {
    margin: 5px 0 0;
    color: var(--muted);
    font-size: 11px;
    line-height: 1.5;
  }
  .session-list {
    display: grid;
    gap: 7px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .session-list li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-floating-soft);
    flex-wrap: wrap;
  }
  .session-list li.current {
    border-color: var(--accent-border);
  }
  .session-icon {
    display: grid;
    place-items: center;
    width: 31px;
    height: 31px;
    flex-shrink: 0;
    border-radius: 8px;
    color: var(--icon);
    background: var(--surface-floating);
  }
  .current .session-icon {
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .session-info {
    display: grid;
    gap: 5px;
    min-width: 0;
    flex: 1 1 150px;
  }
  .session-info time {
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .session-info > span {
    color: var(--muted);
    font-size: 10px;
  }
  .session-info .current-label {
    color: var(--accent-dark);
  }
  .session-list li > strong {
    margin-left: auto;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    min-width: 0;
    max-width: 100%;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .playtime-empty {
    display: flex;
    align-items: center;
    flex-direction: column;
    padding: 28px 20px;
    border: 1px dashed var(--border);
    border-radius: 10px;
    text-align: center;
  }
  .playtime-empty > span {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    margin-bottom: 14px;
    border-radius: 14px;
    background: var(--accent-light);
    color: var(--accent-dark);
  }
  .playtime-empty p {
    max-width: 370px;
    margin: 8px 0 0;
    color: var(--text-soft);
    font-size: 12px;
    line-height: 1.65;
  }
  @media (max-width: 760px) {
    .playtime-hero {
      padding: 18px;
    }
    .summary-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .last-played {
      grid-column: 1 / -1;
      flex-direction: row;
      align-items: center;
    }
  }
  @media (max-width: 420px) {
    .summary-card {
      padding: 12px;
    }
    .milestone-target {
      display: none;
    }
    .session-icon {
      display: none;
    }
  }
  @container playtime-panel (max-width: 480px) {
    .summary-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .last-played {
      grid-column: 1 / -1;
      flex-direction: row;
      align-items: center;
    }
  }
  @container playtime-panel (max-width: 300px) {
    .summary-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .last-played {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>
