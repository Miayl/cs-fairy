import { describe, expect, it } from 'vitest';
import {
  type CompleteGridCorners,
  clampMajorLinePosition,
  createImageGrid,
  GRID_CORNERS,
  getDefaultMajorLines,
  getGridLines,
  getMajorLineSegments,
  getNextGridCorner,
  getPlacedCornerCount,
  isGridComplete,
  MAX_GRID_SIZE,
  mapGridPoint,
  normalizeGridSize,
  unmapGridPoint,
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
      verticalMajorLines: [],
      horizontalMajorLines: [],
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

describe('major grid lines', () => {
  it('creates default major lines every 10 cells', () => {
    expect(getDefaultMajorLines(10)).toEqual([]);
    expect(getDefaultMajorLines(12)).toEqual([10]);
    expect(getDefaultMajorLines(25)).toEqual([10, 20]);
    expect(getDefaultMajorLines(100)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });

  it('clamps moved major lines between their neighbours and boundaries', () => {
    const lines = [10, 20];
    expect(clampMajorLinePosition(25, lines, 0, 2)).toBe(2);
    expect(clampMajorLinePosition(25, lines, 0, 0)).toBe(1);
    expect(clampMajorLinePosition(25, lines, 0, 30)).toBe(19);
    expect(clampMajorLinePosition(25, lines, 1, 5)).toBe(11);
    expect(clampMajorLinePosition(25, lines, 1, 30)).toBe(24);
  });

  it('creates draggable segments for internal major lines only', () => {
    const segments = getMajorLineSegments(unitCorners, 25, 12, [3, 12], [4, 25]);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      axis: 'vertical',
      lineIndex: 0,
      position: 3,
      x1: 0.25,
      x2: 0.25,
      y1: 0,
      y2: 1,
    });
    expect(segments[1]).toMatchObject({
      axis: 'horizontal',
      lineIndex: 0,
      position: 4,
      x1: 0,
      x2: 1,
      y1: 4 / 25,
      y2: 4 / 25,
    });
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

  it('round-trips grid coordinates through unmapGridPoint', () => {
    const skewed: CompleteGridCorners = {
      topLeft: { x: 0.2, y: 0.1 },
      topRight: { x: 0.8, y: 0.2 },
      bottomRight: { x: 0.9, y: 0.9 },
      bottomLeft: { x: 0.1, y: 0.7 },
    };

    for (const [u, v] of [
      [0.25, 0.75],
      [0.5, 0.5],
      [0.82, 0.18],
    ]) {
      const imagePoint = mapGridPoint(skewed, u, v);
      const coordinate = unmapGridPoint(skewed, imagePoint);
      expect(coordinate.u).toBeCloseTo(u, 4);
      expect(coordinate.v).toBeCloseTo(v, 4);
    }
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

  it('uses moved major lines for the major styling', () => {
    const lines = getGridLines(unitCorners, 25, 12, [3], [4, 15]);
    const verticalLines = lines.slice(0, 13);
    const horizontalLines = lines.slice(13);

    expect(verticalLines.filter((line) => line.major)).toHaveLength(3);
    expect(verticalLines[3].major).toBe(true);
    expect(verticalLines[10].major).toBe(false);
    expect(horizontalLines.filter((line) => line.major)).toHaveLength(4);
    expect(horizontalLines[4].major).toBe(true);
    expect(horizontalLines[15].major).toBe(true);
    expect(horizontalLines[10].major).toBe(false);
  });
});
