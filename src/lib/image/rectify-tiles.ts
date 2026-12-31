import type { RectifiedPixelMapper } from './rectify-mapping';

export interface RectifiedTileSampler {
  readonly width: number;
  readonly height: number;
  /** Returns RGBA pixels for a source rectangle. */
  read(x: number, y: number, width: number, height: number): ImageData;
}

type TileCanvas = HTMLCanvasElement | OffscreenCanvas;
type TileCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Creates a sampler backed by a reusable scratch canvas. The canvas grows to
 * the largest requested crop and is cleared before each draw so transparent
 * images never blend with stale pixels.
 */
export function createCanvasTileSampler(
  image: CanvasImageSource,
  width: number,
  height: number,
  canvas: TileCanvas,
  context: TileCanvasContext,
): RectifiedTileSampler {
  return {
    width,
    height,
    read(x, y, cropWidth, cropHeight) {
      if (canvas.width < cropWidth || canvas.height < cropHeight) {
        canvas.width = Math.max(canvas.width, cropWidth);
        canvas.height = Math.max(canvas.height, cropHeight);
      }
      context.clearRect(0, 0, cropWidth, cropHeight);
      context.drawImage(image, x, y, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
      return context.getImageData(0, 0, cropWidth, cropHeight);
    },
  };
}

export interface RectifiedTileWriter {
  /** Writes RGBA pixels for an output tile at the given top-left position. */
  write(x: number, y: number, width: number, height: number, data: Uint8ClampedArray): void;
}

export interface RenderRectifiedTilesOptions {
  tileSize?: number;
  maxSourceCropPixels?: number;
  yieldTask?: () => Promise<void>;
}

const DEFAULT_TILE_SIZE = 128;
const DEFAULT_MAX_SOURCE_CROP_PIXELS = 4_000_000;

interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function pushSplitRects(stack: TileRect[], rect: TileRect): void {
  const leftWidth = Math.floor(rect.width / 2);
  const rightWidth = rect.width - leftWidth;
  const topHeight = Math.floor(rect.height / 2);
  const bottomHeight = rect.height - topHeight;
  const parts: TileRect[] = [];
  if (leftWidth > 0 && topHeight > 0) {
    parts.push({ x: rect.x, y: rect.y, width: leftWidth, height: topHeight });
  }
  if (rightWidth > 0 && topHeight > 0) {
    parts.push({ x: rect.x + leftWidth, y: rect.y, width: rightWidth, height: topHeight });
  }
  if (leftWidth > 0 && bottomHeight > 0) {
    parts.push({ x: rect.x, y: rect.y + topHeight, width: leftWidth, height: bottomHeight });
  }
  if (rightWidth > 0 && bottomHeight > 0) {
    parts.push({
      x: rect.x + leftWidth,
      y: rect.y + topHeight,
      width: rightWidth,
      height: bottomHeight,
    });
  }
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index];
    if (part) stack.push(part);
  }
}

/**
 * Renders a rectified image in bounded output tiles. Each tile only reads the
 * source rectangle it actually needs, so no full-size source or output
 * ImageData copy is allocated. Oversized source crops are split further until
 * they stay within the configured memory budget.
 */
