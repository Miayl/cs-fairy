import { loadImageFromUrl } from './image-loading';

export const ICON_FEATURE_SIZE = 20;
export const ICON_ROTATION_ANGLES = [
  -30, -25, -20, -15, -10, -5, 0, 5, 10, 15, 20, 25, 30,
] as const;

const ICON_WORK_SIZE = 64;
const FEATURE_BBOX_THRESHOLD = 0.5;
const FEATURE_BBOX_EXTENT_RATIO = 0.84;
const FEATURE_ASPECT_NORMALIZATION = 0.65;
const BACKGROUND_WHITE_LIMIT = 0.05;
const BACKGROUND_INTERIOR_MARGIN_RATIO = 0.16;
const BACKGROUND_INTERIOR_WHITE_RATIO = 0.1;
const BACKGROUND_LOW_CLUSTER_MIN_RATIO = 0.2;

const featureCache = new Map<string, Promise<Float32Array | null>>();
const featureVariantsCache = new Map<string, Promise<Float32Array[] | null>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  return loadImageFromUrl(url, 'Icon image could not be loaded.');
}

function normalizeFeature(feature: Float32Array): Float32Array {
  let mean = 0;
  for (const value of feature) mean += value;
  mean /= Math.max(1, feature.length);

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

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

// Find the paper level even when the ink covers most of the inner crop, noisy
// paper is surrounded by white padding, or a vector glyph sits on white.
function estimateBackground(darkness: Float32Array, width: number, height: number): number {
  const margin = Math.round(Math.min(width, height) * BACKGROUND_INTERIOR_MARGIN_RATIO);
  let interiorWhite = 0;
  let interiorCount = 0;
  for (let y = margin; y < height - margin; y += 1) {
    for (let x = margin; x < width - margin; x += 1) {
      interiorCount += 1;
      if ((darkness[y * width + x] ?? 0) <= BACKGROUND_WHITE_LIMIT) interiorWhite += 1;
    }
  }
  if (interiorCount > 0 && interiorWhite / interiorCount >= BACKGROUND_INTERIOR_WHITE_RATIO) {
    return 0;
  }

  const nonWhite: number[] = [];
  let minNonWhite = 1;
  let max = 0;
  for (let index = 0; index < width * height; index += 1) {
    const value = darkness[index] ?? 0;
    if (value > max) max = value;
    if (value > BACKGROUND_WHITE_LIMIT) {
      nonWhite.push(value);
      if (value < minNonWhite) minNonWhite = value;
    }
  }
  if (nonWhite.length < width * height * 0.05 || max - minNonWhite <= 1e-6) {
    return 0;
  }

  // Otsu split into paper and ink inside the non-white region. This ignores
  // white padding and large filled glyphs that cover more than half the crop.
  const bins = new Array<number>(64).fill(0);
  for (const value of nonWhite) {
    const bin = Math.max(
      0,
      Math.min(63, Math.floor(((value - minNonWhite) / (max - minNonWhite)) * 63)),
    );
    bins[bin] = (bins[bin] ?? 0) + 1;
  }
  let sumAll = 0;
  for (let bin = 0; bin < bins.length; bin += 1) {
    sumAll += ((bin + 0.5) / bins.length) * (bins[bin] ?? 0);
  }
  let sumLow = 0;
  let weightLow = 0;
  let bestVariance = -1;
  let threshold = 0.5;
  for (let bin = 0; bin < bins.length; bin += 1) {
    weightLow += bins[bin] ?? 0;
    if (weightLow === 0) continue;
    const weightHigh = nonWhite.length - weightLow;
    if (weightHigh === 0) break;
    sumLow += ((bin + 0.5) / bins.length) * (bins[bin] ?? 0);
    const meanLow = sumLow / weightLow;
    const meanHigh = (sumAll - sumLow) / weightHigh;
    const between = weightLow * weightHigh * (meanLow - meanHigh) * (meanLow - meanHigh);
    if (between > bestVariance) {
      bestVariance = between;
      threshold = (bin + 1) / bins.length;
    }
  }
  const low = nonWhite.filter((value) => value <= minNonWhite + threshold * (max - minNonWhite));
  if (low.length < nonWhite.length * BACKGROUND_LOW_CLUSTER_MIN_RATIO) return 0;
  return median(low);
}

function createIconMask(darkness: Float32Array, width: number, height: number): Float32Array {
  const mask = new Float32Array(width * height);
  let minValue = 1;
  let maxValue = 0;
  for (let index = 0; index < width * height; index += 1) {
    const value = darkness[index] ?? 0;
    if (value < minValue) minValue = value;
    if (value > maxValue) maxValue = value;
  }
  if (maxValue - minValue <= 1e-6) return mask;

  const background = estimateBackground(darkness, width, height);
  const rawDarkness = new Float32Array(width * height);
  let peak = 0;
  for (let index = 0; index < width * height; index += 1) {
    const value = Math.max(0, (darkness[index] ?? 0) - background);
    rawDarkness[index] = value;
    if (value > peak) peak = value;
  }
  const noiseFloor = Math.max(0.02, peak * 0.19);
  if (peak <= noiseFloor) return mask;

  for (let index = 0; index < width * height; index += 1) {
    mask[index] = Math.max(
      0,
      Math.min(1, ((rawDarkness[index] ?? 0) - noiseFloor) / (peak - noiseFloor)),
    );
  }
  return mask;
}

function rotateMask(
  mask: Float32Array,
  width: number,
  height: number,
  angleDegrees: number,
): Float32Array {
  if (!Number.isFinite(angleDegrees) || angleDegrees === 0) return mask.slice();
  const angle = (angleDegrees * Math.PI) / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const centerX = width / 2;
  const centerY = height / 2;
  const rotated = new Float32Array(mask.length);
  const get = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : (mask[y * width + x] ?? 0);
  const sample = (x: number, y: number): number => {
    const gx = x - 0.5;
    const gy = y - 0.5;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const tx = gx - x0;
    const ty = gy - y0;
    return (
      get(x0, y0) * (1 - tx) * (1 - ty) +
      get(x0 + 1, y0) * tx * (1 - ty) +
      get(x0, y0 + 1) * (1 - tx) * ty +
      get(x0 + 1, y0 + 1) * tx * ty
    );
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x + 0.5 - centerX;
      const dy = y + 0.5 - centerY;
      rotated[y * width + x] = sample(
        centerX + dx * cosine + dy * sine,
        centerY - dx * sine + dy * cosine,
      );
    }
  }
  return rotated;
}

