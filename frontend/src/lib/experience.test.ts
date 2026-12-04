import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  AUDIO_MAX_BYTES,
  PRESET_MAX_BYTES,
  SOUND_EVENTS,
  createDefaultExperience,
  extractPalette,
  mediaDataUrl,
  normalizeExperience,
} from './experience';
import {
  builtinPresets,
  loadPresetURL,
  parsePreset,
  presetURL,
  serializePreset,
} from './presets';
import { SoundRuntime } from './sound';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('experience configuration', () => {
  it('defaults remain quiet and independent across profiles', () => {
    const first = createDefaultExperience(),
      second = createDefaultExperience();
    first.sound.clips.error = 'changed';
    expect(second.sound.enabled).toBe(false);
    expect(second.background.mode).toBe('off');
    expect(second.sound.clips.error).toBe('');
  });
  it('removes scriptable and remote media while bounding sliders and all embedded media', () => {
    const settings = normalizeExperience({
      sound: {
        enabled: true,
        theme: 'custom',
        volume: 8,
        clips: {
          playClick: 'https://example.com/clip.mp3',
          gameStarted: 'javascript:alert(1)',
          error: 'data:audio/ogg;base64,YWJj',
          profileSwitch: 'data:image/svg+xml;base64,YWJj',
        },
      },
      background: {
        mode: 'skin',
        motion: false,
        wallpaper: 'data:image/svg+xml;base64,YWJj',
        skin: 'data:image/png;base64,YWJj',
      },
    });
    expect(settings.sound.volume).toBe(1);
    expect(settings.sound.clips.error).toContain('audio/ogg');
    expect(settings.sound.clips.playClick).toBe('');
    expect(settings.sound.clips.gameStarted).toBe('');
    expect(settings.sound.clips.profileSwitch).toBe('');
    expect(settings.background.wallpaper).toBe('');
    expect(settings.background.skin).toContain('image/png');
    expect(settings.background.motion).toBe(false);
    expect(
      mediaDataUrl(
        'data:audio/ogg;base64,' + 'a'.repeat(AUDIO_MAX_BYTES * 2),
        'audio'
      )
    ).toBe('');
    expect(mediaDataUrl('data:audio/ogg;base64,a***', 'audio')).toBe('');
  });
  it('recovers malformed older config without enabling features', () => {
    expect(normalizeExperience(null)).toEqual(createDefaultExperience());
    expect(
      normalizeExperience({
        sound: { volume: NaN },
        background: { mode: 'remote-script' },
      })
    ).toEqual(createDefaultExperience());
  });
  it('adds the Welcome completion clip to older themes while preserving their preferences', () => {
    const sound = normalizeExperience({
      sound: {
        enabled: true,
        theme: 'custom',
        volume: 0.23,
        clips: { profileSwitch: 'data:audio/ogg;base64,YWJj' },
      },
    }).sound;
    expect(sound.enabled).toBe(true);
    expect(sound.theme).toBe('custom');
    expect(sound.volume).toBe(0.23);
    expect(sound.clips.profileSwitch).toBe('data:audio/ogg;base64,YWJj');
    expect(sound.clips.welcomeComplete).toBe('');
    sound.clips.welcomeComplete = 'data:audio/wav;base64,YWJj';
    expect(normalizeExperience({ sound }).sound.clips.welcomeComplete).toBe(
      sound.clips.welcomeComplete
    );
  });
  it('migrates removed 3D backgrounds without losing imported wallpaper and palette skin', () => {
    for (const mode of ['block', 'grid', 'skin']) {
      const migrated = normalizeExperience({
        background: {
          mode,
          wallpaper: 'data:image/png;base64,YWJj',
          skin: 'data:image/png;base64,YWJj',
        },
      });
      expect(migrated.background.mode).toBe('off');
      expect(migrated.background.wallpaper).toContain('image/png');
      expect(migrated.background.skin).toContain('image/png');
    }
    expect(
      normalizeExperience({ background: { mode: 'particles' } }).background.mode
    ).toBe('gradient');
  });
});

