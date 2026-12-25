import type { Locale } from './i18n';
import type { PerformanceMode } from './performance';

/** Snow is a winter-holiday extra: December 1 through January 15 (local time). */
export function isSnowSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 15);
}

/** Time until the next local midnight (plus a second), when the season can change. */
export function msUntilNextDay(now: Date = new Date()): number {
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1
  );
  return Math.max(1000, next.getTime() - now.getTime());
}

export const snowCopy: Record<Locale, { title: string; help: string }> = {
  en: {
    title: 'Falling snow',
    help: 'Gentle snowfall over the launcher for the winter holidays (Dec 1 – Jan 15). It switches itself off afterwards.',
  },
  ru: {
    title: 'Падающий снег',
    help: 'Лёгкий снегопад в лаунчере на зимние праздники (с 1 декабря по 15 января). После этого он выключается сам.',
  },
  uk: {
    title: 'Падаючий сніг',
    help: 'Легкий снігопад у лаунчері на зимові свята (з 1 грудня по 15 січня). Після цього він вимикається сам.',
  },
  es: {
    title: 'Nieve cayendo',
    help: 'Una nevada suave sobre el lanzador durante las fiestas de invierno (del 1 de diciembre al 15 de enero). Después se desactiva sola.',
  },
  pl: {
    title: 'Padający śnieg',
    help: 'Delikatne opady śniegu w launcherze w okresie zimowych świąt (od 1 grudnia do 15 stycznia). Potem wyłączają się same.',
  },
  de: {
    title: 'Fallender Schnee',
    help: 'Sanfter Schneefall im Launcher zur Winterzeit (1. Dezember bis 15. Januar). Danach schaltet er sich von selbst ab.',
  },
};

const FRAME_RATE: Record<PerformanceMode, number> = {
  economy: 30,
  balanced: 45,
  quality: 60,
};
const DENSITY: Record<PerformanceMode, number> = {
  economy: 0.4,
  balanced: 0.7,
  quality: 1,
};

export function snowFrameInterval(mode: PerformanceMode): number {
  return 1000 / FRAME_RATE[mode];
}

/** About one flake per 9,000 px² (capped), still only a few dozen cheap sprite draws per frame. */
export function snowFlakeCount(
  width: number,
  height: number,
  mode: PerformanceMode
): number {
  if (!(width > 0) || !(height > 0)) return 0;
  const base = Math.min(140, Math.max(30, Math.round((width * height) / 9000)));
  return Math.max(14, Math.round(base * DENSITY[mode]));
}

/** Flake sprites: a soft round dot or a six-armed crystal on the larger, closer flakes. */
export const SNOW_DOT = 0;
export const SNOW_CRYSTAL = 1;

export interface SnowField {
  width: number;
  height: number;
  count: number;
  /** Horizontal base position, vertical position and radius, in CSS pixels. */
  x: Float32Array;
  y: Float32Array;
  radius: Float32Array;
  /** Fall speed (px/s), sway amplitude (px), sway frequency (rad/s), phase (rad), opacity. */
  speed: Float32Array;
  sway: Float32Array;
  frequency: Float32Array;
  phase: Float32Array;
  alpha: Float32Array;
  /** Accumulated wind drift per flake, so far-away flakes drift less. */
  drift: Float32Array;
  /** Sprite kind, plus rotation (rad) and spin (rad/s), which only crystals use. */
  kind: Uint8Array;
  angle: Float32Array;
  spin: Float32Array;
}

export type Random = () => number;

