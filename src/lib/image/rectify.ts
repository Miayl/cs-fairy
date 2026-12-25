import {
  type CompleteGridCorners,
  getDefaultMajorPositions,
  type ImageGrid,
  isGridComplete,
  mapDeformedGridPoint,
  mapGridCellBoundaryToPosition,
  type NormalizedPoint,
} from '../../domain/gridding/model';
import type { ImageRotation } from '../../domain/project/image-rotation';
import { loadImageFromBlob } from './image-loading';
import { createOrientedImageCanvas } from './image-orientation';

const MAX_RECTIFIED_DIMENSION = 1600;
const MAX_RECTIFIED_PIXELS = 2_000_000;

export interface RectifiedSize {
  width: number;
  height: number;
}

export function computeRectifiedSize(
  corners: CompleteGridCorners,
  imageWidth: number,
  imageHeight: number,
): RectifiedSize {
  const width = Math.max(1, imageWidth);
  const height = Math.max(1, imageHeight);
  const distance = (a: NormalizedPoint, b: NormalizedPoint): number =>
    Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
  const top = distance(corners.topLeft, corners.topRight);
  const bottom = distance(corners.bottomLeft, corners.bottomRight);
  const left = distance(corners.topLeft, corners.bottomLeft);
  const right = distance(corners.topRight, corners.bottomRight);
  let outputWidth = Math.max(1, Math.round((top + bottom) / 2));
  let outputHeight = Math.max(1, Math.round((left + right) / 2));

  const scale = Math.min(
    1,
    MAX_RECTIFIED_DIMENSION / Math.max(outputWidth, outputHeight),
    Math.sqrt(MAX_RECTIFIED_PIXELS / (outputWidth * outputHeight)),
  );
  if (scale < 1) {
    outputWidth = Math.max(1, Math.round(outputWidth * scale));
    outputHeight = Math.max(1, Math.round(outputHeight * scale));
  }
  return { width: outputWidth, height: outputHeight };
}

export function mapRectifiedPointToSource(
  grid: ImageGrid,
  uNominal: number,
  vNominal: number,
): NormalizedPoint | null {
  if (!isGridComplete(grid.corners)) return null;
  const corners = grid.corners as CompleteGridCorners;
  const verticalPositions =
    grid.verticalMajorIndexes.length > 0
      ? grid.verticalMajorPositions
      : getDefaultMajorPositions(grid.columns);
  const horizontalPositions =
    grid.horizontalMajorIndexes.length > 0
      ? grid.horizontalMajorPositions
      : getDefaultMajorPositions(grid.rows);
  const u = mapGridCellBoundaryToPosition(
    uNominal * grid.columns,
    grid.columns,
    verticalPositions,
    grid.verticalMajorIndexes,
  );
  const v = mapGridCellBoundaryToPosition(
    vNominal * grid.rows,
    grid.rows,
    horizontalPositions,
    grid.horizontalMajorIndexes,
  );
  return mapDeformedGridPoint(grid, corners, u, v, grid.warpPoints);
}

export function getRectificationKey(grid: ImageGrid, rotation: ImageRotation = 0): string {
  const payload = {
    imageId: grid.imageId,
    corners: [
      grid.corners.topLeft,
      grid.corners.topRight,
      grid.corners.bottomRight,
      grid.corners.bottomLeft,
    ],
    rows: grid.rows,
    columns: grid.columns,
    verticalMajorPositions: grid.verticalMajorPositions,
    horizontalMajorPositions: grid.horizontalMajorPositions,
    verticalMajorIndexes: grid.verticalMajorIndexes,
    horizontalMajorIndexes: grid.horizontalMajorIndexes,
    verticalMajorCurves: grid.verticalMajorCurves,
    horizontalMajorCurves: grid.horizontalMajorCurves,
    verticalMajorWaves: grid.verticalMajorWaves,
    horizontalMajorWaves: grid.horizontalMajorWaves,
    majorLineIntersectionOffsets: grid.majorLineIntersectionOffsets,
    majorLineBoundaryOffsets: grid.majorLineBoundaryOffsets,
    majorLineBoundaryWaves: grid.majorLineBoundaryWaves,
    warpPoints: grid.warpPoints,
  };
  return JSON.stringify(rotation === 0 ? payload : { ...payload, rotation });
}

export function getRectifiedSizeForGrid(
  grid: ImageGrid,
  imageWidth: number,
  imageHeight: number,
): RectifiedSize | null {
  if (!isGridComplete(grid.corners)) return null;
  return computeRectifiedSize(grid.corners as CompleteGridCorners, imageWidth, imageHeight);
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return loadImageFromBlob(blob, 'Chart image could not be loaded for straightening.');
}

export interface CachedRectifiedImage {
  url: string;
  blob: Blob;
}

interface RectifiedCacheEntry {
  blob: Blob | null;
  url: string | null;
  promise: Promise<CachedRectifiedImage>;
}