describe('smart palette', () => {
  it('ignores transparent and near-white pixels and ranks repeated accent colors', () => {
    const pixels = [
      255, 255, 255, 255, 200, 30, 70, 0, 20, 180, 110, 255, 20, 180, 110, 255,
      21, 179, 111, 255, 90, 50, 200, 255, 19, 181, 110, 255,
    ];
    expect(extractPalette(pixels)).toEqual(['#14b46e', '#5a32c8']);
  });
  it('returns a small distinct palette even when an image contains near-identical shades', () => {
    const pixels = [
      70, 90, 170, 255, 72, 92, 169, 255, 76, 91, 171, 255, 0, 0, 0, 255,
    ];
    expect(extractPalette(pixels)).toHaveLength(1);
    expect(extractPalette([0, 0, 0, 255, 255, 255, 255, 255])).toEqual([]);
  });
  it('favours vibrant accents over numerous dull monochromatic pixels', () => {
    const dull = Array.from({ length: 10 }, () => [100, 102, 101, 255]).flat();
    const vibrant = [30, 200, 120, 255, 31, 199, 121, 255];
    const palette = extractPalette([...dull, ...vibrant]);
    expect(palette[0]).toBe('#1fc879');
  });
  it('favours cheerful accents over dark shadow pixels on a light background', () => {
    const lightBg = Array.from({ length: 20 }, () => [225, 230, 232, 255]).flat();
    const darkShadow = Array.from({ length: 10 }, () => [50, 42, 38, 255]).flat();
    const skyBlue = [80, 170, 240, 255, 82, 172, 238, 255];
    const palette = extractPalette([...lightBg, ...darkShadow, ...skyBlue]);
    expect(palette[0]).toBe('#51abef');
  });
});

describe('shared theme presets', () => {
  it('carries the wallpaper with the theme and can omit it without editing the original', () => {
    const experience = createDefaultExperience();
    const wallpaper = 'data:image/png;base64,iVBORw0KGgo=';
    experience.background.wallpaper = wallpaper;
    const appearance = { ...builtinPresets[0].appearance, experience, unrelated: 'x'.repeat(PRESET_MAX_BYTES) };
    expect(parsePreset(serializePreset('Forest', appearance)).appearance.experience.background.wallpaper).toBe(wallpaper);
    expect(parsePreset(serializePreset('Forest', appearance, false)).appearance.experience.background.wallpaper).toBe('');
    expect(experience.background.wallpaper).toBe(wallpaper);
  });
  it('round trips presentation while never exporting credentials or executable settings', () => {
    const appearance = {
      ...builtinPresets[0].appearance,
      username: 'private',
      microsoftClientId: 'secret',
      accounts: [{ token: 'never-export' }],
      javaPath: 'C:/private/java',
      gameArgs: '--secret',
    };
    const json = serializePreset('My theme', appearance);
    expect(json).not.toMatch(
      /private|secret|never-export|javaPath|gameArgs|accounts/
    );
    expect(parsePreset(json).appearance.experience.background.mode).toBe(
      'gradient'
    );
    expect(parsePreset(json).name).toBe('My theme');
  });
  it('rejects foreign schemas and oversized JSON without changing the current preset', () => {
    for (const value of [
      'null',
      '[]',
      '{}',
      '{"format":"schema-theme","version":2,"appearance":{}}',
    ])
      expect(() => parsePreset(value)).toThrow();
    expect(() => parsePreset(' '.repeat(PRESET_MAX_BYTES + 1))).toThrow();
    expect(builtinPresets.map((p) => p.name)).toEqual([
      'Cyberpunk Theme',
      'Retro Vanilla',
      'Minimal Dark',
    ]);
  });
  it('sanitizes malicious CSS values, unknown settings and controls in names', () => {
    const preset = parsePreset(
      JSON.stringify({
        format: 'schema-theme',
        version: 1,
        name: 'My\u0000theme',
        appearance: {
          accentColor: 'red; background:url(https://evil.invalid)',
          glassBlur: -5,
          glassOpacity: 2,
          desktopOpacity: -10,
          experience: {
            background: { wallpaper: 'https://evil.invalid/x.svg' },
          },
          command: 'exec',
        },
      })
    );
    expect(preset.name).toBe('Mytheme');
    expect(preset.appearance.accentColor).toBe('#b55342');
    expect(preset.appearance.glassBlur).toBe(0);
    expect(preset.appearance.glassOpacity).toBe(1);
    expect(preset.appearance).not.toHaveProperty('desktopOpacity');
    expect(preset.appearance).not.toHaveProperty('command');
    expect(preset.appearance.experience.background.wallpaper).toBe('');
  });
  it('requires HTTPS links without credentials or fragments', () => {
    expect(presetURL('https://example.com/theme.json').href).toBe(
      'https://example.com/theme.json'
    );
    for (const url of [
      'http://example.com/x',
      'file:///x',
      'javascript:alert(1)',
      'https://u:p@example.com/x',
      'https://example.com/x#run',
    ])
      expect(() => presetURL(url)).toThrow();
  });
  it('limits streamed downloads even when servers omit content length', async () => {
    let canceled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(PRESET_MAX_BYTES + 1));
            },
            cancel() {
              canceled = true;
            },
          })
        )
      )
    );
    await expect(
      loadPresetURL('https://example.com/theme.json')
    ).rejects.toThrow();
    expect(canceled).toBe(true);
  });
  it('fetches successful shared JSON without sending cookies', async () => {
    const json = serializePreset('share', builtinPresets[2].appearance);
    const fetcher = vi.fn().mockResolvedValue(new Response(json));
    vi.stubGlobal('fetch', fetcher);
    expect(
      parsePreset(await loadPresetURL('https://example.com/minimal.json')).name
    ).toBe('share');
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  });
});

