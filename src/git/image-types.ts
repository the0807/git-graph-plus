// The image formats the diff view shows as pictures, by file extension.

const IMAGE_MIME_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml',
  webp: 'image/webp', ico: 'image/x-icon',
};

/** A file name's extension in lower case, without the dot; empty without one. */
export function extensionOf(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot < 0 ? '' : filePath.slice(dot + 1).toLowerCase();
}

/** Whether the diff view shows `filePath` as an image. */
export function isImagePath(filePath: string): boolean {
  return Object.hasOwn(IMAGE_MIME_TYPES, extensionOf(filePath));
}

/** The MIME type to show `filePath` as an image with (PNG when unknown). */
export function imageMimeType(filePath: string): string {
  return IMAGE_MIME_TYPES[extensionOf(filePath)] ?? 'image/png';
}
