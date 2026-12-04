import { afterEach, describe, expect, it, vi } from 'vitest';
import { importInstanceIcon, customIconURL } from './custom-instance-icon';
import { createDefaultState, parseConfig, serializeConfig } from './model';
import {
  updateInstanceDefinition,
  applyCompletedInstallation,
} from './instance-inspection';

const image = `data:image/webp;base64,${btoa('RIFF0000WEBPVP8 test')}`;
afterEach(() => vi.unstubAllGlobals());

describe('custom instance images', () => {
  it('accepts only bounded WebP raster data, never paths, remote URLs or SVG', () => {
    expect(customIconURL(image)).toBe(image);
    for (const invalid of [
      null,
      {},
      '',
      'https://example.com/i.webp',
      'file:///i.webp',
      'data:image/svg+xml,<svg/>',
      'data:image/webp;base64,AAAA',
      'data:image/webp;base64,' + 'A'.repeat(32768),
    ])
      expect(customIconURL(invalid)).toBe('');
  });

  it('fits a rectangular upload inside 128 pixels without stretching and releases the decoder', async () => {
    const bitmap = { width: 400, height: 200, close: vi.fn() };
    const drawImage = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toDataURL: vi.fn(() => image),
    };
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => bitmap)
    );
    vi.stubGlobal('document', { createElement: () => canvas });
    expect(
      await importInstanceIcon(
        new File(['image'], 'test.png', { type: 'image/png' })
      )
    ).toBe(image);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 32, 128, 64);
    expect(canvas.width).toBe(128);
    expect(canvas.toDataURL).toHaveBeenCalledWith('image/webp', 0.85);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it('rejects unsupported, oversized, broken and excessively large decoded images', async () => {
    const bitmap = { width: 8192, height: 8192, close: vi.fn() };
    const decode = vi.fn(async () => bitmap);
    vi.stubGlobal('createImageBitmap', decode);
    for (const file of [
      new File(['svg'], 'a.svg', { type: 'image/svg+xml' }),
      new File([], 'empty.png', { type: 'image/png' }),
      new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'big.png', {
        type: 'image/png',
      }),
    ])
      await expect(importInstanceIcon(file)).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
    await expect(
      importInstanceIcon(new File(['large'], 'a.png', { type: 'image/png' }))
    ).rejects.toThrow();
    expect(bitmap.close).toHaveBeenCalledOnce();
    decode.mockRejectedValueOnce(new Error('broken image'));
    await expect(
      importInstanceIcon(new File(['broken'], 'a.jpg', { type: 'image/jpeg' }))
    ).rejects.toThrow();
  });

  it('persists custom images and the catalog choice, and permits removing the image during edits', () => {
    const state = createDefaultState();
    const build = {
      id: 'custom',
      name: 'Custom',
      description: '',
      loader: 'Vanilla' as const,
      version: '1.21',
      iconImage: image,
      useCatalogIcon: false,
    };
    state.instances = [build];
    const restored = parseConfig(serializeConfig(state)).instances[0];
    expect(restored).toMatchObject({ iconImage: image, useCatalogIcon: false });
    expect(
      updateInstanceDefinition(restored, {
        name: 'Edited',
        version: '1.21',
        loader: 'Vanilla',
        loaderVersion: '',
        iconImage: undefined,
        useCatalogIcon: true,
      })
    ).toMatchObject({ iconImage: undefined, useCatalogIcon: true });
    state.instances[0] = { ...build, iconImage: 'data:image/svg+xml,<svg/>' };
    expect(
      parseConfig(serializeConfig(state)).instances[0].iconImage
    ).toBeUndefined();
  });

  it('keeps an image changed during a download when replacing the installed version', () => {
    const original = {
      id: 'test',
      name: 'Test',
      description: '',
      loader: 'Vanilla' as const,
      version: '1.21',
      icon: 'grass' as const,
    };
    const captured = { ...original, version: '1.21.1' };
    const current = { ...original, iconImage: image, useCatalogIcon: false };
    const result = {
      instanceId: 'test',
      version: '1.21.1',
      versionId: '1.21.1',
      loader: 'Vanilla' as const,
      loaderVersion: '',
      directory: 'test',
      rootDirectory: 'games',
      javaMajor: 21,
      installedAt: '',
    };
    expect(
      applyCompletedInstallation(
        current,
        captured,
        result,
        true,
        original.icon,
        original
      )
    ).toMatchObject({ iconImage: image, useCatalogIcon: false });
    expect(
      applyCompletedInstallation(
        original,
        { ...captured, iconImage: image },
        result,
        true,
        original.icon,
        original
      ).iconImage
    ).toBe(image);
  });
});
