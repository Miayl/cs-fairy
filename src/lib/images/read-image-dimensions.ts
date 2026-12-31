import { loadImageFromUrl } from '../image/image-loading';

export interface ImageDimensions {
  width: number;
  height: number;
}

export async function readImageDimensions(image: Blob): Promise<ImageDimensions> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(image);
      try {
        if (bitmap.width <= 0 || bitmap.height <= 0) {
          throw new Error('Image has no dimensions.');
        }
        return { width: bitmap.width, height: bitmap.height };
      } finally {
        bitmap.close();
      }
    } catch (error) {
      // Some formats (e.g. SVG) are not supported by createImageBitmap; the
      // image element fallback handles them in browsers.
      if (typeof Image === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw error;
      }
    }
  }

  return readDimensionsWithImageElement(image);
}

async function readDimensionsWithImageElement(image: Blob): Promise<ImageDimensions> {
  const url = URL.createObjectURL(image);
  try {
    const element = await loadImageFromUrl(url, 'Image could not be decoded.');
    if (element.naturalWidth <= 0 || element.naturalHeight <= 0) {
      throw new Error('Image has no dimensions.');
    }
    return { width: element.naturalWidth, height: element.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}
