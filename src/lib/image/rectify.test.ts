import { describe, expect, it } from 'vitest';
import {
  type CompleteGridCorners,
  createImageGrid,
  mapGridPoint,
} from '../../domain/gridding/model';
import {
  computeRectifiedSize,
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
});
