import {
  type CompleteGridCorners,
  type ImageGrid,
  isGridComplete,
  mapDeformedGridPoint,
  mapGridCellBoundaryToPosition,
  type NormalizedPoint,
} from '../../domain/gridding/model';
import { getOrientedImageSize, type ImageRotation } from '../../domain/project/image-rotation';
import { exceedsImageLimits } from '../images/image-limits';
import { loadImageFromBlob } from './image-loading';
import {
  computeRectifiedSize,
  createRectifiedPixelMapper,
  type RectifiedSize,
} from './rectify-mapping';
import { renderRectifiedTiles } from './rectify-tiles';
import type { RectifyWorkerRequest, RectifyWorkerResponse } from './rectify-worker-protocol';

export type { RectifiedPixelMapper, RectifiedSize } from './rectify-mapping';
export { computeRectifiedSize, createRectifiedPixelMapper };

export function mapRectifiedPointToSource(
  grid: ImageGrid,
  uNominal: number,
  vNominal: number,
): NormalizedPoint | null {
  if (!isGridComplete(grid.corners)) return null;
  const corners = grid.corners as CompleteGridCorners;
  const u = mapGridCellBoundaryToPosition(
    uNominal * grid.columns,
    grid.columns,
    grid.verticalMajorPositions,
    grid.verticalMajorIndexes,
  );
  const v = mapGridCellBoundaryToPosition(
    vNominal * grid.rows,
    grid.rows,
    grid.horizontalMajorPositions,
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
const RECTIFIED_WORKER_TIMEOUT_MS = 120_000;
const RECTIFIED_FRAME_BUDGET_MS = 16;
const rectifiedCache = new Map<string, RectifiedCacheEntry>();
let nextWorkerRequestId = 1;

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

function supportsRectifyWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function'
  );
}

function renderRectifiedImageInWorker(
  source: Blob,
  grid: ImageGrid,
  rotation: ImageRotation,
): Promise<Blob | null> {
  if (!supportsRectifyWorker()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = nextWorkerRequestId;
    nextWorkerRequestId += 1;
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let worker: Worker;
    try {
      worker = new Worker(new URL('./rectify.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(null);
      return;
    }

    const finish = (result: Blob | null): void => {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) clearTimeout(timeout);
      worker.terminate();
      resolve(result);
    };
    timeout = setTimeout(() => finish(null), RECTIFIED_WORKER_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<RectifyWorkerResponse>) => {
      const response = event.data;
      if (!response || response.id !== id) return;
      finish(response.ok ? response.blob : null);
    };
    worker.onerror = () => finish(null);
    worker.onmessageerror = () => finish(null);
    try {
      const request: RectifyWorkerRequest = { id, blob: source, grid, rotation };
      worker.postMessage(request);
    } catch {
      finish(null);
    }
  });
}

function createMainThreadYieldTask(): () => Promise<void> {
  let lastYield = performance.now();
  return async () => {
    const now = performance.now();
    if (now - lastYield < RECTIFIED_FRAME_BUDGET_MS) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    lastYield = performance.now();
  };
}

async function renderRectifiedImageOnMainThread(
  source: Blob,
  grid: ImageGrid,
  corners: CompleteGridCorners,
  rotation: ImageRotation,
): Promise<Blob> {
  const image = await loadImage(source);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('Image has no valid dimensions.');
  }
  if (exceedsImageLimits(sourceWidth, sourceHeight)) {
    throw new Error('Chart image dimensions exceed limits.');
  }
  const orientedSize = getOrientedImageSize(sourceWidth, sourceHeight, rotation);
  const { width, height } = computeRectifiedSize(corners, orientedSize.width, orientedSize.height);
  const mapper = createRectifiedPixelMapper(grid, corners, width, height, rotation);

  const scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = 1;
  scratchCanvas.height = 1;
  const scratchContext = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!scratchContext) throw new Error('Canvas is not available.');
  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputContext = outputCanvas.getContext('2d');
  if (!outputContext) throw new Error('Canvas is not available.');

  try {
    await renderRectifiedTiles(
      mapper,
      {
        width: sourceWidth,
        height: sourceHeight,
        read(x, y, cropWidth, cropHeight) {
          if (scratchCanvas.width < cropWidth || scratchCanvas.height < cropHeight) {
            scratchCanvas.width = Math.max(scratchCanvas.width, cropWidth);
            scratchCanvas.height = Math.max(scratchCanvas.height, cropHeight);
          }
          scratchContext.clearRect(0, 0, cropWidth, cropHeight);
          scratchContext.drawImage(image, x, y, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
          return scratchContext.getImageData(0, 0, cropWidth, cropHeight);
        },
      },
      {
        write(x, y, tileWidth, tileHeight, data) {
          const imageData = outputContext.createImageData(tileWidth, tileHeight);
          imageData.data.set(data);
          outputContext.putImageData(imageData, x, y);
        },
      },
      { yieldTask: createMainThreadYieldTask() },
    );
  } finally {
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
  }

  return new Promise((resolve, reject) => {
    outputCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Straightened image could not be created.'));
    }, 'image/png');
  });
}

export async function renderRectifiedImage(
  source: Blob,
  grid: ImageGrid,
  rotation: ImageRotation = 0,
): Promise<Blob> {
  if (!isGridComplete(grid.corners)) {
    throw new Error('Chart image or grid is incomplete.');
  }
  const corners = grid.corners as CompleteGridCorners;
  const workerResult = await renderRectifiedImageInWorker(source, grid, rotation);
  if (workerResult) return workerResult;
  return renderRectifiedImageOnMainThread(source, grid, corners, rotation);
}
