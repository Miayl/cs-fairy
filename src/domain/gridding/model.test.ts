import { describe, expect, it } from 'vitest';
import {
  type CompleteGridCorners,
  clampMajorLinePosition,
  createDefaultWarpPoints,
  createImageGrid,
  evaluateMajorLineCurve,
  GRID_CORNERS,
  GRID_WARP_SAMPLE_SEGMENTS,
  getDefaultMajorPositions,
  getGridLines,
  getInsertableMajorLinePosition,
  getMajorLineSegments,
  getNextGridCorner,
  getPlacedCornerCount,
  isDefaultWarpPoints,
  isGridComplete,
  MAX_GRID_SIZE,
  MIN_MAJOR_LINE_GAP,
  mapGridPoint,
  normalizeGridSize,
  normalizeMajorCurve,
  sampleGridLine,
  sampleMajorLine,
  unmapGridPoint,
  warpGridPoint,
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
      verticalMajorPositions: [],
      horizontalMajorPositions: [],
      verticalMajorCurves: [],
      horizontalMajorCurves: [],
      warpPoints: createDefaultWarpPoints(),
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
  it('creates default normalized positions every 10 cells', () => {
    expect(getDefaultMajorPositions(10)).toEqual([]);
    expect(getDefaultMajorPositions(12)).toEqual([10 / 12]);
    expect(getDefaultMajorPositions(25)).toEqual([0.4, 0.8]);
    expect(getDefaultMajorPositions(100)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
  });

  it('clamps moved major lines between neighbours and boundaries without snapping', () => {
    const positions = [0.4, 0.8];
    expect(clampMajorLinePosition(positions, 0, 0.123456)).toBe(0.123456);
    expect(clampMajorLinePosition(positions, 0, 0)).toBe(MIN_MAJOR_LINE_GAP);
    expect(clampMajorLinePosition(positions, 0, 0.9)).toBe(0.8 - MIN_MAJOR_LINE_GAP);
    expect(clampMajorLinePosition(positions, 1, 0.1)).toBe(0.4 + MIN_MAJOR_LINE_GAP);
    expect(clampMajorLinePosition(positions, 1, 1.2)).toBe(1 - MIN_MAJOR_LINE_GAP);
  });

  it('accepts new major line positions inside the grid with a small gap', () => {
    const positions = [0.4, 0.8];
    expect(getInsertableMajorLinePosition(positions, 0.6)).toBe(0.6);
    expect(getInsertableMajorLinePosition(positions, 0)).toBe(MIN_MAJOR_LINE_GAP);
    expect(getInsertableMajorLinePosition(positions, 1)).toBe(1 - MIN_MAJOR_LINE_GAP);
    expect(getInsertableMajorLinePosition(positions, 0.4001)).toBeNull();
    expect(getInsertableMajorLinePosition(positions, Number.NaN)).toBeNull();
  });

  it('curves each thick side with two independently draggable handles', () => {
    const stations = [0, 0.4, 1];
    const curve = [0.1, 0.2, -0.2, -0.05];
    expect(evaluateMajorLineCurve(curve, stations, 0)).toBe(0);
    expect(evaluateMajorLineCurve(curve, stations, 0.4 / 3)).toBeCloseTo(0.1);
    expect(evaluateMajorLineCurve(curve, stations, (0.4 * 2) / 3)).toBeCloseTo(0.2);
    expect(evaluateMajorLineCurve(curve, stations, 0.4)).toBe(0);
    expect(evaluateMajorLineCurve(curve, stations, 0.4 + 0.6 / 3)).toBeCloseTo(-0.2);
    expect(evaluateMajorLineCurve(curve, stations, 0.4 + (0.6 * 2) / 3)).toBeCloseTo(-0.05);
    expect(evaluateMajorLineCurve(curve, stations, 1)).toBe(0);
    expect(evaluateMajorLineCurve([0, 0, 0, 0], stations, 0.5)).toBe(0);
    expect(normalizeMajorCurve([0.1, -0.2], 2)).toEqual([0.1, 0.1, -0.2, -0.2]);

    const points = sampleMajorLine(unitCorners, 'vertical', 0.4, [0.2, 0.2], [0, 1]);
    expect(points).toHaveLength(GRID_WARP_SAMPLE_SEGMENTS + 1);
    expect(points[GRID_WARP_SAMPLE_SEGMENTS / 2]?.x).toBeCloseTo(0.653125);
  });

  it('creates draggable segments for internal major lines only', () => {
    const segments = getMajorLineSegments(unitCorners, [0.25, 1], [0.16, 1]);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      axis: 'vertical',
      lineIndex: 0,
      position: 0.25,
      points: [
        { x: 0.25, y: 0 },
        { x: 0.25, y: 1 },
      ],
    });
    expect(segments[1]).toMatchObject({
      axis: 'horizontal',
      lineIndex: 0,
      position: 0.16,
    });
    expect(segments[1]?.points[0]?.x).toBe(0);
    expect(segments[1]?.points[0]?.y).toBeCloseTo(0.16);
    expect(segments[1]?.points[1]?.x).toBe(1);
    expect(segments[1]?.points[1]?.y).toBeCloseTo(0.16);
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
  it('creates all horizontal and vertical cell lines and marks outer boundaries', () => {
    const lines = getGridLines(unitCorners, 25, 12);

    expect(lines).toHaveLength(13 + 26);

    const verticalLines = lines.slice(0, 13);
    expect(verticalLines.filter((line) => line.major)).toHaveLength(2);
    expect(verticalLines[0].points[0]?.x).toBe(0);
    expect(verticalLines[1].points[0]?.x).toBeCloseTo(1 / 12);
    expect(verticalLines[10].major).toBe(false);
    expect(verticalLines[12].major).toBe(true);

    const horizontalLines = lines.slice(13);
    expect(horizontalLines.filter((line) => line.major)).toHaveLength(2);
    expect(horizontalLines[1].points[0]?.y).toBeCloseTo(1 / 25);
    expect(horizontalLines[10].major).toBe(false);
    expect(horizontalLines[25].major).toBe(true);
  });
});

