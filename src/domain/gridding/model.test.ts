import { describe, expect, it } from 'vitest';
import {
  type CompleteGridCorners,
  createImageGrid,
  GRID_CORNERS,
  getGridLines,
  getNextGridCorner,
  getPlacedCornerCount,
  isGridComplete,
  MAX_GRID_SIZE,
  mapGridPoint,
  normalizeGridSize,
} from './model';

const unitCorners: CompleteGridCorners = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 1, y: 0 },
  bottomRight: { x: 1, y: 1 },
  bottomLeft: { x: 0, y: 1 },
};

describe('grid corner helpers', () => {
  it('creates a default grid with empty corners', () => {
    expect(createImageGrid('image-1')).toEqual({
      imageId: 'image-1',
      corners: {},
      rows: 10,
      columns: 10,
    });
  });

  it('returns corners in the expected order', () => {
    expect(GRID_CORNERS).toEqual(['topLeft', 'topRight', 'bottomRight', 'bottomLeft']);
  });

  it('finds the next unset corner and counts placed corners', () => {
    const corners = {};

    expect(getPlacedCornerCount(corners)).toBe(0);
    expect(getNextGridCorner(corners)).toBe('topLeft');

    const partial = { topLeft: { x: 0.1, y: 0.2 }, topRight: { x: 0.9, y: 0.2 } };
    expect(getPlacedCornerCount(partial)).toBe(2);
    expect(getNextGridCorner(partial)).toBe('bottomRight');
    expect(isGridComplete(partial)).toBe(false);
  });

  it('recognizes a complete grid', () => {
    expect(isGridComplete(unitCorners)).toBe(true);
    expect(getNextGridCorner(unitCorners)).toBeNull();
  });
});

describe('normalizeGridSize', () => {
  it('rounds and clamps valid values', () => {
    expect(normalizeGridSize(10.4)).toBe(10);
    expect(normalizeGridSize(0)).toBe(1);
    expect(normalizeGridSize(Number.NaN)).toBeUndefined();
    expect(normalizeGridSize(MAX_GRID_SIZE + 100)).toBe(MAX_GRID_SIZE);
  });
});

describe('mapGridPoint', () => {
  it('maps grid coordinates linearly onto a rectangle', () => {
    expect(mapGridPoint(unitCorners, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(mapGridPoint(unitCorners, 1, 1)).toEqual({ x: 1, y: 1 });
    expect(mapGridPoint(unitCorners, 0.25, 0.75)).toEqual({ x: 0.25, y: 0.75 });
  });

  it('maps the center of a skewed quadrilateral to the corner average', () => {
    const skewed: CompleteGridCorners = {
      topLeft: { x: 0.2, y: 0.1 },
      topRight: { x: 0.8, y: 0.2 },
      bottomRight: { x: 0.9, y: 0.9 },
      bottomLeft: { x: 0.1, y: 0.7 },
    };

    const center = mapGridPoint(skewed, 0.5, 0.5);
    expect(center.x).toBeCloseTo((0.2 + 0.8 + 0.9 + 0.1) / 4);
    expect(center.y).toBeCloseTo((0.1 + 0.2 + 0.9 + 0.7) / 4);
  });
});

describe('getGridLines', () => {
  it('creates all horizontal and vertical lines and marks 10-step lines', () => {
    const lines = getGridLines(unitCorners, 25, 12);

    expect(lines).toHaveLength(13 + 26);

    const verticalLines = lines.slice(0, 13);
    expect(verticalLines.filter((line) => line.major)).toHaveLength(3);
    expect(verticalLines[0].x1).toBe(0);
    expect(verticalLines[1].x1).toBeCloseTo(1 / 12);

    const horizontalLines = lines.slice(13);
    expect(horizontalLines.filter((line) => line.major)).toHaveLength(4);
    expect(horizontalLines[1].y1).toBeCloseTo(1 / 25);
  });
});
