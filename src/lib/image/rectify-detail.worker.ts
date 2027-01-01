import { type CompleteGridCorners, isGridComplete } from '../../domain/gridding/model';
import { getErrorMessage } from '../error-message';
import type {
  RectifyDetailRenderRequest,
  RectifyDetailWorkerRequest,
  RectifyDetailWorkerResponse,
} from './rectify-detail-protocol';
import { createRectifiedRegionPixelMapper } from './rectify-mapping';
import { createCanvasTileSampler, renderRectifiedTiles } from './rectify-tiles';

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RectifyDetailWorkerRequest>) => void) | null;
  postMessage(message: RectifyDetailWorkerResponse, transfer?: Transferable[]): void;
};

let currentSourceKey: number | null = null;
let currentSourceBitmap: ImageBitmap | null = null;
let currentSourcePromise: Promise<ImageBitmap> | null = null;

function getSourceBitmap(key: number, blob: Blob): Promise<ImageBitmap> {
  if (currentSourceKey === key) {
    if (currentSourceBitmap) return Promise.resolve(currentSourceBitmap);
    if (currentSourcePromise) return currentSourcePromise;
  }
  currentSourceBitmap?.close();
  currentSourceBitmap = null;
  currentSourceKey = key;
  const promise = createImageBitmap(blob).then(
    (bitmap) => {
      if (currentSourceKey !== key || currentSourcePromise !== promise) {
        bitmap.close();
        throw new Error('Source image changed.');
      }
      currentSourceBitmap = bitmap;
      return bitmap;
    },
    (error) => {
      if (currentSourcePromise === promise) {
        currentSourcePromise = null;
        currentSourceKey = null;
      }
      throw error;
    },
  );
  currentSourcePromise = promise;
  return promise;
}

async function renderDetailRegion(request: RectifyDetailRenderRequest): Promise<ImageBitmap> {
  const sourceBitmap = await getSourceBitmap(request.sourceKey, request.blob);
  if (!isGridComplete(request.grid.corners)) {
    throw new Error('Chart image or grid is incomplete.');
  }
  if (
    !Number.isFinite(request.width) ||
    !Number.isFinite(request.height) ||
    request.width < 1 ||
    request.height < 1 ||
    request.region.width <= 0 ||
    request.region.height <= 0
  ) {
    throw new Error('Detail region is invalid.');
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
  const scratchCanvas = new OffscreenCanvas(1, 1);
  const outputCanvas = new OffscreenCanvas(width, height);
  const scratchContext = scratchCanvas.getContext('2d', { willReadFrequently: true });
  const outputContext = outputCanvas.getContext('2d');
  if (!scratchContext || !outputContext) {
    throw new Error('Canvas is not available.');
  }
  try {
    await renderRectifiedTiles(
      mapper,
      createCanvasTileSampler(
        sourceBitmap,
        sourceBitmap.width,
        sourceBitmap.height,
        scratchCanvas,
        scratchContext,
      ),
      {
        write(x, y, tileWidth, tileHeight, data) {
          const imageData = outputContext.createImageData(tileWidth, tileHeight);
          imageData.data.set(data);
          outputContext.putImageData(imageData, x, y);
        },
      },
    );
    return await createImageBitmap(outputCanvas);
  } finally {
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
    outputCanvas.width = 0;
    outputCanvas.height = 0;
  }
}

workerScope.onmessage = (event) => {
  const request = event.data;
  if (request.kind === 'warm') {
    void getSourceBitmap(request.sourceKey, request.blob).catch(() => {
      // A later render request will retry and fall back if needed.
    });
    return;
  }
  void renderDetailRegion(request).then(
    (bitmap) => {
      workerScope.postMessage({ id: request.id, ok: true, bitmap }, [bitmap]);
    },
    (error: unknown) => {
      workerScope.postMessage({
        id: request.id,
        ok: false,
        error: getErrorMessage(error, 'Detail rendering failed.'),
      });
    },
  );
};
