import { describe, expect, it, vi } from 'vitest';
import { createPanelLoader } from './panel-loader';

describe('panel module loading', () => {
  it('stays lazy and shares an in-flight import between prewarm and opening', async () => {
    let resolve!: (module: { default: string }) => void;
    const importer = vi.fn(
      () => new Promise<{ default: string }>((done) => (resolve = done))
    );
    const load = createPanelLoader(importer);
    expect(importer).not.toHaveBeenCalled();
    expect(load.peek()).toBeUndefined();

    load.preload();
    const opening = load();
    expect(load()).toBe(opening);
    await Promise.resolve();
    expect(importer).toHaveBeenCalledTimes(1);
    expect(load.peek()).toBeUndefined();

    const module = { default: 'panel' };
    resolve(module);
    await expect(opening).resolves.toBe(module);
    expect(load.peek()).toBe(module);
    expect(load()).toBe(opening);
    load.preload();
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('evicts a rejected import so opening can retry a failed prewarm', async () => {
    const module = { default: 'recovered panel' };
    const importer = vi
      .fn<() => Promise<typeof module>>()
      .mockRejectedValueOnce(new Error('chunk unavailable'))
      .mockResolvedValueOnce(module);
    const load = createPanelLoader(importer);

    load.preload();
    await expect(load()).rejects.toThrow('chunk unavailable');
    expect(load.peek()).toBeUndefined();
    await expect(load()).resolves.toBe(module);
    expect(load.peek()).toBe(module);
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it('treats a synchronous importer failure as a retryable rejected load', async () => {
    const module = { default: 'panel' };
    const importer = vi
      .fn<() => Promise<typeof module>>()
      .mockImplementationOnce(() => {
        throw new Error('import failed');
      })
      .mockResolvedValueOnce(module);
    const load = createPanelLoader(importer);

    await expect(load()).rejects.toThrow('import failed');
    await expect(load()).resolves.toBe(module);
    expect(importer).toHaveBeenCalledTimes(2);
  });
});
