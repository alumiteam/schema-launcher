import type { Settings } from './model';

function equalValues(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    Array.isArray(left) !== Array.isArray(right)
  )
    return false;
  const first = left as Record<string, unknown>;
  const second = right as Record<string, unknown>;
  const keys = Object.keys(first);
  if (keys.length !== Object.keys(second).length) return false;
  const nested: [unknown, unknown][] = [];
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(second, key)) return false;
    const value = first[key];
    const other = second[key];
    if (Object.is(value, other)) continue;
    if (value !== null && typeof value === 'object')
      nested.push([value, other]);
    else return false;
  }
  // Ordinary sliders and text inputs should settle the comparison before
  // visiting embedded wallpaper, audio clips, or extension configuration.
  return nested.every(([value, other]) => equalValues(value, other));
}

/** Settings are JSON data; compare their values without encoding embedded media. */
export function settingsEqual(left: Settings, right: Settings): boolean {
  return equalValues(left, right);
}
