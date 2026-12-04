export const SOUND_EVENTS = [
  'playClick',
  'gameStarted',
  'error',
  'profileSwitch',
  'welcomeComplete',
] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];
export type BackgroundMode = 'off' | 'gradient';
export interface SoundSettings {
  enabled: boolean;
  theme: 'retro' | 'futuristic' | 'custom';
  volume: number;
  clips: Record<SoundEvent, string>;
  script: string;
  stylesheet: string;
}
export interface BackgroundSettings {
  mode: BackgroundMode;
  wallpaper: string;
  skin: string;
  motion: boolean;
}
export interface ExperienceSettings {
  sound: SoundSettings;
  background: BackgroundSettings;
}
export const AUDIO_MAX_BYTES = 96 * 1024;
export const WALLPAPER_MAX_CHARS = 390 * 1024;
export const SKIN_MAX_CHARS = 70 * 1024;
export const PRESET_MAX_BYTES = 1536 * 1024;
export const SOUND_SCRIPT_MAX_BYTES = 32 * 1024;
export const SOUND_STYLE_MAX_BYTES = 16 * 1024;

export function soundSource(
  value: unknown,
  kind: 'script' | 'stylesheet'
): string {
  return typeof value === 'string' &&
    new TextEncoder().encode(value).byteLength <=
      (kind === 'script' ? SOUND_SCRIPT_MAX_BYTES : SOUND_STYLE_MAX_BYTES)
    ? value
    : '';
}

