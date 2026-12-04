import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import DeferredPanel from './DeferredPanel.svelte';
import { createTranslator } from './i18n';

it('keeps cached widget components dormant until visible and startup is ready', () => {
  const cached = { default: 'widget' };
  const load = Object.assign(
    vi.fn(async () => cached),
    { peek: () => cached, preload: () => {} }
  );
  const props = {
    load,
    t: createTranslator('en'),
    children: createRawSnippet(() => ({
      render: () => '<div>Active widget</div>',
    })),
  };
  expect(
    render(DeferredPanel, { props: { ...props, lazy: true } }).body
  ).not.toContain('Active widget');
  expect(
    render(DeferredPanel, { props: { ...props, enabled: false } }).body
  ).not.toContain('Active widget');
  expect(render(DeferredPanel, { props }).body).toContain('Active widget');
  expect(load).not.toHaveBeenCalled();
});