const RECTIFIED_CACHE_LIMIT = 12;
const rectifiedCache = new Map<string, RectifiedCacheEntry>();

function touchRectifiedCache(key: string, entry: RectifiedCacheEntry): void {
  rectifiedCache.delete(key);
  rectifiedCache.set(key, entry);
}

function evictRectifiedCache(): void {
  while (rectifiedCache.size > RECTIFIED_CACHE_LIMIT) {
    const oldestKey = rectifiedCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = rectifiedCache.get(oldestKey);
    if (oldest?.url) URL.revokeObjectURL(oldest.url);
    rectifiedCache.delete(oldestKey);
  }
}

export function getCachedRectifiedImageUrl(
  grid: ImageGrid,
  rotation: ImageRotation = 0,
): string | null {
  if (!isGridComplete(grid.corners)) return null;
  const key = getRectificationKey(grid, rotation);
  const entry = rectifiedCache.get(key);
  if (!entry) return null;
  touchRectifiedCache(key, entry);
  return entry.url;
}

export function primeRectifiedImageCache(
  grid: ImageGrid,
  blob: Blob,
  rotation: ImageRotation = 0,
): string | null {
  if (!isGridComplete(grid.corners)) return null;
  const key = getRectificationKey(grid, rotation);
  const existing = rectifiedCache.get(key);
  if (existing) {
    touchRectifiedCache(key, existing);
    return existing.url;
  }
  const url = URL.createObjectURL(blob);
  const entry: RectifiedCacheEntry = {
    blob,
    url,
    promise: Promise.resolve({ url, blob }),
  };
  touchRectifiedCache(key, entry);
  evictRectifiedCache();
  return url;
}

export function renderRectifiedImageCached(
  source: Blob,
  grid: ImageGrid,
  rotation: ImageRotation = 0,
): Promise<CachedRectifiedImage> {
  const key = getRectificationKey(grid, rotation);
  const existing = rectifiedCache.get(key);
  if (existing) {
    touchRectifiedCache(key, existing);
    return existing.promise;
  }

  const entry = { blob: null, url: null } as unknown as RectifiedCacheEntry;
  entry.promise = renderRectifiedImage(source, grid, rotation)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      entry.blob = blob;
      entry.url = url;
      return { url, blob };
    })
    .catch((error) => {
      if (rectifiedCache.get(key) === entry) rectifiedCache.delete(key);
      throw error;
    });
  touchRectifiedCache(key, entry);
  evictRectifiedCache();
  return entry.promise;
}

export async function renderRectifiedImage(
  source: Blob,
  grid: ImageGrid,
  rotation: ImageRotation = 0,
): Promise<Blob> {
  if (!isGridComplete(grid.corners)) {
    throw new Error('Chart image or grid is incomplete.');
  }
  const image = await loadImage(source);
  const oriented = createOrientedImageCanvas(image, rotation);
  const sourceWidth = oriented.width;
  const sourceHeight = oriented.height;
  const sourceData = oriented.context.getImageData(0, 0, sourceWidth, sourceHeight).data;

  const { width, height } = computeRectifiedSize(
    grid.corners as CompleteGridCorners,
    sourceWidth,
    sourceHeight,
  );
  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputContext = outputCanvas.getContext('2d');
  if (!outputContext) throw new Error('Canvas is not available.');
  const outputImageData = outputContext.createImageData(width, height);
  const outputData = outputImageData.data;

  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const sourcePoint = mapRectifiedPointToSource(grid, u, v);
      const targetOffset = (y * width + x) * 4;
      if (!sourcePoint) {
        outputData[targetOffset + 3] = 255;
        continue;
      }
      const sourceX = Math.min(sourceWidth - 1, Math.max(0, sourcePoint.x * sourceWidth - 0.5));
      const sourceY = Math.min(sourceHeight - 1, Math.max(0, sourcePoint.y * sourceHeight - 0.5));
      const x0 = Math.floor(sourceX);
      const y0 = Math.floor(sourceY);
      const x1 = Math.min(sourceWidth - 1, x0 + 1);
      const y1 = Math.min(sourceHeight - 1, y0 + 1);
      const fx = sourceX - x0;
      const fy = sourceY - y0;
      const sample = (px: number, py: number, channel: number): number =>
        sourceData[(py * sourceWidth + px) * 4 + channel] ?? 0;

      for (let channel = 0; channel < 4; channel += 1) {
        const top = sample(x0, y0, channel) * (1 - fx) + sample(x1, y0, channel) * fx;
        const bottom = sample(x0, y1, channel) * (1 - fx) + sample(x1, y1, channel) * fx;
        outputData[targetOffset + channel] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }

  outputContext.putImageData(outputImageData, 0, 0);
  return new Promise((resolve, reject) => {
    outputCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Straightened image could not be created.'));
    }, 'image/png');
  });
}
