import type { IconNode } from '@lucide/svelte';

// Compact desktop symbols; game subjects use square silhouettes and filled details.
export const UI_ICONS = {
  instances: [
    ['path', { d: 'M3 6h7l2 2h9v12H3z' }],
    ['path', { d: 'M3 6V4h7l2 2h7' }],
    [
      'path',
      {
        d: 'M6 12h4v4H6zm7 0h5v1h-5zm0 3h5v1h-5z',
        fill: 'currentColor',
        stroke: 'none',
      },
    ],
  ],
  skin: [
    ['path', { d: 'M5 4h14v16H5z' }],
    [
      'path',
      {
        d: 'M5 4h14v5h-3V7h-2v2h-4V7H8v2H5zM7 12h3v2H7zm7 0h3v2h-3zm-4 5h4v1h-4z',
        fill: 'currentColor',
        stroke: 'none',
      },
    ],
  ],
  cape: [
    ['path', { d: 'M7 3h10l3 17-8-3-8 3z' }],
    ['path', { d: 'M9 3v3h6V3M12 10v7' }],
  ],
  version: [
    ['path', { d: 'M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h5' }],
    ['path', { d: 'M15 3v5h4z', fill: 'currentColor', stroke: 'none' }],
  ],
  mods: [
    ['path', { d: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3z' }],
    ['path', { d: 'M14 14h7v7h-7z', fill: 'currentColor', stroke: 'none' }],
  ],
  texture: [
    ['path', { d: 'M4 4h16v16H4zM4 12h16M12 4v16' }],
    [
      'path',
      {
        d: 'M4 4h8v8H4zm8 8h8v8h-8z',
        fill: 'currentColor',
        stroke: 'none',
        opacity: '.35',
      },
    ],
  ],
  shader: [
    [
      'path',
      {
        d: 'M3 5h18v14H3zM3 15h18M7 15a5 5 0 0 1 10 0M12 8V7M5 10l1 1m12 0 1-1',
      },
    ],
    [
      'path',
      {
        d: 'M7 15a5 5 0 0 1 10 0z',
        fill: 'currentColor',
        stroke: 'none',
        opacity: '.35',
      },
    ],
  ],
  journal: [['path', { d: 'M5 3h14v18H5zM8 3v18M11 8h5M11 12h5M11 16h3' }]],
  world: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['path', { d: 'm5 5 3 4 4-1 1 4-3 2 1 6m9-14-4 3 2 4 3 1' }],
  ],
} satisfies Record<string, IconNode>;

export type UIIconName = keyof typeof UI_ICONS;

export function uiIconMarkup(name: UIIconName) {
  return UI_ICONS[name]
    .map(
      ([tag, attributes]) =>
        `<${tag} ${Object.entries(attributes)
          .map(([key, value]) => `${key}="${value}"`)
          .join(' ')}/>`
    )
    .join('');
}
