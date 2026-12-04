import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import ContentIcon from './ContentIcon.svelte';
import type { InstanceContentItem } from './native';

const item: InstanceContentItem = {
  fileName: 'pack.zip',
  displayName: 'Pack',
  version: '',
  size: 100,
  enabled: true,
  modifiedAt: '',
  directory: false,
  iconDataURL: '',
  description: '',
  modId: '',
};

describe('installed content icons', () => {
  it.each([
    ['mods', 'mods'],
    ['resourcepacks', 'texture'],
    ['shaderpacks', 'shader'],
  ] as const)(
    'keeps a visible fallback for %s while artwork is unavailable',
    (kind, glyph) => {
      const html = render(ContentIcon, {
        props: { item, kind, instanceId: 'main', gameDirectory: '' },
      }).body;
      expect(html).toContain(`data-ui-icon="${glyph}"`);
      expect(html).not.toContain('<img');
    }
  );

  it('shows the bounded embedded preview rather than a generic symbol', () => {
    const iconDataURL = 'data:image/png;base64,iVBORw0KGgo=';
    const html = render(ContentIcon, {
      props: {
        item: { ...item, iconDataURL },
        kind: 'resourcepacks',
        instanceId: 'main',
        gameDirectory: '',
      },
    }).body;
    expect(html).toContain(`src="${iconDataURL}"`);
    expect(html).toContain('width="40"');
    expect(html).toContain('alt=""');
    expect(html).not.toContain('data-ui-icon');
  });
});
