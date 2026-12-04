import {
  createDefaultExperience,
  normalizeExperience,
  PRESET_MAX_BYTES,
  type ExperienceSettings,
} from './experience';
import { sanitizeColor } from './theme';
import { LAUNCHER_FONT_IDS, type LauncherFont } from './model';
import { normalizeInterfaceAppearance, type InterfaceAppearance } from './interface-appearance';

export interface SchemaPreset {
  format: 'schema-theme';
  version: 1;
  name: string;
  appearance: {
    theme: 'light' | 'dark';
    accentColor: string;
    glassEnabled: boolean;
    glassBlur: number;
    glassOpacity: number;
    compact: boolean;
    fontFamily?: LauncherFont;
    interfaceAppearance?: InterfaceAppearance;
    experience: ExperienceSettings;
  };
}
function number(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}
export function parsePreset(json: string): SchemaPreset {
  if (new TextEncoder().encode(json).byteLength > PRESET_MAX_BYTES)
    throw new Error('experiencePresetError');
  const source = JSON.parse(json);
  if (
    !source ||
    source.format !== 'schema-theme' ||
    source.version !== 1 ||
    !source.appearance ||
    typeof source.appearance !== 'object' ||
    Array.isArray(source.appearance)
  )
    throw new Error('experiencePresetError');
  const appearance = source.appearance;
  // Explicit allow-list excludes accounts, paths, credentials and executable launch arguments.
  return {
    format: 'schema-theme',
    version: 1,
    name:
      typeof source.name === 'string'
        ? source.name.replace(/[\u0000-\u001f]/g, '').slice(0, 80)
        : 'Schema theme',
    appearance: {
      theme: appearance.theme === 'dark' ? 'dark' : 'light',
      accentColor: sanitizeColor(appearance.accentColor),
      glassEnabled: appearance.glassEnabled === true,
      glassBlur: number(appearance.glassBlur, 20, 0, 60),
      glassOpacity: number(appearance.glassOpacity, 0.85, 0.15, 1),
      compact: appearance.compact === true,
      ...(LAUNCHER_FONT_IDS.includes(appearance.fontFamily) && { fontFamily: appearance.fontFamily }),
      ...(appearance.interfaceAppearance && { interfaceAppearance: normalizeInterfaceAppearance(appearance.interfaceAppearance) }),
      experience: normalizeExperience(appearance.experience),
    },
  };
}
export function serializePreset(
  name: string,
  appearance: SchemaPreset['appearance'],
  includeWallpaper = true
): string {
  const { theme, accentColor, glassEnabled, glassBlur, glassOpacity, compact, fontFamily, interfaceAppearance } = appearance;
  const experience = normalizeExperience(appearance.experience);
  if (!includeWallpaper) experience.background.wallpaper = '';
  return JSON.stringify(
    parsePreset(
      JSON.stringify({ format: 'schema-theme', version: 1, name, appearance: {
        theme, accentColor, glassEnabled, glassBlur, glassOpacity, compact, fontFamily, interfaceAppearance, experience,
      } })
    ),
    null,
    2
  );
}
export const builtinPresets: SchemaPreset[] = [
  {
    name: 'Cyberpunk Theme',
    theme: 'dark',
    accentColor: '#bf62e6',
    mode: 'gradient',
    sound: 'futuristic',
  },
  {
    name: 'Retro Vanilla',
    theme: 'light',
    accentColor: '#648c47',
    mode: 'off',
    sound: 'retro',
  },
  {
    name: 'Minimal Dark',
    theme: 'dark',
    accentColor: '#83949e',
    mode: 'off',
    sound: 'retro',
  },
].map((value) => {
  const experience = createDefaultExperience();
  experience.background.mode =
    value.mode as ExperienceSettings['background']['mode'];
  experience.sound.theme = value.sound as ExperienceSettings['sound']['theme'];
  return parsePreset(
    JSON.stringify({
      format: 'schema-theme',
      version: 1,
      name: value.name,
      appearance: {
        theme: value.theme,
        accentColor: value.accentColor,
        glassEnabled: value.mode !== 'off',
        glassBlur: 20,
        glassOpacity: 0.8,
        compact: false,
        experience,
      },
    })
  );
});

export function presetURL(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    throw new Error('experienceUrlError');
  return url;
}
/** Shared URLs must allow CORS in browser preview. Desktop can supply a native loader. */
export async function loadPresetURL(value: string): Promise<string> {
  const url = presetURL(value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url.href, {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (
      !response.ok ||
      Number(response.headers.get('content-length')) > PRESET_MAX_BYTES
    )
      throw new Error('experienceUrlError');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('experienceUrlError');
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      bytes += item.value.byteLength;
      if (bytes > PRESET_MAX_BYTES) {
        await reader.cancel();
        throw new Error('experiencePresetError');
      }
      chunks.push(item.value);
    }
    const joined = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      joined.set(chunk, offset);
      offset += chunk.length;
    }
    return new TextDecoder().decode(joined);
  } finally {
    clearTimeout(timer);
  }
}
