<script lang="ts">
  import OverflowText from './OverflowText.svelte';
  import { onMount } from 'svelte';
  import { getDesktopPlatform } from './desktop-runtime';
  import {
    Play,
    Pause,
    SkipBack,
    SkipForward,
    Disc,
    Radio,
    SlidersHorizontal,
    Sparkles,
    ListMusic,
    Copy,
    Check,
  } from './icons';
  import type { AudioLyrics, AudioMedia, NativeApp } from './native';
  import type { Translator } from './i18n';
  import AudioSpectrum from './AudioSpectrum.svelte';
  import { audioSampleInterval } from './performance';

  let {
    native,
    t,
    paused = false,
    animate = true,
  }: {
    native?: NativeApp;
    t: Translator;
    paused?: boolean;
    animate?: boolean;
  } = $props();

  interface LyricLine {
    time: number;
    text: string;
  }

  const ZERO_BANDS = Object.freeze(Array(32).fill(0)) as unknown as number[];
  const LRC_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const LRC_INLINE_WORD_RE = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

  let hidden = $state(false);
  let host = $state<HTMLElement>();
  let inView = $state(true);
  let pending = Promise.resolve();
  let bands = $state.raw<number[]>(ZERO_BANDS);
  let media = $state.raw<AudioMedia | null>(null);
  let brokenArtwork = $state('');
  const artwork = $derived(
    media?.artwork && media.artwork !== brokenArtwork ? media.artwork : ''
  );

  let controlling = $state(false);
  let controlError = $state(false);
  let captureStatus = $state('starting');
  let captureSupported = $state(true);
  let clock = $state(Date.now());
  let receivedAt = $state(0);
  let seekPreview = $state<number | null>(null);
  let hoverSeekTime = $state<number | null>(null);
  let showRemaining = $state(false);
  let copiedTrack = $state(false);
  let seekTarget = 0;
  let seekUntil = 0;
  let playIntent = $state<boolean | null>(null);
  let playIntentUntil = 0;
  let mediaRev = 0;
  let styleMenu = $state<HTMLDetailsElement>();

  // Visualizer style mode: 'bars' | 'wave' | 'mirror'
  let vizStyle = $state<'bars' | 'wave' | 'mirror'>('bars');

  // Lyrics state
  let showLyrics = $state(false);
  let lyricsStatus = $state<
    'idle' | 'loading' | 'synced' | 'plain' | 'instrumental' | 'not_found'
  >('idle');
  let syncedLines = $state.raw<LyricLine[]>([]);
  let plainLines = $state.raw<string[]>([]);
  let lastLyricsKey = '';
  let lastLyricsDur = 0;
  let lyricsRequestId = 0;
  let lyricsViewport = $state<HTMLDivElement>();

  // External player active state
  const isExternalActive = $derived(!!media && !!media.title);
  const playing = $derived(
    isExternalActive ? (playIntent ?? media?.playing ?? false) : false
  );

  const activeTitle = $derived(media?.title ?? '');
  const activeArtist = $derived(media?.artist || 'Windows Audio');
  const activeAlbum = $derived(media?.album || '');
  const activeSource = $derived(media?.source || 'Windows');
  const duration = $derived(Math.max(0, media?.duration ?? 0));

  const position = $derived(
    isExternalActive
      ? Math.max(
          0,
          Math.min(
            duration,
            seekPreview ??
              (media?.position ?? 0) +
                (playing
                  ? (Math.max(0, clock - receivedAt) / 1000) *
                    (media?.playbackRate ?? 1)
                  : 0)
          )
        )
      : 0
  );

  const progress = $derived(duration > 0 ? (position / duration) * 100 : 0);

  function estimatePlainLyrics(lines: string[], dur: number): number[] {
    if (lines.length === 0 || !Number.isFinite(dur) || dur <= 1) return [];
    const intro = Math.min(dur * 0.06, 8);
    const outro = Math.max(intro + 1, dur - Math.min(dur * 0.05, 6));
    const span = Math.max(1, outro - intro);
    const weights = lines.map((line) => Math.max(12, line.length + 8));
    const total = weights.reduce((sum, w) => sum + w, 0) || 1;
    let acc = 0;
    return weights.map((weight) => {
      const time = intro + (acc / total) * span;
      acc += weight;
      return time;
    });
  }

  const plainTimes = $derived(
    lyricsStatus === 'plain' ? estimatePlainLyrics(plainLines, duration) : []
  );

  const activeLyricIndex = $derived.by(() => {
    const target = position + 0.22;
    if (lyricsStatus === 'synced' && syncedLines.length > 0) {
      let idx = -1;
      for (let i = 0; i < syncedLines.length; i++) {
        if (syncedLines[i].time <= target) {
          idx = i;
        } else {
          break;
        }
      }
      return idx;
    }
    if (lyricsStatus === 'plain' && plainTimes.length > 0) {
      let idx = -1;
      for (let i = 0; i < plainTimes.length; i++) {
        if (plainTimes[i] <= target) {
          idx = i;
        } else {
          break;
        }
      }
      return idx;
    }
    return -1;
  });

  function parseLrc(raw: string): LyricLine[] {
    const out: LyricLine[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const times: number[] = [];
      let match: RegExpExecArray | null;
      LRC_TAG_RE.lastIndex = 0;
      while ((match = LRC_TAG_RE.exec(line)) !== null) {
        const mins = Number(match[1]);
        const secs = Number(match[2]);
        const fracRaw = match[3] ?? '0';
        const frac = Number(fracRaw.padEnd(3, '0')) / 1000;
        const total = mins * 60 + secs + frac;
        if (Number.isFinite(total)) times.push(total);
      }
      if (times.length === 0) continue;
      const text =
        line
          .replace(LRC_TAG_RE, '')
          .replace(LRC_INLINE_WORD_RE, '')
          .replace(/\s{2,}/g, ' ')
          .trim() || '—';
      for (const time of times) {
        out.push({ time, text });
      }
    }
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  async function loadLyrics(
    title: string,
    artist: string,
    album: string,
    dur: number
  ) {
    const key = `${title}|${artist}|${album}`;
    const hasDur = Number.isFinite(dur) && dur > 1;
    if (!title) {
      lyricsRequestId++;
      lastLyricsKey = '';
      lastLyricsDur = 0;
      lyricsStatus = 'idle';
      syncedLines = [];
      plainLines = [];
      return;
    }
    if (
      key === lastLyricsKey &&
      (lyricsStatus !== 'not_found' || lastLyricsDur > 1 || !hasDur)
    ) {
      return;
    }
    const reqId = ++lyricsRequestId;
    lastLyricsKey = key;
    lastLyricsDur = hasDur ? dur : 0;
    lyricsStatus = 'loading';
    syncedLines = [];
    plainLines = [];

    try {
      let res: AudioLyrics | undefined;
      if (native?.GetAudioLyrics) {
        res = await native.GetAudioLyrics(title, artist, album, dur);
      } else if (typeof fetch !== 'undefined') {
        const params = new URLSearchParams({
          track_name: title,
          artist_name: artist,
        });
        const resp = await fetch(
          `https://lrclib.net/api/search?${params.toString()}`
        );
        if (resp.ok) {
          const list = await resp.json();
          const best =
            Array.isArray(list) &&
            (list.find((item: any) => item?.syncedLyrics) ?? list[0]);
          if (best) {
            res = {
              trackKey: key,
              synced: best.syncedLyrics ?? '',
              plain: best.plainLyrics ?? '',
              instrumental: !!best.instrumental,
              status: best.syncedLyrics
                ? 'synced'
                : best.plainLyrics
                  ? 'plain'
                  : best.instrumental
                    ? 'instrumental'
                    : 'not_found',
            };
          }
        }
      }
      if (reqId !== lyricsRequestId || lastLyricsKey !== key) return;
      if (res?.synced) {
        const parsed = parseLrc(res.synced);
        if (parsed.length > 0) {
          syncedLines = parsed;
          lyricsStatus = 'synced';
          return;
        }
      }
      if (res?.plain) {
        const lines = res.plain
          .split(/\r?\n/)
          .map((s) =>
            s.replace(LRC_TAG_RE, '').replace(LRC_INLINE_WORD_RE, '').trim()
          )
          .filter(Boolean);
        if (lines.length > 0) {
          plainLines = lines;
          lyricsStatus = 'plain';
          return;
        }
      }
      lyricsStatus = res?.instrumental ? 'instrumental' : 'not_found';
    } catch {
      if (reqId === lyricsRequestId && lastLyricsKey === key) {
        lyricsStatus = 'not_found';
      }
    }
  }

  $effect(() => {
    if (!showLyrics || !isExternalActive || !activeTitle) {
      lyricsRequestId++;
      lastLyricsKey = '';
      lastLyricsDur = 0;
      lyricsStatus = 'idle';
      syncedLines = [];
      plainLines = [];
      return;
    }
    if (paused || hidden || !inView) return;
    void loadLyrics(
      activeTitle,
      media?.artist ?? '',
      activeAlbum,
      media?.duration ?? 0
    );
  });

  $effect(() => {
    const idx = activeLyricIndex;
    const vp = lyricsViewport;
    if (!vp || idx < 0 || !showLyrics) return;
    const item = vp.querySelector<HTMLElement>(`[data-lyric-idx="${idx}"]`);
    if (!item) return;
    const targetTop =
      item.offsetTop - vp.clientHeight / 2 + item.clientHeight / 2;
    vp.scrollTo({
      top: Math.max(0, targetTop),
      behavior: animate ? 'smooth' : 'auto',
    });
  });

  async function seekToSeconds(targetSeconds: number) {
    if (!native || !media?.canSeek || controlling || duration <= 0) return;
    const clamped = Math.max(0, Math.min(duration, targetSeconds));
    await seek({
      currentTarget: { value: String(clamped) },
    } as unknown as Event);
  }

  function copyTrackInfo() {
    if (!activeTitle) return;
    const label = media?.artist
      ? `${media.artist} — ${activeTitle}`
      : activeTitle;
    void navigator.clipboard?.writeText(label).then(() => {
      copiedTrack = true;
      setTimeout(() => {
        copiedTrack = false;
      }, 1600);
    });
  }

  onMount(() => {
    const visibility = () => {
      hidden = document.hidden;
    };
    const dismissMenu = (event: Event) => {
      if (!styleMenu?.open) return;
      if (event instanceof KeyboardEvent && event.key === 'Escape') {
        styleMenu.open = false;
      } else if (
        event instanceof PointerEvent &&
        event.target instanceof Node &&
        !styleMenu.contains(event.target)
      ) {
        styleMenu.open = false;
      }
    };
    visibility();
    let mounted = true;
    void getDesktopPlatform().then((platform) => {
      if (!mounted) return;
      if (platform !== 'windows' && platform !== 'web') {
        captureSupported = false;
        captureStatus = 'unavailable';
      }
    });
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('pointerdown', dismissMenu);
    document.addEventListener('keydown', dismissMenu);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              inView = entries[0]?.isIntersecting ?? true;
            },
            { rootMargin: '80px' }
          );
    if (host) observer?.observe(host);

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('pointerdown', dismissMenu);
      document.removeEventListener('keydown', dismissMenu);
      observer?.disconnect();
    };
  });

  $effect(() => {
    if (paused || hidden || !inView || !playing || duration <= 0) return;
    clock = Date.now();
    const clockTimer = setInterval(() => {
      clock = Date.now();
    }, 200);
    return () => {
      clearInterval(clockTimer);
    };
  });

  $effect(() => {
    const app = native;
    if (!app || !captureSupported || paused || hidden || !inView) return;
    pending = pending.catch(() => {}).then(() => app.StartAudioVisualizer());
    return () => {
      pending = pending.catch(() => {}).then(() => app.StopAudioVisualizer());
      void pending.catch(() => {});
    };
  });

  $effect(() => {
    const app = native;
    if (!captureSupported || paused || hidden || !inView || !app) {
      if (bands !== ZERO_BANDS) bands = ZERO_BANDS;
      return;
    }
    let disposed = false;
    let silentFrames = 0;
    let timer: ReturnType<typeof setTimeout>;
    let mediaTimer: ReturnType<typeof setTimeout>;

    async function sample() {
      try {
        const frame = await app!.GetAudioSpectrum();
        if (disposed) return;
        captureStatus = frame.status;
        let hasSignal = false;
        for (let i = 0; i < 32; i++) {
          if (Number.isFinite(frame.bands[i]) && frame.bands[i] > 0.005) {
            hasSignal = true;
            break;
          }
        }
        if (!hasSignal) {
          silentFrames++;
          if (bands !== ZERO_BANDS) bands = ZERO_BANDS;
        } else {
          silentFrames = 0;
          bands = Array.from({ length: 32 }, (_, i) =>
            Number.isFinite(frame.bands[i])
              ? Math.max(0, Math.min(1, frame.bands[i]))
              : 0
          );
        }
      } catch {
        silentFrames++;
        if (!disposed) {
          captureStatus = 'unavailable';
          if (bands !== ZERO_BANDS) bands = ZERO_BANDS;
        }
      }
      if (!disposed)
        timer = setTimeout(
          () => void sample(),
          audioSampleInterval(animate, silentFrames)
        );
    }

    async function readMedia() {
      const rev = mediaRev;
      try {
        let current = await app!.GetAudioMedia(artwork ? media?.artworkKey ?? '' : '');
        if (!disposed && rev === mediaRev) {
          if (
            current.artworkKey &&
            current.artworkKey === media?.artworkKey &&
            !current.artwork
          )
            current.artwork = media.artwork;
          current.artwork ??= '';
          if (current.artwork !== brokenArtwork) brokenArtwork = '';
          const sameTrack =
            current.title === media?.title && current.source === media?.source;
          if (
            !sameTrack ||
            current.playing === playIntent ||
            Date.now() > playIntentUntil
          )
            playIntent = null;
          if (sameTrack && playIntent !== null) {
            current.playing = playIntent;
            current.position = position;
          }
          if (
            !sameTrack ||
            Date.now() > seekUntil ||
            (seekPreview === null &&
              Math.abs(current.position - seekTarget) < 1.5)
          ) {
            seekPreview = null;
            seekUntil = 0;
          } else if (seekPreview === null) {
            current.position = position;
          }
          if (!current.title) {
            if (media !== null) {
              media = null;
            }
          } else {
            const now = Date.now();
            const expectedPos =
              media && sameTrack
                ? media.position +
                  (media.playing
                    ? (Math.max(0, now - receivedAt) / 1000) *
                      (media.playbackRate || 1)
                    : 0)
                : -1;
            const unchanged =
              media !== null &&
              sameTrack &&
              current.artist === media.artist &&
              current.album === media.album &&
              current.artworkKey === media.artworkKey &&
              current.artwork === media.artwork &&
              current.playing === media.playing &&
              current.canToggle === media.canToggle &&
              current.canPrevious === media.canPrevious &&
              current.canNext === media.canNext &&
              current.canSeek === media.canSeek &&
              current.duration === media.duration &&
              current.playbackRate === media.playbackRate &&
              Math.abs(current.position - expectedPos) < 0.85;
            if (!unchanged) {
              receivedAt = now;
              clock = now;
              media = current;
            }
          }
        }
      } catch {
        if (!disposed && media !== null) media = null;
      }
      if (!disposed) {
        const interval = controlling ? 300 : isExternalActive ? 600 : 1200;
        mediaTimer = setTimeout(() => void readMedia(), interval);
      }
    }

    void pending
      .then(() => {
        if (!disposed) {
          void sample();
          void readMedia();
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(mediaTimer);
    };
  });

  async function control(action: 'toggle' | 'previous' | 'next') {
    if (!native || controlling || !media) return;
    mediaRev++;
    const previousMedia = media;
    const previousPosition = position;
    controlling = true;
    controlError = false;
    if (action === 'toggle') {
      const nextPlay = !playing;
      playIntent = nextPlay;
      playIntentUntil = Date.now() + 1500;
      media = { ...media, playing: nextPlay, position: previousPosition };
      receivedAt = Date.now();
      clock = receivedAt;
    }
    try {
      await native.ControlAudioMedia(action);
    } catch {
      playIntent = null;
      if (
        media?.title === previousMedia.title &&
        media?.source === previousMedia.source
      ) {
        media = { ...previousMedia, position: previousPosition };
        receivedAt = clock = Date.now();
      }
      controlError = true;
    } finally {
      controlling = false;
    }
  }

  function timeLabel(seconds: number) {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  async function seek(event: Event) {
    if (!native || !media?.canSeek || controlling) {
      seekPreview = null;
      return;
    }
    const previousMedia = media;
    const previousReceivedAt = receivedAt;
    const val = Number((event.currentTarget as HTMLInputElement).value);
    if (!Number.isFinite(val)) return;
    mediaRev++;
    seekTarget = val;
    seekPreview = val;
    seekUntil = Date.now() + 1500;
    media = { ...media, position: val };
    receivedAt = clock = Date.now();
    controlling = true;
    controlError = false;
    try {
      await native.SeekAudioMedia(val);
      seekUntil = Date.now() + 1500;
    } catch {
      seekUntil = 0;
      if (
        media?.title === previousMedia.title &&
        media?.source === previousMedia.source
      ) {
        media = previousMedia;
        receivedAt = previousReceivedAt;
      }
      controlError = true;
    } finally {
      seekPreview = null;
      controlling = false;
    }
  }
</script>

<article class="audio-visualizer" bind:this={host}>
  {#if isExternalActive}
    <div class="audio-header">
      <div class="audio-title-group">
        <span class="audio-live-pill" class:playing>
          <span class="live-dot"></span>
          <span class="live-text">{activeSource}</span>
        </span>
      </div>
      <div class="audio-header-actions">
        <button
          type="button"
          class="header-icon-btn"
          class:active={showLyrics}
          aria-label={t('audioLyrics')}
          aria-pressed={showLyrics}
          title={t('audioLyrics')}
          onclick={() => {
            showLyrics = !showLyrics;
          }}
        >
          <ListMusic size={16} />
        </button>
        <details class="audio-options" bind:this={styleMenu}>
          <summary aria-label={t('audioStyle')} title={t('audioStyle')}
            ><SlidersHorizontal size={16} /></summary
          >
          <div
            class="viz-style-picker"
            role="group"
            aria-label={t('audioStyle')}
          >
            <button
              type="button"
              class="style-chip"
              class:active={vizStyle === 'bars'}
              title={t('audioBars')}
              aria-label={t('audioBars')}
              aria-pressed={vizStyle === 'bars'}
              onclick={() => {
                vizStyle = 'bars';
                if (styleMenu) styleMenu.open = false;
              }}
            >
              <SlidersHorizontal size={13} />
              <span>{t('audioBars')}</span>
            </button>
            <button
              type="button"
              class="style-chip"
              class:active={vizStyle === 'wave'}
              title={t('audioWave')}
              aria-label={t('audioWave')}
              aria-pressed={vizStyle === 'wave'}
              onclick={() => {
                vizStyle = 'wave';
                if (styleMenu) styleMenu.open = false;
              }}
            >
              <Radio size={13} />
              <span>{t('audioWave')}</span>
            </button>
            <button
              type="button"
              class="style-chip"
              class:active={vizStyle === 'mirror'}
              title={t('audioMirror')}
              aria-label={t('audioMirror')}
              aria-pressed={vizStyle === 'mirror'}
              onclick={() => {
                vizStyle = 'mirror';
                if (styleMenu) styleMenu.open = false;
              }}
            >
              <Sparkles size={13} />
              <span>{t('audioMirror')}</span>
            </button>
          </div>
        </details>
      </div>
    </div>
    <div class="now-playing-card">
      <div class="player-top-row">
        <div class="cover-wrapper">
          <span class="cover" class:is-playing={playing}>
            {#if artwork}
              <img
                src={artwork}
                alt=""
                width="56"
                height="56"
                decoding="async"
                onerror={() => {
                  brokenArtwork = artwork;
                }}
              />
            {:else}
              <div class="cover-fallback">
                <Disc size={24} strokeWidth={1.6} />
              </div>
            {/if}
          </span>
        </div>

        <div class="track-details">
          <div class="track-title-row">
            <h3 class="track-title" title={activeTitle}>
              <OverflowText text={activeTitle} />
            </h3>
            <button
              type="button"
              class="copy-track-btn"
              onclick={copyTrackInfo}
              aria-label={activeTitle}
              title={activeTitle}
            >
              {#if copiedTrack}
                <Check size={14} />
              {:else}
                <Copy size={14} />
              {/if}
            </button>
          </div>
          <p class="track-artist" title={activeArtist}>
            <OverflowText text={activeArtist} />
          </p>
          {#if activeAlbum}
            <span class="track-album" title={activeAlbum}>
              <OverflowText text={activeAlbum} />
            </span>
          {/if}
        </div>
      </div>
      <div class="spectrum-stage" role="img" aria-label={t('audioTitle')}>
        <AudioSpectrum
          {bands}
          {animate}
          paused={paused || hidden || !inView}
          mode={vizStyle}
        />
      </div>
      {#if duration > 0}
        <div class="timeline">
          <div class="seek-bar" class:can-seek={media?.canSeek}>
            <div class="seek-track">
              <div class="seek-fill" style:width={`${progress}%`}></div>
            </div>
            <input
              type="range"
              min="0"
              max={duration}
              step="0.1"
              value={position}
              disabled={controlling || !media?.canSeek}
              aria-label={t('audioSeek')}
              aria-valuetext={`${timeLabel(position)} / ${timeLabel(duration)}`}
              onpointermove={(event) => {
                if (!media?.canSeek || duration <= 0) return;
                const rect = event.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const ratio = Math.max(
                  0,
                  Math.min(1, (event.clientX - rect.left) / rect.width)
                );
                hoverSeekTime = ratio * duration;
              }}
              onpointerleave={() => {
                hoverSeekTime = null;
              }}
              oninput={(event) => {
                seekPreview = Number(event.currentTarget.value);
                seekUntil = Infinity;
              }}
              onchange={seek}
              onpointercancel={() => {
                seekPreview = null;
                seekUntil = 0;
              }}
            />
          </div>
          <div class="track-times">
            <span>{timeLabel(hoverSeekTime ?? position)}</span>
            <button
              type="button"
              class="time-mode-btn"
              onclick={() => {
                showRemaining = !showRemaining;
              }}
            >
              {showRemaining
                ? `-${timeLabel(Math.max(0, duration - position))}`
                : timeLabel(duration)}
            </button>
          </div>
        </div>
      {/if}
      <div class="transport">
        <button
          type="button"
          class="transport-btn step-btn"
          aria-label={t('audioRewind10')}
          title={t('audioRewind10')}
          disabled={controlling || !media?.canSeek || duration <= 0}
          onclick={() => seekToSeconds(position - 10)}
        >
          <span>-10s</span>
        </button>

        <button
          type="button"
          class="transport-btn side"
          aria-label={t('audioPrevious')}
          title={t('audioPrevious')}
          disabled={controlling || !media?.canPrevious}
          onclick={() => control('previous')}
        >
          <SkipBack size={18} />
        </button>

        <button
          type="button"
          class="transport-btn play-fab"
          class:is-playing={playing}
          aria-label={t(playing ? 'audioPause' : 'audioResume')}
          title={t(playing ? 'audioPause' : 'audioResume')}
          disabled={controlling || !media?.canToggle}
          onclick={() => control('toggle')}
        >
          {#if playing}
            <Pause size={20} />
          {:else}
            <Play size={20} />
          {/if}
        </button>

        <button
          type="button"
          class="transport-btn side"
          aria-label={t('audioNext')}
          title={t('audioNext')}
          disabled={controlling || !media?.canNext}
          onclick={() => control('next')}
        >
          <SkipForward size={18} />
        </button>

        <button
          type="button"
          class="transport-btn step-btn"
          aria-label={t('audioForward10')}
          title={t('audioForward10')}
          disabled={controlling || !media?.canSeek || duration <= 0}
          onclick={() => seekToSeconds(position + 10)}
        >
          <span>+10s</span>
        </button>
      </div>

      {#if showLyrics}
        <section class="lyrics-card" aria-label={t('audioLyrics')}>
          <header class="lyrics-header">
            <span class="lyrics-title">{t('audioLyrics')}</span>
            {#if lyricsStatus === 'synced'}
              <span class="lyrics-badge">{t('audioLyricsSynced')}</span>
            {/if}
          </header>
          {#if lyricsStatus === 'loading'}
            <p class="lyrics-placeholder">{t('audioLyricsLoading')}</p>
          {:else if lyricsStatus === 'synced'}
            <div class="lyrics-scroll" bind:this={lyricsViewport}>
              {#each syncedLines as line, idx (idx)}
                <button
                  type="button"
                  class="lyric-line"
                  class:is-active={idx === activeLyricIndex}
                  class:is-past={activeLyricIndex > idx}
                  data-lyric-idx={idx}
                  disabled={!media?.canSeek || controlling}
                  onclick={() => seekToSeconds(line.time)}
                >
                  {line.text}
                </button>
              {/each}
            </div>
          {:else if lyricsStatus === 'plain'}
            <div class="lyrics-scroll plain" bind:this={lyricsViewport}>
              {#each plainLines as line, idx (idx)}
                {@const estTime = plainTimes[idx]}
                {#if media?.canSeek && estTime !== undefined}
                  <button
                    type="button"
                    class="lyric-line plain-line"
                    class:is-active={idx === activeLyricIndex}
                    class:is-past={activeLyricIndex > idx}
                    data-lyric-idx={idx}
                    disabled={controlling}
                    onclick={() => seekToSeconds(estTime)}
                  >
                    {line}
                  </button>
                {:else}
                  <p
                    class="lyric-line plain-line"
                    class:is-active={idx === activeLyricIndex}
                    class:is-past={activeLyricIndex > idx}
                    data-lyric-idx={idx}
                  >
                    {line}
                  </p>
                {/if}
              {/each}
            </div>
          {:else if lyricsStatus === 'instrumental'}
            <p class="lyrics-placeholder">{t('audioLyricsInstrumental')}</p>
          {:else}
            <p class="lyrics-placeholder">{t('audioLyricsEmpty')}</p>
          {/if}
        </section>
      {/if}
    </div>
  {:else}
    <div class="audio-idle">
      <Disc size={32} strokeWidth={1.5} />
      <p>
        {t(
          !native
            ? 'desktopWidget'
            : captureStatus === 'unavailable'
              ? 'audioUnavailable'
              : 'audioWaiting'
        )}
      </p>
    </div>
    <div class="spectrum-stage" role="img" aria-label={t('audioTitle')}>
      <AudioSpectrum
        {bands}
        {animate}
        paused={paused || hidden || !inView}
        mode={vizStyle}
      />
    </div>
  {/if}

  {#if controlError}<p class="audio-status" role="alert">
      {t('audioControlError')}
    </p>{/if}
</article>

<style>
  .audio-visualizer {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 100%;
    padding: 4px 20px 20px;
    color: var(--text);
  }
  .audio-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
    gap: 8px;
  }
  .audio-header-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .audio-live-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface-soft);
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.2;
  }
  .live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--muted);
  }
  .audio-live-pill.playing .live-dot {
    background: var(--accent);
  }
  .header-icon-btn,
  .audio-options summary {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    cursor: pointer;
    list-style: none;
    background: var(--surface-soft);
    color: var(--text-soft);
    transition:
      background-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
      color 150ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .audio-options {
    position: relative;
  }
  .audio-options summary::-webkit-details-marker {
    display: none;
  }
  .header-icon-btn:hover,
  .header-icon-btn.active,
  .audio-options summary:hover,
  .audio-options[open] summary {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .viz-style-picker {
    position: absolute;
    z-index: 5;
    right: 0;
    top: 36px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 156px;
    padding: 4px;
    border-radius: 12px;
    background: var(--m3-surface-container-high, var(--surface-floating));
    border: 1px solid var(--m3-outline-variant);
    box-shadow: 0 8px 24px rgba(var(--shadow), 0.16);
    transform-origin: top right;
  }
  .style-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 500;
  }
  .style-chip:hover {
    background: var(--surface-soft);
    color: var(--text);
  }
  .style-chip.active {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .now-playing-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .player-top-row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 12px;
    border-radius: 16px;
    background: var(--surface-soft);
    min-width: 0;
  }
  .cover-wrapper {
    width: 56px;
    height: 56px;
  }
  .cover {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    border-radius: 10px;
    background: var(--m3-surface-container-high, var(--surface));
    border: 1px solid var(--m3-outline-variant);
    overflow: hidden;
    color: var(--accent-dark);
  }
  .cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .cover-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
  }
  .cover-fallback :global(svg) {
    width: 24px;
    height: 24px;
  }
  .track-details {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    width: 100%;
  }
  .track-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }
  .track-title {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: -0.01em;
    color: var(--text);
  }
  .copy-track-btn {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 6px;
    color: var(--muted);
    opacity: 0;
    transition:
      opacity 150ms cubic-bezier(0.22, 1, 0.36, 1),
      color 150ms cubic-bezier(0.22, 1, 0.36, 1),
      background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .player-top-row:hover .copy-track-btn,
  .copy-track-btn:focus-visible {
    opacity: 1;
  }
  .copy-track-btn:hover {
    background: var(--m3-surface-container-high, var(--surface));
    color: var(--text);
  }
  .track-artist {
    min-width: 0;
    overflow: hidden;
    margin: 0;
    color: var(--text-soft);
    font-size: 13px;
    font-weight: 500;
    line-height: 1.35;
  }
  .track-album {
    min-width: 0;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.35;
    color: var(--muted);
  }
  .timeline {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .seek-bar {
    position: relative;
    display: flex;
    align-items: center;
    height: 16px;
    outline: none;
    border: 0;
    box-shadow: none;
  }
  .seek-track {
    position: relative;
    width: 100%;
    height: 4px;
    border-radius: 999px;
    overflow: hidden;
    background: var(--m3-outline-variant);
    transition: height 150ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .seek-bar.can-seek:hover .seek-track {
    height: 6px;
  }
  .seek-fill {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }
  .seek-bar input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    border: 0;
    outline: none !important;
    box-shadow: none !important;
    cursor: pointer;
  }
  .seek-bar input:disabled {
    cursor: default;
  }
  .track-times {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    line-height: 1.35;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .time-mode-btn {
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .time-mode-btn:hover {
    color: var(--text);
  }
  .transport {
    display: grid;
    grid-template-columns: 44px 1fr 1.3fr 1fr 44px;
    gap: 8px;
    align-items: center;
  }
  .transport-btn {
    display: grid;
    place-items: center;
    height: 44px;
    padding: 0;
    border-radius: 14px;
    border: 0;
    transition:
      background-color 150ms cubic-bezier(0.22, 1, 0.36, 1),
      color 150ms cubic-bezier(0.22, 1, 0.36, 1),
      border-radius 180ms cubic-bezier(0.22, 1, 0.36, 1),
      scale 150ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .transport-btn.side,
  .transport-btn.step-btn {
    background: var(--surface-soft);
    color: var(--text);
  }
  .transport-btn.step-btn {
    color: var(--text-soft);
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .transport-btn.side:hover:not(:disabled),
  .transport-btn.step-btn:hover:not(:disabled) {
    background: var(--m3-surface-container-high, var(--surface-raised));
    color: var(--text);
  }
  .transport-btn.play-fab {
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    border-radius: 22px;
  }
  .transport-btn.play-fab.is-playing {
    background: var(--accent);
    color: var(--accent-contrast);
    border-radius: 14px;
  }
  .transport-btn.play-fab:hover:not(:disabled) {
    background: var(--accent-hover, var(--accent));
    color: var(--accent-contrast);
  }
  @media (prefers-reduced-motion: no-preference) {
    .transport-btn:active:not(:disabled) {
      scale: 0.97;
    }
  }
  .transport-btn:disabled {
    opacity: 0.38;
  }
  button:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--accent-dark);
    outline-offset: 2px;
  }
  .spectrum-stage {
    position: relative;
    height: 64px;
    min-height: 64px;
    overflow: hidden;
    border-radius: 16px;
    background: var(--surface-soft);
  }
  .spectrum-stage :global(canvas) {
    inset: 10px 12px;
    width: calc(100% - 24px);
    height: calc(100% - 20px);
  }
  .lyrics-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border-radius: 16px;
    background: var(--surface-soft);
  }
  .lyrics-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .lyrics-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-soft);
  }
  .lyrics-badge {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--m3-primary-container);
    color: var(--m3-on-primary-container);
    font-size: 11px;
    font-weight: 500;
  }
  .lyrics-scroll {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 156px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 24px 4px;
    scrollbar-width: none;
    mask-image: linear-gradient(
      to bottom,
      transparent 0%,
      black 14%,
      black 86%,
      transparent 100%
    );
  }
  .lyrics-scroll::-webkit-scrollbar {
    display: none;
  }
  .lyric-line {
    flex-shrink: 0;
    display: block;
    width: 100%;
    margin: 0;
    padding: 8px 12px;
    border-radius: 12px;
    border: 0;
    background: transparent;
    font-family: inherit;
    text-align: left;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.45;
    white-space: normal;
    overflow-wrap: anywhere;
    color: var(--text-soft);
    opacity: 0.62;
    cursor: pointer;
    transition:
      color 220ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 220ms cubic-bezier(0.22, 1, 0.36, 1),
      background-color 220ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .lyric-line:disabled,
  p.lyric-line {
    cursor: default;
  }
  .lyric-line:hover:not(:disabled):not(p) {
    opacity: 0.88;
    background: color-mix(in srgb, var(--text) 6%, transparent);
  }
  .lyric-line.is-past {
    opacity: 0.38;
  }
  .lyric-line.is-active {
    opacity: 1;
    color: var(--text);
    font-weight: 600;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  @media (prefers-reduced-motion: no-preference) {
    .lyric-line.is-active {
      transform: translateX(2px);
    }
  }
  .lyric-line.plain-line:not(.is-active):not(.is-past) {
    opacity: 0.72;
  }
  .lyrics-placeholder {
    margin: 0;
    padding: 12px 4px;
    font-size: 13px;
    color: var(--muted);
    text-align: center;
  }
  .audio-idle {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 12px;
    flex: 1;
    min-height: 136px;
    padding: 20px 16px;
    border-radius: 16px;
    background: var(--surface-soft);
    text-align: center;
    color: var(--text-soft);
  }
  .audio-idle p {
    max-width: 240px;
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }
  .audio-status {
    margin: 0;
    color: var(--danger);
    font-size: 12px;
    line-height: 1.4;
  }
</style>
