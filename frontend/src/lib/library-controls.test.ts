import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import LibraryControls from './LibraryControls.svelte';
import { INSTANCE_CATEGORY_LIMIT } from './instance-library';

describe('library organizer rendering', () => {
  it('keeps every category filter available without mounting the closed organizer', () => {
    const categories = Array.from(
      { length: INSTANCE_CATEGORY_LIMIT },
      (_, index) => ({ id: `category-${index}`, name: `Category ${index}` })
    );
    const { body } = render(LibraryControls, {
      props: {
        library: { iconSize: 58, categories },
        instances: [],
        locale: 'en',
        oniconsize() {},
        oncategoryadd() {},
        oncategoryrename() {},
        oncategoryremove() {},
      },
    });
    const dialog = body.match(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/);
    expect(dialog).not.toBeNull();
    expect(dialog![1]).toContain('library-dialog');
    expect(dialog![1]).toContain('aria-labelledby=');
    expect(dialog![1]).toContain('aria-describedby=');
    // The native dialog remains available to showModal(), but no hidden forms,
    // action buttons, category rows or SVG icons are constructed on startup.
    expect(dialog![2]).not.toMatch(/<[a-z][a-z\d-]*(?:\s|>)/i);
    expect(body.match(/class="category-name(?:\s|")/g) ?? []).toHaveLength(
      INSTANCE_CATEGORY_LIMIT
    );
    for (const category of categories)
      expect(body).toContain(`title="${category.name}"`);
  });
});
