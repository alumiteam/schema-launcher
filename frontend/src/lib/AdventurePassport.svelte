<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import {
    BookOpen,
    Fingerprint,
    Map,
    Package,
    RefreshCw,
    LoaderCircle,
    Plus,
    ArrowRight,
    History,
    Feather,
    Archive,
    AlertCircle,
    ChevronDown,
    Check,
    VersionFile,
  } from './icons';
  import { getInstanceRoot, type Instance, type Settings } from './model';
  import type { NativeApp } from './native';
  import type { Locale } from './i18n';
  import { createAdventurePassportTranslator } from './adventure-passport.i18n';
  import type { AdventurePassportTranslationKey } from './adventure-passport.messages';
  import {
    adventureEmblem,
    adventureLoaderName,
    compareAdventureSnapshots,
    limitAdventureNote,
    type AdventurePassport as Passport,
    type AdventurePassportRequest,
    type AdventureChapterRequest,
    type AdventureWorld,
  } from './adventure-passport';

  let {
    instance,
    settings,
    native,
    locale,
    running = false,
    onnotify,
    onworlds,
  }: {
    instance: Instance;
    settings: Settings;
    native?: NativeApp;
    locale: Locale;
    running?: boolean;
    onnotify: (message: string, error?: boolean) => void;
    onworlds?: () => void;
  } = $props();

  type PassportNative = NativeApp & {
    GetAdventurePassport?: (
      request: AdventurePassportRequest
    ) => Promise<Passport>;
    CaptureAdventureChapter?: (
      request: AdventureChapterRequest
    ) => Promise<Passport>;
  };
  const desktop = $derived(native as PassportNative | undefined);
  const t = $derived(createAdventurePassportTranslator(locale));
  const uid = $props.id();
  const request = $derived<AdventurePassportRequest>({
    instanceId:
      instance.installation || instance.rootDirectory || !settings.mainClass
        ? instance.id
        : '',
    identityId: instance.id,
    gameDirectory: getInstanceRoot(instance, settings.gameDirectory),
    gameVersion: instance.version,
    loader: instance.loader,
    loaderVersion: instance.loaderVersion || '',
  });
  const supported = $derived(
    !!desktop?.GetAdventurePassport && !!desktop?.CaptureAdventureChapter
  );
  const dateFormatter = $derived(
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  );
  const numberFormatter = $derived(new Intl.NumberFormat(locale));
  let passport = $state<Passport | null>(null);
  let selectedId = $state('');
  let note = $state('');
  let loading = $state(false);
  let recording = $state(false);
  let error = $state('');
  let feedback = $state('');
  let listLimits = $state<Record<string, number>>({});
  let worldLimit = $state(4);
  let captureFeedback = $state('');
  let captureError = $state('');
  let alive = true;
  let revision = 0;
  let contextRevision = 0;
  let activeContext: { key: string; native?: PassportNative } | undefined;

  // Native history is already newest first, including sub-millisecond timestamps.
  const chapters = $derived([...(passport?.chapters ?? [])].reverse());
  const selected = $derived(
    chapters.find((chapter) => chapter.id === selectedId) ??
      chapters[chapters.length - 1]
  );
  const comparison = $derived(
    selected && passport
      ? compareAdventureSnapshots(selected.snapshot, passport.current)
      : null
  );
  const emblem = $derived(adventureEmblem(passport?.current.fingerprint ?? ''));
  const worlds = $derived(passport?.worlds ?? []);
  const worldsAvailable = $derived(
    !passport?.warnings.some((warning) => /worldsUnavailable/i.test(warning))
  );
  const shownWorlds = $derived(worlds.slice(0, worldLimit));
  const configurationChanges = $derived(
    comparison && selected && passport
      ? [
          {
            key: 'versionChanged' as const,
            changed: comparison.gameVersionChanged,
            before: selected.snapshot.gameVersion,
            after: passport.current.gameVersion,
          },
          {
            key: 'loaderChanged' as const,
            changed: comparison.loaderChanged,
            before: adventureLoaderName(selected.snapshot.loader, t('vanilla')),
            after: adventureLoaderName(passport.current.loader, t('vanilla')),
          },
          {
            key: 'loaderVersionChanged' as const,
            changed: comparison.loaderVersionChanged,
            before: selected.snapshot.loaderVersion,
            after: passport.current.loaderVersion,
          },
        ].filter((item) => item.changed)
      : []
  );
  const differenceGroups = $derived(
    comparison
      ? [
          {
            id: 'added',
            title: 'modsAdded' as const,
            tone: 'added',
            items: comparison.added.map((mod) => ({
              name: mod.displayName || mod.fileName,
              fileName: mod.fileName,
              detail: [
                mod.version || t('unknownVersion'),
                !mod.enabled ? t('disabled') : '',
              ]
                .filter(Boolean)
                .join(' · '),
            })),
          },
          {
            id: 'removed',
            title: 'modsRemoved' as const,
            tone: 'removed',
            items: comparison.removed.map((mod) => ({
              name: mod.displayName || mod.fileName,
              fileName: mod.fileName,
              detail: [
                mod.version || t('unknownVersion'),
                !mod.enabled ? t('disabled') : '',
              ]
                .filter(Boolean)
                .join(' · '),
            })),
          },
          {
            id: 'changed',
            title: 'modsChanged' as const,
            tone: 'changed',
            items: comparison.changed.map((change) => ({
              name: change.after.displayName || change.after.fileName,
              fileName: change.after.fileName,
              detail: [
                change.versionChanged
                  ? `${change.before.version || t('unknownVersion')} → ${change.after.version || t('unknownVersion')}`
                  : '',
                change.enabledChanged
                  ? t(change.after.enabled ? 'enabled' : 'disabled')
                  : '',
                change.contentChanged && !change.versionChanged
                  ? t('contentChanged')
                  : '',
                change.fileRenamed && !change.versionChanged
                  ? t('fileRenamed')
                  : '',
              ]
                .filter(Boolean)
                .join(' · '),
            })),
          },
        ]
      : []
  );

  $effect(() => {
    const currentRequest = request,
      currentNative = desktop;
    untrack(() => {
      contextRevision++;
      activeContext = {
        key: requestKey(currentRequest),
        native: currentNative,
      };
      passport = null;
      selectedId = '';
      note = '';
      listLimits = {};
      worldLimit = 4;
      captureFeedback = '';
      captureError = '';
      error = '';
      feedback = '';
      recording = false;
      void refresh(currentRequest, currentNative);
    });
  });

  onDestroy(() => {
    alive = false;
    revision++;
    contextRevision++;
  });

  function requestKey(value: AdventurePassportRequest) {
    return JSON.stringify(value);
  }
  function isCurrent(context: number, ticket: number) {
    return (
      alive &&
      context === contextRevision &&
      ticket === revision &&
      activeContext?.key === requestKey(request) &&
      activeContext?.native === desktop
    );
  }
  function accept(result: Passport) {
    passport = result;
    const newest = result.chapters[0];
    if (!result.chapters.some((chapter) => chapter.id === selectedId))
      selectedId = newest?.id ?? '';
  }
  async function refresh(currentRequest = request, currentNative = desktop) {
    const ticket = ++revision,
      context = contextRevision;
    if (!currentNative?.GetAdventurePassport) {
      loading = false;
      return;
    }
    loading = true;
    error = '';
    feedback = '';
    captureFeedback = '';
    captureError = '';
    try {
      const result = await currentNative.GetAdventurePassport(currentRequest);
      if (isCurrent(context, ticket)) accept(result);
    } catch {
      if (isCurrent(context, ticket)) error = t('error');
    } finally {
      if (isCurrent(context, ticket)) loading = false;
    }
  }
  async function recordChapter() {
    if (!desktop?.CaptureAdventureChapter || loading || recording) return;
    const currentRequest = request,
      currentNative = desktop;
    const ticket = ++revision,
      context = contextRevision;
    recording = true;
    error = '';
    feedback = '';
    captureFeedback = '';
    captureError = '';
    try {
      const result = await currentNative.CaptureAdventureChapter({
        ...currentRequest,
        note: limitAdventureNote(note).trim(),
      });
      if (!isCurrent(context, ticket)) return;
      accept(result);
      selectedId = result.chapters[0]?.id ?? '';
      note = '';
      feedback = t('recorded');
      captureFeedback = feedback;
      onnotify(feedback);
    } catch {
      if (isCurrent(context, ticket)) {
        error = t('captureError');
        captureError = error;
        onnotify(error, true);
      }
    } finally {
      if (isCurrent(context, ticket)) recording = false;
    }
  }
  function dateLabel(value: string) {
    const date = new Date(value);
    return !value || Number.isNaN(date.getTime())
      ? t('unknownDate')
      : dateFormatter.format(date);
  }
  function backupKey(world: AdventureWorld): AdventurePassportTranslationKey {
    return {
      none: 'backupNone',
      current: 'backupCurrent',
      stale: 'backupStale',
      unknown: 'backupUnknown',
    }[world.backupState] as AdventurePassportTranslationKey;
  }
  function warningKey(warning: string): AdventurePassportTranslationKey {
    if (/worldsUnavailable/i.test(warning)) return 'worldsWarning';
    if (/backup/i.test(warning)) return 'backupWarning';
    if (/mod|inventory/i.test(warning)) return 'inventoryWarning';
    return 'historyWarning';
  }
  function updateNote(event: Event) {
    const input = event.currentTarget as HTMLTextAreaElement;
    note = limitAdventureNote(input.value);
    input.value = note;
  }