export function createDefaultExperience(): ExperienceSettings {
  return {
    sound: {
      enabled: false,
      theme: 'futuristic',
      volume: 0.35,
      clips: {
        playClick: '',
        gameStarted: '',
        error: '',
        profileSwitch: '',
        welcomeComplete: '',
      },
      script: '',
      stylesheet: '',
    },
    background: { mode: 'off', wallpaper: '', skin: '', motion: true },
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function bounded(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}
/** Only bounded, embedded media can enter schema.json. SVG and network URLs are excluded. */
export function mediaDataUrl(
  value: unknown,
  kind: 'audio' | 'wallpaper' | 'skin'
): string {
  if (typeof value !== 'string') return '';
  const max =
    kind === 'audio'
      ? Math.ceil((AUDIO_MAX_BYTES * 4) / 3) + 128
      : kind === 'skin'
        ? SKIN_MAX_CHARS
        : WALLPAPER_MAX_CHARS;
  const mime =
    kind === 'audio'
      ? '(?:audio/(?:mpeg|mp3|wav|x-wav|ogg|webm|mp4|aac|flac))'
      : kind === 'skin'
        ? 'image/png'
        : 'image/(?:png|jpeg|webp)';
  return value.length <= max &&
    new RegExp(`^data:${mime};base64,[A-Za-z0-9+/]+={0,2}$`).test(value)
    ? value
    : '';
}
export function normalizeExperience(value: unknown): ExperienceSettings {
  const defaults = createDefaultExperience();
  const source = record(value),
    sound = record(source.sound),
    clips = record(sound.clips);
  const background = record(source.background);
  const mode = background.mode === 'particles' ? 'gradient' : background.mode;
  const modes = ['off', 'gradient'];
  return {
    sound: {
      enabled: sound.enabled === true,
      theme: ['retro', 'futuristic', 'custom'].includes(String(sound.theme))
        ? (sound.theme as SoundSettings['theme'])
        : defaults.sound.theme,
      volume: bounded(sound.volume, defaults.sound.volume, 0, 1),
      clips: Object.fromEntries(
        SOUND_EVENTS.map((event) => [
          event,
          mediaDataUrl(clips[event], 'audio'),
        ])
      ) as Record<SoundEvent, string>,
      script: soundSource(sound.script, 'script'),
      stylesheet: soundSource(sound.stylesheet, 'stylesheet'),
    },
    background: {
      mode: modes.includes(String(mode)) ? (mode as BackgroundMode) : 'off',
      wallpaper: mediaDataUrl(background.wallpaper, 'wallpaper'),
      skin: mediaDataUrl(background.skin, 'skin'),
      motion: background.motion !== false,
    },
  };
}

/** Small RGB buckets favour distinct, vibrant, readable accent colors over dull background pixels. */
export function extractPalette(pixels: ArrayLike<number>, count = 6): string[] {
  let totalLum = 0;
  let sampleCount = 0;
  const buckets = new Map<
    number,
    { r: number; g: number; b: number; count: number }
  >();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      a = pixels[i + 3];
    if (a < 180) continue;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    totalLum += lum;
    sampleCount++;
    if (Math.max(r, g, b) < 30 || Math.min(r, g, b) > 238) continue;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.count++;
    buckets.set(key, bucket);
  }

  const isLightBackground = sampleCount > 0 && totalLum / sampleCount > 0.5;
  const targetLum = isLightBackground ? 0.54 : 0.48;

  function bucketScore(b: { r: number; g: number; b: number; count: number }) {
    const avgR = b.r / b.count;
    const avgG = b.g / b.count;
    const avgB = b.b / b.count;
    const max = Math.max(avgR, avgG, avgB);
    const min = Math.min(avgR, avgG, avgB);
    const delta = max - min;
    const sat = max === 0 ? 0 : delta / max;
    const lum = (0.299 * avgR + 0.587 * avgG + 0.114 * avgB) / 255;

    // On a light background, heavily penalize overly dark muddy/shadow colors (lum < 0.35)
    if (isLightBackground && lum < 0.35) {
      return Math.sqrt(b.count) * 0.0001;
    }

    // Strongly prioritize vibrant chromatic accents over large expanses of dull stone/dirt/fog.
    // Use Math.sqrt(b.count) so background area cannot overwhelm foreground accents.
    const isChromatic = delta >= 26 && sat >= 0.2;
    const satWeight = isChromatic ? Math.pow(sat, 2.0) : 0.0001;
    const lumWeight = Math.max(0.1, 1 - Math.abs(lum - targetLum) * 1.5);
    return Math.sqrt(b.count) * satWeight * lumWeight;
  }

  const sortedBuckets = [...buckets.values()].sort((a, b) => {
    const scoreDiff = bucketScore(b) - bucketScore(a);
    return Math.abs(scoreDiff) > 0.0001 ? scoreDiff : b.count - a.count;
  });

  const selected: number[][] = [];
  for (const entry of sortedBuckets) {
    const rgb = [entry.r, entry.g, entry.b].map((v) =>
      Math.round(v / entry.count)
    );
    if (
      selected.every(
        (other) =>
          rgb.reduce((sum, v, i) => sum + (v - other[i]) ** 2, 0) > 1800
      )
    )
      selected.push(rgb);
    if (selected.length >= count) break;
  }
  return selected.map(
    (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
  );
}

export async function readImage(
  file: File,
  skin = false
): Promise<{ dataUrl: string; palette: string[] }> {
  if (
    !(skin
      ? file.type === 'image/png'
      : /^image\/(png|jpeg|webp)$/.test(file.type)) ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error('experienceImageError');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (
      !image.width ||
      !image.height ||
      image.width * image.height > 40_000_000
    )
      throw new Error('experienceImageError');
    if (skin && (image.width !== 64 || ![32, 64].includes(image.height)))
      throw new Error('experienceSkinError');
    const sample = document.createElement('canvas');
    const sampleSize = skin ? 64 : 128;
    sample.width = sampleSize;
    sample.height = sampleSize;
    const sampleContext = sample.getContext('2d');
    if (!sampleContext) throw new Error('experienceImageError');
    sampleContext.drawImage(image, 0, 0, sampleSize, sampleSize);
    const palette = extractPalette(
      sampleContext.getImageData(0, 0, sampleSize, sampleSize).data
    );
    sample.width = 0;
    sample.height = 0;

    const canvas = document.createElement('canvas');
    const scale = skin
      ? 1
      : Math.min(1, 1600 / Math.max(image.width, image.height));
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('experienceImageError');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL(skin ? 'image/png' : 'image/jpeg', 0.8);
    if (!skin)
      for (const quality of [0.65, 0.5, 0.35, 0.2]) {
        if (dataUrl.length <= WALLPAPER_MAX_CHARS) break;
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
    canvas.width = 0;
    canvas.height = 0;
    if (!mediaDataUrl(dataUrl, skin ? 'skin' : 'wallpaper'))
      throw new Error('experienceImageError');
    return { dataUrl, palette };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readAudio(file: File): Promise<string> {
  if (
    file.size > AUDIO_MAX_BYTES ||
    !/^audio\/(mpeg|mp3|wav|x-wav|ogg|webm|mp4|aac|flac)$/.test(file.type)
  )
    throw new Error('experienceAudioError');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = mediaDataUrl(reader.result, 'audio');
      data ? resolve(data) : reject(new Error('experienceAudioError'));
    };
    reader.onerror = () => reject(new Error('experienceAudioError'));
    reader.readAsDataURL(file);
  });
}
