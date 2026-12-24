import type { ProjectImage, XsdImagePosition } from './model';

export const MAX_XSD_LAYOUT_AXIS = 100;

function isAxisCoordinate(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < MAX_XSD_LAYOUT_AXIS
  );
}

function isPositionEntry(entry: unknown): entry is XsdImagePosition {
  if (typeof entry !== 'object' || entry === null) return false;
  const candidate = entry as Partial<XsdImagePosition>;
  return (
    typeof candidate.imageId === 'string' &&
    candidate.imageId.length > 0 &&
    isAxisCoordinate(candidate.row) &&
    isAxisCoordinate(candidate.column)
  );
}

/** Validates stored placements: unique chart images, unique cells, bounded coordinates. */
export function normalizeXsdImagePositions(
  value: unknown,
  images?: readonly ProjectImage[],
): XsdImagePosition[] {
  if (!Array.isArray(value)) return [];
  const chartIds = images
    ? new Set(images.filter((image) => image.kind === 'chart').map((image) => image.id))
    : null;
  const seenImages = new Set<string>();
  const seenCells = new Set<string>();
  const result: XsdImagePosition[] = [];
  for (const entry of value) {
    if (!isPositionEntry(entry)) continue;
    if (chartIds && !chartIds.has(entry.imageId)) continue;
    if (seenImages.has(entry.imageId)) continue;
    const cell = `${entry.row}:${entry.column}`;
    if (seenCells.has(cell)) continue;
    seenImages.add(entry.imageId);
    seenCells.add(cell);
    result.push({ imageId: entry.imageId, row: entry.row, column: entry.column });
  }
  return result;
}

export function sameXsdImagePositions(
  left: readonly XsdImagePosition[],
  right: readonly XsdImagePosition[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (position, index) =>
        position.imageId === right[index]?.imageId &&
        position.row === right[index]?.row &&
        position.column === right[index]?.column,
    )
  );
}

/**
 * Resolves the layout for every chart image. Stored positions win; newly added
 * images without a stored position are appended below the current layout.
 * Default order therefore forms a vertical stack.
 */
export function getEffectiveXsdImagePositions(
  images: readonly ProjectImage[],
  storedPositions: readonly XsdImagePosition[],
): XsdImagePosition[] {
  const normalized = normalizeXsdImagePositions(storedPositions, images);
  const byImageId = new Map(normalized.map((position) => [position.imageId, position]));
  const occupiedCells = new Set(normalized.map((position) => `${position.row}:${position.column}`));
  let nextRow = normalized.reduce((max, position) => Math.max(max, position.row), -1) + 1;
  const result: XsdImagePosition[] = [];
  for (const image of images) {
    if (image.kind !== 'chart') continue;
    const stored = byImageId.get(image.id);
    if (stored) {
      result.push({ ...stored });
      continue;
    }
    let row = nextRow;
    while (row < MAX_XSD_LAYOUT_AXIS && occupiedCells.has(`${row}:0`)) row += 1;
    const position = { imageId: image.id, row, column: 0 };
    occupiedCells.add(`${row}:0`);
    result.push(position);
    nextRow = row + 1;
  }
  return result;
}
