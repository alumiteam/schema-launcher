import type { Account } from './native';
import type { TranslationKey } from './i18n';

export type SkinModel = 'classic' | 'slim';
export type SkinView = 'front' | 'back';
export const defaultSteveTexture = '/game/mojang/skin/steve.png';
export const defaultSlimSteveTexture = '/game/mojang/skin/steve_slim.png';

/** Bundled game textures keep the default preview available without a network. */
export function skinPreviewTexture(dataURL: string, model: SkinModel): string {
  return isSkinDataURL(dataURL)
    ? dataURL
    : model === 'slim'
      ? defaultSlimSteveTexture
      : defaultSteveTexture;
}
export interface ProfileCape {
  id: string;
  alias: string;
  imageDataUrl?: string;
  active: boolean;
}
export interface ProfileAppearance {
  accountId: string;
  provider: Account['type'];
  skinDataUrl?: string;
  skinModel: SkinModel;
  capeDataUrl?: string;
  manageURL?: string;
  canUploadSkin: boolean;
  canManageCapes: boolean;
  capes: ProfileCape[];
  activeCapeId?: string;
}
export interface SavedSkin {
  id: string;
  name: string;
  skinDataUrl: string;
  skinModel: SkinModel;
}
export const maximumSkinBytes = 1024 * 1024;
export type SkinPNG = { width: 64; height: 32 | 64; legacy: boolean };

/** Check the file header before asking the browser to decode it. */
export function inspectSkinPNG(bytes: Uint8Array): SkinPNG {
  if (bytes.byteLength > maximumSkinBytes) throw new Error('skins.size');
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (
    bytes.byteLength < 33 ||
    !signature.every((value, index) => bytes[index] === value)
  )
    throw new Error('skins.png');
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    header.getUint32(8) !== 13 ||
    String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR'
  )
    throw new Error('skins.png');
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  if (width !== 64 || (height !== 32 && height !== 64))
    throw new Error('skins.dimensions');
  return { width, height, legacy: height === 32 };
}

/** Only locally decoded PNG data is rendered; arbitrary profile URLs are not. */
export function isSkinDataURL(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= Math.ceil(maximumSkinBytes / 3) * 4 + 22 &&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

export function providerAppearanceURL(
  provider: Account['type']
): string | undefined {
  if (provider === 'elyby') return 'https://ely.by/skins';
  return undefined;
}

export function skinError(reason: unknown): TranslationKey {
  const message = reason instanceof Error ? reason.message : String(reason);
  if (
    message.includes('skins.size') ||
    message.includes('skin.fileTooLarge') ||
    message.includes('skins.fileTooLarge')
  )
    return 'skinsErrorSize';
  if (
    message.includes('skin.dimensions') ||
    message.includes('skins.dimensions')
  )
    return 'skinsErrorDimensions';
  if (
    message.includes('skins.png') ||
    message.includes('skin.fileInvalid') ||
    message.includes('skin.modelInvalid') ||
    message.includes('skins.fileInvalid') ||
    message.includes('skins.modelInvalid')
  )
    return 'skinsErrorPNG';
  if (
    message.includes('skin.unsupported') ||
    message.includes('skins.unsupported')
  )
    return 'skinsReadOnlyHelp';
  if (message.includes('skins.cancelled')) return 'skinsErrorLibrary';
  if (message.includes('skins.libraryFull')) return 'skinsErrorLibraryFull';
  if (message.includes('skins.presetName')) return 'skinsErrorPresetName';
  if (
    message.includes('skins.libraryStorage') ||
    message.includes('skins.presetInvalid')
  )
    return 'skinsErrorLibrary';
  if (message.includes('auth.signInRequired')) return 'skinsErrorSignIn';
  return 'skinsErrorService';
}

export type SkinPart = {
  sx: number;
  sy: number;
  width: number;
  height: number;
  dx: number;
  dy: number;
  mirror?: boolean;
};

/** Minecraft's unfolded PNG coordinates, including the optional second layer. */
export function skinParts(
  model: SkinModel,
  view: SkinView,
  legacy = false
): SkinPart[] {
  const slim = model === 'slim' && !legacy;
  const armWidth = slim ? 3 : 4;
  const bodyX = armWidth;
  const back = view === 'back';
  const armBackX = slim ? 51 : 52;
  const leftArmBackX = slim ? 43 : 44;
  const parts: SkinPart[] = [
    { sx: back ? 24 : 8, sy: 8, width: 8, height: 8, dx: bodyX, dy: 0 },
    { sx: back ? 32 : 20, sy: 20, width: 8, height: 12, dx: bodyX, dy: 8 },
    {
      sx: back ? armBackX : 44,
      sy: 20,
      width: armWidth,
      height: 12,
      dx: 0,
      dy: 8,
    },
    { sx: back ? 12 : 4, sy: 20, width: 4, height: 12, dx: bodyX, dy: 20 },
    { sx: back ? 28 : 20, sy: 52, width: 4, height: 12, dx: bodyX + 4, dy: 20 },
    {
      sx: back ? leftArmBackX : 36,
      sy: 52,
      width: armWidth,
      height: 12,
      dx: bodyX + 8,
      dy: 8,
    },
  ];
  if (legacy) {
    parts[4] = { ...parts[3], dx: bodyX + 4, mirror: true };
    parts[5] = { ...parts[2], dx: bodyX + 8, mirror: true };
  }
  // The hat layer also exists in the older 64×32 layout.
  parts.push({
    sx: back ? 56 : 40,
    sy: 8,
    width: 8,
    height: 8,
    dx: bodyX,
    dy: 0,
  });
  if (!legacy)
    parts.push(
      { sx: back ? 32 : 20, sy: 36, width: 8, height: 12, dx: bodyX, dy: 8 },
      {
        sx: back ? armBackX : 44,
        sy: 36,
        width: armWidth,
        height: 12,
        dx: 0,
        dy: 8,
      },
      { sx: back ? 12 : 4, sy: 36, width: 4, height: 12, dx: bodyX, dy: 20 },
      {
        sx: back ? 12 : 4,
        sy: 52,
        width: 4,
        height: 12,
        dx: bodyX + 4,
        dy: 20,
      },
      {
        sx: back ? (slim ? 59 : 60) : 52,
        sy: 52,
        width: armWidth,
        height: 12,
        dx: bodyX + 8,
        dy: 8,
      }
    );
  // Turning around swaps the screen positions of the character's limbs.
  // The source back faces are already oriented correctly; do not mirror them.
  if (back) {
    const previewWidth = armWidth * 2 + 8;
    return parts.map((part) => ({
      ...part,
      dx: previewWidth - part.dx - part.width,
    }));
  }
  return parts;
}

export function drawSkinPreview(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement | undefined,
  model: SkinModel,
  view: SkinView,
  legacy = false
) {
  const armWidth = model === 'slim' && !legacy ? 3 : 4;
  const context = canvas.getContext('2d');
  if (!context) return;
  canvas.width = armWidth * 2 + 8;
  canvas.height = 32;
  context.imageSmoothingEnabled = false;
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!image) return;
  for (const part of skinParts(model, view, legacy)) {
    context.save();
    if (part.mirror) {
      context.translate(part.dx + part.width, part.dy);
      context.scale(-1, 1);
    } else context.translate(part.dx, part.dy);
    context.drawImage(
      image,
      part.sx,
      part.sy,
      part.width,
      part.height,
      0,
      0,
      part.width,
      part.height
    );
    context.restore();
  }
}