function seed(field: SnowField, index: number, random: Random, anywhere: boolean) {
  // Depth squared biases toward small, distant flakes; a few large ones sit in front.
  const depth = random() ** 1.6;
  const crystal = depth > 0.55 && random() < 0.7;
  field.kind[index] = crystal ? SNOW_CRYSTAL : SNOW_DOT;
  field.radius[index] = 1.5 + depth * 5;
  field.speed[index] = 22 + depth * 44 + random() * 10;
  field.sway[index] = 6 + random() * 18;
  field.frequency[index] = 0.5 + random() * 0.9;
  field.phase[index] = random() * Math.PI * 2;
  field.alpha[index] = 0.6 + depth * 0.4;
  field.drift[index] = 0;
  field.angle[index] = random() * Math.PI * 2;
  field.spin[index] = (random() - 0.5) * 0.9;
  field.x[index] = random() * field.width;
  field.y[index] = anywhere
    ? random() * field.height
    : -field.radius[index] * 2 - random() * 40;
}

export function createSnowField(
  width: number,
  height: number,
  count: number,
  random: Random = Math.random
): SnowField {
  const size = Math.max(0, Math.floor(count));
  const field: SnowField = {
    width,
    height,
    count: size,
    x: new Float32Array(size),
    y: new Float32Array(size),
    radius: new Float32Array(size),
    speed: new Float32Array(size),
    sway: new Float32Array(size),
    frequency: new Float32Array(size),
    phase: new Float32Array(size),
    alpha: new Float32Array(size),
    drift: new Float32Array(size),
    kind: new Uint8Array(size),
    angle: new Float32Array(size),
    spin: new Float32Array(size),
  };
  for (let index = 0; index < size; index++) seed(field, index, random, true);
  return field;
}

/** Keeps flakes where they are on screen when the window is resized. */
export function resizeSnowField(
  field: SnowField,
  width: number,
  height: number,
  count: number,
  random: Random = Math.random
): SnowField {
  if (!(width > 0) || !(height > 0)) return createSnowField(0, 0, 0, random);
  const next = createSnowField(width, height, count, random);
  const keep = Math.min(field.count, next.count);
  const scaleX = field.width > 0 ? width / field.width : 1;
  const scaleY = field.height > 0 ? height / field.height : 1;
  for (let index = 0; index < keep; index++) {
    next.x[index] = Math.min(width, field.x[index] * scaleX);
    next.y[index] = Math.min(height, field.y[index] * scaleY);
    next.radius[index] = field.radius[index];
    next.speed[index] = field.speed[index];
    next.sway[index] = field.sway[index];
    next.frequency[index] = field.frequency[index];
    next.phase[index] = field.phase[index];
    next.alpha[index] = field.alpha[index];
    next.drift[index] = field.drift[index];
    next.kind[index] = field.kind[index];
    next.angle[index] = field.angle[index];
    next.spin[index] = field.spin[index];
  }
  return next;
}

/** Slow, wandering breeze (px/s). Always small so snow stays calm. */
export function snowWind(seconds: number): number {
  return Math.sin(seconds * 0.17) * 9 + Math.sin(seconds * 0.043 + 1.3) * 6;
}

/** Longest simulated step, so a stalled frame never makes the snow jump. */
export const MAX_SNOW_STEP = 0.1;

export function stepSnowField(
  field: SnowField,
  elapsedSeconds: number,
  seconds: number,
  random: Random = Math.random
): void {
  const dt = Math.min(MAX_SNOW_STEP, Math.max(0, elapsedSeconds));
  if (dt === 0) return;
  const wind = snowWind(seconds);
  for (let index = 0; index < field.count; index++) {
    const radius = field.radius[index];
    field.y[index] += field.speed[index] * dt;
    // Larger (closer) flakes feel more of the wind.
    field.drift[index] += wind * (radius / 4.2) * dt;
    field.angle[index] += field.spin[index] * dt;
    if (field.y[index] - radius > field.height) {
      seed(field, index, random, false);
    }
  }
}

/** Current horizontal position, wrapped so flakes re-enter from the other edge. */
export function snowFlakeX(field: SnowField, index: number, seconds: number): number {
  const span = field.width + 24;
  const raw =
    field.x[index] +
    field.drift[index] +
    Math.sin(seconds * field.frequency[index] + field.phase[index]) *
      field.sway[index];
  const wrapped = ((raw + 12) % span + span) % span;
  return wrapped - 12;
}
