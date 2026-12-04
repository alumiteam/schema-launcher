import { describe, expect, it, vi } from 'vitest';
import { createDefaultState } from './model';
import { settingsEqual } from './settings-equality';

describe('settings change detection', () => {
  it('recognizes unchanged drafts with embedded media without JSON encoding', () => {
    const saved = createDefaultState().settings;
    saved.experience.background.wallpaper = `data:image/png;base64,${'A'.repeat(300_000)}`;
    saved.experience.sound.clips.error = `data:audio/wav;base64,${'A'.repeat(100_000)}`;
    const draft = structuredClone(saved);
    expect(settingsEqual(saved, draft)).toBe(true);
    draft.experience.sound.clips.error += 'A';
    expect(settingsEqual(saved, draft)).toBe(false);
  });

  it('detects an ordinary preference change before inspecting nested media', () => {
    const saved = createDefaultState().settings;
    const draft = structuredClone(saved);
    const readMedia = vi.fn(() => {
      throw new Error('media should not be inspected');
    });
    Object.defineProperty(saved.experience.background, 'wallpaper', {
      enumerable: true,
      get: readMedia,
    });
    draft.memoryMB = 8192;
    expect(settingsEqual(saved, draft)).toBe(false);
    expect(readMedia).not.toHaveBeenCalled();
  });

  it('includes nested preferences and unknown extension keys regardless of object order', () => {
    const saved = {
      ...createDefaultState().settings,
      plugin: { first: 1, second: ['a', 'b'] },
    };
    const draft = {
      ...structuredClone(saved),
      plugin: { second: ['a', 'b'], first: 1 },
    };
    expect(settingsEqual(saved, draft)).toBe(true);
    draft.plugin.second.reverse();
    expect(settingsEqual(saved, draft)).toBe(false);
    draft.plugin.second.reverse();
    draft.discord.enabled = !saved.discord.enabled;
    expect(settingsEqual(saved, draft)).toBe(false);
    draft.discord.enabled = saved.discord.enabled;
    const extendedDraft = { ...draft, extra: true };
    expect(settingsEqual(saved, extendedDraft)).toBe(false);
  });
});