function sampleMask(
  mask: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const gx = x - 0.5;
  const gy = y - 0.5;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  const get = (px: number, py: number): number =>
    px < 0 || py < 0 || px >= width || py >= height ? 0 : (mask[py * width + px] ?? 0);
  return (
    get(x0, y0) * (1 - tx) * (1 - ty) +
    get(x0 + 1, y0) * tx * (1 - ty) +
    get(x0, y0 + 1) * (1 - tx) * ty +
    get(x0 + 1, y0 + 1) * tx * ty
  );
}

function extractFeatureFromMask(
  mask: Float32Array,
  width: number,
  height: number,
  size: number,
): Float32Array {
  const feature = new Float32Array(size * size);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((mask[y * width + x] ?? 0) <= FEATURE_BBOX_THRESHOLD) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return feature;

  const contentWidth = maxX - minX + 1;
  const contentHeight = maxY - minY + 1;
  const centerX = (minX + maxX + 1) / 2;
  const centerY = (minY + maxY + 1) / 2;
  const extent = size * FEATURE_BBOX_EXTENT_RATIO;
  const maxContent = Math.max(contentWidth, contentHeight);
  const baseScale = extent / maxContent;
  const scaleX = baseScale * (maxContent / contentWidth) ** FEATURE_ASPECT_NORMALIZATION;
  const scaleY = baseScale * (maxContent / contentHeight) ** FEATURE_ASPECT_NORMALIZATION;
  const targetCenter = size / 2;
  for (let targetY = 0; targetY < size; targetY += 1) {
    for (let targetX = 0; targetX < size; targetX += 1) {
      const localX = targetX + 0.5 - targetCenter;
      const localY = targetY + 0.5 - targetCenter;
      feature[targetY * size + targetX] = sampleMask(
        mask,
        width,
        height,
        centerX + localX / scaleX,
        centerY + localY / scaleY,
      );
    }
  }

  const blurred = new Float32Array(feature.length);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          sum += feature[ny * size + nx] ?? 0;
          count += 1;
        }
      }
      blurred[y * size + x] = sum / count;
    }
  }
  return normalizeFeature(blurred);
}

