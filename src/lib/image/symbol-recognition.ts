import {
  CELL_PART_CORNERS,
  CELL_PARTS,
  type CellPart,
  type GridCellRef,
  gridCellBaseKeyFromCoordinates,
  gridCellKey,
  isCellPart,
} from '../../domain/project/model';
import { loadImageFromUrl } from './image-loading';

export const SYMBOL_FEATURE_SIZE = 12;
const COLOR_LAB_DISTANCE = 26;
const COLOR_CONTRAST_FLOOR = 0.05;
const COLOR_COLOR_INSET = 0.08;
const CELL_INNER_MARGIN = 0.14;
const CELL_PART_DIAGONAL_MARGIN = 0.08;
const COLOR_SAMPLE_SIZE = 8;

export interface CellFeatureSet {
  rows: number;
  columns: number;
  size: number;
  features: Float32Array[];
  partFeatures: Record<CellPart, Float32Array[]>;
  /** Median cell background RGB (0..1 per channel), present for colored charts. */
  colorFeatures: Float32Array[];
}

export interface SymbolCandidate extends GridCellRef {
  similarity: number;
}

function cellIndex(column: number, row: number, columns: number): number {
  return row * columns + column;
}

function sampleDarkness(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const clampedX = Math.min(width - 1, Math.max(0, x));
  const clampedY = Math.min(height - 1, Math.max(0, y));
  const offset = (clampedY * width + clampedX) * 4;
  const luminance =
    0.299 * (data[offset] ?? 0) + 0.587 * (data[offset + 1] ?? 0) + 0.114 * (data[offset + 2] ?? 0);
  return 1 - luminance / 255;
}

function sampleColorContrast(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  background: Float32Array,
): number {
  const clampedX = Math.min(width - 1, Math.max(0, x));
  const clampedY = Math.min(height - 1, Math.max(0, y));
  const offset = (clampedY * width + clampedX) * 4;
  const red = (data[offset] ?? 0) / 255 - (background[0] ?? 0);
  const green = (data[offset + 1] ?? 0) / 255 - (background[1] ?? 0);
  const blue = (data[offset + 2] ?? 0) / 255 - (background[2] ?? 0);
  return (
    Math.max(COLOR_CONTRAST_FLOOR, Math.sqrt(red * red + green * green + blue * blue)) -
    COLOR_CONTRAST_FLOOR
  );
}

