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
import type { ImageRotation } from '../../domain/project/image-rotation';
import { loadImageFromBlob } from './image-loading';
import { createOrientedImageCanvas } from './image-orientation';

export interface GridSizeSuggestion {
  columns: number;
  rows: number;
  confidence: number;
}

const MAX_ANALYSIS_DIMENSION = 800;
const MIN_CELL_PIXELS = 3;
const MIN_SPECTRUM_PROMINENCE = 10;

const decodedImageCache = new WeakMap<Blob, Promise<HTMLImageElement>>();

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const cached = decodedImageCache.get(blob);
  if (cached) return cached;
  const promise = loadImageFromBlob(
    blob,
    'Chart image could not be loaded for grid detection.',
  ).catch((error) => {
    decodedImageCache.delete(blob);
    throw error;
  });
  decodedImageCache.set(blob, promise);
  return promise;
}

function solve3x3(matrix: number[][], vector: number[]): [number, number, number] | null {
  const augmented = matrix.map((row, index) => [...row, vector[index] ?? 0]);
  for (let column = 0; column < 3; column += 1) {
    let pivotRow = column;
    for (let row = column + 1; row < 3; row += 1) {
      if (Math.abs(augmented[row]?.[column] ?? 0) > Math.abs(augmented[pivotRow]?.[column] ?? 0)) {
        pivotRow = row;
      }
    }
    const pivot = augmented[pivotRow]?.[column] ?? 0;
    if (Math.abs(pivot) < 1e-12) return null;
    if (pivotRow !== column) {
      const temporary = augmented[column];
      augmented[column] = augmented[pivotRow] as number[];
      augmented[pivotRow] = temporary as number[];
    }
    const pivotLine = augmented[column] as number[];
    for (let row = 0; row < 3; row += 1) {
      if (row === column) continue;
      const line = augmented[row] as number[];
      const factor = (line[column] ?? 0) / pivot;
      for (let entry = column; entry < 4; entry += 1) {
        line[entry] = (line[entry] ?? 0) - factor * (pivotLine[entry] ?? 0);
      }
    }
  }
  const result: [number, number, number] = [0, 0, 0];
  for (let index = 0; index < 3; index += 1) {
    result[index] = (augmented[index]?.[3] ?? 0) / (augmented[index]?.[index] ?? 1);
  }
  return result;
}

function detrendQuadratic(profile: Float32Array): Float32Array {
  const length = profile.length;
  const result = new Float32Array(length);
  if (length < 3) return result;
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let t0 = 0;
  let t1 = 0;
  let t2 = 0;
  for (let index = 0; index < length; index += 1) {
    const x = -1 + (2 * index) / (length - 1);
    const x2 = x * x;
    const value = profile[index] ?? 0;
    s0 += 1;
    s1 += x;
    s2 += x2;
    s3 += x2 * x;
    s4 += x2 * x2;
    t0 += value;
    t1 += value * x;
    t2 += value * x2;
  }
  const coefficients = solve3x3(
    [
      [s0, s1, s2],
      [s1, s2, s3],
      [s2, s3, s4],
    ],
    [t0, t1, t2],
  );
  if (!coefficients) return result;
  const [constant, linear, quadratic] = coefficients;
  for (let index = 0; index < length; index += 1) {
    const x = -1 + (2 * index) / (length - 1);
    result[index] = (profile[index] ?? 0) - (constant + linear * x + quadratic * x * x);
  }
  return result;
}

function computeSpectrum(values: Float32Array, maxBin: number): Float64Array {
  const length = values.length;
  const power = new Float64Array(maxBin + 1);
  for (let frequency = 2; frequency <= maxBin; frequency += 1) {
    const angleStep = (2 * Math.PI * frequency) / length;
    const cosStep = Math.cos(angleStep);
    const sinStep = Math.sin(angleStep);
    let cosine = 1;
    let sine = 0;
    let real = 0;
    let imaginary = 0;
    for (let index = 0; index < length; index += 1) {
      const value = values[index] ?? 0;
      real += value * cosine;
      imaginary += value * sine;
      const nextCosine = cosine * cosStep - sine * sinStep;
      sine = sine * cosStep + cosine * sinStep;
      cosine = nextCosine;
    }
    power[frequency] = real * real + imaginary * imaginary;
  }
  return power;
}

