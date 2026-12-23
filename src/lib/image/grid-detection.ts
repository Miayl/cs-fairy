import {
  type CompleteGridCorners,
  DEFAULT_GRID_WARP_POINTS,
  type GridCorners,
  isGridComplete,
  MAX_GRID_SIZE,
  MIN_GRID_SIZE,
  mapGridPoint,
  type NormalizedPoint,
} from '../../domain/gridding/model';

export interface GridSizeSuggestion {
  columns: number;
  rows: number;
  confidence: number;
}

const MAX_ANALYSIS_DIMENSION = 800;
const MIN_CELL_PIXELS = 3;

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Chart image could not be loaded for grid detection.'));
    };
    image.src = url;
  });
}

function computeThreshold(data: Uint8ClampedArray): number {
  const histogram = new Float64Array(256);
  const pixelCount = Math.floor(data.length / 4);
  for (let index = 0; index < data.length; index += 4) {
    const luminance =
      0.299 * (data[index] ?? 0) + 0.587 * (data[index + 1] ?? 0) + 0.114 * (data[index + 2] ?? 0);
    histogram[Math.max(0, Math.min(255, Math.round(luminance)))] += 1;
  }
  if (pixelCount === 0) return 128;

  let totalSum = 0;
  for (let value = 0; value < 256; value += 1) {
    totalSum += value * (histogram[value] ?? 0);
  }

  let backgroundWeight = 0;
  let backgroundSum = 0;
  let bestThreshold = 128;
  let bestVariance = -1;
  for (let value = 0; value < 256; value += 1) {
    const count = histogram[value] ?? 0;
    backgroundWeight += count;
    if (backgroundWeight <= 0) continue;
    const foregroundWeight = pixelCount - backgroundWeight;
    if (foregroundWeight <= 0) break;
    backgroundSum += value * count;
    const backgroundMean = backgroundSum / backgroundWeight;
    const foregroundMean = (totalSum - backgroundSum) / foregroundWeight;
    const difference = backgroundMean - foregroundMean;
    const variance = backgroundWeight * foregroundWeight * difference * difference;
    if (variance > bestVariance) {
      bestVariance = variance;
      bestThreshold = value;
    }
  }
  return bestThreshold;
}

function maxAround(profile: Float32Array, position: number, radius: number): number {
  const start = Math.max(0, Math.floor(position - radius));
  const end = Math.min(profile.length - 1, Math.ceil(position + radius));
  let maximum = 0;
  for (let index = start; index <= end; index += 1) {
    const value = profile[index] ?? 0;
    if (value > maximum) maximum = value;
  }
  return maximum;
}

function median(values: Float32Array): number {
  if (values.length === 0) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function analyzeAxis(
  profile: Float32Array,
  allowSingle = false,
): { count: number; confidence: number } | null {
  const length = profile.length;
  if (length < 8) return null;
  const minCount = allowSingle ? MIN_GRID_SIZE : 2;
  const maxCount = Math.min(MAX_GRID_SIZE, Math.floor((length - 1) / MIN_CELL_PIXELS));
  if (maxCount < minCount) return null;

  const baseline = median(profile);
  const candidates: Array<{ count: number; confidence: number; lineMean: number }> = [];

  for (let count = minCount; count <= maxCount; count += 1) {
    const cellSize = (length - 1) / count;
    const radius = Math.max(1, Math.min(3, Math.round(cellSize * 0.12)));
    let lineMean = 0;
    const interiorCount = count - 1;
    for (let line = 1; line <= interiorCount; line += 1) {
      lineMean += maxAround(profile, line * cellSize, radius);
    }
    if (interiorCount > 0) lineMean /= interiorCount;
    else lineMean = baseline;

    let midMean = 0;
    const midFractions = [0.25, 0.5, 0.75];
    for (let cell = 0; cell < count; cell += 1) {
      let cellTotal = 0;
      for (const fraction of midFractions) {
        cellTotal += maxAround(profile, (cell + fraction) * cellSize, radius);
      }
      midMean += cellTotal / midFractions.length;
    }
    midMean /= count;

    const contrast = lineMean - midMean;
    if (contrast > 0) candidates.push({ count, confidence: contrast, lineMean });
  }

  if (candidates.length === 0) return null;
  const bestConfidence = Math.max(...candidates.map((candidate) => candidate.confidence));
  if (bestConfidence < 0.22) return null;
  const threshold = Math.max(0.22, bestConfidence * 0.85);
  // Prefer the finest grid (largest count) that still explains the lines;
  // divisors of the real cell count have similar high contrast.
  const matching = candidates.filter(
    (candidate) => candidate.confidence >= threshold && candidate.lineMean >= 0.3,
  );
  if (matching.length === 0) return null;
  const chosen = matching.reduce((best, candidate) =>
    candidate.count > best.count ? candidate : best,
  );
  return { count: chosen.count, confidence: chosen.confidence };
}

export function detectGridSizeFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): GridSizeSuggestion | null {
  if (width < 12 || height < 12 || data.length < width * height * 4) return null;
  const threshold = computeThreshold(data);
  const dark = new Uint8Array(width * height);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const offset = pixel * 4;
    const luminance =
      0.299 * (data[offset] ?? 0) +
      0.587 * (data[offset + 1] ?? 0) +
      0.114 * (data[offset + 2] ?? 0);
    dark[pixel] = luminance <= threshold ? 1 : 0;
  }

  const verticalProfile = new Float32Array(width);
  const horizontalProfile = new Float32Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (dark[y * width + x] === 1) {
        verticalProfile[x] = (verticalProfile[x] ?? 0) + 1 / height;
        horizontalProfile[y] = (horizontalProfile[y] ?? 0) + 1 / width;
      }
    }
  }

  const columns = analyzeAxis(verticalProfile);
  const rows = analyzeAxis(horizontalProfile);
  if (!columns || !rows) return null;
  return {
    columns: columns.count,
    rows: rows.count,
    confidence: Math.min(columns.confidence, rows.confidence),
  };
}

