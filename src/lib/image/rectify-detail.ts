import type { ImageGrid } from '../../domain/gridding/model';
import { type CompleteGridCorners, isGridComplete } from '../../domain/gridding/model';
import type { ImageRotation } from '../../domain/project/image-rotation';
import { loadImageFromBlob } from './image-loading';
import type {
  RectifyDetailRenderRequest,
  RectifyDetailWorkerRequest,
  RectifyDetailWorkerResponse,
} from './rectify-detail-protocol';
import type { RectifiedRegion } from './rectify-mapping';
import { createRectifiedRegionPixelMapper } from './rectify-mapping';
import { createCanvasTileSampler, renderRectifiedTiles } from './rectify-tiles';

export interface RectifiedDetailRequest {
  blob: Blob;
  grid: ImageGrid;
  rotation: ImageRotation;
  region: RectifiedRegion;
  width: number;
  height: number;
}

const WORKER_IDLE_TIMEOUT_MS = 45_000;

let worker: Worker | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let nextRequestId = 1;
let nextSourceKey = 1;
let activeSessions = 0;
const sourceKeys = new WeakMap<Blob, number>();
const workerUnsupportedBlobs = new WeakSet<Blob>();
let queue: Promise<void> = Promise.resolve();
let mainThreadSourceBlob: Blob | null = null;
let mainThreadSource: Promise<HTMLImageElement> | null = null;

function clearIdleTimer(): void {
  if (idleTimer !== undefined) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
}

function scheduleIdleCleanup(): void {
  clearIdleTimer();
  if (activeSessions > 0) return;
  idleTimer = setTimeout(() => {
    idleTimer = undefined;
    worker?.terminate();
    worker = null;
    clearMainThreadSource();
  }, WORKER_IDLE_TIMEOUT_MS);
}

export function retainRectifiedDetailWorker(): () => void {
  if (!supportsRectifiedDetailRendering()) return () => {};
  activeSessions += 1;
  clearIdleTimer();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeSessions = Math.max(0, activeSessions - 1);
    if (activeSessions === 0) scheduleIdleCleanup();
  };
}

export function prewarmRectifiedDetail(blob: Blob): void {
  if (!supportsRectifiedDetailRendering() || blob.type === 'image/svg+xml') return;
  try {
    const message: RectifyDetailWorkerRequest = {
      kind: 'warm',
      sourceKey: getSourceKey(blob),
      blob,
    };
    getWorker().postMessage(message);
    scheduleIdleCleanup();
  } catch {
    // Rendering falls back to the main thread if the worker cannot start.
  }
}

export function supportsRectifiedDetailRendering(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function'
  );
}

function clearMainThreadSource(): void {
  const source = mainThreadSource;
  mainThreadSource = null;
  mainThreadSourceBlob = null;
  if (source) {
    void source.then(
      (image) => {
        image.src = '';
      },
      () => undefined,
    );
  }
}

function getMainThreadSource(blob: Blob): Promise<HTMLImageElement> {
  if (mainThreadSourceBlob === blob && mainThreadSource) return mainThreadSource;
  clearMainThreadSource();
  mainThreadSourceBlob = blob;
  const promise = loadImageFromBlob(blob, 'The source image could not be decoded.');
  mainThreadSource = promise;
  void promise.catch(() => {
    if (mainThreadSource === promise) {
      mainThreadSource = null;
      mainThreadSourceBlob = null;
    }
  });
  return promise;
}

function getSourceKey(blob: Blob): number {
  const existing = sourceKeys.get(blob);
  if (existing !== undefined) return existing;
  const key = nextSourceKey;
  nextSourceKey += 1;
  sourceKeys.set(blob, key);
  return key;
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./rectify-detail.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return worker;
}

function renderDetailInWorker(request: RectifiedDetailRequest): Promise<ImageBitmap> {
  return new Promise<ImageBitmap>((resolve, reject) => {
    let currentWorker: Worker;
    try {
      currentWorker = getWorker();
    } catch (error) {
      reject(error);
      return;
    }
    const id = nextRequestId;
    nextRequestId += 1;
    function cleanup(): void {
      currentWorker.removeEventListener('message', onMessage);
      currentWorker.removeEventListener('error', onError);
    }
    function onMessage(event: MessageEvent<RectifyDetailWorkerResponse>): void {
      if (event.data.id !== id) return;
      cleanup();
      if (event.data.ok) resolve(event.data.bitmap);
      else reject(new Error(event.data.error));
    }
    function onError(event: ErrorEvent): void {
      cleanup();
      currentWorker.terminate();
      if (worker === currentWorker) worker = null;
      reject(new Error(event.message || 'Detail rendering failed.'));
    }
    currentWorker.addEventListener('message', onMessage);
    currentWorker.addEventListener('error', onError);
    try {
      const message: RectifyDetailRenderRequest = {
        kind: 'render',
        id,
        sourceKey: getSourceKey(request.blob),
        blob: request.blob,
        grid: request.grid,
        rotation: request.rotation,
        region: request.region,
        width: request.width,
        height: request.height,
      };
      currentWorker.postMessage(message);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function createYieldTask(): () => Promise<void> {
  let lastYield = performance.now();
  return async () => {
    const now = performance.now();
    if (now - lastYield < 16) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    lastYield = performance.now();
  };
}

async function renderDetailOnMainThread(request: RectifiedDetailRequest): Promise<ImageBitmap> {
  const image = await getMainThreadSource(request.blob);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('The source image could not be decoded.');
  }
  if (!isGridComplete(request.grid.corners)) {
    throw new Error('Chart image or grid is incomplete.');
  }
  const width = Math.max(1, Math.round(request.width));
  const height = Math.max(1, Math.round(request.height));
  const mapper = createRectifiedRegionPixelMapper(
    request.grid,
    request.grid.corners as CompleteGridCorners,
    request.region,
    width,
    height,
    request.rotation,
  );
  const scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = 1;
  scratchCanvas.height = 1;
  const scratchContext = scratchCanvas.getContext('2d', { willReadFrequently: true });
  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputContext = outputCanvas.getContext('2d');
  if (!scratchContext || !outputContext) throw new Error('Canvas is not available.');
  try {
    await renderRectifiedTiles(
      mapper,
      createCanvasTileSampler(image, sourceWidth, sourceHeight, scratchCanvas, scratchContext),
      {
        write(x, y, tileWidth, tileHeight, data) {
          const imageData = outputContext.createImageData(tileWidth, tileHeight);
          imageData.data.set(data);
          outputContext.putImageData(imageData, x, y);
        },
      },
      { yieldTask: createYieldTask() },
    );
    return await createImageBitmap(outputCanvas);
  } finally {
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
  }
}

export function renderRectifiedDetail(request: RectifiedDetailRequest): Promise<ImageBitmap> {
  if (!supportsRectifiedDetailRendering()) {
    return Promise.reject(new Error('Rectified detail rendering is not supported.'));
  }
  const run = async (): Promise<ImageBitmap> => {
    clearIdleTimer();
    try {
      if (request.blob.type === 'image/svg+xml' || workerUnsupportedBlobs.has(request.blob)) {
        return await renderDetailOnMainThread(request);
      }
      try {
        return await renderDetailInWorker(request);
      } catch {
        workerUnsupportedBlobs.add(request.blob);
        return await renderDetailOnMainThread(request);
      }
    } finally {
      scheduleIdleCleanup();
    }
  };
  const result = queue.then(run, run);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
