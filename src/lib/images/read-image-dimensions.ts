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

function readDimensionsWithImageElement(image: Blob): Promise<ImageDimensions> {
  const url = URL.createObjectURL(image);

  return new Promise((resolve, reject) => {
    const element = new Image();
    element.onload = () => {
      URL.revokeObjectURL(url);
      if (element.naturalWidth <= 0 || element.naturalHeight <= 0) {
        reject(new Error('Image has no dimensions.'));
        return;
      }
      resolve({ width: element.naturalWidth, height: element.naturalHeight });
    };
    element.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image could not be decoded.'));
    };
    element.src = url;
  });
}
