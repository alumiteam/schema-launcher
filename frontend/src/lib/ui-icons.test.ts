import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import {
  Instances,
  Skin,
  Cape,
  VersionFile,
  Package,
  Texture,
  Shader,
  Journal,
  World,
} from './icons';
import { UI_ICONS, uiIconMarkup } from './icons/ui-icons';

const components = {
  instances: Instances,
  skin: Skin,
  cape: Cape,
  version: VersionFile,
  mods: Package,
  texture: Texture,
  shader: Shader,
  journal: Journal,
  world: World,
};

describe('interface icons', () => {
  it('renders every menu symbol with the size, color and CSS class supplied by its caller', () => {
    expect(Object.keys(components).sort()).toEqual(
      Object.keys(UI_ICONS).sort()
    );
    const drawings = new Set<string>();
    for (const [name, component] of Object.entries(components)) {
      const html = render(component, {
        props: { size: 18, color: '#aabbcc', class: 'menu-icon' },
      }).body;
      expect(html).toContain(`data-ui-icon="${name}"`);
      expect(html).toContain('width="18"');
      expect(html).toContain('height="18"');
      expect(html).toContain('stroke="#aabbcc"');
      expect(html).toContain('class="menu-icon"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toMatch(
        /undefined|NaN|<image|<img|https?:\/\/(?!www.w3.org)/
      );
      drawings.add(uiIconMarkup(name as keyof typeof UI_ICONS));
    }
    expect(drawings.size).toBe(Object.keys(components).length);
  });

  it('preserves accessible labels and titles when an icon carries meaning on its own', () => {
    const html = render(Skin, {
      props: {
        'aria-label': 'Скины',
        title: 'Персонаж',
        strokeWidth: 2,
        name: 'world',
      },
    }).body;
    expect(html).toContain('data-ui-icon="skin"');
    expect(html).toContain('aria-label="Скины"');
    expect(html).toContain('<title>Персонаж</title>');
    expect(html).toContain('role="img"');
    expect(html).toContain('stroke-width="2"');
    expect(html).not.toContain('aria-hidden="true"');
  });

});
