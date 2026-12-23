export const ICON_FEATURE_SIZE = 16;

const featureCache = new Map<string, Promise<Float32Array | null>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Icon image could not be loaded.'));
    image.src = url;
  });
}

export function extractIconFeatureFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || width <= 0 || height <= 0) return new Float32Array(size * size);

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  const scale = Math.min(size / width, size / height);
  const drawWidth = Math.max(1, width * scale);
  const drawHeight = Math.max(1, height * scale);
  context.imageSmoothingEnabled = true;
  context.drawImage(source, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);

  const pixels = context.getImageData(0, 0, size, size).data;
  const feature = new Float32Array(size * size);
  let mean = 0;
  for (let index = 0; index < size * size; index += 1) {
    const offset = index * 4;
    const alpha = (pixels[offset + 3] ?? 0) / 255;
    const red = ((pixels[offset] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const green = ((pixels[offset + 1] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const blue = ((pixels[offset + 2] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
    const darkness = 1 - luminance;
    feature[index] = darkness;
    mean += darkness;
  }
  mean /= feature.length;

  let normSquared = 0;
  for (let index = 0; index < feature.length; index += 1) {
    const centered = (feature[index] ?? 0) - mean;
    feature[index] = centered;
    normSquared += centered * centered;
  }
  const norm = Math.sqrt(normSquared);
  if (norm > 1e-9) {
    for (let index = 0; index < feature.length; index += 1) {
      feature[index] = (feature[index] ?? 0) / norm;
    }
  }
  return feature;
}

export function iconFeatureCosineSimilarity(left: Float32Array, right: Float32Array): number {
  const length = Math.min(left.length, right.length);
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    sum += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return sum;
}

export async function loadIconFeature(dataUrl: string): Promise<Float32Array | null> {
  if (!dataUrl) return null;
  const cached = featureCache.get(dataUrl);
  if (cached) return cached;
  const promise = loadImage(dataUrl)
    .then((image) =>
      extractIconFeatureFromSource(
        image,
        image.naturalWidth || image.width,
        image.naturalHeight || image.height,
      ),
    )
    .catch((error) => {
      console.error('Failed to analyze icon image', error);
      return null;
    });
  featureCache.set(dataUrl, promise);
  return promise;
}

export async function compareIconDataUrls(
  left: string | undefined,
  right: string | undefined,
): Promise<number | null> {
  if (!left || !right) return null;
  const [leftFeature, rightFeature] = await Promise.all([
    loadIconFeature(left),
    loadIconFeature(right),
  ]);
  if (!leftFeature || !rightFeature) return null;
  return Math.max(-1, Math.min(1, iconFeatureCosineSimilarity(leftFeature, rightFeature)));
}
