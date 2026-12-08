import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { createRawSnippet } from 'svelte';
import { Package } from './icons';
import InstanceDesktop from './InstanceDesktop.svelte';
import type { Instance, WidgetId } from './model';

const instance: Instance = {
  id: 'survival',
  name: 'Survival',
  version: '1.21.1',
  loader: 'Vanilla',
  description: 'My worlds',
};
const props = {
  instances: [instance],
  selectedInstanceId: instance.id,
  locale: 'en' as const,
  library: { iconSize: 58, categories: [] },
  onselect() {},
  onlaunch() {},
  onstop() {},
  onadd() {},
  onmanage() {},
  onmods() {},
  onfolder() {},
  onremove() {},
  oniconsize() {},
  oncategoryadd() {},
  oncategoryrename() {},
  oncategoryremove() {},
  oncategoryassign() {},
};

describe('home library', () => {
  it('uses one panel picker for a large widget list and starts offscreen widgets paused', () => {
    const widgets = Array.from({ length: 30 }, (_, i) => ({
      id: `custom-${i}` as WidgetId,
      title: `Long widget title ${i}`,
      icon: Package,
    }));
    const content = createRawSnippet<[WidgetId, boolean]>((id, paused) => ({
      render: () => `<p data-paused="${paused()}">${id()}</p>`,
    }));
    const { body } = render(InstanceDesktop, {
      props: { ...props, widgets, widgetContent: content },
    });
    expect(body).toContain('aria-label="Open panel"');
    expect(body).not.toContain('workspace-workspaces-pill');
    expect(body.match(/data-paused="true"/g)).toHaveLength(30);
  });
  it('renders newly created custom widgets before any layout has been saved', () => {
    const widgetContent = createRawSnippet<[WidgetId]>((id) => ({
      render: () => `<div>Content ${id()}</div>`,
    }));
    const { body } = render(InstanceDesktop, {
      props: {
        ...props,
        widgets: [{ id: 'custom-new', title: 'My note', icon: Package }],
        widgetContent,
      },
    });
    expect(body).toContain('data-workspace-col="custom-new"');
    expect(body).toContain('Content custom-new');
    expect(body).not.toMatch(/(?:NaN|undefined)px|span NaN/);
  });
  const widgets = [
    'audio',
    'notes',
    'instance',
    'shortcuts',
    'resources',
    'topservers',
    'screenshots',
  ].map((id) => ({
    id: id as WidgetId,
    title: `Widget ${id}`,
    icon: Package,
  }));
  const widgetContent = createRawSnippet<[WidgetId]>((id) => ({
    render: () => `<div>Content ${id()}</div>`,
  }));

  it('starts in the locked column layout with a named arrangement toggle', () => {
    const { body } = render(InstanceDesktop, {
      props: { ...props, widgets, widgetContent, onwidgets() {} },
    });
    for (const widget of widgets) {
      expect(body).toContain(`data-workspace-col="${widget.id}"`);
      expect(body).toContain(`aria-label="Widget ${widget.id}"`);
      expect(body).toContain(`Content ${widget.id}`);
    }
    expect(body).toContain('data-layout="flow"');
    expect(body).not.toContain('class="workspace-col-resizer');
    expect(body).not.toContain('aria-orientation="vertical"');
    expect(body).toContain('aria-label="Widgets"');
    expect(body).not.toContain('data-workspace-col="dashboard"');
    expect(body).not.toContain('Discord');
    expect(body).not.toContain('Add floor');
    expect(body).toContain('aria-label="Arrange panels"');
    expect(body).not.toContain('floor-markers');
    expect(body).not.toContain('floor-rail-grip');
    expect(body).toContain('aria-label="Floor 1"');
  });

  it('gives each workspace icon its localized action name without visible text', () => {
    const { body } = render(InstanceDesktop, {
      props: { ...props, locale: 'ru', onwidgets() {} },
    });
    const toolbar = body.split('class="workspace-toolbar-right')[1].split('</div>')[0];
    const buttons = toolbar.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      const name = button.match(/aria-label="([^"]+)"/)?.[1];
      expect(name).toMatch(/[А-Яа-я]/);
      expect(button).toContain(`title="${name}"`);
      expect(button.replace(/<[^>]+>/g, '').trim()).toBe('');
    }
  });

  it('protects widgets from accidental removal outside arrangement mode', () => {
    const all = [
      'notes',
      'instance',
      'shortcuts',
      'audio',
      'resources',
      'topservers',
      'screenshots',
      'minigame',
      'worldseed',
      'timer',
      'links',
    ].map((id) => ({
      id: id as WidgetId,
      title: `Widget ${id}`,
      icon: Package,
    }));
    const { body } = render(InstanceDesktop, {
      props: { ...props, widgets: all, widgetContent, onwidgetclose() {} },
    });
    expect(body).not.toContain('workspace-close-btn');
    expect(body).toContain('data-workspace-col="library"');
    expect(body).not.toContain('data-workspace-col="inspector"');
    expect(body).toContain('collection-content');
    expect(body).toContain('launch-action');
    const readOnly = render(InstanceDesktop, {
      props: { ...props, widgets: all, widgetContent },
    }).body;
    expect(readOnly).not.toContain('workspace-close-btn');
  });

  it('keeps selected widgets accessible even before an instance is created', () => {
    const { body } = render(InstanceDesktop, {
      props: {
        ...props,
        instances: [],
        selectedInstanceId: '',
        widgets: widgets.filter((widget) => widget.id === 'notes'),
        widgetContent,
      },
    });
    expect(body).toContain('data-workspace-col="notes"');
    expect(body).toContain('Content notes');
    expect(body).not.toContain('data-workspace-col="inspector"');
    expect(body).not.toContain('data-workspace-col="servers"');
  });

  it('offers creation for an empty library without a launch panel', () => {
    const { body } = render(InstanceDesktop, {
      props: { ...props, instances: [], selectedInstanceId: '' },
    });
    expect(body).toMatch(/<h1[^>]*>Instances<\/h1>/);
    expect(body).toContain('Add instance');
    expect(body).not.toContain('Browse modpacks');
    expect(body).not.toContain('<aside');
    expect(body).not.toContain('desktop-keyboard-hint');
  });

  it('keeps download, management and optional shortcuts available in their groups', () => {
    const { body } = render(InstanceDesktop, {
      props: { ...props, onconsole() {}, onpassport() {} },
    });
    expect(body).toContain('Download Minecraft');
    expect(body).toContain('Edit instance');
    expect(body).toContain('Adventure passport');
    expect(body).toContain('Minecraft console');
    expect(body).not.toContain('workspace-left-dock');
    expect(body.match(/class="secondary-detail(?:\s|")/g)).toHaveLength(2);
    expect(body.match(/class="utility-action(?:\s|")/g)).toHaveLength(2);
  });

  it('preserves the running-build stop action and disables editing', () => {
    const { body } = render(InstanceDesktop, {
      props: { ...props, runningInstanceId: instance.id },
    });
    expect(body).toContain('Stop Minecraft');
    const editButton = body
      .match(/<button\b[^>]*>[\s\S]*?<\/button>/g)
      ?.find((button) => button.includes('Edit instance'));
    expect(editButton).toMatch(/^<button\b[^>]*\bdisabled\b/);
    expect(body).toContain('wide-detail');
    expect(body).not.toContain('Adventure passport');
    expect(body).not.toContain('aria-label="Minecraft console"');
  });

  it('allows files and folder access before the Minecraft client is installed', () => {
    const { body } = render(InstanceDesktop, { props });
    const buttons = body.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)!;
    for (const label of ['Mods and files', 'aria-label="Open folder"']) {
      const button = buttons.find((button) => button.includes(label));
      expect(button, label).toBeDefined();
      expect(button).not.toMatch(/^<button\b[^>]*\bdisabled\b/);
    }
  });
});