describe('sound runtime', () => {
  it('keeps launch interactions safe when audio is disabled or hardware is unavailable', async () => {
    const settings = createDefaultExperience().sound;
    const audio = vi.fn();
    vi.stubGlobal('Audio', audio);
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function unavailableAudioContext() {
        throw new Error('no audio');
      })
    );
    const runtime = new SoundRuntime(() => settings);
    await runtime.play('playClick');
    expect(audio).not.toHaveBeenCalled();
    settings.enabled = true;
    await expect(runtime.play('gameStarted')).resolves.toBeUndefined();
    runtime.dispose();
  });
  it('reports failed custom scripts through the optional preview callback', async () => {
    const settings = createDefaultExperience().sound;
    settings.enabled = true;
    settings.theme = 'custom';
    settings.script = 'self.onSchemaSound = () => [];';
    const status = vi.fn();
    // A missing frame environment fails safely before it can touch audio or launch state.
    const runtime = new SoundRuntime(() => settings, status);
    await runtime.play('playClick');
    expect(status).toHaveBeenCalledWith('failed');
    runtime.dispose();
  });
  it('routes custom event clips and stops them on disposal', async () => {
    vi.useFakeTimers();
    try {
      const settings = createDefaultExperience().sound;
      settings.enabled = true;
      settings.theme = 'custom';
      settings.clips.error = 'data:audio/ogg;base64,YWJj';
      const pause = vi.fn(),
        play = vi.fn().mockResolvedValue(undefined),
        load = vi.fn(),
        removeAttribute = vi.fn();
      const audioObject = {
        pause,
        play,
        load,
        removeAttribute,
        src: '',
        volume: 0,
        onended: undefined,
        onerror: undefined,
      };
      removeAttribute.mockImplementation((attribute: string) => {
        if (attribute === 'src') audioObject.src = '';
      });
      const audio = vi.fn(function (src: string) {
        audioObject.src = src;
        return audioObject;
      });
      vi.stubGlobal('Audio', audio);
      const runtime = new SoundRuntime(() => settings);
      await runtime.play('error');
      expect(audio).toHaveBeenCalledWith(settings.clips.error);
      expect(play).toHaveBeenCalledOnce();
      expect(audioObject.volume).toBe(settings.volume);
      expect(audioObject.src).toBe(settings.clips.error);
      runtime.dispose();
      expect(pause).toHaveBeenCalled();
      expect(removeAttribute).toHaveBeenCalledWith('src');
      expect(load).toHaveBeenCalledOnce();
      expect(audioObject.src).toBe('');
      expect(audioObject.onended).toBeNull();
      expect(audioObject.onerror).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      await runtime.play('profileSwitch');
      expect(audio).toHaveBeenCalledOnce();
      await vi.runAllTimersAsync();
    } finally {
      vi.useRealTimers();
    }
  });
  it('contains one declarative clip slot per launch interaction', () => {
    expect(Object.keys(createDefaultExperience().sound.clips)).toEqual([
      ...SOUND_EVENTS,
    ]);
  });
});
