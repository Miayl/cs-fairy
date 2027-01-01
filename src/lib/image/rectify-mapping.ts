import {
  type CompleteGridCorners,
  getBoundaryDisplacement,
  getMajorLineDisplacement,
  type ImageGrid,
  mapGridCellBoundaryToPosition,
  mapGridPointInto,
  type NormalizedPoint,
} from '../../domain/gridding/model';
import type { ImageRotation } from '../../domain/project/image-rotation';

// Start with double the previous bounds; tiled rendering keeps memory bounded
// while high-resolution charts stay sharper in assignment, marking and export.
const MAX_RECTIFIED_DIMENSION = 3200;
const MAX_RECTIFIED_PIXELS = 4_000_000;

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

function interpolateAxisOffsets(
  positions: Float64Array,
  offsets: Float64Array,
  offsetBase: number,
  coordinate: number,
): number {
  const clamped = Math.min(1, Math.max(0, coordinate));
  const lastIndex = positions.length - 1;
  for (let index = 1; index <= lastIndex; index += 1) {
    const end = positions[index] ?? 1;
    if (clamped > end) continue;
    const start = positions[index - 1] ?? 0;
    const span = end - start;
    const ratio = span <= 1e-12 ? 0 : (clamped - start) / span;
    const startOffset = offsets[offsetBase + index - 1] ?? 0;
    const endOffset = offsets[offsetBase + index] ?? 0;
    return startOffset + (endOffset - startOffset) * ratio;
  }
  return offsets[offsetBase + lastIndex] ?? 0;
}

function inverseRotateNormalizedPoint(
  x: number,
  y: number,
  rotation: ImageRotation,
  target: NormalizedPoint,
): void {
  switch (rotation) {
    case 90:
      target.x = y;
      target.y = 1 - x;
      break;
    case 180:
      target.x = 1 - x;
      target.y = 1 - y;
      break;
    case 270:
      target.x = 1 - y;
      target.y = x;
      break;
    default:
      target.x = x;
      target.y = y;
  }
}

export interface RectifiedPixelMapper {
  readonly width: number;
  readonly height: number;
  /** Writes the normalized source-image point for an output pixel into `target`. */
  mapPixelToSource(x: number, y: number, target: NormalizedPoint): void;
}

/** Normalized sub-rectangle of the full rectified image. */
export interface RectifiedRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function createRectifiedPixelMapper(
  grid: ImageGrid,
  corners: CompleteGridCorners,
  width: number,
  height: number,
  rotation: ImageRotation = 0,
): RectifiedPixelMapper {
  return createRectifiedRegionPixelMapper(
    grid,
    corners,
    { x: 0, y: 0, width: 1, height: 1 },
    width,
    height,
    rotation,
  );
}

export function createRectifiedRegionPixelMapper(
  grid: ImageGrid,
  corners: CompleteGridCorners,
  region: RectifiedRegion,
  width: number,
  height: number,
  rotation: ImageRotation = 0,
): RectifiedPixelMapper {
  // The boundary mapping depends only on one axis, so resolve it once per
  // output row and column instead of repeating the full grid mapping per pixel.
  const uByColumn = new Float64Array(width);
  for (let x = 0; x < width; x += 1) {
    const normalizedX = region.x + ((x + 0.5) / width) * region.width;
    uByColumn[x] = mapGridCellBoundaryToPosition(
      normalizedX * grid.columns,
      grid.columns,
      grid.verticalMajorPositions,
      grid.verticalMajorIndexes,
    );
  }
  const vByRow = new Float64Array(height);
  for (let y = 0; y < height; y += 1) {
    const normalizedY = region.y + ((y + 0.5) / height) * region.height;
    vByRow[y] = mapGridCellBoundaryToPosition(
      normalizedY * grid.rows,
      grid.rows,
      grid.horizontalMajorPositions,
      grid.horizontalMajorIndexes,
    );
  }

  // The vertical axis displacements depend only on the column coordinate, so
  // precompute them once per output column.
  const verticalMajorCount = grid.horizontalMajorPositions.length;
  const verticalPositions = new Float64Array(verticalMajorCount + 2);
  verticalPositions[0] = 0;
  for (let lineIndex = 0; lineIndex < verticalMajorCount; lineIndex += 1) {
    verticalPositions[lineIndex + 1] = grid.horizontalMajorPositions[lineIndex] ?? 0;
  }
  verticalPositions[verticalPositions.length - 1] = 1;
  const verticalAnchorOffsets = new Float64Array(width * verticalPositions.length);
  for (let x = 0; x < width; x += 1) {
    const uAnchor = uByColumn[x] ?? 0;
    const base = x * verticalPositions.length;
    verticalAnchorOffsets[base] = getBoundaryDisplacement(grid, 'top', uAnchor);
    for (let lineIndex = 0; lineIndex < verticalMajorCount; lineIndex += 1) {
      verticalAnchorOffsets[base + lineIndex + 1] = getMajorLineDisplacement(
        grid,
        'horizontal',
        lineIndex,
        uAnchor,
      );
    }
    verticalAnchorOffsets[base + verticalPositions.length - 1] = getBoundaryDisplacement(
      grid,
      'bottom',
      uAnchor,
    );
  }

  const horizontalMajorCount = grid.verticalMajorPositions.length;
  const horizontalPositions = new Float64Array(horizontalMajorCount + 2);
  horizontalPositions[0] = 0;
  for (let lineIndex = 0; lineIndex < horizontalMajorCount; lineIndex += 1) {
    horizontalPositions[lineIndex + 1] = grid.verticalMajorPositions[lineIndex] ?? 0;
  }
  horizontalPositions[horizontalPositions.length - 1] = 1;
  const horizontalAnchorOffsets = new Float64Array(horizontalPositions.length);
  const mappedPoint = { x: 0, y: 0 };
  let currentRow = -1;
  let currentVAnchor = 0;

  return {
    width,
    height,
    mapPixelToSource(x: number, y: number, target: NormalizedPoint): void {
      if (y !== currentRow) {
        currentRow = y;
        currentVAnchor = vByRow[y] ?? 0;
        horizontalAnchorOffsets[0] = getBoundaryDisplacement(grid, 'left', currentVAnchor);
        for (let lineIndex = 0; lineIndex < horizontalMajorCount; lineIndex += 1) {
          horizontalAnchorOffsets[lineIndex + 1] = getMajorLineDisplacement(
            grid,
            'vertical',
            lineIndex,
            currentVAnchor,
          );
        }
        horizontalAnchorOffsets[horizontalPositions.length - 1] = getBoundaryDisplacement(
          grid,
          'right',
          currentVAnchor,
        );
      }

      const uAnchor = uByColumn[x] ?? 0;
      const u =
        uAnchor + interpolateAxisOffsets(horizontalPositions, horizontalAnchorOffsets, 0, uAnchor);
      const v =
        currentVAnchor +
        interpolateAxisOffsets(
          verticalPositions,
          verticalAnchorOffsets,
          x * verticalPositions.length,
          currentVAnchor,
        );
      mapGridPointInto(corners, u, v, mappedPoint, grid.warpPoints);
      inverseRotateNormalizedPoint(mappedPoint.x, mappedPoint.y, rotation, target);
    },
  };
}