function linearizeChannel(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function labChannel(value: number): number {
  return value > 0.008856 ? value ** (1 / 3) : 7.787 * value + 16 / 116;
}

function colorToLab(color: Float32Array): [number, number, number] {
  const red = linearizeChannel(color[0] ?? 0);
  const green = linearizeChannel(color[1] ?? 0);
  const blue = linearizeChannel(color[2] ?? 0);
  const x = (red * 0.4124564 + green * 0.3575761 + blue * 0.1804375) / 0.95047;
  const y = red * 0.2126729 + green * 0.7151522 + blue * 0.072175;
  const z = (red * 0.0193339 + green * 0.119192 + blue * 0.9503041) / 1.08883;
  const fx = labChannel(x);
  const fy = labChannel(y);
  const fz = labChannel(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const colorLabCache = new WeakMap<Float32Array, readonly [number, number, number]>();

function getColorLab(color: Float32Array): readonly [number, number, number] {
  const cached = colorLabCache.get(color);
  if (cached) return cached;
  const lab = colorToLab(color);
  colorLabCache.set(color, lab);
  return lab;
}

function labDistance(
  left: readonly [number, number, number],
  right: readonly [number, number, number],
): number {
  const deltaL = left[0] - right[0];
  const deltaA = left[1] - right[1];
  const deltaB = left[2] - right[2];
  return Math.sqrt(deltaL * deltaL + deltaA * deltaA + deltaB * deltaB);
}

function isInsidePartWithMargin(part: CellPart, u: number, v: number): boolean {
  switch (part) {
    case 'topLeft':
      return u + v <= 1 - CELL_PART_DIAGONAL_MARGIN;
    case 'topRight':
      return u - v >= CELL_PART_DIAGONAL_MARGIN;
    case 'bottomLeft':
      return v - u >= CELL_PART_DIAGONAL_MARGIN;
    case 'bottomRight':
      return u + v >= 1 + CELL_PART_DIAGONAL_MARGIN;
  }
}

const COLOR_SAMPLE_OFFSETS = Array.from(
  { length: COLOR_SAMPLE_SIZE },
  (_unused, index) => (index + 0.5) / COLOR_SAMPLE_SIZE,
);

function normalizeFeatureAtIndices(
  raw: Float32Array,
  indices: readonly number[] | null,
): Float32Array {
  const feature = new Float32Array(raw.length);
  let sum = 0;
  let count = 0;
  if (indices === null) {
    for (let index = 0; index < raw.length; index += 1) {
      const value = raw[index] ?? 0;
      feature[index] = value;
      sum += value;
      count += 1;
    }
  } else {
    for (const index of indices) {
      const value = raw[index] ?? 0;
      feature[index] = value;
      sum += value;
      count += 1;
    }
  }
  if (count === 0) return feature;
  const mean = sum / count;
  let normSquared = 0;
  if (indices === null) {
    for (let index = 0; index < raw.length; index += 1) {
      const centered = (feature[index] ?? 0) - mean;
      feature[index] = centered;
      normSquared += centered * centered;
    }
  } else {
    for (const index of indices) {
      const centered = (feature[index] ?? 0) - mean;
      feature[index] = centered;
      normSquared += centered * centered;
    }
  }
  const norm = Math.sqrt(normSquared);
  if (norm > 1e-9) {
    if (indices === null) {
      for (let index = 0; index < raw.length; index += 1) {
        feature[index] = (feature[index] ?? 0) / norm;
      }
    } else {
      for (const index of indices) {
        feature[index] = (feature[index] ?? 0) / norm;
      }
    }
  }
  return feature;
}

function extractCellColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
  reds: Uint8Array,
  greens: Uint8Array,
  blues: Uint8Array,
): Float32Array {
  const sampleCount = COLOR_SAMPLE_SIZE * COLOR_SAMPLE_SIZE;
  const widthSpan = right - left;
  const heightSpan = bottom - top;
  let sampleIndex = 0;
  for (let sampleY = 0; sampleY < COLOR_SAMPLE_SIZE; sampleY += 1) {
    const y = Math.min(
      height - 1,
      Math.max(0, Math.round(top + (COLOR_SAMPLE_OFFSETS[sampleY] ?? 0) * heightSpan)),
    );
    for (let sampleX = 0; sampleX < COLOR_SAMPLE_SIZE; sampleX += 1) {
      const x = Math.min(
        width - 1,
        Math.max(0, Math.round(left + (COLOR_SAMPLE_OFFSETS[sampleX] ?? 0) * widthSpan)),
      );
      const offset = (y * width + x) * 4;
      reds[sampleIndex] = data[offset] ?? 0;
      greens[sampleIndex] = data[offset + 1] ?? 0;
      blues[sampleIndex] = data[offset + 2] ?? 0;
      sampleIndex += 1;
    }
  }
  reds.sort();
  greens.sort();
  blues.sort();
  const middle = Math.floor(sampleCount / 2);
  return new Float32Array([
    (reds[middle] ?? 0) / 255,
    (greens[middle] ?? 0) / 255,
    (blues[middle] ?? 0) / 255,
  ]);
}

export function colorDistance(left: Float32Array, right: Float32Array): number {
  const red = (left[0] ?? 0) - (right[0] ?? 0);
  const green = (left[1] ?? 0) - (right[1] ?? 0);
  const blue = (left[2] ?? 0) - (right[2] ?? 0);
  return Math.sqrt(red * red + green * green + blue * blue);
}

export function colorsMatch(left: Float32Array, right: Float32Array): boolean {
  return labDistance(getColorLab(left), getColorLab(right)) <= COLOR_LAB_DISTANCE;
}

export function extractCellFeatures(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  rows: number,
  columns: number,
  size: number = SYMBOL_FEATURE_SIZE,
  includeColor = false,
): CellFeatureSet {
  const featureLength = size * size;
  const sampleU = new Float32Array(featureLength);
  const sampleV = new Float32Array(featureLength);
  const sampleOffsetsX = new Float64Array(featureLength);
  const sampleOffsetsY = new Float64Array(featureLength);
  const span = 1 - CELL_INNER_MARGIN * 2;
  for (let featureY = 0; featureY < size; featureY += 1) {
    const v = CELL_INNER_MARGIN + ((featureY + 0.5) / size) * span;
    const offsetY = (featureY + 0.5) / size;
    for (let featureX = 0; featureX < size; featureX += 1) {
      const index = featureY * size + featureX;
      const offsetX = (featureX + 0.5) / size;
      sampleU[index] = CELL_INNER_MARGIN + offsetX * span;
      sampleV[index] = v;
      sampleOffsetsX[index] = offsetX;
      sampleOffsetsY[index] = offsetY;
    }
  }
  const partIndices = Object.fromEntries(
    CELL_PARTS.map((part) => {
      const indices: number[] = [];
      for (let index = 0; index < featureLength; index += 1) {
        if (isInsidePartWithMargin(part, sampleU[index] ?? 0, sampleV[index] ?? 0)) {
          indices.push(index);
        }
      }
      return [part, indices];
    }),
  ) as Record<CellPart, number[]>;

  const features: Float32Array[] = [];
  const rawFeatures: Float32Array[] = [];
  const colorFeatures: Float32Array[] = [];
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  const colorSampleCount = COLOR_SAMPLE_SIZE * COLOR_SAMPLE_SIZE;
  const colorReds = new Uint8Array(colorSampleCount);
  const colorGreens = new Uint8Array(colorSampleCount);
  const colorBlues = new Uint8Array(colorSampleCount);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = column * cellWidth + cellWidth * CELL_INNER_MARGIN;
      const right = (column + 1) * cellWidth - cellWidth * CELL_INNER_MARGIN;
      const top = row * cellHeight + cellHeight * CELL_INNER_MARGIN;
      const bottom = (row + 1) * cellHeight - cellHeight * CELL_INNER_MARGIN;
      const innerWidth = right - left;
      const innerHeight = bottom - top;
      const colorInsetX = innerWidth * COLOR_COLOR_INSET;
      const colorInsetY = innerHeight * COLOR_COLOR_INSET;
      const cellColor = includeColor
        ? extractCellColor(
            data,
            width,
            height,
            left + colorInsetX,
            right - colorInsetX,
            top + colorInsetY,
            bottom - colorInsetY,
            colorReds,
            colorGreens,
            colorBlues,
          )
        : null;
      const raw = new Float32Array(featureLength);
      if (cellColor) {
        for (let featureY = 1; featureY < size - 1; featureY += 1) {
          const samplePixelY = Math.round(
            top + (sampleOffsetsY[featureY * size] ?? 0) * innerHeight - 0.5,
          );
          for (let featureX = 1; featureX < size - 1; featureX += 1) {
            const index = featureY * size + featureX;
            const samplePixelX = Math.round(left + (sampleOffsetsX[index] ?? 0) * innerWidth - 0.5);
            raw[index] = sampleColorContrast(
              data,
              width,
              height,
              samplePixelX,
              samplePixelY,
              cellColor,
            );
          }
        }
      } else {
        for (let featureY = 0; featureY < size; featureY += 1) {
          const samplePixelY = Math.round(
            top + (sampleOffsetsY[featureY * size] ?? 0) * innerHeight - 0.5,
          );
          for (let featureX = 0; featureX < size; featureX += 1) {
            const index = featureY * size + featureX;
            const samplePixelX = Math.round(left + (sampleOffsetsX[index] ?? 0) * innerWidth - 0.5);
            raw[index] = sampleDarkness(data, width, height, samplePixelX, samplePixelY);
          }
        }
      }
      if (cellColor) colorFeatures.push(cellColor);
      rawFeatures.push(raw);
      features.push(normalizeFeatureAtIndices(raw, null));
    }
  }
  const computedParts: Partial<Record<CellPart, Float32Array[]>> = {};
  let remainingParts = CELL_PARTS.length;
  const partFeatures = {} as Record<CellPart, Float32Array[]>;
  for (const part of CELL_PARTS) {
    Object.defineProperty(partFeatures, part, {
      enumerable: true,
      get() {
        const cached = computedParts[part];
        if (cached) return cached;
        const partFeatureList = rawFeatures.map((raw) =>
          normalizeFeatureAtIndices(raw, partIndices[part]),
        );
        computedParts[part] = partFeatureList;
        remainingParts -= 1;
        if (remainingParts === 0) rawFeatures.length = 0;
        return partFeatureList;
      },
    });
  }
  return { rows, columns, size, features, partFeatures, colorFeatures };
}

