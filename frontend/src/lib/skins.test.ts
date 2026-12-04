import { describe, expect, it } from 'vitest';
import {
  inspectSkinPNG,
  isSkinDataURL,
  maximumSkinBytes,
  providerAppearanceURL,
  skinError,
  skinParts,
  skinPreviewTexture,
} from './skins';

function pngHeader(width = 64, height = 64) {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}
describe('skin PNG input', () => {
  it.each([32, 64])('accepts the Minecraft 64×%i layout', (height) => {
    expect(inspectSkinPNG(pngHeader(64, height))).toEqual({
      width: 64,
      height,
      legacy: height === 32,
    });
  });
  it.each([
    [32, 32],
    [128, 128],
    [64, 128],
    [0, 64],
  ])('rejects an incompatible %i×%i texture', (width, height) => {
    expect(() => inspectSkinPNG(pngHeader(width, height))).toThrow(
      'skins.dimensions'
    );
  });
  it('rejects renamed files, a truncated IHDR and an oversized image before decoding', () => {
    expect(() => inspectSkinPNG(new Uint8Array(33))).toThrow('skins.png');
    expect(() => inspectSkinPNG(pngHeader().subarray(0, 32))).toThrow(
      'skins.png'
    );
    expect(() => inspectSkinPNG(new Uint8Array(maximumSkinBytes + 1))).toThrow(
      'skins.size'
    );
    const damaged = pngHeader();
    damaged[12] = 0;
    expect(() => inspectSkinPNG(damaged)).toThrow('skins.png');
  });
  it('validates views with a nonzero byte offset', () => {
    const bytes = new Uint8Array(40);
    bytes.set(pngHeader(), 7);
    expect(inspectSkinPNG(bytes.subarray(7))).toEqual({
      width: 64,
      height: 64,
      legacy: false,
    });
  });
  it('renders only bounded PNG data URLs', () => {
    expect(isSkinDataURL('data:image/png;base64,aGVsbG8=')).toBe(true);
    expect(isSkinDataURL('https://example.com/skin.png')).toBe(false);
    expect(isSkinDataURL('data:image/svg+xml;base64,aGVsbG8=')).toBe(false);
    expect(isSkinDataURL('data:image/png;base64,<svg>')).toBe(false);
    expect(
      isSkinDataURL('data:image/png;base64,' + 'A'.repeat(maximumSkinBytes * 2))
    ).toBe(false);
  });
});
describe('Minecraft texture coordinates', () => {
  it('uses a bundled Steve texture for each default arm model and no remote preview URL', () => {
    expect(skinPreviewTexture('', 'classic')).toBe(
      '/game/mojang/skin/steve.png'
    );
    expect(skinPreviewTexture('', 'slim')).toBe(
      '/game/mojang/skin/steve_slim.png'
    );
    expect(skinPreviewTexture('https://example.com/skin.png', 'classic')).toBe(
      '/game/mojang/skin/steve.png'
    );
    const imported = 'data:image/png;base64,aGVsbG8=';
    expect(skinPreviewTexture(imported, 'classic')).toBe(imported);
  });
  it.each(['classic', 'slim'] as const)(
    'keeps %s front and back crops inside a modern texture',
    (model) => {
      for (const side of ['front', 'back'] as const) {
        const parts = skinParts(model, side);
        expect(parts).toHaveLength(12);
        for (const part of parts) {
          expect(part.sx + part.width).toBeLessThanOrEqual(64);
          expect(part.sy + part.height).toBeLessThanOrEqual(64);
          expect(part.dy + part.height).toBeLessThanOrEqual(32);
          expect(part.dx + part.width).toBeLessThanOrEqual(
            model === 'classic' ? 16 : 14
          );
        }
      }
    }
  );
  it('mirrors the older right limbs into the left limbs and uses classic arms', () => {
    for (const side of ['front', 'back'] as const) {
      const parts = skinParts('slim', side, true);
      expect(parts).toHaveLength(7);
      expect(parts[2].width).toBe(4);
      expect(parts[4].mirror).toBe(true);
      expect(parts[5].mirror).toBe(true);
      expect(parts.every((part) => part.sy + part.height <= 32)).toBe(true);
    }
  });
  it('selects different head faces and slim back arm columns', () => {
    expect(skinParts('classic', 'front')[0].sx).toBe(8);
    expect(skinParts('classic', 'back')[0].sx).toBe(24);
    expect(skinParts('slim', 'back')[2].sx).toBe(51);
    expect(skinParts('slim', 'back')[5].sx).toBe(43);
  });
  it.each(['classic', 'slim'] as const)(
    'puts asymmetric %s limbs on the opposite screen sides from behind',
    (model) => {
      const front = skinParts(model, 'front');
      const back = skinParts(model, 'back');
      const previewWidth = model === 'classic' ? 16 : 14;
      for (const index of [2, 3, 4, 5, 8, 9, 10, 11]) {
        expect(back[index].dx).toBe(
          previewWidth - front[index].dx - front[index].width
        );
        expect(back[index].mirror).toBeUndefined();
      }
      expect(back[2].dx).toBeGreaterThan(back[5].dx);
      expect(back[3].dx).toBeGreaterThan(back[4].dx);
    }
  );
});
describe('provider links and errors', () => {
  it('uses fixed provider management URLs only', () => {
    expect(providerAppearanceURL('elyby')).toBe('https://ely.by/skins');
    expect(providerAppearanceURL('offline')).toBeUndefined();
    expect(providerAppearanceURL('microsoft')).toBeUndefined();
  });
  it('does not display raw response bodies', () => {
    expect(skinError(new Error('provider.failed password=private'))).toBe(
      'skinsErrorService'
    );
    expect(skinError('auth.signInRequired token=private')).toBe(
      'skinsErrorSignIn'
    );
    expect(skinError('skins.dimensions')).toBe('skinsErrorDimensions');
    expect(skinError('skins.fileTooLarge')).toBe('skinsErrorSize');
    expect(skinError('skins.fileInvalid')).toBe('skinsErrorPNG');
    expect(skinError('skins.unsupported token=private')).toBe(
      'skinsReadOnlyHelp'
    );
    expect(skinError('skins.libraryFull')).toBe('skinsErrorLibraryFull');
    expect(skinError('skins.libraryStorage')).toBe('skinsErrorLibrary');
  });
});