</script>

<section class="adventure-passport" aria-label={t('title')}>
  <header class="passport-heading">
    <div>
      <span class="eyebrow"><BookOpen size={15} />SCHEMA / {t('title')}</span>
      <h3>{t('intro')}</h3>
    </div>
    <button
      class="icon-button"
      onclick={() => refresh()}
      disabled={!supported || loading || recording}
      title={t('refresh')}
      aria-label={t('refresh')}
      ><RefreshCw size={16} class={loading ? 'spin' : ''} /></button
    >
  </header>

  {#if !supported}
    <div class="empty-state">
      <BookOpen size={28} />
      <p>{t('desktopOnly')}</p>
    </div>
  {:else if loading && !passport}
    <div class="empty-state" role="status">
      <LoaderCircle size={24} class="spin" />
      <p>{t('loading')}</p>
    </div>
  {/if}
  {#if error}<p class="passport-notice error" role="alert">
      <AlertCircle size={16} />{error}
    </p>{/if}
  {#if feedback}<p class="passport-notice success" role="status">
      <Check size={16} />{feedback}
    </p>{/if}

  {#if passport}
    {#each [...new Set(passport.warnings.map(warningKey))] as key}<p
        class="passport-notice"
      >
        <AlertCircle size={16} />{t(key)}
      </p>{/each}
    <div class="passport-cover">
      <div class="build-emblem" style={`--seal-hue:${emblem.hue}`}>
        <svg viewBox="0 0 128 128" role="img" aria-label={t('identity')}>
          <rect
            x="3"
            y="3"
            width="122"
            height="122"
            rx="22"
            class="seal-frame"
          />
          <path
            d="M17 26v-9h9M102 17h9v9M111 102v9h-9M26 111h-9v-9"
            class="seal-corners"
            fill="none"
          />
          {#each emblem.cells as cell}<rect
              x={cell.x}
              y={cell.y}
              width="6"
              height="6"
              rx="0.8"
              class={`seal-pixel tone-${cell.tone}`}
            />{/each}
          <path d="M48 112h32" class="seal-corners" />
        </svg>
        <code>{emblem.code || '—'}</code>
      </div>
      <div class="cover-copy">
        <span class="eyebrow"><Fingerprint size={14} />{t('identity')}</span>
        <h4>{instance.name}</h4>
        <div class="setup-tags" aria-label={t('configuration')}>
          <span
            >Minecraft {passport.current.gameVersion ||
              t('unknownVersion')}</span
          ><span
            >{adventureLoaderName(passport.current.loader, t('vanilla')) ||
              t('vanilla')}{passport.current.loaderVersion
              ? ` ${passport.current.loaderVersion}`
              : ''}</span
          >
        </div>
        <p class="identity-help">{t('identityHelp')}</p>
      </div>
      <div class="passport-stats">
        <div>
          <Package size={15} /><strong
            >{numberFormatter.format(passport.current.mods.length)}</strong
          ><span>{t('modCount')}</span>
        </div>
        <div>
          <Map size={15} /><strong
            >{numberFormatter.format(worlds.length)}</strong
          ><span>{t('worldCount')}</span>
        </div>
        <div>
          <History size={15} /><strong
            >{numberFormatter.format(chapters.length)}</strong
          ><span>{t('observedChapters')}</span>
        </div>
      </div>
    </div>

    <section class="world-section" aria-labelledby={`${uid}-worlds`}>
      <div class="section-heading">
        <div>
          <h4 id={`${uid}-worlds`}>{t('worldsTitle')}</h4>
          <p>{t('worldsHelp')}</p>
        </div>
        {#if onworlds}<button class="text-button" onclick={onworlds}
            ><Archive size={14} />{t('manageWorlds')}<ArrowRight
              size={13}
            /></button
          >{/if}
      </div>
      {#if worlds.length}
        <div class="world-grid">
          {#each shownWorlds as world (world.folderName)}<article
              class="passport-world"
            >
              <div class="world-top">
                <span class="world-symbol"><Map size={18} /></span>
                <div>
                  <strong title={world.name}>{world.name}</strong><small
                    >{t('modifiedAt', {
                      date: dateLabel(world.modifiedAt),
                    })}</small
                  >
                </div>
              </div>
              <span class={`backup-badge backup-${world.backupState}`}
                ><span class="status-dot"></span><span
                  >{t(backupKey(world))}</span
                ></span
              >
              {#if world.latestBackupAt}<small class="backup-date"
                  >{t('latestBackup', {
                    date: dateLabel(world.latestBackupAt),
                  })}</small
                >{/if}
            </article>{/each}
        </div>
        {#if worlds.length > worldLimit}<button
            class="show-more"
            onclick={() => (worldLimit += 25)}
            ><ChevronDown size={14} />{t('showMore', {
              count: numberFormatter.format(
                Math.min(25, worlds.length - worldLimit)
              ),
            })}</button
          >{:else if worldLimit > 4}<button
            class="show-more"
            onclick={() => (worldLimit = 4)}
            ><ChevronDown size={14} class="flipped" />{t('showLess')}</button
          >{/if}
      {:else if !worldsAvailable}<div class="world-empty">
          <AlertCircle size={20} />
          <p>{t('worldsWarning')}</p>
        </div>
      {:else}<div class="world-empty">
          <Map size={20} />
          <div>
            <strong>{t('noWorlds')}</strong>
            <p>{t('noWorldsHelp')}</p>
          </div>
        </div>{/if}
    </section>

    <div class="history-layout">
      <section class="chapter-section" aria-labelledby={`${uid}-chapters`}>
        <div class="section-heading">
          <div>
            <h4 id={`${uid}-chapters`}>{t('timelineTitle')}</h4>
            <p>{t('timelineHelp')}</p>
          </div>
        </div>
        {#if chapters.length}
          <ol class="chapter-list">
            {#each [...chapters].reverse() as chapter (chapter.id)}
              <li class:selected={selected?.id === chapter.id}>
                <button
                  class="chapter-button"
                  aria-pressed={selected?.id === chapter.id}
                  onclick={() => {
                    selectedId = chapter.id;
                    listLimits = {};
                  }}
                >
                  <span class="chapter-marker"><BookOpen size={14} /></span
                  ><span class="chapter-copy"
                    ><strong
                      >{chapter.createdAt === passport.firstObservedAt
                        ? t('firstObserved')
                        : t('chapter', {
                            number: numberFormatter.format(
                              chapters.indexOf(chapter) + 1
                            ),
                          })}</strong
                    ><time datetime={chapter.createdAt}
                      >{dateLabel(chapter.createdAt)}</time
                    >{#if chapter.note}<span class="chapter-note"
                        >{chapter.note}</span
                      >{/if}<span class="chapter-version"
                      >{chapter.snapshot.gameVersion} · {adventureLoaderName(
                        chapter.snapshot.loader,
                        t('vanilla')
                      )}</span
                    ></span
                  >
                  {#if selected?.id === chapter.id}<span class="selected-mark"
                      ><Check size={14} /></span
                    >{/if}
                </button>
              </li>
            {/each}
          </ol>
          {#if passport.firstObservedAt}<p class="history-origin">
              <History size={12} /><span
                >{t('firstObservedHelp')}
                <time datetime={passport.firstObservedAt}
                  >{dateLabel(passport.firstObservedAt)}</time
                ></span
              >
            </p>{/if}
        {:else}<div class="chapter-empty">
            <Feather size={26} /><strong>{t('noChapters')}</strong>
            <p>{t('noChaptersHelp')}</p>
          </div>{/if}
        <div class="chapter-composer">
          <label for={`${uid}-note`}>{t('noteLabel')}</label>
          <textarea
            id={`${uid}-note`}
            rows="3"
            value={note}
            oninput={updateNote}
            placeholder={t('notePlaceholder')}
            disabled={recording}></textarea>
          <div class="composer-actions">
            <small>{numberFormatter.format([...note].length)} / 240</small
            ><button
              class="record-button"
              onclick={recordChapter}
              disabled={loading || recording}
              >{#if recording}<LoaderCircle
                  size={15}
                  class="spin"
                />{:else}<Plus size={15} />{/if}{t(
                recording
                  ? 'recording'
                  : chapters.length
                    ? 'record'
                    : 'recordFirst'
              )}</button
            >
          </div>
          {#if captureFeedback}<p class="composer-feedback" role="status">
              <Check size={13} />{captureFeedback}
            </p>{/if}
          {#if captureError}<p class="composer-feedback error" role="alert">
              <AlertCircle size={13} />{captureError}
            </p>{/if}
          <p>{t('noteHelp')}</p>
          <p>
            {t('retention', {
              count: numberFormatter.format(passport.maxChapters),
            })}
          </p>
          {#if running}<p class="running-hint">{t('runningHint')}</p>{/if}
        </div>
      </section>

      <section class="comparison-section" aria-labelledby={`${uid}-comparison`}>
        <div class="section-heading">
          <div>
            <h4 id={`${uid}-comparison`}>{t('compareTitle')}</h4>
            {#if selected}<p>
                {t('comparedWith', { date: dateLabel(selected.createdAt) })}
              </p>{/if}
          </div>
        </div>
        {#if !comparison}<div class="comparison-empty">
            <VersionFile size={25} />
            <p>{t('noBaseline')}</p>
          </div>
        {:else if !comparison.hasChanges}<div
            class="comparison-empty unchanged"
          >
            <Fingerprint size={26} /><strong>{t('noChanges')}</strong>
            <p>{t('noChangesHelp')}</p>
          </div>
        {:else}
          {#if configurationChanges.length}<div class="configuration-diff">
              {#each configurationChanges as change}<div>
                  <span>{t(change.key)}</span><strong
                    ><s>{change.before || '—'}</s><ArrowRight size={12} /><span
                      >{change.after || '—'}</span
                    ></strong
                  >
                </div>{/each}
            </div>{/if}
          {#each differenceGroups.filter((group) => group.items.length) as group}
            <div class={`mod-diff-group ${group.tone}`}>
              <h5>
                <span class="status-dot"></span><span class="diff-title"
                  >{t(group.title)}</span
                ><span class="diff-count"
                  >{numberFormatter.format(group.items.length)}</span
                >
              </h5>
              <ul>
                {#each group.items.slice(0, listLimits[group.id] ?? 5) as item, index (`${item.fileName}-${index}`)}<li
                  >
                    <strong title={item.fileName}>{item.name}</strong><span
                      >{item.detail}</span
                    >
                  </li>{/each}
              </ul>
              {#if group.items.length > (listLimits[group.id] ?? 5)}<button
                  class="show-more"
                  onclick={() =>
                    (listLimits[group.id] = (listLimits[group.id] ?? 5) + 25)}
                  ><ChevronDown size={13} />{t('showMore', {
                    count: numberFormatter.format(
                      Math.min(
                        25,
                        group.items.length - (listLimits[group.id] ?? 5)
                      )
                    ),
                  })}</button
                >{/if}
            </div>
          {/each}
        {/if}
      </section>
    </div>
  {/if}
</section>

<style>
  .adventure-passport {
    display: grid;
    gap: 20px;
    min-width: 0;
    color: var(--text);
    container-type: inline-size;
    container-name: passport;
    overflow-wrap: anywhere;
  }
  .passport-heading,
  .section-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }
  .passport-heading > div,
  .section-heading > div {
    min-width: 0;
  }
  .passport-heading {
    align-items: start;
  }
  .passport-heading > div {
    flex: 1;
  }
  h3,
  h4,
  h5,
  p {
    margin: 0;
  }
  h3 {
    margin-top: 9px;
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.04em;
    line-height: 1.35;
  }
  h4 {
    font-size: 14px;
    font-weight: 650;
    line-height: 1.4;
  }
  p {
    font-size: 11px;
    line-height: 1.6;
    color: var(--muted);
  }
  .eyebrow {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--accent-dark);
    letter-spacing: 0.01em;
  }
  .icon-button {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-soft);
    color: var(--text-soft);
  }
  button {
    cursor: pointer;
    font: inherit;
  }
  button:disabled {
    cursor: default;
    opacity: 0.5;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  button :global(svg),
  .passport-notice :global(svg),
  .eyebrow :global(svg) {
    flex-shrink: 0;
  }
  .passport-cover {
    display: grid;
    grid-template-columns: 118px minmax(0, 1fr);
    gap: 20px;
    padding: 22px;
    border: 1px solid var(--border);
    border-radius: 15px;
    background: var(--m3-surface-container-low, var(--surface-soft));
    overflow: hidden;
  }
  .build-emblem {
    width: 118px;
    align-self: start;
  }
  .build-emblem svg {
    display: block;
    width: 100%;
    border-radius: 23px;
    background: hsl(var(--seal-hue) 23% 15%);
  }
  .seal-frame {
    fill: none;
    stroke: hsl(var(--seal-hue) 24% 36%);
    stroke-width: 1;
  }
  .seal-corners {
    stroke: hsl(var(--seal-hue) 42% 64%);
    stroke-width: 1.5;
  }
  .tone-0 {
    fill: hsl(var(--seal-hue) 37% 37%);
  }
  .tone-1 {
    fill: hsl(var(--seal-hue) 40% 60%);
  }
  .tone-2 {
    fill: hsl(var(--seal-hue) 50% 80%);
  }
  .build-emblem code {
    display: block;
    margin-top: 9px;
    text-align: center;
    font-size: 11px;
    font-family: ui-monospace, 'SFMono-Regular', 'Cascadia Mono', Consolas, 'Liberation Mono', monospace;
    letter-spacing: 0.06em;
    color: var(--accent-dark);
  }
  .cover-copy {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    justify-content: center;
  }
  .cover-copy h4 {
    font-size: 23px;
    letter-spacing: -0.045em;
    overflow-wrap: anywhere;
  }
  .setup-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .setup-tags span {
    min-width: 0;
    max-width: 100%;
    padding: 4px 7px;
    border: 1px solid var(--accent-border);
    border-radius: 5px;
    font-size: 10px;
    color: var(--text-soft);
    background: var(--surface-floating-soft);
    overflow-wrap: anywhere;
  }
  .identity-help {
    max-width: 620px;
    font-size: 10px;
  }
  .passport-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    grid-column: 1 / -1;
    padding-top: 16px;
    border-top: 1px solid var(--accent-border);
  }
  .passport-stats > div {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    gap: 3px 6px;
    min-width: 0;
    align-items: start;
  }
  .passport-stats :global(svg) {
    color: var(--accent-dark);
    margin-top: 3px;
  }
  .passport-stats strong {
    font-size: 18px;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }
  .passport-stats span {
    grid-column: 2;
    color: var(--muted);
    font-size: 10px;
    overflow-wrap: anywhere;
  }
  .section-heading {
    align-items: start;
    flex-wrap: wrap;
  }
  .section-heading > div {
    flex: 1 1 240px;
  }
  .section-heading p {
    margin-top: 5px;
    font-size: 10px;
  }
  .text-button {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 0;
    border: 0;
    color: var(--accent-dark);
    background: transparent;
    font-size: 10px;
    font-weight: 600;
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
    white-space: normal;
  }
  .text-button :global(svg) {
    flex-shrink: 0;
  }
  .world-section,
  .chapter-section,
  .comparison-section {
    display: grid;
    align-content: start;
    gap: 13px;
    min-width: 0;
  }
  .world-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 9px;
  }
  .passport-world {
    display: flex;
    flex-direction: column;
    align-items: start;
    gap: 10px;
    min-width: 0;
    padding: 13px;
    border: 1px solid var(--border);
    background: var(--surface-floating-soft);
    border-radius: 10px;
  }
  .world-top {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-width: 0;
  }
  .world-top > div {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 5px;
  }
  .world-top strong {
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .world-top small,
  .backup-date {
    font-size: 9px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .world-symbol {
    display: grid;
    place-items: center;
    width: 35px;
    height: 35px;
    flex-shrink: 0;
    border-radius: 8px;
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .backup-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border-radius: 5px;
    padding: 4px 6px;
    font-size: 9px;
    line-height: 1.4;
    color: var(--text-soft);
    background: var(--surface-soft);
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .backup-badge > span:last-child {
    min-width: 0;
  }
  .status-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }
  .backup-current {
    color: var(--accent-dark);
    background: var(--accent-light);
  }
  .backup-stale,
  .backup-none {
    color: var(--text-soft);
  }
  .backup-stale .status-dot,
  .backup-none .status-dot {
    background: #c39650;
  }
  .world-empty {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 17px;
    border: 1px dashed var(--border);
    border-radius: 10px;
    color: var(--muted);
  }
  .world-empty > div {
    min-width: 0;
  }
  .world-empty :global(svg) {
    flex-shrink: 0;
  }
  .world-empty strong {
    font-size: 12px;
    color: var(--text-soft);
  }
  .world-empty p {
    margin-top: 5px;
  }
  .history-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 22px;
    align-items: start;
  }
  .chapter-list {
    list-style: none;
    padding: 3px;
    margin: 0;
    display: grid;
    gap: 6px;
    max-height: 400px;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }
  .chapter-list li {
    min-width: 0;
  }
  .chapter-button {
    position: relative;
    display: grid;
    grid-template-columns: 27px minmax(0, 1fr) 14px;
    align-items: start;
    gap: 9px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 9px;
    width: 100%;
    text-align: left;
    background: var(--surface-floating-soft);
    color: var(--text);
    min-width: 0;
  }
  .selected .chapter-button {
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .chapter-button:focus-visible {
    outline-offset: 1px;
  }
  .chapter-marker {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 27px;
    height: 27px;
    border-radius: 7px;
    color: var(--accent-dark);
    background: var(--surface-soft);
  }
  .chapter-copy {
    display: grid;
    gap: 4px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .chapter-copy strong {
    font-size: 11px;
    font-weight: 600;
  }
  .chapter-copy time,
  .chapter-version {
    color: var(--muted);
    font-size: 9px;
    line-height: 1.45;
  }
  .chapter-note {
    font-size: 11px;
    color: var(--text-soft);
    line-height: 1.55;
    white-space: pre-wrap;
  }
  .selected-mark {
    justify-self: end;
    color: var(--accent-dark);
  }
  .history-origin {
    display: flex;
    gap: 6px;
    font-size: 9px;
  }
  .history-origin > span {
    min-width: 0;
  }
  .history-origin :global(svg) {
    flex-shrink: 0;
    margin-top: 2px;
  }
  .chapter-empty,
  .comparison-empty {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 9px;
    text-align: center;
    padding: 26px 18px;
    min-height: 150px;
    border: 1px dashed var(--border);
    border-radius: 10px;
    color: var(--muted);
  }
  .chapter-empty strong,
  .comparison-empty strong {
    font-size: 12px;
    color: var(--text-soft);
  }
  .unchanged {
    background: var(--surface-floating-soft);
    border-style: solid;
  }
  .unchanged :global(svg) {
    color: var(--accent-dark);
  }
  .chapter-composer {
    display: grid;
    gap: 9px;
    padding-top: 4px;
  }
  .chapter-composer label {
    font-size: 11px;
    font-weight: 600;
  }
  textarea {
    display: block;
    resize: vertical;
    box-sizing: border-box;
    min-width: 0;
    width: 100%;
    min-height: 75px;
    max-height: 200px;
    padding: 10px 11px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-soft);
    color: var(--text);
    font: inherit;
    font-size: 11px;
    line-height: 1.6;
  }
  textarea::placeholder {
    color: var(--muted);
  }
  textarea:focus {
    outline: 1px solid var(--accent);
  }
  .composer-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 9px;
  }
  .composer-actions small {
    color: var(--muted);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
  }
  .record-button {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 6px;
    padding: 9px 12px;
    border: 1px solid var(--accent-border);
    border-radius: 8px;
    background: var(--accent-light);
    color: var(--accent-dark);
    font-weight: 600;
    font-size: 11px;
    min-width: 0;
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .chapter-composer p {
    font-size: 9px;
  }
  .chapter-composer .running-hint {
    color: var(--accent-dark);
  }
  .composer-feedback {
    display: flex;
    align-items: start;
    gap: 5px;
    color: var(--accent-dark);
  }
  .composer-feedback :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .composer-feedback.error {
    color: var(--danger);
  }
  .configuration-diff {
    display: grid;
    gap: 7px;
  }
  .configuration-diff > div {
    display: grid;
    gap: 5px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-soft);
    min-width: 0;
  }
  .configuration-diff > div > span {
    font-size: 9px;
    color: var(--muted);
  }
  .configuration-diff strong {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 12px minmax(0, 1fr);
    gap: 7px;
    align-items: start;
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .configuration-diff strong > s,
  .configuration-diff strong > span {
    min-width: 0;
    line-height: 1.5;
  }
  .configuration-diff s {
    color: var(--muted);
    text-decoration: none;
  }
  .configuration-diff :global(svg) {
    color: var(--accent-dark);
    margin-top: 2px;
  }
  .mod-diff-group {
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-floating-soft);
    overflow: hidden;
  }
  .mod-diff-group h5 {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    font-size: 11px;
    border-bottom: 1px solid var(--border);
    color: var(--text-soft);
  }
  .diff-title {
    flex: 1;
    min-width: 0;
  }
  .added h5 {
    color: var(--accent-dark);
  }
  .removed h5 .status-dot {
    background: #c39670;
  }
  .changed h5 .status-dot {
    background: #c2ab67;
  }
  .diff-count {
    margin-left: auto;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }
  .mod-diff-group ul {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .mod-diff-group li {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .mod-diff-group li + li {
    border-top: 1px solid var(--border);
  }
  .mod-diff-group li strong {
    font-size: 11px;
    font-weight: 550;
  }
  .mod-diff-group li span {
    color: var(--muted);
    font-size: 9px;
    line-height: 1.5;
  }
  .show-more {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 5px;
    padding: 7px 10px;
    color: var(--muted);
    font-size: 10px;
    border: 0;
    background: transparent;
    width: 100%;
    min-width: 0;
    white-space: normal;
  }
  .passport-notice {
    display: flex;
    gap: 8px;
    align-items: start;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-soft);
  }
  .passport-notice :global(svg) {
    margin-top: 1px;
  }
  .passport-notice.error {
    color: var(--danger);
  }
  .passport-notice.success {
    color: var(--accent-dark);
    border-color: var(--accent-border);
    background: var(--accent-light);
  }
  .empty-state {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 14px;
    padding: 24px;
    min-height: 220px;
    border: 1px dashed var(--border);
    border-radius: 12px;
    text-align: center;
    color: var(--muted);
  }
  .flipped {
    transform: rotate(180deg);
  }
  :global(.spin) {
    animation: passport-spin 1s linear infinite;
  }
  @keyframes passport-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @container passport (max-width: 680px) {
    .history-layout {
      grid-template-columns: minmax(0, 1fr);
    }
    .chapter-list {
      max-height: 300px;
    }
  }
  @container passport (max-width: 560px) {
    .passport-cover {
      padding: 17px;
      gap: 14px;
      grid-template-columns: 90px minmax(0, 1fr);
    }
    .build-emblem {
      width: 90px;
    }
    .cover-copy h4 {
      font-size: 20px;
    }
    .world-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @container passport (max-width: 350px) {
    h3 {
      font-size: 18px;
    }
    .passport-cover {
      grid-template-columns: minmax(0, 1fr);
    }
    .build-emblem {
      width: 96px;
      justify-self: center;
    }
    .passport-stats {
      gap: 7px;
    }
    .passport-stats > div {
      grid-template-columns: minmax(0, 1fr);
      text-align: center;
      justify-items: center;
    }
    .passport-stats span {
      grid-column: 1;
    }
    .composer-actions {
      align-items: stretch;
    }
    .record-button {
      flex: 1 1 100%;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.spin) {
      animation: none;
    }
  }
</style>
