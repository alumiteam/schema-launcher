import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { BLOCK_ICONS } from './block-icons';
import BlockIcon from './BlockIcon.svelte';
import BlockIconPicker from './BlockIconPicker.svelte';
import InstanceIcon from './InstanceIcon.svelte';
import { createTranslator, locales } from './i18n';
import { createDefaultState, parseConfig, serializeConfig } from './model';

describe('inventory instance icons', () => {
  it('renders every saved icon as distinct vector geometry without sprites or remote images', () => {
    expect(BLOCK_ICONS).toHaveLength(21);
    expect(new Set(BLOCK_ICONS.map((icon) => icon.path)).size).toBe(21);
    for (const icon of BLOCK_ICONS) {
      const html = render(BlockIcon, {
        props: { type: icon.id, size: 58 },
      }).body;
      expect(html).toContain(`data-instance-symbol="${icon.id}"`);
      expect(html).toContain('width="58"');
      expect(html).toContain('viewBox="0 0 48 48"');
      expect(html).toMatch(/<(?:path|rect|polygon|circle)\b/);
      expect(html).not.toMatch(
        /<(?:image|img)\b|href=|\/game\/|data:image|undefined/
      );
      for (const locale of locales)
        expect(createTranslator(locale)(icon.labelKey)).toBeTruthy();
    }
  });
  it('keeps legacy icon selections across configuration saves and falls back safely for unknown IDs', () => {
    const state = createDefaultState();
    state.instances = BLOCK_ICONS.map((icon) => ({
      id: `test-${icon.id}`,
      icon: icon.id,
      name: icon.id,
      version: '1.21',
      loader: 'Vanilla',
      description: '',
    }));
    expect(
      parseConfig(serializeConfig(state)).instances.map(
        (instance) => instance.icon
      )
    ).toEqual(BLOCK_ICONS.map((icon) => icon.id));
    const html = render(BlockIcon, { props: { type: '<img src=x>' } }).body;
    expect(html).toContain('data-instance-symbol="grass"');
    expect(html).not.toContain('<img');
  });
  it('uses the selected fallback symbol before catalog artwork is loaded', () => {
    const html = render(InstanceIcon, {
      props: {
        instance: {
          id: 'pack',
          name: 'Pack',
          version: '26.3',
          loader: 'Fabric',
          icon: 'tnt',
          description: '',
          catalog: {
            source: 'modrinth',
            projectId: 'pack',
            iconURL: 'https://cdn.modrinth.com/icon.png',
          },
        },
      },
    }).body;
    expect(html).toContain('data-instance-symbol="tnt"');
    expect(html).not.toMatch(/<img|cdn\.modrinth|\/game\//);
  });
  it('keeps lazy instance placeholders dormant until they become visible', () => {
    const html = render(InstanceIcon, {
      props: {
        instance: {
          id: 'plain',
          name: 'Plain',
          version: '1.21',
          loader: 'Vanilla',
          description: '',
        },
        lazy: true,
      },
    }).body;
    expect(html).toContain('instance-icon-placeholder');
    expect(html).not.toContain('<svg');
  });
  it('shows inventory labels with the saved selection in the picker', () => {
    const html = render(BlockIconPicker, {
      props: { value: 'diamond', t: createTranslator('ru') },
    }).body;
    expect(html).toContain('Алмаз');
    expect(html).toContain('Бомба');
    expect(html).toContain('Огонь');
    expect(html).not.toContain('Алмазная руда');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });
});