export async function renderRectifiedTiles(
  mapper: RectifiedPixelMapper,
  sampler: RectifiedTileSampler,
  writer: RectifiedTileWriter,
  options: RenderRectifiedTilesOptions = {},
): Promise<void> {
  const tileSize = Math.max(1, Math.floor(options.tileSize ?? DEFAULT_TILE_SIZE));
  const maxCropPixels = Math.max(
    1,
    Math.floor(options.maxSourceCropPixels ?? DEFAULT_MAX_SOURCE_CROP_PIXELS),
  );
  const stack: TileRect[] = [];
  for (let y = mapper.height; y > 0; y -= tileSize) {
    const tileY = Math.max(0, y - tileSize);
    const tileHeight = y - tileY;
    for (let x = mapper.width; x > 0; x -= tileSize) {
      const tileX = Math.max(0, x - tileSize);
      const tileWidth = x - tileX;
      stack.push({ x: tileX, y: tileY, width: tileWidth, height: tileHeight });
    }
  }

  let coordinates = new Float64Array(tileSize * tileSize * 2);
  const point = { x: 0, y: 0 };

  while (stack.length > 0) {
    const rect = stack.pop();
    if (!rect) break;
    const coordinateCount = rect.width * rect.height * 2;
    if (coordinates.length < coordinateCount) {
      coordinates = new Float64Array(coordinateCount);
    }

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let coordinateIndex = 0;
    for (let localY = 0; localY < rect.height; localY += 1) {
      for (let localX = 0; localX < rect.width; localX += 1) {
        mapper.mapPixelToSource(rect.x + localX, rect.y + localY, point);
        const sourceX = Math.min(sampler.width - 1, Math.max(0, point.x * sampler.width - 0.5));
        const sourceY = Math.min(sampler.height - 1, Math.max(0, point.y * sampler.height - 0.5));
        coordinates[coordinateIndex] = sourceX;
        coordinates[coordinateIndex + 1] = sourceY;
        coordinateIndex += 2;
        if (sourceX < minX) minX = sourceX;
        if (sourceX > maxX) maxX = sourceX;
        if (sourceY < minY) minY = sourceY;
        if (sourceY > maxY) maxY = sourceY;
      }
    }

    const cropLeft = Math.floor(minX);
    const cropTop = Math.floor(minY);
    const cropRight = Math.min(sampler.width - 1, Math.floor(maxX) + 1);
    const cropBottom = Math.min(sampler.height - 1, Math.floor(maxY) + 1);
    const cropWidth = cropRight - cropLeft + 1;
    const cropHeight = cropBottom - cropTop + 1;
    if (cropWidth * cropHeight > maxCropPixels && (rect.width > 1 || rect.height > 1)) {
      pushSplitRects(stack, rect);
      continue;
    }

    const crop = sampler.read(cropLeft, cropTop, cropWidth, cropHeight);
    const sourceData = crop.data;
    const outputData = new Uint8ClampedArray(rect.width * rect.height * 4);
    let sourceIndex = 0;
    let targetIndex = 0;
    for (let localY = 0; localY < rect.height; localY += 1) {
      for (let localX = 0; localX < rect.width; localX += 1) {
        const sourceX = (coordinates[sourceIndex] ?? 0) - cropLeft;
        const sourceY = (coordinates[sourceIndex + 1] ?? 0) - cropTop;
        sourceIndex += 2;
        const x0 = Math.floor(sourceX);
        const y0 = Math.floor(sourceY);
        const x1 = Math.min(cropWidth - 1, x0 + 1);
        const y1 = Math.min(cropHeight - 1, y0 + 1);
        const fx = sourceX - x0;
        const fy = sourceY - y0;
        const topLeft = (y0 * cropWidth + x0) * 4;
        const topRight = (y0 * cropWidth + x1) * 4;
        const bottomLeft = (y1 * cropWidth + x0) * 4;
        const bottomRight = (y1 * cropWidth + x1) * 4;
        const inverseX = 1 - fx;
        const inverseY = 1 - fy;
        for (let channel = 0; channel < 4; channel += 1) {
          const top =
            (sourceData[topLeft + channel] ?? 0) * inverseX +
            (sourceData[topRight + channel] ?? 0) * fx;
          const bottom =
            (sourceData[bottomLeft + channel] ?? 0) * inverseX +
            (sourceData[bottomRight + channel] ?? 0) * fx;
          outputData[targetIndex + channel] = Math.round(top * inverseY + bottom * fy);
        }
        targetIndex += 4;
      }
    }
    writer.write(rect.x, rect.y, rect.width, rect.height, outputData);
    if (options.yieldTask) await options.yieldTask();
  }
}
