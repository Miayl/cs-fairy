import { describe, expect, it } from 'vitest';
import { type CompleteGridCorners, createImageGrid } from '../../domain/gridding/model';
import { createRectifiedPixelMapper } from './rectify-mapping';
import { type RectifiedTileSampler, renderRectifiedTiles } from './rectify-tiles';

const identityCorners: CompleteGridCorners = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 1, y: 0 },
  bottomRight: { x: 1, y: 1 },
  bottomLeft: { x: 0, y: 1 },
};

function createIdentityGrid() {
  const grid = createImageGrid('image-1');
  grid.corners = identityCorners;
  grid.verticalMajorPositions = [];
  grid.horizontalMajorPositions = [];
  grid.verticalMajorIndexes = [];
  grid.horizontalMajorIndexes = [];
  grid.verticalMajorCurves = [];
  grid.horizontalMajorCurves = [];
  grid.verticalMajorWaves = [];
  grid.horizontalMajorWaves = [];
  grid.majorLineIntersectionOffsets = [];
  grid.majorLineBoundaryOffsets = {
    verticalTop: [],
    verticalBottom: [],
    horizontalLeft: [],
    horizontalRight: [],
  };
  grid.majorLineBoundaryWaves = { top: [], bottom: [], left: [], right: [] };
  return grid;
}

function createSourceData(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = (x * 7 + y * 3) % 256;
      data[offset + 1] = (x * 5 + y * 11) % 256;
      data[offset + 2] = (x * 2 + y * 13) % 256;
      data[offset + 3] = 255 - ((x + y) % 3) * 40;
    }
  }
  return data;
}

function createSampler(
  width: number,
  height: number,
  sourceData: Uint8ClampedArray,
  onRead?: (pixels: number) => void,
): RectifiedTileSampler {
  return {
    width,
    height,
    read(x, y, cropWidth, cropHeight) {
      onRead?.(cropWidth * cropHeight);
      const data = new Uint8ClampedArray(cropWidth * cropHeight * 4);
      for (let row = 0; row < cropHeight; row += 1) {
        const sourceStart = ((y + row) * width + x) * 4;
        data.set(
          sourceData.subarray(sourceStart, sourceStart + cropWidth * 4),
          row * cropWidth * 4,
        );
      }
      return { data, width: cropWidth, height: cropHeight } as ImageData;
    },
  };
}

function referenceOutput(
  sampler: RectifiedTileSampler,
  sourceData: Uint8ClampedArray,
  mapper: ReturnType<typeof createRectifiedPixelMapper>,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(mapper.width * mapper.height * 4);
  const point = { x: 0, y: 0 };
  for (let y = 0; y < mapper.height; y += 1) {
    for (let x = 0; x < mapper.width; x += 1) {
      mapper.mapPixelToSource(x, y, point);
      const sourceX = Math.min(sampler.width - 1, Math.max(0, point.x * sampler.width - 0.5));
      const sourceY = Math.min(sampler.height - 1, Math.max(0, point.y * sampler.height - 0.5));
      const x0 = Math.floor(sourceX);
      const y0 = Math.floor(sourceY);
      const x1 = Math.min(sampler.width - 1, x0 + 1);
      const y1 = Math.min(sampler.height - 1, y0 + 1);
      const fx = sourceX - x0;
      const fy = sourceY - y0;
      const topLeft = (y0 * sampler.width + x0) * 4;
      const topRight = (y0 * sampler.width + x1) * 4;
      const bottomLeft = (y1 * sampler.width + x0) * 4;
      const bottomRight = (y1 * sampler.width + x1) * 4;
      const target = (y * mapper.width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const top =
          (sourceData[topLeft + channel] ?? 0) * (1 - fx) +
          (sourceData[topRight + channel] ?? 0) * fx;
        const bottom =
          (sourceData[bottomLeft + channel] ?? 0) * (1 - fx) +
          (sourceData[bottomRight + channel] ?? 0) * fx;
        output[target + channel] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }
  return output;
}

describe('tiled rectification renderer', () => {
  it('matches full-image bilinear sampling across tile boundaries', async () => {
    const grid = createIdentityGrid();
    const width = 35;
    const height = 27;
    const mapper = createRectifiedPixelMapper(grid, identityCorners, width, height);
    const sourceWidth = 37;
    const sourceHeight = 29;
    const sourceData = createSourceData(sourceWidth, sourceHeight);
    const sampler = createSampler(sourceWidth, sourceHeight, sourceData);
    const output = new Uint8ClampedArray(width * height * 4);
    let writes = 0;
    let yields = 0;

    await renderRectifiedTiles(
      mapper,
      sampler,
      {
        write(x, y, tileWidth, tileHeight, data) {
          writes += 1;
          for (let row = 0; row < tileHeight; row += 1) {
            const targetStart = ((y + row) * width + x) * 4;
            output.set(data.subarray(row * tileWidth * 4, (row + 1) * tileWidth * 4), targetStart);
          }
        },
      },
      {
        tileSize: 8,
        yieldTask: async () => {
          yields += 1;
        },
      },
    );

    expect(writes).toBeGreaterThan(1);
    expect(yields).toBe(writes);
    const expected = referenceOutput(sampler, sourceData, mapper);
    expect(output.length).toBe(expected.length);
    for (let index = 0; index < output.length; index += 1) {
      expect(Math.abs((output[index] ?? 0) - (expected[index] ?? 0))).toBeLessThanOrEqual(1);
    }
  });

  it('splits oversized source crops to keep tile memory bounded', async () => {
    const grid = createIdentityGrid();
    const width = 40;
    const height = 30;
    const mapper = createRectifiedPixelMapper(grid, identityCorners, width, height);
    const sourceWidth = 200;
    const sourceHeight = 150;
    const sourceData = createSourceData(sourceWidth, sourceHeight);
    const maxCropPixels = 1024;
    let largestCrop = 0;
    const sampler = createSampler(sourceWidth, sourceHeight, sourceData, (pixels) => {
      largestCrop = Math.max(largestCrop, pixels);
    });
    const output = new Uint8ClampedArray(width * height * 4);
    let writes = 0;

    await renderRectifiedTiles(
      mapper,
      sampler,
      {
        write(x, y, tileWidth, tileHeight, data) {
          writes += 1;
          for (let row = 0; row < tileHeight; row += 1) {
            const targetStart = ((y + row) * width + x) * 4;
            output.set(data.subarray(row * tileWidth * 4, (row + 1) * tileWidth * 4), targetStart);
          }
        },
      },
      { tileSize: 32, maxSourceCropPixels: maxCropPixels },
    );

    expect(writes).toBeGreaterThan(4);
    expect(largestCrop).toBeLessThanOrEqual(maxCropPixels);
    const expected = referenceOutput(sampler, sourceData, mapper);
    for (let index = 0; index < output.length; index += 1) {
      expect(Math.abs((output[index] ?? 0) - (expected[index] ?? 0))).toBeLessThanOrEqual(1);
    }
  });
});