export function cosineSimilarity(left: Float32Array, right: Float32Array): number {
  const length = Math.min(left.length, right.length);
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    sum += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return sum;
}

function getFeatureList(featureSet: CellFeatureSet, reference: GridCellRef): Float32Array[] | null {
  if (reference.part === undefined) return featureSet.features;
  if (!isCellPart(reference.part)) return null;
  return featureSet.partFeatures[reference.part] ?? null;
}

function compareSymbolCandidates(left: SymbolCandidate, right: SymbolCandidate): number {
  return (
    right.similarity - left.similarity ||
    left.row - right.row ||
    left.column - right.column ||
    (left.part ?? '').localeCompare(right.part ?? '')
  );
}

export function findSymbolCandidates(
  featureSet: CellFeatureSet,
  reference: GridCellRef,
  threshold: number,
  excludedKeys: ReadonlySet<string>,
  includeColor = false,
): SymbolCandidate[] {
  if (reference.row < 0 || reference.row >= featureSet.rows) return [];
  if (reference.column < 0 || reference.column >= featureSet.columns) return [];
  const featureList = getFeatureList(featureSet, reference);
  if (!featureList) return [];
  const referenceIndex = cellIndex(reference.column, reference.row, featureSet.columns);
  const referenceFeature = featureList[referenceIndex];
  if (!referenceFeature) return [];
  const enforceColor =
    includeColor && featureSet.colorFeatures.length === featureSet.features.length;
  const referenceColor = enforceColor ? featureSet.colorFeatures[referenceIndex] : undefined;
  const referenceLab = referenceColor ? getColorLab(referenceColor) : null;
  if (enforceColor && !referenceLab) return [];

  const part = reference.part;
  const partSuffix = part === undefined ? '' : `:${part}`;
  const candidates: SymbolCandidate[] = [];
  for (let row = 0; row < featureSet.rows; row += 1) {
    for (let column = 0; column < featureSet.columns; column += 1) {
      const baseKey = gridCellBaseKeyFromCoordinates(row, column);
      if (part !== undefined) {
        if (excludedKeys.has(`${baseKey}${partSuffix}`)) continue;
        if (excludedKeys.has(baseKey)) continue;
      } else if (excludedKeys.has(baseKey)) {
        continue;
      }
      const candidateIndex = cellIndex(column, row, featureSet.columns);
      const feature = featureList[candidateIndex];
      if (!feature) continue;
      if (enforceColor) {
        const candidateColor = featureSet.colorFeatures[candidateIndex];
        if (!referenceLab || !candidateColor) continue;
        if (labDistance(referenceLab, getColorLab(candidateColor)) > COLOR_LAB_DISTANCE) continue;
      }
      const similarity = cosineSimilarity(referenceFeature, feature);
      if (similarity >= threshold) {
        candidates.push(
          part === undefined ? { row, column, similarity } : { row, column, part, similarity },
        );
      }
    }
  }
  candidates.sort(compareSymbolCandidates);
  return candidates;
}

