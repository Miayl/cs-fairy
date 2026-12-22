export interface NormalizedPoint {
  x: number;
  y: number;
}

export const GRID_CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const;

export type GridCornerId = (typeof GRID_CORNERS)[number];

export const GRID_CORNER_LABELS: Record<GridCornerId, string> = {
  topLeft: 'oben links',
  topRight: 'oben rechts',
  bottomRight: 'unten rechts',
  bottomLeft: 'unten links',
};

export type GridCorners = Partial<Record<GridCornerId, NormalizedPoint>>;

export interface CompleteGridCorners {
  topLeft: NormalizedPoint;
  topRight: NormalizedPoint;
  bottomRight: NormalizedPoint;
  bottomLeft: NormalizedPoint;
}

export type GridAxis = 'vertical' | 'horizontal';

export interface ImageGrid {
  imageId: string;
  corners: GridCorners;
  rows: number;
  columns: number;
  verticalMajorLines: number[];
  horizontalMajorLines: number[];
}

export interface GridCoordinate {
  u: number;
  v: number;
}

export interface GridLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  major: boolean;
}

export interface MajorLineSegment {
  axis: GridAxis;
  lineIndex: number;
  position: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const DEFAULT_GRID_ROWS = 10;
export const DEFAULT_GRID_COLUMNS = 10;
export const MIN_GRID_SIZE = 1;
export const MAX_GRID_SIZE = 500;
export const MAJOR_GRID_LINE_INTERVAL = 10;

export function getDefaultMajorLines(total: number): number[] {
  if (total <= MAJOR_GRID_LINE_INTERVAL) return [];
  const lines: number[] = [];
  for (
    let position = MAJOR_GRID_LINE_INTERVAL;
    position < total;
    position += MAJOR_GRID_LINE_INTERVAL
  ) {
    lines.push(position);
  }
  return lines;
}

export function createImageGrid(imageId: string): ImageGrid {
  return {
    imageId,
    corners: {},
    rows: DEFAULT_GRID_ROWS,
    columns: DEFAULT_GRID_COLUMNS,
    verticalMajorLines: getDefaultMajorLines(DEFAULT_GRID_COLUMNS),
    horizontalMajorLines: getDefaultMajorLines(DEFAULT_GRID_ROWS),
  };
}

export function clampMajorLinePosition(
  total: number,
  lines: number[],
  lineIndex: number,
  position: number,
): number {
  const current = lines[lineIndex];
  if (current === undefined) return Math.round(position);

  const previous = lineIndex > 0 ? lines[lineIndex - 1] : 0;
  const next = lineIndex < lines.length - 1 ? lines[lineIndex + 1] : total;
  const minimum = previous + 1;
  const maximum = next - 1;
  if (minimum > maximum) return current;

  return Math.min(maximum, Math.max(minimum, Math.round(position)));
}

export function clampPoint(point: NormalizedPoint): NormalizedPoint {
  return {
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
  };
}

export function normalizeGridSize(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, rounded));
}

export function getPlacedCornerCount(corners: GridCorners): number {
  return GRID_CORNERS.filter((corner) => corners[corner] !== undefined).length;
}

export function getNextGridCorner(corners: GridCorners): GridCornerId | null {
  return GRID_CORNERS.find((corner) => corners[corner] === undefined) ?? null;
}

export function isGridComplete(corners: GridCorners): corners is CompleteGridCorners {
  return GRID_CORNERS.every((corner) => corners[corner] !== undefined);
}

function lerpPoint(a: NormalizedPoint, b: NormalizedPoint, t: number): NormalizedPoint {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

// Bilinear interpolation maps normalized grid coordinates (0..1) onto the
// quadrilateral defined by the four corners.
export function mapGridPoint(corners: CompleteGridCorners, u: number, v: number): NormalizedPoint {
  const top = lerpPoint(corners.topLeft, corners.topRight, u);
  const bottom = lerpPoint(corners.bottomLeft, corners.bottomRight, u);
  return lerpPoint(top, bottom, v);
}

// Newton iteration inverts the bilinear mapping for pointer positions.
export function unmapGridPoint(
  corners: CompleteGridCorners,
  point: NormalizedPoint,
): GridCoordinate {
  const epsilon = 1e-4;
  let u = 0.5;
  let v = 0.5;

  for (let iteration = 0; iteration < 12; iteration += 1) {
    const current = mapGridPoint(corners, u, v);
    const errorX = point.x - current.x;
    const errorY = point.y - current.y;
    if (Math.abs(errorX) < 1e-7 && Math.abs(errorY) < 1e-7) break;

    const uStep = u < 1 - epsilon ? epsilon : -epsilon;
    const vStep = v < 1 - epsilon ? epsilon : -epsilon;
    const alongU = mapGridPoint(corners, u + uStep, v);
    const alongV = mapGridPoint(corners, u, v + vStep);

    const dxdu = (alongU.x - current.x) / uStep;
    const dydu = (alongU.y - current.y) / uStep;
    const dxdv = (alongV.x - current.x) / vStep;
    const dydv = (alongV.y - current.y) / vStep;

    const determinant = dxdu * dydv - dxdv * dydu;
    if (Math.abs(determinant) < 1e-12) break;

    u += (errorX * dydv - errorY * dxdv) / determinant;
    v += (dxdu * errorY - dydu * errorX) / determinant;
    u = Math.min(1, Math.max(0, u));
    v = Math.min(1, Math.max(0, v));
  }

  return { u, v };
}

export function getMajorLineSegments(
  corners: CompleteGridCorners,
  rows: number,
  columns: number,
  verticalMajorLines: number[],
  horizontalMajorLines: number[],
): MajorLineSegment[] {
  const segments: MajorLineSegment[] = [];

  verticalMajorLines.forEach((position, lineIndex) => {
    if (position <= 0 || position >= columns) return;
    const u = position / columns;
    const start = mapGridPoint(corners, u, 0);
    const end = mapGridPoint(corners, u, 1);
    segments.push({
      axis: 'vertical',
      lineIndex,
      position,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
    });
  });

  horizontalMajorLines.forEach((position, lineIndex) => {
    if (position <= 0 || position >= rows) return;
    const v = position / rows;
    const start = mapGridPoint(corners, 0, v);
    const end = mapGridPoint(corners, 1, v);
    segments.push({
      axis: 'horizontal',
      lineIndex,
      position,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
    });
  });

  return segments;
}

export function getGridLines(
  corners: CompleteGridCorners,
  rows: number,
  columns: number,
  verticalMajorLines: number[] = getDefaultMajorLines(columns),
  horizontalMajorLines: number[] = getDefaultMajorLines(rows),
): GridLine[] {
  const lines: GridLine[] = [];
  const verticalMajor = new Set(verticalMajorLines);
  const horizontalMajor = new Set(horizontalMajorLines);

  for (let column = 0; column <= columns; column += 1) {
    const u = column / columns;
    const start = mapGridPoint(corners, u, 0);
    const end = mapGridPoint(corners, u, 1);
    lines.push({
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      major: column === 0 || column === columns || verticalMajor.has(column),
    });
  }

  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows;
    const start = mapGridPoint(corners, 0, v);
    const end = mapGridPoint(corners, 1, v);
    lines.push({
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      major: row === 0 || row === rows || horizontalMajor.has(row),
    });
  }

  return lines;
}
