export const ICON_FEATURE_SIZE = 16;
const ICON_WORK_SIZE = 64;

const featureCache = new Map<string, Promise<Float32Array | null>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Icon image could not be loaded.'));
    image.src = url;
  });
}

function sampleDarkness(
  darkness: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const clampedX = Math.min(width - 1, Math.max(0, x));
  const clampedY = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = clampedX - x0;
  const fy = clampedY - y0;
  const topLeft = darkness[y0 * width + x0] ?? 0;
  const topRight = darkness[y0 * width + x1] ?? 0;
  const bottomLeft = darkness[y1 * width + x0] ?? 0;
  const bottomRight = darkness[y1 * width + x1] ?? 0;
  return (
    topLeft * (1 - fx) * (1 - fy) +
    topRight * fx * (1 - fy) +
    bottomLeft * (1 - fx) * fy +
    bottomRight * fx * fy
  );
}

// Normalize the symbol by its ink bounding box before resampling so the same
// glyph from a chart cell and from a key legend crop matches despite slightly
// different margins, scale or position.
export function extractIconFeatureFromDarkness(
  darkness: Float32Array,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  const feature = new Float32Array(size * size);
  if (width <= 0 || height <= 0 || darkness.length < width * height) return feature;

  const findBounds = (
    values: Float32Array,
    threshold: number,
  ): { minX: number; minY: number; maxX: number; maxY: number } | null => {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if ((values[y * width + x] ?? 0) <= threshold) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return maxX < minX || maxY < minY ? null : { minX, minY, maxX, maxY };
  };
  const peakValue = (values: Float32Array): number => {
    let max = 0;
    for (let index = 0; index < width * height; index += 1) {
      const value = values[index] ?? 0;
      if (value > max) max = value;
    }
    return max;
  };

  const rawThreshold = Math.max(0.25, peakValue(darkness) * 0.5);
  const roughBounds = findBounds(darkness, rawThreshold);
  const borderSamples: number[] = [];
  if (roughBounds) {
    const roughWidth = roughBounds.maxX - roughBounds.minX + 1;
    const roughHeight = roughBounds.maxY - roughBounds.minY + 1;
    const ring = Math.max(2, Math.round(Math.max(roughWidth, roughHeight) * 0.08));
    const x0 = Math.max(0, roughBounds.minX - ring);
    const y0 = Math.max(0, roughBounds.minY - ring);
    const x1 = Math.min(width - 1, roughBounds.maxX + ring);
    const y1 = Math.min(height - 1, roughBounds.maxY + ring);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if (
          x >= roughBounds.minX &&
          x <= roughBounds.maxX &&
          y >= roughBounds.minY &&
          y <= roughBounds.maxY
        ) {
          continue;
        }
        borderSamples.push(darkness[y * width + x] ?? 0);
      }
    }
  }
  borderSamples.sort((left, right) => left - right);
  const background =
    borderSamples.length > 0 ? (borderSamples[Math.floor(borderSamples.length / 2)] ?? 0) : 0;
  const normalizedDarkness = new Float32Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    normalizedDarkness[index] = Math.max(0, (darkness[index] ?? 0) - background);
  }
  const threshold = Math.max(0.25, peakValue(normalizedDarkness) * 0.5);
  const bounds = findBounds(normalizedDarkness, threshold) ?? {
    minX: 0,
    minY: 0,
    maxX: width - 1,
    maxY: height - 1,
  };
  const { minX, minY, maxX, maxY } = bounds;

  const contentWidth = maxX - minX + 1;
  const contentHeight = maxY - minY + 1;
  const padding = Math.max(1, Math.round(Math.max(contentWidth, contentHeight) * 0.08));
  const sourceX = Math.max(0, minX - padding);
  const sourceY = Math.max(0, minY - padding);
  const sourceX1 = Math.min(width, maxX + 1 + padding);
  const sourceY1 = Math.min(height, maxY + 1 + padding);
  const sourceWidth = Math.max(1, sourceX1 - sourceX);
  const sourceHeight = Math.max(1, sourceY1 - sourceY);
  const scale = Math.min(size / sourceWidth, size / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  const offsetX = (size - drawWidth) / 2;
  const offsetY = (size - drawHeight) / 2;

  let mean = 0;
  for (let targetY = 0; targetY < size; targetY += 1) {
    for (let targetX = 0; targetX < size; targetX += 1) {
      const localX = targetX + 0.5 - offsetX;
      const localY = targetY + 0.5 - offsetY;
      if (localX < 0 || localX > drawWidth || localY < 0 || localY > drawHeight) continue;
      const sourcePixelX = sourceX + localX / scale - 0.5;
      const sourcePixelY = sourceY + localY / scale - 0.5;
      const value = sampleDarkness(normalizedDarkness, width, height, sourcePixelX, sourcePixelY);
      feature[targetY * size + targetX] = value;
      mean += value;
    }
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

export function extractIconFeatureFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  const canvas = document.createElement('canvas');
  canvas.width = ICON_WORK_SIZE;
  canvas.height = ICON_WORK_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || width <= 0 || height <= 0) return new Float32Array(size * size);

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, ICON_WORK_SIZE, ICON_WORK_SIZE);
  const scale = Math.min(ICON_WORK_SIZE / width, ICON_WORK_SIZE / height);
  const drawWidth = Math.max(1, width * scale);
  const drawHeight = Math.max(1, height * scale);
  context.imageSmoothingEnabled = true;
  context.drawImage(
    source,
    (ICON_WORK_SIZE - drawWidth) / 2,
    (ICON_WORK_SIZE - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );

  const pixels = context.getImageData(0, 0, ICON_WORK_SIZE, ICON_WORK_SIZE).data;
  const darkness = new Float32Array(ICON_WORK_SIZE * ICON_WORK_SIZE);
  for (let index = 0; index < darkness.length; index += 1) {
    const offset = index * 4;
    const alpha = (pixels[offset + 3] ?? 0) / 255;
    const red = ((pixels[offset] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const green = ((pixels[offset + 1] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const blue = ((pixels[offset + 2] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
    darkness[index] = 1 - luminance;
  }
  return extractIconFeatureFromDarkness(darkness, ICON_WORK_SIZE, ICON_WORK_SIZE, size);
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