function median(values: Float64Array): number {
  if (values.length === 0) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function analyzeAxis(profile: Float32Array): { count: number; confidence: number } | null {
  const length = profile.length;
  if (length < 12) return null;
  const maxCount = Math.min(MAX_GRID_SIZE, Math.floor((length - 1) / MIN_CELL_PIXELS));
  if (maxCount < 2) return null;

  const detrended = detrendQuadratic(profile);
  const maxBin = Math.min(Math.floor(length / 2), maxCount * 2);
  const power = computeSpectrum(detrended, maxBin);
  const scores = new Float64Array(maxCount + 1);
  for (let count = 2; count <= maxCount; count += 1) {
    let score = 0;
    for (let harmonic = 1; harmonic <= 4; harmonic += 1) {
      const bin = count * harmonic;
      if (bin > maxBin) break;
      score += (power[bin] ?? 0) / harmonic;
    }
    scores[count] = score;
  }

  let bestCount = 2;
  let bestScore = scores[2] ?? 0;
  for (let count = 3; count <= maxCount; count += 1) {
    const score = scores[count] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestCount = count;
    }
  }
  const profileScores = scores.slice(2);
  const baseline = median(profileScores);
  if (bestScore <= 0 || baseline <= 0) return null;
  const prominence = bestScore / baseline;
  if (prominence < MIN_SPECTRUM_PROMINENCE) return null;

  // Sharp grid lines can make a harmonic (e.g. 2x the cell count) slightly
  // stronger than the fundamental. Prefer a divisor with substantial energy.
  for (let divisor = 2; divisor <= bestCount; divisor += 1) {
    if (bestCount % divisor !== 0) continue;
    const fundamental = bestCount / divisor;
    if (fundamental < 2) continue;
    if ((scores[fundamental] ?? 0) >= bestScore * 0.5) {
      bestCount = fundamental;
      bestScore = scores[fundamental] ?? bestScore;
      break;
    }
  }

  return {
    count: Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, bestCount)),
    confidence: prominence,
  };
}

export function detectGridSizeFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): GridSizeSuggestion | null {
  if (width < 12 || height < 12 || data.length < width * height * 4) return null;
  const darkness = new Float32Array(width * height);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const offset = pixel * 4;
    const luminance =
      0.299 * (data[offset] ?? 0) +
      0.587 * (data[offset + 1] ?? 0) +
      0.114 * (data[offset + 2] ?? 0);
    darkness[pixel] = 1 - luminance / 255;
  }

  const verticalProfile = new Float32Array(width);
  const horizontalProfile = new Float32Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = darkness[y * width + x] ?? 0;
      const left = darkness[y * width + Math.max(0, x - 1)] ?? value;
      const right = darkness[y * width + Math.min(width - 1, x + 1)] ?? value;
      const up = darkness[Math.max(0, y - 1) * width + x] ?? value;
      const down = darkness[Math.min(height - 1, y + 1) * width + x] ?? value;
      const verticalRidge = Math.max(0, value - 0.5 * (left + right));
      const horizontalRidge = Math.max(0, value - 0.5 * (up + down));
      verticalProfile[x] = (verticalProfile[x] ?? 0) + verticalRidge / height;
      horizontalProfile[y] = (horizontalProfile[y] ?? 0) + horizontalRidge / width;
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
  rotation: ImageRotation,
): { width: number; height: number; data: Uint8ClampedArray } {
  const oriented = createOrientedImageCanvas(image, rotation);
  const sourceWidth = oriented.width;
  const sourceHeight = oriented.height;
  const sourceData = oriented.context.getImageData(0, 0, sourceWidth, sourceHeight).data;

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
      const topLeftOffset = (y0 * sourceWidth + x0) * 4;
      const topRightOffset = (y0 * sourceWidth + x1) * 4;
      const bottomLeftOffset = (y1 * sourceWidth + x0) * 4;
      const bottomRightOffset = (y1 * sourceWidth + x1) * 4;
      const inverseX = 1 - fx;
      const inverseY = 1 - fy;
      const target = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const topLeft = sourceData[topLeftOffset + channel] ?? 0;
        const topRight = sourceData[topRightOffset + channel] ?? 0;
        const bottomLeft = sourceData[bottomLeftOffset + channel] ?? 0;
        const bottomRight = sourceData[bottomRightOffset + channel] ?? 0;
        const top = topLeft * inverseX + topRight * fx;
        const bottom = bottomLeft * inverseX + bottomRight * fx;
        output[target + channel] = Math.round(top * inverseY + bottom * fy);
      }
      output[target + 3] = 255;
    }
  }
  return { width, height, data: output };
}

export async function detectGridSizeFromBlob(
  source: Blob,
  corners: GridCorners | CompleteGridCorners,
  rotation: ImageRotation = 0,
): Promise<GridSizeSuggestion | null> {
  if (!isGridComplete(corners)) return null;
  const image = await loadImage(source);
  const rectified = sampleRectifiedImageData(image, corners as CompleteGridCorners, rotation);
  return detectGridSizeFromImageData(rectified.data, rectified.width, rectified.height);
}
