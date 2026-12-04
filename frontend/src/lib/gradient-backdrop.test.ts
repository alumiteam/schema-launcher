import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import GradientBackdrop from './GradientBackdrop.svelte';

it('keeps the gradient static when motion is disabled or economy mode is selected', () => {
  for (const props of [
    { paused: true },
    { motion: false },
    { performanceMode: 'economy' as const },
  ]) {
    const body = render(GradientBackdrop, { props }).body;
    expect(body).toMatch(/class="gradient-backdrop[^\"]*still/);
    expect(body).not.toContain('<canvas');
  }
  expect(
    render(GradientBackdrop, { props: { enabled: false } }).body
  ).not.toContain('class="color-field"');
});
