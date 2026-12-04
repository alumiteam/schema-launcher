import { describe, expect, it, vi, beforeAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import { render } from 'svelte/server';
import { createTranslator } from './i18n';
import type { NativeApp } from './native';
import AudioVisualizer from './AudioVisualizer.svelte';

describe('audio visualizer', () => {
  it('uses one spectrum canvas without an enable button or layout-driven bars', () => {
    const start = vi.fn();
    const { body } = render(AudioVisualizer, {
      props: {
        t: createTranslator('en'),
        native: { StartAudioVisualizer: start } as unknown as NativeApp,
      },
    });
    expect(start).not.toHaveBeenCalled();
    expect(body).not.toContain('<button');
    expect(body.match(/<canvas/g)).toHaveLength(1);
    expect(body).not.toContain('scaleY(');
    expect(body).not.toContain('System audio');
    expect(body).not.toContain('No recording or upload');
  });

  it('explains desktop-only data in browser preview without fake media controls', () => {
    const { body } = render(AudioVisualizer, {
      props: { t: createTranslator('en') },
    });
    expect(body).not.toContain('<button');
    expect(body).toContain(createTranslator('en')('desktopWidget'));
    expect(body.match(/<canvas/g)).toHaveLength(1);
  });

  it('loads track metadata only while lyrics are enabled and visible', async () => {
    const component = (await readFile(new URL('./AudioVisualizer.svelte', import.meta.url), 'utf8'))
      .replace(/\r\n/g, '\n');
    const start = component.indexOf('  $effect(() => {\n    if (!showLyrics');
    expect(start).toBeGreaterThanOrEqual(0);
    const effect = component.slice(start, component.indexOf('  $effect(', start + 1));
    const run = new Function('showLyrics', 'paused', 'loadLyrics', `
      const isExternalActive = true, activeTitle = 'Track', activeAlbum = 'Album';
      const media = { artist: 'Artist', duration: 120 }, hidden = false, inView = true;
      let lyricsRequestId = 0, lastLyricsKey, lastLyricsDur, lyricsStatus, syncedLines, plainLines;
      const $effect = run => run();
      ${effect}
    `);
    const loadLyrics = vi.fn();
    run(false, false, loadLyrics);
    run(true, true, loadLyrics);
    expect(loadLyrics).not.toHaveBeenCalled();
    run(true, false, loadLyrics);
    expect(loadLyrics).toHaveBeenCalledExactlyOnceWith('Track', 'Artist', 'Album', 120);
  });
});

let controls: (env: Record<string, unknown>) => any;
beforeAll(async () => {
  const component = await readFile(
    new URL('./AudioVisualizer.svelte', import.meta.url),
    'utf8'
  );
  const source = component.slice(
    component.indexOf('  async function control('),
    component.indexOf('</script>')
  );
  const { code } = await transform(
    `export function controls(env) {
    let { native, media, playing = true, position = 42 } = env;
    let controlling = false, controlError = false, playIntent = null, playIntentUntil = 0;
    let seekPreview = null, seekTarget = 0, seekUntil = 0, mediaRev = 0, receivedAt = 100, clock = 100;
    const animate = false;
    ${source}
    return { control, seek, get state() { return { media, controlling, controlError, playIntent, seekPreview, seekTarget, seekUntil, mediaRev, receivedAt, clock }; } };
  }`,
    { loader: 'ts', format: 'esm' }
  );
  ({ controls } = await import(
    /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  ));
});

const track = {
  title: 'Test',
  source: 'Player',
  playing: true,
  position: 40,
  canSeek: true,
};

it('restores playback state and reports a failed transport command', async () => {
  const native = {
    ControlAudioMedia: vi.fn().mockRejectedValue(new Error('unavailable')),
  };
  const player = controls({ native, media: track });
  await player.control('toggle');
  expect(player.state.media).toMatchObject({ playing: true, position: 42 });
  expect(player.state.playIntent).toBeNull();
  expect(player.state.controlError).toBe(true);
  expect(player.state.controlling).toBe(false);
});

it('resets the timeline baseline on seek and rejects overlapping commands', async () => {
  let resolve!: () => void;
  const native = {
    SeekAudioMedia: vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        })
    ),
    ControlAudioMedia: vi.fn(),
  };
  const player = controls({ native, media: track });
  const pending = player.seek({ currentTarget: { value: '120' } });
  expect(player.state.media.position).toBe(120);
  expect(player.state.receivedAt).toBeGreaterThan(100);
  expect(player.state.receivedAt).toBe(player.state.clock);
  await player.control('next');
  expect(native.ControlAudioMedia).not.toHaveBeenCalled();
  resolve();
  await pending;
  expect(player.state.seekPreview).toBeNull();
  expect(player.state.seekTarget).toBe(120);
  expect(player.state.seekUntil).toBeGreaterThan(Date.now() - 100);
  expect(player.state.mediaRev).toBe(1);
  expect(player.state.controlling).toBe(false);
});

it('restores the previous timeline if seeking fails and ignores unsupported seeking', async () => {
  const native = {
    SeekAudioMedia: vi.fn().mockRejectedValue(new Error('unavailable')),
  };
  const player = controls({ native, media: track });
  await player.seek({ currentTarget: { value: '120' } });
  expect(player.state.media).toBe(track);
  expect(player.state.receivedAt).toBe(100);
  expect(player.state.controlError).toBe(true);
  const unsupported = controls({ native, media: { ...track, canSeek: false } });
  await unsupported.seek({ currentTarget: { value: '120' } });
  expect(native.SeekAudioMedia).toHaveBeenCalledOnce();
});

it('parses enhanced LRC inline word timestamps and estimates plain lyric timings', async () => {
  const component = await readFile(
    new URL('./AudioVisualizer.svelte', import.meta.url),
    'utf8'
  );
  const helpers = component.slice(
    component.indexOf('  function estimatePlainLyrics('),
    component.indexOf('  const plainTimes =')
  );
  const parseSrc = component.slice(
    component.indexOf('  function parseLrc('),
    component.indexOf('  async function loadLyrics(')
  );
  const { code } = await transform(
    `const LRC_TAG_RE = /\\[(\\d{1,3}):(\\d{2})(?:[.:](\\d{1,3}))?\\]/g;
    const LRC_INLINE_WORD_RE = /<\\d{1,3}:\\d{2}(?:[.:]\\d{1,3})?>/g;
    ${helpers}
    ${parseSrc}
    export { estimatePlainLyrics, parseLrc };`,
    { loader: 'ts', format: 'esm' }
  );
  const mod = await import(
    /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
  const parsed = mod.parseLrc(
    '[ti:Sample]\n[00:12.50] <00:12.50> Hello <00:13.00> world\n[00:05.00] Intro'
  );
  expect(parsed).toEqual([
    { time: 5, text: 'Intro' },
    { time: 12.5, text: 'Hello world' },
  ]);
  const times = mod.estimatePlainLyrics(['Short', 'A much longer chorus line here'], 180);
  expect(times).toHaveLength(2);
  expect(times[0]).toBeCloseTo(8, 2);
  expect(times[1]).toBeGreaterThan(times[0]);
  expect(times[1]).toBeLessThan(180);
  expect(mod.estimatePlainLyrics(['Only line'], 0)).toEqual([]);
});