export function findSymbolCandidatesForReferences(
  featureSet: CellFeatureSet,
  references: readonly GridCellRef[],
  threshold: number,
  excludedKeys: ReadonlySet<string>,
  includeColor = false,
): SymbolCandidate[] {
  const excluded = new Set(excludedKeys);
  for (const reference of references) excluded.add(gridCellKey(reference));
  const bestByCell = new Map<string, SymbolCandidate>();
  for (const reference of references) {
    const candidates = findSymbolCandidates(
      featureSet,
      reference,
      threshold,
      excluded,
      includeColor,
    );
    for (const candidate of candidates) {
      const key = gridCellKey(candidate);
      const existing = bestByCell.get(key);
      if (!existing || candidate.similarity > existing.similarity) {
        bestByCell.set(key, candidate);
      }
    }
  }
  return [...bestByCell.values()].sort(compareSymbolCandidates);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return loadImageFromUrl(url, 'Image could not be loaded for symbol recognition.');
}

export interface RectifiedCellAnalysis {
  canvas: HTMLCanvasElement;
  features: CellFeatureSet;
}

export async function analyzeRectifiedImage(
  url: string,
  rows: number,
  columns: number,
  includeColor = false,
): Promise<RectifiedCellAnalysis> {
  const image = await loadImage(url);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is not available.');
  context.drawImage(image, 0, 0, width, height);
  const imageData = context.getImageData(0, 0, width, height);
  const features = extractCellFeatures(
    imageData.data,
    width,
    height,
    rows,
    columns,
    SYMBOL_FEATURE_SIZE,
    includeColor,
  );
  return { canvas, features };
}

export function createCellIconDataUrl(
  sourceCanvas: HTMLCanvasElement,
  rows: number,
  columns: number,
  cell: GridCellRef,
  iconSize = 64,
): string {
  const cellWidth = sourceCanvas.width / columns;
  const cellHeight = sourceCanvas.height / rows;
  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = iconSize;
  iconCanvas.height = iconSize;
  const context = iconCanvas.getContext('2d');
  if (!context) return '';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, iconSize, iconSize);
  context.imageSmoothingEnabled = true;
  if (cell.part) {
    const corners = CELL_PART_CORNERS[cell.part];
    context.save();
    context.beginPath();
    corners.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x * iconSize, y * iconSize);
      else context.lineTo(x * iconSize, y * iconSize);
    });
    context.closePath();
    context.clip();
    context.drawImage(
      sourceCanvas,
      cell.column * cellWidth,
      cell.row * cellHeight,
      cellWidth,
      cellHeight,
      0,
      0,
      iconSize,
      iconSize,
    );
    context.restore();
    return iconCanvas.toDataURL('image/png');
  }
  const marginX = cellWidth * 0.1;
  const marginY = cellHeight * 0.1;
  const sourceX = cell.column * cellWidth + marginX;
  const sourceY = cell.row * cellHeight + marginY;
  const sourceWidth = Math.max(1, cellWidth - marginX * 2);
  const sourceHeight = Math.max(1, cellHeight - marginY * 2);
  context.drawImage(
    sourceCanvas,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    iconSize,
    iconSize,
  );
  return iconCanvas.toDataURL('image/png');
}
