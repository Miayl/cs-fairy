import { describe, expect, it } from 'vitest';
import { classifyChartColorMode } from './chart-color-mode';

function createPixels(
  width: number,
  height: number,
  background: readonly [number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = background[0];
    data[index * 4 + 1] = background[1];
    data[index * 4 + 2] = background[2];
    data[index * 4 + 3] = 255;
  }
  return data;
}

function paintPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  color: readonly [number, number, number],
): void {
  const offset = (y * width + x) * 4;
  data[offset] = color[0];
  data[offset + 1] = color[1];
  data[offset + 2] = color[2];
  data[offset + 3] = 255;
}

describe('chart color mode detection', () => {
  it('treats a beige paper chart with dark symbols as monochrome', () => {
    const width = 40;
    const height = 40;
    const data = createPixels(width, height, [242, 230, 208]);
    for (let y = 4; y < 36; y += 1) {
      paintPixel(data, width, y, 6, [25, 25, 25]);
      paintPixel(data, width, y, 12, [25, 25, 25]);
      paintPixel(data, width, y, 18, [25, 25, 25]);
      paintPixel(data, width, y, 24, [25, 25, 25]);
      paintPixel(data, width, y, 30, [25, 25, 25]);
    }
    expect(classifyChartColorMode(data, width, height)).toBe('monochrome');
  });

  it('classifies charts with enough saturated color pixels as colored', () => {
    const width = 40;
    const height = 40;
    const data = createPixels(width, height, [242, 230, 208]);
    for (let y = 0; y < 12; y += 1) {
      for (let x = 0; x < 40; x += 1) {
        paintPixel(data, width, x, y, x % 2 === 0 ? [244, 162, 97] : [86, 180, 233]);
      }
    }
    expect(classifyChartColorMode(data, width, height)).toBe('colored');
  });

  it('ignores small colored spots and transparent pixels', () => {
    const width = 40;
    const height = 40;
    const data = createPixels(width, height, [242, 230, 208]);
    paintPixel(data, width, 1, 1, [244, 162, 97]);
    paintPixel(data, width, 2, 2, [86, 180, 233]);
    expect(classifyChartColorMode(data, width, height)).toBe('monochrome');
    const transparent = createPixels(10, 10, [244, 162, 97]);
    for (let index = 0; index < 100; index += 1) transparent[index * 4 + 3] = 0;
    expect(classifyChartColorMode(transparent, 10, 10)).toBe('monochrome');
  });
});
