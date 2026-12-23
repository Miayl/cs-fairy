import { describe, expect, it } from 'vitest';
import { detectGridSizeFromImageData } from './grid-detection';

function createGridImage(
  columns: number,
  rows: number,
  cellSize: number,
  withSymbols: boolean,
): { width: number; height: number; data: Uint8ClampedArray } {
  const width = columns * cellSize + 1;
  const height = rows * cellSize + 1;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = 242;
    data[index * 4 + 1] = 238;
    data[index * 4 + 2] = 225;
    data[index * 4 + 3] = 255;
  }
  const setDark = (x: number, y: number, value = 35): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = (y * width + x) * 4;
    data[offset] = value;
    data[offset + 1] = value;
    data[offset + 2] = value;
  };

  for (let column = 0; column <= columns; column += 1) {
    const x = column * cellSize;
    for (let y = 0; y < height; y += 1) {
      setDark(x, y);
      if (x + 1 < width) setDark(x + 1, y);
    }
  }
  for (let row = 0; row <= rows; row += 1) {
    const y = row * cellSize;
    for (let x = 0; x < width; x += 1) {
      setDark(x, y);
      if (y + 1 < height) setDark(x, y + 1);
    }
  }
  if (withSymbols) {
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const cx = column * cellSize + Math.floor(cellSize / 2);
        const cy = row * cellSize + Math.floor(cellSize / 2);
        const variant = (row * 3 + column * 5) % 4;
        for (let delta = -4; delta <= 4; delta += 1) {
          if (variant === 0 || variant === 1) setDark(cx + delta, cy + delta, 65);
          if (variant === 0 || variant === 2) setDark(cx + delta, cy - delta, 65);
          if (variant === 3) setDark(cx + delta, cy, 65);
        }
      }
    }
  }
  return { width, height, data };
}

describe('grid size detection', () => {
  it('detects columns and rows of a rectified grid with symbols', () => {
    const image = createGridImage(20, 15, 20, true);
    const suggestion = detectGridSizeFromImageData(image.data, image.width, image.height);
    expect(suggestion).not.toBeNull();
    expect(suggestion).toMatchObject({ columns: 20, rows: 15 });
  });

  it('detects non-square grids with different cell sizes', () => {
    const image = createGridImage(32, 12, 18, false);
    const suggestion = detectGridSizeFromImageData(image.data, image.width, image.height);
    expect(suggestion).not.toBeNull();
    expect(suggestion).toMatchObject({ columns: 32, rows: 12 });
  });

  it('returns null for images without a regular grid', () => {
    const width = 200;
    const height = 160;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < width * height; index += 1) {
      data[index * 4] = 236;
      data[index * 4 + 1] = 230;
      data[index * 4 + 2] = 215;
      data[index * 4 + 3] = 255;
    }
    const fillRect = (x: number, y: number, w: number, h: number, value: number) => {
      for (let py = y; py < y + h && py < height; py += 1) {
        for (let px = x; px < x + w && px < width; px += 1) {
          const offset = (py * width + px) * 4;
          data[offset] = value;
          data[offset + 1] = value;
          data[offset + 2] = value;
        }
      }
    };
    fillRect(30, 25, 60, 55, 40);
    fillRect(120, 30, 50, 80, 30);
    fillRect(70, 100, 80, 40, 50);
    const suggestion = detectGridSizeFromImageData(data, width, height);
    expect(suggestion).toBeNull();
  });
});