// Normalize the symbol by its ink bounds (including horizontal/vertical aspect)
// after masking the paper, so the same glyph from a chart cell, key legend crop
// or vector symbol matches despite different margins, scale or background.
export function extractIconFeatureFromDarkness(
  darkness: Float32Array,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  if (width <= 0 || height <= 0 || darkness.length < width * height) {
    return new Float32Array(size * size);
  }
  const mask = createIconMask(darkness, width, height);
  return extractFeatureFromMask(mask, width, height, size);
}

export function extractIconFeaturesFromDarkness(
  darkness: Float32Array,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array[] {
  if (width <= 0 || height <= 0 || darkness.length < width * height) {
    return ICON_ROTATION_ANGLES.map(() => new Float32Array(size * size));
  }
  const mask = createIconMask(darkness, width, height);
  return ICON_ROTATION_ANGLES.map((angle) =>
    extractFeatureFromMask(
      angle === 0 ? mask : rotateMask(mask, width, height, angle),
      width,
      height,
      size,
    ),
  );
}

export function rotateIconFeature(feature: Float32Array, angleDegrees: number): Float32Array {
  const size = Math.round(Math.sqrt(feature.length));
  if (
    size <= 0 ||
    size * size !== feature.length ||
    !Number.isFinite(angleDegrees) ||
    angleDegrees === 0
  ) {
    return feature.slice();
  }
  const angle = (angleDegrees * Math.PI) / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const center = size / 2;
  const rotated = new Float32Array(feature.length);
  const get = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= size || y >= size ? 0 : (feature[y * size + x] ?? 0);
  const sample = (x: number, y: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    return (
      get(x0, y0) * (1 - tx) * (1 - ty) +
      get(x0 + 1, y0) * tx * (1 - ty) +
      get(x0, y0 + 1) * (1 - tx) * ty +
      get(x0 + 1, y0 + 1) * tx * ty
    );
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x + 0.5 - center;
      const dy = y + 0.5 - center;
      rotated[y * size + x] = sample(
        center + dx * cosine + dy * sine - 0.5,
        center - dx * sine + dy * cosine - 0.5,
      );
    }
  }
  return normalizeFeature(rotated);
}

function darknessFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
): Float32Array {
  const darkness = new Float32Array(ICON_WORK_SIZE * ICON_WORK_SIZE);
  if (width <= 0 || height <= 0) return darkness;
  const canvas = document.createElement('canvas');
  canvas.width = ICON_WORK_SIZE;
  canvas.height = ICON_WORK_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return darkness;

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
  for (let index = 0; index < darkness.length; index += 1) {
    const offset = index * 4;
    const alpha = (pixels[offset + 3] ?? 0) / 255;
    const red = ((pixels[offset] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const green = ((pixels[offset + 1] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const blue = ((pixels[offset + 2] ?? 0) * alpha + 255 * (1 - alpha)) / 255;
    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
    darkness[index] = 1 - luminance;
  }
  return darkness;
}

export function extractIconFeatureFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  return extractIconFeatureFromDarkness(
    darknessFromSource(source, width, height),
    ICON_WORK_SIZE,
    ICON_WORK_SIZE,
    size,
  );
}

export function extractIconFeaturesFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  size: number = ICON_FEATURE_SIZE,
): Float32Array[] {
  return extractIconFeaturesFromDarkness(
    darknessFromSource(source, width, height),
    ICON_WORK_SIZE,
    ICON_WORK_SIZE,
    size,
  );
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

export async function loadIconFeatures(dataUrl: string): Promise<Float32Array[] | null> {
  if (!dataUrl) return null;
  const cached = featureVariantsCache.get(dataUrl);
  if (cached) return cached;
  const promise = loadImage(dataUrl)
    .then((image) =>
      extractIconFeaturesFromSource(
        image,
        image.naturalWidth || image.width,
        image.naturalHeight || image.height,
      ),
    )
    .catch((error) => {
      console.error('Failed to analyze icon image', error);
      return null;
    });
  featureVariantsCache.set(dataUrl, promise);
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