describe('grid warp', () => {
  it('reproduces the identity mapping with default warp points', () => {
    expect(isDefaultWarpPoints(createDefaultWarpPoints())).toBe(true);

    const point = mapGridPoint(unitCorners, 0.25, 0.75);
    expect(point.x).toBeCloseTo(0.25, 8);
    expect(point.y).toBeCloseTo(0.75, 8);
  });

  it('warps grid points, lines and resolves inverse coordinates', () => {
    const warpPoints = createDefaultWarpPoints();
    warpPoints[1] = { x: 0.5, y: 0.2 };
    expect(isDefaultWarpPoints(warpPoints)).toBe(false);

    const warpedTop = warpGridPoint(warpPoints, 0.5, 0);
    expect(warpedTop.u).toBeCloseTo(0.5);
    expect(warpedTop.v).toBeCloseTo(0.2);

    const topCenter = mapGridPoint(unitCorners, 0.5, 0, warpPoints);
    expect(topCenter.x).toBeCloseTo(0.5);
    expect(topCenter.y).toBeCloseTo(0.2);

    const line = sampleGridLine(unitCorners, 'horizontal', 0, warpPoints);
    expect(line).toHaveLength(GRID_WARP_SAMPLE_SEGMENTS + 1);
    expect(line[GRID_WARP_SAMPLE_SEGMENTS / 2]?.y).toBeCloseTo(0.2);

    const imagePoint = mapGridPoint(unitCorners, 0.3, 0.4, warpPoints);
    const coordinate = unmapGridPoint(unitCorners, imagePoint, warpPoints);
    expect(coordinate.u).toBeCloseTo(0.3, 3);
    expect(coordinate.v).toBeCloseTo(0.4, 3);
  });
});
