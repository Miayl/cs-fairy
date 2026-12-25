import { describe, expect, it } from 'vitest';
import {
  type CompleteGridCorners,
  createDefaultMajorCurves,
  createDefaultMajorLineBoundaryOffsets,
  createDefaultMajorLineBoundaryWaves,
  createDefaultMajorLineIntersections,
  createImageGrid,
  evaluateMajorLineCurve,
  mapGridPoint,
  normalizeMajorLineIndexes,
} from '../../domain/gridding/model';
import {
  computeRectifiedSize,
  getRectificationKey,
  getRectifiedSizeForGrid,
  mapRectifiedPointToSource,
} from './rectify';

const tiltedCorners: CompleteGridCorners = {
  topLeft: { x: 0.2, y: 0.2 },
  topRight: { x: 0.8, y: 0.25 },
  bottomRight: { x: 0.75, y: 0.8 },
  bottomLeft: { x: 0.25, y: 0.75 },
};

describe('image rectification', () => {
  it('sizes the straightened image from the grid edges in source pixels', () => {
    expect(computeRectifiedSize(tiltedCorners, 1000, 500)).toEqual({
      width: 551,
      height: 280,
    });
    expect(computeRectifiedSize(tiltedCorners, 1, 1)).toEqual({
      width: 1,
      height: 1,
    });
  });

  it('maps nominal grid cells through corners, moved thick lines and indexes', () => {
    const grid = createImageGrid('image-1');
    grid.corners = tiltedCorners;
    grid.rows = 25;
    grid.columns = 25;
    grid.verticalMajorPositions = [0.42, 0.86];
    grid.horizontalMajorPositions = [0.38, 0.79];
    grid.verticalMajorIndexes = [10, 20];
    grid.horizontalMajorIndexes = [10, 20];

    const mapped = mapRectifiedPointToSource(grid, 0.4, 0.4);
    expect(mapped).toEqual(mapGridPoint(tiltedCorners, 0.42, 0.38));

    const quarterBlock = mapRectifiedPointToSource(grid, 0.2, 0.4);
    expect(quarterBlock).toEqual(mapGridPoint(tiltedCorners, 0.21, 0.38));

    expect(getRectifiedSizeForGrid(grid, 1000, 500)).toEqual({ width: 551, height: 280 });
    expect(getRectifiedSizeForGrid(createImageGrid('image-2'), 1000, 500)).toBeNull();
    expect(mapRectifiedPointToSource(createImageGrid('image-2'), 0.5, 0.5)).toBeNull();
  });

  it('includes local waves, curves and shared intersections in the rectified mapping', () => {
    const grid = createImageGrid('image-1');
    grid.corners = tiltedCorners;
    grid.rows = 25;
    grid.columns = 25;
    grid.verticalMajorPositions = [0.4];
    grid.verticalMajorIndexes = [10];
    grid.horizontalMajorPositions = [0.5];
    grid.horizontalMajorIndexes = [10];
    grid.verticalMajorCurves = createDefaultMajorCurves(1, 2);
    grid.verticalMajorCurves[0] = [0.05, 0.05, 0, 0];
    grid.horizontalMajorCurves = createDefaultMajorCurves(1, 2);
    grid.horizontalMajorCurves[0] = [0.02, 0.02, 0, 0];
    grid.verticalMajorWaves = [[{ segmentIndex: 0, position: 0.5, offset: 0.1 }]];
    grid.horizontalMajorWaves = [[{ segmentIndex: 0, position: 0.5, offset: -0.08 }]];
    grid.majorLineIntersectionOffsets = createDefaultMajorLineIntersections(1, 1);
    grid.majorLineBoundaryOffsets = createDefaultMajorLineBoundaryOffsets(1, 1);
    grid.majorLineBoundaryWaves = createDefaultMajorLineBoundaryWaves();

    const verticalStations = [0, 0.5, 1];
    const horizontalStations = [0, 0.4, 1];
    const verticalOffset =
      0.1 + evaluateMajorLineCurve(grid.verticalMajorCurves[0] ?? [], verticalStations, 0.25);
    const horizontalOffset =
      -0.08 + evaluateMajorLineCurve(grid.horizontalMajorCurves[0] ?? [], horizontalStations, 0.2);

    expect(mapRectifiedPointToSource(grid, 0.4, 0.2)).toEqual(
      mapGridPoint(tiltedCorners, 0.4 + verticalOffset, 0.25),
    );
    expect(mapRectifiedPointToSource(grid, 0.4, 0.4)).toEqual(
      mapGridPoint(tiltedCorners, 0.4, 0.5),
    );
    expect(mapRectifiedPointToSource(grid, 0.2, 0.2)).toEqual(
      mapGridPoint(tiltedCorners, 0.2 + verticalOffset * 0.5, 0.25 + horizontalOffset * 0.5),
    );

    const key = getRectificationKey(grid);
    expect(getRectificationKey(grid, 90)).not.toBe(key);
    grid.straighteningEnabled = true;
    expect(getRectificationKey(grid)).toBe(key);
    grid.verticalMajorWaves = [[{ segmentIndex: 0, position: 0.5, offset: 0.12 }]];
    expect(getRectificationKey(grid)).not.toBe(key);
  });

  it('keeps an 8-cell edge block aligned when the first thick line drifts', () => {
    const grid = createImageGrid('image-1');
    grid.corners = tiltedCorners;
    grid.rows = 25;
    grid.columns = 88;
    grid.verticalMajorPositions = Array.from({ length: 8 }, (_, line) => (10.65 + line * 10) / 88);
    grid.verticalMajorIndexes = normalizeMajorLineIndexes(
      undefined,
      grid.verticalMajorPositions,
      88,
    );
    grid.horizontalMajorPositions = [];
    grid.horizontalMajorIndexes = [];

    expect(grid.verticalMajorIndexes).toEqual([10, 20, 30, 40, 50, 60, 70, 80]);
    expect(mapRectifiedPointToSource(grid, 80 / 88, 0.5)).toEqual(
      mapGridPoint(tiltedCorners, grid.verticalMajorPositions[7] ?? 0, 0.5),
    );
  });
});
