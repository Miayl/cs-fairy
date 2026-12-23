import { type GridCellRef, gridCellKey } from '../../domain/project/model';

export const SYMBOL_FEATURE_SIZE = 12;
const CELL_INNER_MARGIN = 0.14;

export interface CellFeatureSet {
  rows: number;
  columns: number;
  size: number;
  features: Float32Array[];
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

export function extractCellFeatures(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  rows: number,
  columns: number,
  size: number = SYMBOL_FEATURE_SIZE,
): CellFeatureSet {
  const featureLength = size * size;
  const features: Float32Array[] = [];
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = column * cellWidth + cellWidth * CELL_INNER_MARGIN;
      const right = (column + 1) * cellWidth - cellWidth * CELL_INNER_MARGIN;
      const top = row * cellHeight + cellHeight * CELL_INNER_MARGIN;
      const bottom = (row + 1) * cellHeight - cellHeight * CELL_INNER_MARGIN;
      const patch = new Float32Array(featureLength);
      let mean = 0;
      for (let featureY = 0; featureY < size; featureY += 1) {
        const sampleY = top + ((featureY + 0.5) / size) * (bottom - top);
        for (let featureX = 0; featureX < size; featureX += 1) {
          const sampleX = left + ((featureX + 0.5) / size) * (right - left);
          const darkness = sampleDarkness(
            data,
            width,
            height,
            Math.round(sampleX - 0.5),
            Math.round(sampleY - 0.5),
          );
          const featureOffset = featureY * size + featureX;
          patch[featureOffset] = darkness;
          mean += darkness;
        }
      }
      mean /= featureLength;
      let normSquared = 0;
      for (let index = 0; index < featureLength; index += 1) {
        const centered = (patch[index] ?? 0) - mean;
        patch[index] = centered;
        normSquared += centered * centered;
      }
      const norm = Math.sqrt(normSquared);
      if (norm > 1e-9) {
        for (let index = 0; index < featureLength; index += 1) {
          patch[index] = (patch[index] ?? 0) / norm;
        }
      }
      features.push(patch);
    }
  }
  return { rows, columns, size, features };
}

export function cosineSimilarity(left: Float32Array, right: Float32Array): number {
  const length = Math.min(left.length, right.length);
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    sum += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return sum;
}

export function findSymbolCandidates(
  featureSet: CellFeatureSet,
  reference: GridCellRef,
  threshold: number,
  excludedKeys: ReadonlySet<string>,
): SymbolCandidate[] {
  const referenceIndex = cellIndex(reference.column, reference.row, featureSet.columns);
  const referenceFeature = featureSet.features[referenceIndex];
  if (!referenceFeature) return [];
  if (reference.row < 0 || reference.row >= featureSet.rows) return [];
  if (reference.column < 0 || reference.column >= featureSet.columns) return [];

  const candidates: SymbolCandidate[] = [];
  for (let row = 0; row < featureSet.rows; row += 1) {
    for (let column = 0; column < featureSet.columns; column += 1) {
      const cell = { row, column };
      if (excludedKeys.has(gridCellKey(cell))) continue;
      const feature = featureSet.features[cellIndex(column, row, featureSet.columns)];
      if (!feature) continue;
      const similarity = cosineSimilarity(referenceFeature, feature);
      if (similarity >= threshold) {
        candidates.push({ row, column, similarity });
      }
    }
  }
  candidates.sort(
    (left, right) =>
      right.similarity - left.similarity || left.row - right.row || left.column - right.column,
  );
  return candidates;
}

export function findSymbolCandidatesForReferences(
  featureSet: CellFeatureSet,
  references: readonly GridCellRef[],
  threshold: number,
  excludedKeys: ReadonlySet<string>,
): SymbolCandidate[] {
  const excluded = new Set(excludedKeys);
  for (const reference of references) excluded.add(gridCellKey(reference));
  const bestByCell = new Map<string, SymbolCandidate>();
  for (const reference of references) {
    const candidates = findSymbolCandidates(featureSet, reference, threshold, excluded);
    for (const candidate of candidates) {
      const key = gridCellKey(candidate);
      const existing = bestByCell.get(key);
      if (!existing || candidate.similarity > existing.similarity) {
        bestByCell.set(key, candidate);
      }
    }
  }
  return [...bestByCell.values()].sort(
    (left, right) =>
      right.similarity - left.similarity || left.row - right.row || left.column - right.column,
  );
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Image could not be loaded for symbol recognition.'));
    image.src = url;
  });
}

export interface RectifiedCellAnalysis {
  canvas: HTMLCanvasElement;
  features: CellFeatureSet;
}

export async function analyzeRectifiedImage(
  url: string,
  rows: number,
  columns: number,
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
  const marginX = cellWidth * 0.1;
  const marginY = cellHeight * 0.1;
  const sourceX = cell.column * cellWidth + marginX;
  const sourceY = cell.row * cellHeight + marginY;
  const sourceWidth = Math.max(1, cellWidth - marginX * 2);
  const sourceHeight = Math.max(1, cellHeight - marginY * 2);
  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = iconSize;
  iconCanvas.height = iconSize;
  const context = iconCanvas.getContext('2d');
  if (!context) return '';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, iconSize, iconSize);
  context.imageSmoothingEnabled = true;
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