function sampleRectifiedImageData(
  image: HTMLImageElement,
  corners: CompleteGridCorners,
): { width: number; height: number; data: Uint8ClampedArray } | null {
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) return null;
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = sourceWidth;
  sourceCanvas.height = sourceHeight;
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) return null;
  sourceContext.drawImage(image, 0, 0, sourceWidth, sourceHeight);
  const sourceData = sourceContext.getImageData(0, 0, sourceWidth, sourceHeight).data;

  const edgeLength = (a: NormalizedPoint, b: NormalizedPoint): number =>
    Math.hypot((b.x - a.x) * sourceWidth, (b.y - a.y) * sourceHeight);
  const gridWidth =
    (edgeLength(corners.topLeft, corners.topRight) +
      edgeLength(corners.bottomLeft, corners.bottomRight)) /
    2;
  const gridHeight =
    (edgeLength(corners.topLeft, corners.bottomLeft) +
      edgeLength(corners.topRight, corners.bottomRight)) /
    2;
  const scale = Math.min(
    1,
    MAX_ANALYSIS_DIMENSION / Math.max(1, gridWidth),
    MAX_ANALYSIS_DIMENSION / Math.max(1, gridHeight),
  );
  const width = Math.max(16, Math.round(gridWidth * scale));
  const height = Math.max(16, Math.round(gridHeight * scale));
  const output = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const point = mapGridPoint(corners, u, v, DEFAULT_GRID_WARP_POINTS);
      const sourceX = Math.min(sourceWidth - 1, Math.max(0, point.x * sourceWidth - 0.5));
      const sourceY = Math.min(sourceHeight - 1, Math.max(0, point.y * sourceHeight - 0.5));
      const x0 = Math.floor(sourceX);
      const y0 = Math.floor(sourceY);
      const x1 = Math.min(sourceWidth - 1, x0 + 1);
      const y1 = Math.min(sourceHeight - 1, y0 + 1);
      const fx = sourceX - x0;
      const fy = sourceY - y0;
      const target = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const topLeft = sourceData[(y0 * sourceWidth + x0) * 4 + channel] ?? 0;
        const topRight = sourceData[(y0 * sourceWidth + x1) * 4 + channel] ?? 0;
        const bottomLeft = sourceData[(y1 * sourceWidth + x0) * 4 + channel] ?? 0;
        const bottomRight = sourceData[(y1 * sourceWidth + x1) * 4 + channel] ?? 0;
        const top = topLeft * (1 - fx) + topRight * fx;
        const bottom = bottomLeft * (1 - fx) + bottomRight * fx;
        output[target + channel] = Math.round(top * (1 - fy) + bottom * fy);
      }
      output[target + 3] = 255;
    }
  }
  return { width, height, data: output };
}

export async function detectGridSizeFromBlob(
  source: Blob,
  corners: GridCorners | CompleteGridCorners,
): Promise<GridSizeSuggestion | null> {
  if (!isGridComplete(corners)) return null;
  const image = await loadImage(source);
  const rectified = sampleRectifiedImageData(image, corners as CompleteGridCorners);
  if (!rectified) return null;
  return detectGridSizeFromImageData(rectified.data, rectified.width, rectified.height);
}
