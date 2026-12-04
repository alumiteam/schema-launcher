const MAX_ICON_LENGTH = 32 * 1024;

/** Only small raster data URLs created by the image importer may enter config. */
export function customIconURL(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_ICON_LENGTH ||
    !/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    return '';
  try {
    const bytes = atob(value.slice(value.indexOf(',') + 1));
    return bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP'
      ? value
      : '';
  } catch {
    return '';
  }
}

export async function importInstanceIcon(file: File): Promise<string> {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    !file.size ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error('icon.invalid');
  const bitmap = await createImageBitmap(file);
  try {
    if (
      !bitmap.width ||
      !bitmap.height ||
      bitmap.width > 8192 ||
      bitmap.height > 8192 ||
      bitmap.width * bitmap.height > 16 * 1024 * 1024
    )
      throw new Error('icon.invalid');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('icon.invalid');
    const scale = Math.min(128 / bitmap.width, 128 / bitmap.height);
    const width = bitmap.width * scale,
      height = bitmap.height * scale;
    context.drawImage(
      bitmap,
      (128 - width) / 2,
      (128 - height) / 2,
      width,
      height
    );
    const result = customIconURL(canvas.toDataURL('image/webp', 0.85));
    if (!result) throw new Error('icon.invalid');
    return result;
  } finally {
    bitmap.close();
  }
}
