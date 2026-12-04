import type { LauncherFont } from './model';
import {
  normalizeInterfaceAppearance,
  type InterfaceAppearance,
} from './interface-appearance';

export const HORIZON_ACCENT = '#7656fa';

export interface ThemeSettings {
  theme: 'light' | 'dark';
  accentColor: string;
  fontFamily?: LauncherFont;
  interfaceAppearance?: InterfaceAppearance;
  glassEnabled: boolean;
  glassBlur: number;
  glassOpacity: number;
  performanceMode?: 'economy' | 'balanced' | 'quality';
  experience?: { background?: { wallpaper?: string } };
}

export const LAUNCHER_FONTS: readonly {
  id: LauncherFont;
  stack: string;
  sample: string;
  label: Record<'en' | 'ru' | 'uk' | 'es' | 'pl' | 'de', string>;
  hint: Record<'en' | 'ru' | 'uk' | 'es' | 'pl' | 'de', string>;
}[] = [
  {
    id: 'roboto',
    stack:
      "'Roboto', -apple-system, 'SF Pro Text', 'Cantarell', 'Noto Sans', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
    sample: 'Aa',
    label: {
      en: 'Roboto Modern',
      ru: 'Roboto (Стандарт)',
      uk: 'Roboto (Стандарт)',
      es: 'Roboto Moderno',
      pl: 'Roboto Nowoczesny',
      de: 'Roboto Modern',
    },
    hint: {
      en: 'Clean Material 3 sans-serif',
      ru: 'Фирменный гротеск Material 3',
      uk: 'Фірмовий гротеск Material 3',
      es: 'Sans-serif limpia de Material 3',
      pl: 'Czysty krój Material 3',
      de: 'Klare Material-3-Groteskschrift',
    },
  },
  {
    id: 'grotesk',
    stack:
      "'Bahnschrift', 'DIN Alternate', 'Ubuntu Sans', 'Helvetica Neue', 'Franklin Gothic Medium', system-ui, sans-serif",
    sample: 'DIN',
    label: {
      en: 'Bahnschrift HUD',
      ru: 'Bahnschrift (Геометрия)',
      uk: 'Bahnschrift (Геометрія)',
      es: 'Bahnschrift HUD',
      pl: 'Bahnschrift HUD',
      de: 'Bahnschrift HUD',
    },
    hint: {
      en: 'Industrial geometric display',
      ru: 'Индустриальный кибер-стиль',
      uk: 'Індустріальний кібер-стиль',
      es: 'Estilo geométrico industrial',
      pl: 'Industrialny styl geometryczny',
      de: 'Industrieller Geometrie-Stil',
    },
  },
  {
    id: 'jetbrains',
    stack:
      "'JetBrains Mono', 'Cascadia Code', 'Cascadia Mono', 'SF Mono', 'Fira Code', 'Liberation Mono', 'DejaVu Sans Mono', Consolas, ui-monospace, monospace",
    sample: '01',
    label: {
      en: 'Tech Mono',
      ru: 'Tech Mono (Кодерский)',
      uk: 'Tech Mono (Кодерський)',
      es: 'Tech Mono',
      pl: 'Tech Mono',
      de: 'Tech Mono',
    },
    hint: {
      en: 'Developer terminal & code vibe',
      ru: 'Моноширинный терминал',
      uk: 'Моноширинний термінал',
      es: 'Estilo terminal de código',
      pl: 'Styl terminala i kodu',
      de: 'Terminal- und Code-Ästhetik',
    },
  },
  {
    id: 'serif',
    stack:
      "Georgia, 'Palatino Linotype', 'Book Antiqua', Cambria, 'Liberation Serif', 'DejaVu Serif', serif",
    sample: 'Qq',
    label: {
      en: 'Editorial Serif',
      ru: 'Georgia (Книжный)',
      uk: 'Georgia (Книжковий)',
      es: 'Serif Editorial',
      pl: 'Szeryfowy',
      de: 'Editorial Serif',
    },
    hint: {
      en: 'Classic chronicle & RPG book style',
      ru: 'Атмосфера хроник и книг',
      uk: 'Атмосфера хронік і книг',
      es: 'Estilo clásico de crónica RPG',
      pl: 'Klasyczny styl kroniki RPG',
      de: 'Klassischer Chronik- & Buchstil',
    },
  },
  {
    id: 'rounded',
    stack:
      "'Trebuchet MS', 'SF Pro Rounded', 'Ubuntu', 'Segoe Print', Verdana, 'Liberation Sans', system-ui, sans-serif",
    sample: 'Rg',
    label: {
      en: 'Humanist Soft',
      ru: 'Trebuchet (Мягкий)',
      uk: 'Trebuchet (М’який)',
      es: 'Humanista Suave',
      pl: 'Miękki Humanistyczny',
      de: 'Weiche Humanist',
    },
    hint: {
      en: 'Warm expressive character',
      ru: 'Живой дружелюбный характер',
      uk: 'Живий доброзичливий характер',
      es: 'Carácter cálido y expresivo',
      pl: 'Ciepły, wyrazisty charakter',
      de: 'Warmer, ausdrucksstarker Charakter',
    },
  },
  {
    id: 'arcade',
    stack:
      "'Silkscreen', 'Press Start 2P', Menlo, 'Liberation Mono', 'Lucida Console', 'Courier New', monospace",
    sample: '8B',
    label: {
      en: 'Retro Console',
      ru: 'Arcade (Ретро)',
      uk: 'Arcade (Ретро)',
      es: 'Consola Retro',
      pl: 'Retro Konsola',
      de: 'Retro-Konsole',
    },
    hint: {
      en: 'Blocky old-school arcade feel',
      ru: 'Олдскульный блочный стиль',
      uk: 'Олдскульний блоковий стиль',
      es: 'Estilo arcade clásico en bloques',
      pl: 'Klasyczny styl arcade',
      de: 'Klassischer Block-Arcade-Look',
    },
  },
] as const;

