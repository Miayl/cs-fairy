import { describe, expect, it } from 'vitest';
import {
  type CompleteGridCorners,
  clampBoundaryWavePosition,
  clampMajorLinePosition,
  createDefaultMajorLineBoundaryOffsets,
  createDefaultMajorLineBoundaryWaves,
  createDefaultMajorLineIntersections,
  createDefaultMajorWaves,
  createDefaultWarpPoints,
  createImageGrid,
  createStraightenedGrid,
  evaluateMajorLineCurve,
  evaluateMajorLineWaves,
  GRID_CORNERS,
  GRID_WARP_SAMPLE_SEGMENTS,
  getDefaultMajorLineIndexes,
  getDefaultMajorPositions,
  getGridBoundaryGridPoint,
  getGridLines,
  getInsertableMajorLinePosition,
  getMajorLineGridPoint,
  getMajorLineSegments,
  getNextGridCorner,
  getPlacedCornerCount,
  isDefaultMajorLineBoundaryOffsets,
  isDefaultMajorLineBoundaryWaves,
  isDefaultMajorLineIntersections,
  isDefaultWarpPoints,
  isGridComplete,
  MAX_GRID_SIZE,
  MIN_MAJOR_LINE_GAP,
  mapGridCellBoundaryToPosition,
  mapGridPoint,
  normalizeGridSize,
  normalizeMajorCurve,
  normalizeMajorLineBoundaryOffsets,
  normalizeMajorLineBoundaryWaves,
  normalizeMajorLineIndexes,
  normalizeMajorLineIntersections,
  normalizeMajorWaves,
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
      verticalMajorIndexes: [],
      horizontalMajorIndexes: [],
      verticalMajorCurves: [],
      horizontalMajorCurves: [],
      verticalMajorWaves: [],
      horizontalMajorWaves: [],
      majorLineIntersectionOffsets: [],
      majorLineBoundaryOffsets: createDefaultMajorLineBoundaryOffsets(0, 0),
      majorLineBoundaryWaves: createDefaultMajorLineBoundaryWaves(),
      warpPoints: createDefaultWarpPoints(),
      straighteningEnabled: false,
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

  it('normalizes stored intersection offsets while preserving valid arrays', () => {
    const defaults = createDefaultMajorLineIntersections(2, 2);
    expect(defaults).toEqual([
      [
        { u: 0, v: 0 },
        { u: 0, v: 0 },
      ],
      [
        { u: 0, v: 0 },
        { u: 0, v: 0 },
      ],
    ]);
    expect(isDefaultMajorLineIntersections(defaults)).toBe(true);
    const stored = [[{ u: 0.1, v: -0.05 }]];
    expect(normalizeMajorLineIntersections(stored, 1, 1)).toBe(stored);
    expect(normalizeMajorLineIntersections(undefined, 1, 1)).toEqual([[{ u: 0, v: 0 }]]);
    expect(normalizeMajorLineIntersections([[{ u: Number.NaN, v: 0 }]], 1, 1)).toEqual([
      [{ u: 0, v: 0 }],
    ]);
  });

  it('moves shared intersections so all four adjacent thick sides meet there', () => {
    const intersectionOffsets = [[{ u: 0.1, v: -0.05 }]];
    const segments = getMajorLineSegments(
      unitCorners,
      [0.4],
      [0.5],
      undefined,
      [],
      [],
      intersectionOffsets,
    );

    expect(segments).toHaveLength(2);
    const vertical = segments[0];
    const horizontal = segments[1];
    expect(vertical?.points[0]).toEqual({ x: 0.4, y: 0 });
    expect(vertical?.points[1]?.x).toBeCloseTo(0.5);
    expect(vertical?.points[1]?.y).toBeCloseTo(0.45);
    expect(vertical?.points[2]).toEqual({ x: 0.4, y: 1 });
    expect(horizontal?.points[0]).toEqual({ x: 0, y: 0.5 });
    expect(horizontal?.points[1]?.x).toBeCloseTo(0.5);
    expect(horizontal?.points[1]?.y).toBeCloseTo(0.45);
    expect(horizontal?.points[2]).toEqual({ x: 1, y: 0.5 });

    const curved = getMajorLineSegments(
      unitCorners,
      [0.4],
      [0.5],
      undefined,
      [[0.1, 0.1, 0, 0]],
      [],
      intersectionOffsets,
    );
    expect(curved[0]?.points).toHaveLength(17);
    expect(curved[0]?.points[8]?.x).toBeCloseTo(0.5);
    expect(curved[0]?.points[8]?.y).toBeCloseTo(0.45);
    expect(curved[0]?.points[16]).toEqual({ x: 0.4, y: 1 });
  });

  it('adds local wave points to a thick side without moving crossings', () => {
    const wave = { segmentIndex: 0, position: 0.25, offset: 0.1 };
    const lineWaves = [wave];
    expect(evaluateMajorLineWaves(lineWaves, 0, 0.25)).toBeCloseTo(0.1);
    expect(evaluateMajorLineWaves(lineWaves, 0, 0)).toBe(0);
    expect(evaluateMajorLineWaves(lineWaves, 0, 0.5)).toBe(0);
    expect(evaluateMajorLineWaves(lineWaves, 0, 0.6)).toBe(0);

    expect(normalizeMajorWaves(undefined, 1, 2)).toEqual([[]]);
    expect(normalizeMajorWaves(undefined, 0, 2)).toEqual([]);
    const stored = [[wave]];
    expect(normalizeMajorWaves(stored, 1, 2)).toBe(stored);
    expect(normalizeMajorWaves([[{ segmentIndex: 4, position: 0.25, offset: 0.1 }]], 1, 2)).toEqual(
      [[]],
    );
    expect(createDefaultMajorWaves(2)).toEqual([[], []]);

    const gridPoint = getMajorLineGridPoint(
      'vertical',
      0,
      0,
      0.25,
      [0.4],
      [0.5],
      [],
      [],
      [lineWaves],
      [],
      [],
    );
    expect(gridPoint?.u).toBeCloseTo(0.5);
    expect(gridPoint?.v).toBeCloseTo(0.125);

    const segments = getMajorLineSegments(
      unitCorners,
      [0.4],
      [0.5],
      undefined,
      [],
      [],
      [],
      [lineWaves],
      [],
    );
    expect(segments[0]?.points).toHaveLength(17);
    expect(segments[0]?.points[2]?.x).toBeCloseTo(0.5);
    expect(segments[0]?.points[2]?.y).toBeCloseTo(0.125);
    expect(segments[0]?.points[8]).toEqual({ x: 0.4, y: 0.5 });
  });

  it('moves thick line endpoints along the grid boundary edges', () => {
    const boundary = createDefaultMajorLineBoundaryOffsets(1, 1);
    expect(isDefaultMajorLineBoundaryOffsets(boundary)).toBe(true);
    boundary.verticalTop[0] = { u: 0.05, v: 0.03 };
    boundary.verticalBottom[0] = { u: -0.02, v: -0.04 };
    boundary.horizontalLeft[0] = { u: 0.04, v: 0.03 };
    boundary.horizontalRight[0] = { u: -0.03, v: -0.04 };
    expect(isDefaultMajorLineBoundaryOffsets(boundary)).toBe(false);

    const segments = getMajorLineSegments(
      unitCorners,
      [0.4],
      [0.5],
      undefined,
      [],
      [],
      [],
      [],
      [],
      boundary,
    );
    const vertical = segments[0];
    const horizontal = segments[1];
    expect(vertical?.points[0]?.x).toBeCloseTo(0.45);
    expect(vertical?.points[0]?.y).toBeCloseTo(0.03);
    expect(vertical?.points.at(-1)?.x).toBeCloseTo(0.38);
    expect(vertical?.points.at(-1)?.y).toBeCloseTo(0.96);
    expect(horizontal?.points[0]?.x).toBeCloseTo(0.04);
    expect(horizontal?.points[0]?.y).toBeCloseTo(0.53);
    expect(horizontal?.points.at(-1)?.x).toBeCloseTo(0.97);
    expect(horizontal?.points.at(-1)?.y).toBeCloseTo(0.46);

    expect(normalizeMajorLineBoundaryOffsets(undefined, 1, 1)).toEqual(
      createDefaultMajorLineBoundaryOffsets(1, 1),
    );
    const stored = {
      verticalTop: [{ u: 0.1, v: -0.02 }],
      verticalBottom: [{ u: 0, v: 0 }],
      horizontalLeft: [{ u: 0, v: 0 }],
      horizontalRight: [{ u: 0, v: 0 }],
    };
    expect(normalizeMajorLineBoundaryOffsets(stored, 1, 1)).toBe(stored);
    const legacy = normalizeMajorLineBoundaryOffsets(
      {
        verticalTop: [0.1],
        verticalBottom: [0],
        horizontalLeft: [0.05],
        horizontalRight: [0],
      },
      1,
      1,
    );
    expect(legacy.verticalTop[0]).toEqual({ u: 0.1, v: 0 });
    expect(legacy.horizontalLeft[0]).toEqual({ u: 0, v: 0.05 });

    const outside = mapGridPoint(unitCorners, -0.1, 1.1);
    expect(outside.x).toBeCloseTo(-0.1);
    expect(outside.y).toBeCloseTo(1.1);
    const outsideCoordinate = unmapGridPoint(unitCorners, outside, undefined, false);
    expect(outsideCoordinate.u).toBeCloseTo(-0.1);
    expect(outsideCoordinate.v).toBeCloseTo(1.1);
  });

  it('waves the outer grid boundary edges independently of major lines', () => {
    const boundary = createDefaultMajorLineBoundaryWaves();
    expect(isDefaultMajorLineBoundaryWaves(boundary)).toBe(true);

    const wave = { segmentIndex: 0, position: 0.3, offset: 0.1 };
    const boundaryWaves = { ...boundary, top: [wave] };
    expect(isDefaultMajorLineBoundaryWaves(boundaryWaves)).toBe(false);

    const topPoint = getGridBoundaryGridPoint('top', 0.3, [0.4], [0.5], undefined, boundaryWaves);
    expect(topPoint.u).toBeCloseTo(0.3);
    expect(topPoint.v).toBeCloseTo(0.1);
    expect(
      getGridBoundaryGridPoint('top', 0.25, [0.4], [0.5], undefined, boundaryWaves).v,
    ).toBeCloseTo(0.05);
    expect(
      getGridBoundaryGridPoint('top', 0.5, [0.4], [0.5], undefined, boundaryWaves).v,
    ).toBeCloseTo(0);
    expect(getGridBoundaryGridPoint('top', 0, [0.4], [0.5], undefined, boundaryWaves)).toEqual({
      u: 0,
      v: 0,
    });
    expect(getGridBoundaryGridPoint('top', 1, [0.4], [0.5], undefined, boundaryWaves)).toEqual({
      u: 1,
      v: 0,
    });

    const blockWave = [{ segmentIndex: 0, position: 0.5, offset: 0.1 }];
    const blockWaves = { ...boundary, top: blockWave };
    expect(
      getGridBoundaryGridPoint('top', 0.5, [0.4, 0.8], [0.5], undefined, blockWaves).v,
    ).toBeCloseTo(0.1);
    expect(
      getGridBoundaryGridPoint('top', 0.3, [0.4, 0.8], [0.5], undefined, blockWaves).v,
    ).toBeCloseTo(0);
    expect(
      getGridBoundaryGridPoint('top', 0.7, [0.4, 0.8], [0.5], undefined, blockWaves).v,
    ).toBeCloseTo(0);
    expect(clampBoundaryWavePosition('top', 0.405, [0.4, 0.8], [0.5])).toBeCloseTo(0.42);

    const leftWave = { ...boundary, left: [{ segmentIndex: 0, position: 0.3, offset: -0.08 }] };
    const leftPoint = getGridBoundaryGridPoint('left', 0.3, [0.4], [0.5], undefined, leftWave);
    expect(leftPoint.u).toBeCloseTo(-0.08);
    expect(leftPoint.v).toBeCloseTo(0.3);

    const verticalStart = getMajorLineGridPoint(
      'vertical',
      0,
      0,
      0,
      [0.4],
      [0.5],
      [],
      [],
      [],
      [],
      [],
      undefined,
      boundaryWaves,
    );
    expect(verticalStart?.u).toBeCloseTo(0.4);
    expect(verticalStart?.v).toBeCloseTo(0);

    const segments = getMajorLineSegments(
      unitCorners,
      [0.4],
      [0.5],
      undefined,
      [],
      [],
      [],
      [],
      [],
      undefined,
      boundaryWaves,
    );
    expect(segments[0]?.points[0]?.y).toBeCloseTo(0);

    const stored = { ...boundary, bottom: [{ segmentIndex: 0, position: 0.6, offset: -0.04 }] };
    expect(normalizeMajorLineBoundaryWaves(stored)).toBe(stored);
    expect(normalizeMajorLineBoundaryWaves(undefined)).toEqual(
      createDefaultMajorLineBoundaryWaves(),
    );
    expect(
      normalizeMajorLineBoundaryWaves({
        top: [
          { segmentIndex: 0, position: 0, offset: 0.1 },
          { segmentIndex: 0, position: 0.5, offset: 0.2 },
        ],
      }),
    ).toEqual({
      top: [{ segmentIndex: 0, position: 0.5, offset: 0.2 }],
      bottom: [],
      left: [],
      right: [],
    });
  });

  it('redistributes thin grid lines proportionally between thick line anchors', () => {
    expect(getDefaultMajorLineIndexes(10)).toEqual([]);
    expect(getDefaultMajorLineIndexes(25)).toEqual([10, 20]);
    expect(getDefaultMajorLineIndexes(45)).toEqual([10, 20, 30, 40]);

    const positions = [0.3, 0.8];
    const indexes = [10, 20];
    expect(mapGridCellBoundaryToPosition(0, 25, positions, indexes)).toBeCloseTo(0);
    expect(mapGridCellBoundaryToPosition(5, 25, positions, indexes)).toBeCloseTo(0.15);
    expect(mapGridCellBoundaryToPosition(10, 25, positions, indexes)).toBeCloseTo(0.3);
    expect(mapGridCellBoundaryToPosition(12, 25, positions, indexes)).toBeCloseTo(0.4);
    expect(mapGridCellBoundaryToPosition(20, 25, positions, indexes)).toBeCloseTo(0.8);
    expect(mapGridCellBoundaryToPosition(25, 25, positions, indexes)).toBeCloseTo(1);
    expect(mapGridCellBoundaryToPosition(12, 25)).toBeCloseTo(12 / 25);

    const lines = getGridLines(unitCorners, 25, 25, undefined, positions, [0.6], indexes, [15]);
    const verticalLines = lines.slice(0, 26);
    const horizontalLines = lines.slice(26);
    expect(verticalLines[5]?.points[0]?.x).toBeCloseTo(0.15);
    expect(verticalLines[12]?.points[0]?.x).toBeCloseTo(0.4);
    expect(horizontalLines[5]?.points[0]?.y).toBeCloseTo(0.2);
    expect(horizontalLines[20]?.points[0]?.y).toBeCloseTo(0.8);

    const stored = [8, 17];
    expect(normalizeMajorLineIndexes(stored, [0.31, 0.84], 25)).toEqual([8, 21]);
    expect(normalizeMajorLineIndexes(undefined, [0.31, 0.84], 25)).toEqual([8, 21]);
    expect(normalizeMajorLineIndexes([8, 8], [0.2, 0.6], 40)).toEqual([8, 24]);

    const mixedBlockIndexes = normalizeMajorLineIndexes(undefined, [3 / 25, 13 / 25], 25);
    expect(mixedBlockIndexes).toEqual([3, 13]);
    const driftedBlocks = normalizeMajorLineIndexes(undefined, [3 / 78, 12.2 / 78, 21.4 / 78], 78);
    expect(driftedBlocks).toEqual([3, 13, 23]);

    const edgeDrift = Array.from({ length: 8 }, (_, line) => (10.65 + line * 10) / 88);
    expect(normalizeMajorLineIndexes(undefined, edgeDrift, 88)).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80,
    ]);
    expect(mapGridCellBoundaryToPosition(1, 25, [3 / 25, 13 / 25], mixedBlockIndexes)).toBeCloseTo(
      0.04,
    );
    expect(mapGridCellBoundaryToPosition(4, 25, [3 / 25, 13 / 25], mixedBlockIndexes)).toBeCloseTo(
      0.16,
    );
  });

  it('builds a straightened display grid from nominal cell indexes', () => {
    const grid = createImageGrid('image-1');
    grid.rows = 25;
    grid.columns = 25;
    grid.verticalMajorPositions = [0.42, 0.86];
    grid.horizontalMajorPositions = [0.38, 0.79];
    grid.verticalMajorIndexes = [10, 20];
    grid.horizontalMajorIndexes = [10, 20];
    grid.verticalMajorWaves = [[{ segmentIndex: 0, position: 0.4, offset: 0.05 }], []];
    grid.horizontalMajorWaves = [[], [{ segmentIndex: 0, position: 0.4, offset: -0.03 }]];
    grid.majorLineIntersectionOffsets = [[{ u: 0.01, v: 0.02 }], []];
    grid.majorLineBoundaryOffsets.verticalTop[0] = { u: 0.01, v: 0.02 };
    grid.majorLineBoundaryWaves.top = [{ segmentIndex: 0, position: 0.3, offset: 0.04 }];
    grid.warpPoints[1] = { x: 0.5, y: 0.2 };
    grid.straighteningEnabled = true;

    const straightened = createStraightenedGrid(grid);
    expect(straightened.corners).toEqual({
      topLeft: { x: 0, y: 0 },
      topRight: { x: 1, y: 0 },
      bottomRight: { x: 1, y: 1 },
      bottomLeft: { x: 0, y: 1 },
    });
    expect(straightened.verticalMajorPositions).toEqual([0.4, 0.8]);
    expect(straightened.horizontalMajorPositions).toEqual([0.4, 0.8]);
    expect(straightened.verticalMajorIndexes).toEqual([10, 20]);
    expect(straightened.horizontalMajorIndexes).toEqual([10, 20]);
    expect(straightened.verticalMajorWaves).toEqual([[], []]);
    expect(straightened.horizontalMajorWaves).toEqual([[], []]);
    expect(straightened.majorLineIntersectionOffsets).toEqual(
      createDefaultMajorLineIntersections(2, 2),
    );
    expect(straightened.majorLineBoundaryOffsets).toEqual(
      createDefaultMajorLineBoundaryOffsets(2, 2),
    );
    expect(straightened.majorLineBoundaryWaves).toEqual(createDefaultMajorLineBoundaryWaves());
    expect(isDefaultWarpPoints(straightened.warpPoints)).toBe(true);
    expect(straightened.straighteningEnabled).toBe(true);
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

  it('clips thin lines to the deformed frame and moved thick line intersections', () => {
    const boundaryOffsets = createDefaultMajorLineBoundaryOffsets(1, 1);
    boundaryOffsets.verticalTop[0] = { u: 0, v: -0.1 };
    boundaryOffsets.horizontalRight[0] = { u: 0.1, v: 0 };
    const boundaryLines = getGridLines(unitCorners, 25, 25, undefined, [0.4], [0.4], [10], [10], {
      boundaryOffsets,
    });
    const verticalBoundaryLine = boundaryLines[5];
    const horizontalBoundaryLine = boundaryLines[26 + 5];
    expect(verticalBoundaryLine?.points[0]?.x).toBeCloseTo(0.2);
    expect(verticalBoundaryLine?.points[0]?.y).toBeCloseTo(-0.05);
    expect(horizontalBoundaryLine?.points.at(-1)?.x).toBeCloseTo(1.05);
    expect(horizontalBoundaryLine?.points.at(-1)?.y).toBeCloseTo(0.2);

    const intersectionOffsets = createDefaultMajorLineIntersections(1, 1);
    intersectionOffsets[0][0] = { u: 0.1, v: 0.1 };
    const movedLines = getGridLines(unitCorners, 25, 25, undefined, [0.5], [0.5], [12], [12], {
      intersectionOffsets,
    });
    const movedThinLine = movedLines[6];
    expect(movedThinLine?.points[8]?.x).toBeCloseTo(0.3);
    expect(movedThinLine?.points[8]?.y).toBeCloseTo(0.55);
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
