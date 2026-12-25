import {
  CELL_PART_CORNERS,
  CELL_PARTS,
  type CellPart,
  type GridCellRef,
  gridCellBaseKey,
  gridCellKey,
  isCellPart,
} from '../../domain/project/model';
import { loadImageFromUrl } from './image-loading';

export const SYMBOL_FEATURE_SIZE = 12;
export const COLOR_MATCH_DISTANCE = 0.22;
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

function normalizeFeature(raw: Float32Array, mask: Uint8Array | null): Float32Array {
  const feature = new Float32Array(raw.length);
  let sum = 0;
  let count = 0;
  for (let index = 0; index < raw.length; index += 1) {
    if (mask && !mask[index]) continue;
    const value = raw[index] ?? 0;
    feature[index] = value;
    sum += value;
    count += 1;
  }
  if (count === 0) return feature;
  const mean = sum / count;
  let normSquared = 0;
  for (let index = 0; index < raw.length; index += 1) {
    if (mask && !mask[index]) continue;
    const centered = (feature[index] ?? 0) - mean;
    feature[index] = centered;
    normSquared += centered * centered;
  }
  const norm = Math.sqrt(normSquared);
  if (norm > 1e-9) {
    for (let index = 0; index < raw.length; index += 1) {
      if (mask && !mask[index]) continue;
      feature[index] = (feature[index] ?? 0) / norm;
    }
  }
  return feature;
}

function medianSample(values: number[]): number {
  values.sort((left, right) => left - right);
  return values[Math.floor(values.length / 2)] ?? 0;
}

function extractCellColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
): Float32Array {
  const reds: number[] = [];
  const greens: number[] = [];
  const blues: number[] = [];
  for (let sampleY = 0; sampleY < COLOR_SAMPLE_SIZE; sampleY += 1) {
    const y = Math.min(
      height - 1,
      Math.max(0, Math.round(top + ((sampleY + 0.5) / COLOR_SAMPLE_SIZE) * (bottom - top))),
    );
    for (let sampleX = 0; sampleX < COLOR_SAMPLE_SIZE; sampleX += 1) {
      const x = Math.min(
        width - 1,
        Math.max(0, Math.round(left + ((sampleX + 0.5) / COLOR_SAMPLE_SIZE) * (right - left))),
      );
      const offset = (y * width + x) * 4;
      reds.push(data[offset] ?? 0);
      greens.push(data[offset + 1] ?? 0);
      blues.push(data[offset + 2] ?? 0);
    }
  }
  return new Float32Array([
    medianSample(reds) / 255,
    medianSample(greens) / 255,
    medianSample(blues) / 255,
  ]);
}

export function colorDistance(left: Float32Array, right: Float32Array): number {
  const red = (left[0] ?? 0) - (right[0] ?? 0);
  const green = (left[1] ?? 0) - (right[1] ?? 0);
  const blue = (left[2] ?? 0) - (right[2] ?? 0);
  return Math.sqrt(red * red + green * green + blue * blue);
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
  const span = 1 - CELL_INNER_MARGIN * 2;
  for (let featureY = 0; featureY < size; featureY += 1) {
    const v = CELL_INNER_MARGIN + ((featureY + 0.5) / size) * span;
    for (let featureX = 0; featureX < size; featureX += 1) {
      const index = featureY * size + featureX;
      sampleU[index] = CELL_INNER_MARGIN + ((featureX + 0.5) / size) * span;
      sampleV[index] = v;
    }
  }
  const partMasks = Object.fromEntries(
    CELL_PARTS.map((part) => {
      const mask = new Uint8Array(featureLength);
      for (let index = 0; index < featureLength; index += 1) {
        if (isInsidePartWithMargin(part, sampleU[index] ?? 0, sampleV[index] ?? 0)) {
          mask[index] = 1;
        }
      }
      return [part, mask];
    }),
  ) as Record<CellPart, Uint8Array>;

  const features: Float32Array[] = [];
  const colorFeatures: Float32Array[] = [];
  const partFeatures = Object.fromEntries(
    CELL_PARTS.map((part) => [part, [] as Float32Array[]]),
  ) as Record<CellPart, Float32Array[]>;
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = column * cellWidth + cellWidth * CELL_INNER_MARGIN;
      const right = (column + 1) * cellWidth - cellWidth * CELL_INNER_MARGIN;
      const top = row * cellHeight + cellHeight * CELL_INNER_MARGIN;
      const bottom = (row + 1) * cellHeight - cellHeight * CELL_INNER_MARGIN;
      const raw = new Float32Array(featureLength);
      for (let featureY = 0; featureY < size; featureY += 1) {
        const sampleY = top + ((featureY + 0.5) / size) * (bottom - top);
        for (let featureX = 0; featureX < size; featureX += 1) {
          const sampleX = left + ((featureX + 0.5) / size) * (right - left);
          const index = featureY * size + featureX;
          raw[index] = sampleDarkness(
            data,
            width,
            height,
            Math.round(sampleX - 0.5),
            Math.round(sampleY - 0.5),
          );
        }
      }
      features.push(normalizeFeature(raw, null));
      if (includeColor) {
        colorFeatures.push(extractCellColor(data, width, height, left, right, top, bottom));
      }
      for (const part of CELL_PARTS) {
        partFeatures[part].push(normalizeFeature(raw, partMasks[part]));
      }
    }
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
  if (enforceColor && !referenceColor) return [];

  const candidates: SymbolCandidate[] = [];
  for (let row = 0; row < featureSet.rows; row += 1) {
    for (let column = 0; column < featureSet.columns; column += 1) {
      const cell: GridCellRef =
        reference.part === undefined ? { row, column } : { row, column, part: reference.part };
      if (excludedKeys.has(gridCellKey(cell))) continue;
      if (reference.part !== undefined && excludedKeys.has(gridCellBaseKey(cell))) continue;
      const candidateIndex = cellIndex(column, row, featureSet.columns);
      const feature = featureList[candidateIndex];
      if (!feature) continue;
      if (enforceColor) {
        const candidateColor = featureSet.colorFeatures[candidateIndex];
        if (!referenceColor || !candidateColor) continue;
        if (colorDistance(referenceColor, candidateColor) > COLOR_MATCH_DISTANCE) continue;
      }
      const similarity = cosineSimilarity(referenceFeature, feature);
      if (similarity >= threshold) {
        candidates.push({ ...cell, similarity });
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
