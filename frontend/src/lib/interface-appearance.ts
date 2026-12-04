export const interfaceRanges = {
  textSize: { min: 13, max: 17, value: 14, step: 1 },
  cornerScale: { min: 0, max: 125, value: 100, step: 5 },
  surfaceTint: { min: 0, max: 150, value: 100, step: 5 },
} as const;

export type WindowControlStyle = 'material' | 'macos' | 'windows';

export function normalizeWindowControlStyle(value: unknown): WindowControlStyle {
  return value === 'macos' || value === 'windows' ? value : 'material';
}

export interface InterfaceAppearance {
  textSize: number;
  cornerScale: number;
  surfaceTint: number;
  navigationSide: 'left' | 'right';
  navigationLabels: boolean;
  windowControlStyle: WindowControlStyle;
}

export function normalizeInterfaceAppearance(
  input: unknown
): InterfaceAppearance {
  const value =
    input && typeof input === 'object'
      ? (input as Partial<InterfaceAppearance>)
      : {};
  function range(key: keyof typeof interfaceRanges) {
    const { min, max, step, value: fallback } = interfaceRanges[key];
    const number = value[key];
    return typeof number === 'number' && Number.isFinite(number)
      ? Math.min(max, Math.max(min, Math.round(number / step) * step))
      : fallback;
  }
  return {
    textSize: range('textSize'),
    cornerScale: range('cornerScale'),
    surfaceTint: range('surfaceTint'),
    navigationSide: value.navigationSide === 'right' ? 'right' : 'left',
    navigationLabels: value.navigationLabels !== false,
    windowControlStyle: normalizeWindowControlStyle(value.windowControlStyle),
  };
}