export function resolveLauncherFontStack(font?: LauncherFont): string {
  const match = LAUNCHER_FONTS.find((entry) => entry.id === font);
  return match ? match.stack : LAUNCHER_FONTS[0].stack;
}

export const DEFAULT_ACCENT = '#b55342';

type RGB = [number, number, number];

/** Only literal RGB hex colors are allowed in inline CSS variables. */
export function sanitizeColor(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_ACCENT;
  const color = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) {
    return `#${[...color.slice(1)].map((digit) => digit + digit).join('')}`;
  }
  return DEFAULT_ACCENT;
}

function rgb(color: string): RGB {
  return [1, 3, 5].map((offset) =>
    parseInt(color.slice(offset, offset + 2), 16)
  ) as RGB;
}

function hex(color: RGB): string {
  return `#${color.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

function mix(first: string, second: string, amount: number): string {
  const start = rgb(first);
  const end = rgb(second);
  return hex(
    start.map(
      (channel, index) => channel + (end[index] - channel) * amount
    ) as RGB
  );
}

function luminance(color: string): number {
  const channels = rgb(color).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function contrastRatio(first: string, second: string): number {
  const values = [
    luminance(sanitizeColor(first)),
    luminance(sanitizeColor(second)),
  ];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

/** Black or white guarantees at least 4.5:1 against every opaque RGB accent. */
export function contrastText(color: string): '#000000' | '#ffffff' {
  const accent = sanitizeColor(color);
  return contrastRatio(accent, '#000000') >= contrastRatio(accent, '#ffffff')
    ? '#000000'
    : '#ffffff';
}

function readableAccent(
  accent: string,
  surfaces: string[],
  dark: boolean
): string {
  const target = dark ? '#ffffff' : '#000000';
  for (let step = 0; step <= 100; step++) {
    const color = mix(accent, target, step / 100);
    if (surfaces.every((surface) => contrastRatio(color, surface) >= 4.6))
      return color;
  }
  return target;
}

function bounded(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, value))
    : fallback;
}

// Layout and opacity changes reuse the contrast-corrected palette.
const palettes = new Map<string, ReturnType<typeof calculatePalette>>();
function calculatePalette(
  accent: string,
  dark: boolean,
  tint: number,
  horizon: boolean
) {
  // Keep dark base neutral warm charcoal so non-default accents never pick up an unwanted tint
  const page = horizon
    ? '#0e0d15'
    : mix(dark ? '#141415' : '#fafaf8', accent, tint * (dark ? 0.025 : 0.03));
  const surface = horizon
    ? '#171522'
    : mix(dark ? '#1b1b1d' : '#ffffff', accent, tint * (dark ? 0.05 : 0.06));
  const soft = horizon
    ? '#1f1c2d'
    : mix(dark ? '#292b2e' : '#f1f2ef', accent, tint * 0.1);
  const high = horizon
    ? '#2c263d'
    : mix(dark ? '#333538' : '#e8eae5', accent, tint * 0.12);
  const highest = horizon
    ? '#363047'
    : mix(dark ? '#3d3f42' : '#dfe2da', accent, tint * 0.14);
  const container = mix(
    horizon ? '#211c34' : dark ? '#1e1c1a' : '#ffffff',
    accent,
    dark ? 0.38 : 0.25
  );
  const accentContrast = contrastText(accent);
  const accentLight = container;
  const readable = readableAccent(
    accent,
    [page, surface, soft, high, highest, accentLight],
    dark
  );
  const target = accentContrast === '#ffffff' ? '#000000' : '#ffffff';
  const proposedHover = mix(accent, target, 0.12);
  const hover =
    contrastRatio(proposedHover, accentContrast) >= 4.5
      ? proposedHover
      : accent;
  return {
    accentContrast,
    accentLight,
    readable,
    hover,
    page,
    surface,
    soft,
    high,
    highest,
    container,
  };
}
function accentPalette(
  accent: string,
  dark: boolean,
  tint: number,
  horizon: boolean
) {
  const key = `${dark}:${accent}:${tint}:${horizon}`;
  let palette = palettes.get(key);
  if (!palette) {
    palette = calculatePalette(accent, dark, tint, horizon);
    if (palettes.size >= 16) palettes.delete(palettes.keys().next().value!);
    palettes.set(key, palette);
  }
  return palette;
}

const themeVarsCache = new Map<string, string>();
function finiteKey(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : 'd';
}

/** Pure, sanitized CSS tokens: suitable for both saved settings and a live draft. */
export function themeVariables(
  settings: Partial<ThemeSettings>,
  horizon = false
): string {
  if (horizon) {
    settings = {
      theme: 'dark',
      accentColor: HORIZON_ACCENT,
      performanceMode: settings.performanceMode,
    };
  }
  const dark = settings.theme === 'dark';
  const accent = sanitizeColor(settings.accentColor);
  const font = settings.fontFamily ?? 'roboto';
  const glass = Boolean(settings.glassEnabled);
  const blur = finiteKey(settings.glassBlur);
  const opacity = finiteKey(settings.glassOpacity);
  const perf = settings.performanceMode ?? 'balanced';
  const hasWallpaper = Boolean(
    settings.experience?.background?.wallpaper?.trim()
  );
  const appearance = normalizeInterfaceAppearance(settings.interfaceAppearance);
  const key = `${dark}|${accent}|${font}|${glass}|${blur}|${opacity}|${perf}|${hasWallpaper}|${horizon}|${appearance.textSize}|${appearance.cornerScale}|${appearance.surfaceTint}`;
  const cached = themeVarsCache.get(key);
  if (cached !== undefined) return cached;

  const result = computeThemeVariables(settings, appearance, horizon);
  if (themeVarsCache.size >= 16) {
    themeVarsCache.delete(themeVarsCache.keys().next().value!);
  }
  themeVarsCache.set(key, result);
  return result;
}

function computeThemeVariables(
  settings: Partial<ThemeSettings>,
  appearance: InterfaceAppearance,
  horizon: boolean
): string {
  const dark = settings.theme === 'dark';
  const accent = sanitizeColor(settings.accentColor);
  const {
    accentContrast,
    accentLight,
    readable,
    hover,
    page,
    surface,
    soft,
    high,
    highest,
    container,
  } = accentPalette(accent, dark, appearance.surfaceTint / 100, horizon);
  const secondaryContainer = mix(high, accent, dark ? 0.2 : 0.15);
  const header = horizon ? '#12101c' : page;
  const border = mix(dark ? '#49454f' : '#cac4d0', accent, 0.08);
  const opacity = bounded(settings.glassOpacity, 0.85, 0.15, 1);
  const requestedBlur = bounded(settings.glassBlur, 20, 0, 60);
  const wallpaper = !!settings.experience?.background?.wallpaper;
  const panelOpacity = settings.glassEnabled
    ? Math.max(wallpaper ? 0.88 : 0, opacity)
    : 1;
  const effectiveBlur =
    settings.performanceMode === 'economy'
      ? 0
      : settings.performanceMode === 'quality'
        ? requestedBlur
        : Math.min(requestedBlur, 6);
  const variables: Record<string, string | number> = {
    '--font-sans': resolveLauncherFontStack(settings.fontFamily),
    '--ui-text-offset': `${appearance.textSize - 14}px`,
    '--ui-corner-factor': appearance.cornerScale / 100,
    '--accent': accent,
    '--gradient-accent': accent === DEFAULT_ACCENT ? '#e77a59' : accent,
    '--accent-rgb': rgb(accent).join(', '),
    '--accent-dark': readable,
    '--accent-light': accentLight,
    '--accent-contrast': accentContrast,
    '--accent-hover': hover,
    '--accent-border': mix(border, accent, 0.35),
    '--page': page,
    '--page-rgb': rgb(page).join(', '),
    '--surface': surface,
    '--surface-rgb': rgb(surface).join(', '),
    '--surface-soft': soft,
    '--surface-soft-rgb': rgb(soft).join(', '),
    '--surface-raised': soft,
    '--surface-floating': surface,
    '--surface-floating-soft': soft,
    '--header': header,
    '--header-rgb': rgb(header).join(', '),
    '--win-surface': `rgba(${rgb(surface).join(', ')}, ${panelOpacity})`,
    '--win-surface-soft': `rgba(${rgb(soft).join(', ')}, ${panelOpacity})`,
    '--win-surface-hover': `rgba(${rgb(surface).join(', ')}, ${Math.max(0.94, panelOpacity)})`,
    '--win-header': `rgba(${rgb(header).join(', ')}, ${Math.max(0.9, panelOpacity)})`,
    '--win-modal': surface,
    '--border': border,
    '--border-soft': dark ? '#303640' : '#e8ecf1',
    '--border-strong': dark ? '#535d70' : '#c4cedc',
    '--text': horizon ? '#f4f2ff' : dark ? '#e6e0e9' : '#1d1b20',
    '--text-soft': horizon ? '#b8b3cc' : dark ? '#bdc4d1' : '#5c6575',
    '--muted': horizon ? '#aaa4bd' : dark ? '#a3acbc' : '#6b7381',
    '--placeholder': horizon ? '#aaa4bd' : dark ? '#959ead' : '#7c8493',
    '--icon': horizon ? '#b8b3cc' : dark ? '#b7c1d3' : '#7a8596',
    '--shadow': dark ? '0, 0, 0' : '40, 47, 57',
    '--overlay': dark ? '0, 0, 0' : '38, 45, 56',
    '--danger': dark ? '#e8aa91' : '#935b45',
    '--danger-surface': dark ? '#382923' : '#faf2ed',
    '--warning': dark ? '#edc576' : '#765314',
    '--danger-border': dark ? '#6f4b3a' : '#ead8c8',
    '--glass-blur': `${effectiveBlur}px`,
    '--glass-filter':
      panelOpacity < 1 && effectiveBlur > 0
        ? `blur(${effectiveBlur}px)`
        : 'none',
    // Full-window blur is reserved for quality mode. A dimmed overlay keeps
    // dialogs distinct without an extra full-screen filter pass during motion.
    '--overlay-filter':
      settings.performanceMode === 'quality' ? 'blur(6px)' : 'none',
    '--glass-opacity': opacity,
    '--color-scheme': dark ? 'dark' : 'light',
    // Material 3 / Android Expressive Design Tokens
    '--m3-shape-full': appearance.cornerScale === 0 ? '0px' : '9999px',
    '--m3-shape-xl': `${(32 * appearance.cornerScale) / 100}px`,
    '--m3-shape-large': `${(28 * appearance.cornerScale) / 100}px`,
    '--m3-shape-medium': `${(20 * appearance.cornerScale) / 100}px`,
    '--m3-shape-small': `${(12 * appearance.cornerScale) / 100}px`,
    '--m3-surface-container-lowest': dark ? '#111112' : '#ffffff',
    '--m3-surface-container-low': surface,
    '--m3-surface-container': soft,
    '--m3-surface-container-high': high,
    '--m3-surface-container-highest': highest,
    '--m3-outline': dark
      ? 'rgba(202, 196, 208, 0.45)'
      : 'rgba(121, 116, 126, 0.45)',
    '--m3-outline-variant': dark
      ? 'rgba(202, 196, 208, 0.18)'
      : 'rgba(121, 116, 126, 0.22)',
    '--m3-secondary-container': secondaryContainer,
    '--m3-on-secondary-container': contrastText(secondaryContainer),
    '--m3-primary-container': container,
    '--m3-on-primary-container': readable,
    '--m3-active-pill': container,
  };
  return Object.entries(variables)
    .map(([name, value]) => `${name}:${value}`)
    .join(';');
}
