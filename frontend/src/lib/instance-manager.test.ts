import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import InstanceManager from './InstanceManager.svelte';
import InstanceInstaller from './InstanceInstaller.svelte';
import { createDefaultState } from './model';
import { createTranslator } from './i18n';

const state = createDefaultState();
const t = createTranslator('en');

describe('instance management navigation', () => {
  it('places version and content before diagnostics without losing any sections', () => {
    const html = render(InstanceManager, {
      props: {
        instance: {
          id: 'main',
          name: 'Main',
          version: '1.21',
          loader: 'Vanilla',
          description: '',
        },
        settings: state.settings,
        t,
        locale: 'en',
        tab: 'version',
        running: false,
        launching: false,
        busy: false,
        downloadName: '',
        onlaunch() {},
        onstop() {},
        onversion() {},
        onclose() {},
        oncancelDownload() {},
        onbrowsemods() {},
        onsettings() {},
        onnotify() {},
      },
    }).body;
    const nav = html.match(/<nav\b[\s\S]*?<\/nav>/)![0];
    const labels = [
      'Version &amp; loader',
      'Mods',
      'Resource packs',
      'Shader packs',
      'Worlds',
      'Minecraft console',
    ];
    let previous = -1;
    for (const label of labels) {
      const position = nav.indexOf(label);
      expect(position, label).toBeGreaterThan(previous);
      previous = position;
    }
    expect(nav).toContain('data-ui-icon="texture"');
    expect(nav).toContain('data-ui-icon="shader"');
    expect(nav).toContain('aria-current="page"');
    expect(html).not.toContain('class="manager-footer');
  });

  it('keeps the icon picker collapsed and puts both modpack sources first when adding a build', () => {
    for (const inline of [false, true]) {
      const html = render(InstanceInstaller, {
        props: {
          draft: {
            name: 'Main',
            icon: 'grass',
            version: '1.21',
            loader: 'Vanilla',
            loaderVersion: '',
          },
          t,
          settings: { gameDirectory: '', javaPath: '' },
          existing: inline
            ? { version: '1.21', loader: 'Vanilla', loaderVersion: '' }
            : undefined,
          oncreate() {},
          oncancel() {},
          oncatalog() {},
        },
      }).body;
      const details = html.match(/<details\b[^>]*>/)![0];
      expect(/\bopen(?:=|\s|>)/.test(details)).toBe(false);
      if (!inline) {
        expect(html.indexOf('Modrinth')).toBeGreaterThan(-1);
        expect(html.indexOf('CurseForge')).toBeGreaterThan(-1);
        expect(html.indexOf('CurseForge')).toBeLessThan(html.indexOf('installer-identity'));
      }
      expect(html).toContain('data-instance-symbol="grass"');
    }
  });

  it('keeps Stop available while editing a running build', () => {
    const html = render(InstanceManager, {
      props: {
        instance: {
          id: 'main',
          name: 'Main',
          version: '1.21',
          loader: 'Vanilla',
          description: '',
        },
        settings: state.settings,
        t,
        locale: 'en',
        tab: 'version',
        running: true,
        launching: false,
        busy: false,
        downloadName: '',
        onlaunch() {},
        onstop() {},
        onversion() {},
        onclose() {},
        oncancelDownload() {},
        onbrowsemods() {},
        onsettings() {},
        onnotify() {},
      },
    }).body;
    expect(html).toContain('class="manager-footer');
    expect(html).toContain('aria-label="Stop Minecraft"');
  });
});
