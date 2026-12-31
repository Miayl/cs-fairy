import { type CompleteGridCorners, isGridComplete } from '../../domain/gridding/model';
import { getOrientedImageSize } from '../../domain/project/image-rotation';
import { getErrorMessage } from '../error-message';
import { exceedsImageLimits } from '../images/image-limits';
import { computeRectifiedSize, createRectifiedPixelMapper } from './rectify-mapping';
import { renderRectifiedTiles } from './rectify-tiles';
import type { RectifyWorkerRequest, RectifyWorkerResponse } from './rectify-worker-protocol';

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RectifyWorkerRequest>) => void) | null;
  postMessage(message: RectifyWorkerResponse): void;
};

async function renderRectifiedImageInWorker(
  blob: Blob,
  request: RectifyWorkerRequest,
): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const scratchCanvas = new OffscreenCanvas(1, 1);
  try {
    const sourceWidth = bitmap.width;
    const sourceHeight = bitmap.height;
    if (sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error('Image has no valid dimensions.');
    }
    if (exceedsImageLimits(sourceWidth, sourceHeight)) {
      throw new Error('Chart image dimensions exceed limits.');
    }
    if (!isGridComplete(request.grid.corners)) {
      throw new Error('Chart image or grid is incomplete.');
    }
    const corners = request.grid.corners as CompleteGridCorners;
    const orientedSize = getOrientedImageSize(sourceWidth, sourceHeight, request.rotation);
    const { width, height } = computeRectifiedSize(
      corners,
      orientedSize.width,
      orientedSize.height,
    );
    const mapper = createRectifiedPixelMapper(
      request.grid,
      corners,
      width,
      height,
      request.rotation,
    );
    const scratchContext = scratchCanvas.getContext('2d', { willReadFrequently: true });
    const outputCanvas = new OffscreenCanvas(width, height);
    const outputContext = outputCanvas.getContext('2d');
    if (!scratchContext || !outputContext) {
      throw new Error('Canvas is not available.');
    }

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
          scratchContext.drawImage(
            bitmap,
            x,
            y,
            cropWidth,
            cropHeight,
            0,
            0,
            cropWidth,
            cropHeight,
          );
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
    );
    const result = await outputCanvas.convertToBlob({ type: 'image/png' });
    if (!result || result.size <= 0) {
      throw new Error('Straightened image could not be created.');
    }
    return result;
  } finally {
    bitmap.close();
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
  }
}

workerScope.onmessage = (event) => {
  const request = event.data;
  void renderRectifiedImageInWorker(request.blob, request).then(
    (blob) => {
      workerScope.postMessage({ id: request.id, ok: true, blob });
    },
    (error: unknown) => {
      workerScope.postMessage({
        id: request.id,
        ok: false,
        error: getErrorMessage(error, 'Rectification failed.'),
      });
    },
  );
};
