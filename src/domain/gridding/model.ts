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

export interface ImageGrid {
  imageId: string;
  corners: GridCorners;
  rows: number;
  columns: number;
}

export interface GridLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  major: boolean;
}

export const DEFAULT_GRID_ROWS = 10;
export const DEFAULT_GRID_COLUMNS = 10;
export const MIN_GRID_SIZE = 1;
export const MAX_GRID_SIZE = 500;
export const MAJOR_GRID_LINE_INTERVAL = 10;

export function createImageGrid(imageId: string): ImageGrid {
  return {
    imageId,
    corners: {},
    rows: DEFAULT_GRID_ROWS,
    columns: DEFAULT_GRID_COLUMNS,
  };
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

export function getGridLines(
  corners: CompleteGridCorners,
  rows: number,
  columns: number,
): GridLine[] {
  const lines: GridLine[] = [];
  const isMajor = (index: number, total: number) =>
    index === 0 || index === total || index % MAJOR_GRID_LINE_INTERVAL === 0;

  for (let column = 0; column <= columns; column += 1) {
    const u = column / columns;
    const start = mapGridPoint(corners, u, 0);
    const end = mapGridPoint(corners, u, 1);
    lines.push({
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      major: isMajor(column, columns),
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
      major: isMajor(row, rows),
    });
  }

  return lines;
}
