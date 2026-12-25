import { describe, expect, it } from 'vitest';
import {
  colorDistance,
  colorsMatch,
  cosineSimilarity,
  extractCellFeatures,
  findSymbolCandidates,
  findSymbolCandidatesForReferences,
  SYMBOL_FEATURE_SIZE,
} from './symbol-recognition';

function createSymbolChart(): { width: number; height: number; data: Uint8ClampedArray } {
  const cellSize = 24;
  const columns = 5;
  const rows = 3;
  const width = columns * cellSize;
  const height = rows * cellSize;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = 244;
    data[index * 4 + 1] = 240;
    data[index * 4 + 2] = 228;
    data[index * 4 + 3] = 255;
  }
  const setDark = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = (Math.round(y) * width + Math.round(x)) * 4;
    data[offset] = 25;
    data[offset + 1] = 25;
    data[offset + 2] = 25;
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const cx = column * cellSize + cellSize / 2;
      const cy = row * cellSize + cellSize / 2;
      const kind = (row * columns + column) % 4;
      if (kind === 0) {
        for (let delta = -5; delta <= 5; delta += 1) {
          setDark(cx + delta, cy + delta);
          setDark(cx + delta, cy - delta);
        }
      } else if (kind === 1) {
        for (let angle = 0; angle < Math.PI * 2; angle += 0.15) {
          setDark(cx + Math.cos(angle) * 5, cy + Math.sin(angle) * 5);
        }
      } else if (kind === 2) {
        for (let delta = -5; delta <= 5; delta += 1) setDark(cx + delta, cy);
      } else {
        for (let delta = 0; delta <= 6; delta += 1) {
          setDark(cx - 4, cy + delta);
          setDark(cx + 4, cy + delta);
        }
        for (let delta = -4; delta <= 4; delta += 1) setDark(cx + delta, cy - 4);
      }
    }
  }
  return { width, height, data };
}

function createSplitSymbolChart(): { width: number; height: number; data: Uint8ClampedArray } {
  const cellSize = 32;
  const columns = 4;
  const width = columns * cellSize;
  const height = cellSize;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = 246;
    data[index * 4 + 1] = 242;
    data[index * 4 + 2] = 232;
    data[index * 4 + 3] = 255;
  }
  const setDark = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = (Math.round(y) * width + Math.round(x)) * 4;
    data[offset] = 28;
    data[offset + 1] = 28;
    data[offset + 2] = 28;
  };
  const drawRing = (cx: number, cy: number): void => {
    for (let angle = 0; angle < Math.PI * 2; angle += 0.12) {
      setDark(cx + Math.cos(angle) * 4.5, cy + Math.sin(angle) * 4.5);
    }
  };
  drawRing(0 * cellSize + 22, 9);
  drawRing(2 * cellSize + 22, 9);
  // Different symbols in the complementary bottom-left triangle only.
  for (let delta = -4; delta <= 4; delta += 1) {
    setDark(1 * cellSize + 10 + delta, 22);
    setDark(3 * cellSize + 10, 22 + delta);
  }
  return { width, height, data };
}

function createColoredSymbolChart(): { width: number; height: number; data: Uint8ClampedArray } {
  const cellSize = 32;
  const rows = 2;
  const columns = 4;
  const width = columns * cellSize;
  const height = rows * cellSize;
  const data = new Uint8ClampedArray(width * height * 4);
  const backgrounds: Array<[number, number, number]> = [
    [244, 162, 97],
    [240, 228, 66],
    [244, 162, 97],
    [86, 180, 233],
    [244, 162, 97],
    [244, 162, 97],
    [242, 230, 208],
    [242, 230, 208],
  ];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const background = backgrounds[row * columns + column] ?? [242, 230, 208];
      for (let y = row * cellSize; y < (row + 1) * cellSize; y += 1) {
        for (let x = column * cellSize; x < (column + 1) * cellSize; x += 1) {
          const offset = (y * width + x) * 4;
          data[offset] = background[0];
          data[offset + 1] = background[1];
          data[offset + 2] = background[2];
          data[offset + 3] = 255;
        }
      }
    }
  }
  const setDark = (x: number, y: number): void => {
    const clampedX = Math.max(0, Math.min(width - 1, Math.round(x)));
    const clampedY = Math.max(0, Math.min(height - 1, Math.round(y)));
    const offset = (clampedY * width + clampedX) * 4;
    data[offset] = 25;
    data[offset + 1] = 25;
    data[offset + 2] = 25;
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const cx = column * cellSize + cellSize / 2;
      const cy = row * cellSize + cellSize / 2;
      const isCircle = row === 1 && column === 1;
      if (isCircle) {
        for (let angle = 0; angle < Math.PI * 2; angle += 0.12) {
          setDark(cx + Math.cos(angle) * 6, cy + Math.sin(angle) * 6);
        }
      } else {
        for (let delta = -6; delta <= 6; delta += 1) {
          setDark(cx + delta, cy + delta);
          setDark(cx + delta, cy - delta);
        }
      }
    }
  }
  return { width, height, data };
}

describe('symbol recognition', () => {
  it('extracts normalized cell features and finds similar symbols', () => {
    const chart = createSymbolChart();
    const featureSet = extractCellFeatures(chart.data, chart.width, chart.height, 3, 5);
    expect(featureSet.features).toHaveLength(15);
    expect(featureSet.features[0]).toHaveLength(SYMBOL_FEATURE_SIZE * SYMBOL_FEATURE_SIZE);
    expect(
      cosineSimilarity(
        featureSet.features[0] ?? new Float32Array(),
        featureSet.features[0] ?? new Float32Array(),
      ),
    ).toBeCloseTo(1);

    const candidates = findSymbolCandidates(
      featureSet,
      { row: 0, column: 0 },
      0.8,
      new Set(['0:0']),
    );
    expect(candidates.map(({ row, column }) => `${row}:${column}`)).toEqual(['0:4', '1:3', '2:2']);
    for (const candidate of candidates) expect(candidate.similarity).toBeGreaterThan(0.8);

    const dismissed = new Set(['0:0', '0:4', '1:3']);
    const filtered = findSymbolCandidates(featureSet, { row: 0, column: 0 }, 0.8, dismissed);
    expect(filtered.map(({ row, column }) => `${row}:${column}`)).toEqual(['2:2']);
  });

  it('unions candidates from every reference cell and excludes the references', () => {
    const chart = createSymbolChart();
    const featureSet = extractCellFeatures(chart.data, chart.width, chart.height, 3, 5);
    const candidates = findSymbolCandidatesForReferences(
      featureSet,
      [
        { row: 0, column: 0 },
        { row: 0, column: 1 },
      ],
      0.99,
      new Set(),
    );
    expect(candidates.map(({ row, column }) => `${row}:${column}`).sort()).toEqual(
      ['0:4', '1:0', '1:3', '1:4', '2:2', '2:3'].sort(),
    );
    for (const candidate of candidates) expect(candidate.similarity).toBeGreaterThan(0.99);
  });

  it('honors the similarity threshold', () => {
    const chart = createSymbolChart();
    const featureSet = extractCellFeatures(chart.data, chart.width, chart.height, 3, 5);
    const strict = findSymbolCandidates(featureSet, { row: 0, column: 0 }, 1.01, new Set(['0:0']));
    expect(strict).toHaveLength(0);
  });

  it('includes cell background color when matching colored chart candidates', () => {
    const chart = createColoredSymbolChart();
    const plain = extractCellFeatures(chart.data, chart.width, chart.height, 2, 4);
    const colored = extractCellFeatures(
      chart.data,
      chart.width,
      chart.height,
      2,
      4,
      SYMBOL_FEATURE_SIZE,
      true,
    );
    expect(plain.colorFeatures).toEqual([]);
    expect(colored.colorFeatures).toHaveLength(8);
    expect(colored.colorFeatures[0]).toEqual(new Float32Array([244 / 255, 162 / 255, 97 / 255]));
    expect(
      colorDistance(
        colored.colorFeatures[0] ?? new Float32Array(),
        colored.colorFeatures[2] ?? new Float32Array(),
      ),
    ).toBeLessThan(0.01);
    expect(
      colorDistance(
        colored.colorFeatures[0] ?? new Float32Array(),
        colored.colorFeatures[1] ?? new Float32Array(),
      ),
    ).toBeGreaterThan(0.02);

    const withoutColor = findSymbolCandidates(
      colored,
      { row: 0, column: 0 },
      0.8,
      new Set(['0:0']),
    );
    expect(withoutColor.map(({ row, column }) => `${row}:${column}`)).toContain('0:1');

    const withColor = findSymbolCandidates(
      colored,
      { row: 0, column: 0 },
      0.8,
      new Set(['0:0']),
      true,
    );
    expect(withColor.map(({ row, column }) => `${row}:${column}`)).toEqual(['0:2', '1:0']);
    const plainCandidates = findSymbolCandidatesForReferences(
      plain,
      [{ row: 0, column: 0 }],
      0.8,
      new Set(['0:0']),
      true,
    );
    expect(plainCandidates.map(({ row, column }) => `${row}:${column}`)).toContain('0:1');
  });

  it('matches shaded colored cells while separating similar hues', () => {
    const width = 128;
    const height = 32;
    const cellSize = 32;
    const data = new Uint8ClampedArray(width * height * 4);
    const backgrounds: Array<[number, number, number]> = [
      [240, 228, 66],
      [196, 182, 42],
      [255, 246, 128],
      [244, 162, 97],
    ];
    for (let column = 0; column < 4; column += 1) {
      const background = backgrounds[column] ?? [240, 228, 66];
      for (let y = 0; y < height; y += 1) {
        for (let x = column * cellSize; x < (column + 1) * cellSize; x += 1) {
          const offset = (y * width + x) * 4;
          data[offset] = background[0];
          data[offset + 1] = background[1];
          data[offset + 2] = background[2];
          data[offset + 3] = 255;
        }
      }
    }
    const setSymbolPixel = (x: number, y: number): void => {
      const clampedX = Math.max(0, Math.min(width - 1, Math.round(x)));
      const clampedY = Math.max(0, Math.min(height - 1, Math.round(y)));
      const offset = (clampedY * width + clampedX) * 4;
      data[offset] = 25;
      data[offset + 1] = 25;
      data[offset + 2] = 25;
    };
    for (let column = 0; column < 4; column += 1) {
      const cx = column * cellSize + cellSize / 2;
      const cy = cellSize / 2;
      for (let delta = -6; delta <= 6; delta += 1) {
        setSymbolPixel(cx + delta, cy + delta);
        setSymbolPixel(cx + delta, cy - delta);
      }
    }

    const featureSet = extractCellFeatures(data, width, height, 1, 4, SYMBOL_FEATURE_SIZE, true);
    const yellow = featureSet.colorFeatures[0] ?? new Float32Array();
    const shadedYellow = featureSet.colorFeatures[1] ?? new Float32Array();
    const brightYellow = featureSet.colorFeatures[2] ?? new Float32Array();
    const orange = featureSet.colorFeatures[3] ?? new Float32Array();
    expect(colorsMatch(yellow, shadedYellow)).toBe(true);
    expect(colorsMatch(yellow, brightYellow)).toBe(true);
    expect(colorsMatch(yellow, orange)).toBe(false);
    expect(colorsMatch(new Float32Array([0.5, 0.5, 0.5]), new Float32Array([0.9, 0.9, 0.9]))).toBe(
      false,
    );

    const candidates = findSymbolCandidates(
      featureSet,
      { row: 0, column: 0 },
      0.8,
      new Set(['0:0']),
      true,
    );
    expect(candidates.map(({ column }) => column)).toEqual([1, 2]);
  });

  it('extracts triangle features and finds candidates in the same cell part', () => {
    const chart = createSplitSymbolChart();
    const featureSet = extractCellFeatures(chart.data, chart.width, chart.height, 1, 4);
    for (const part of ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const) {
      expect(featureSet.partFeatures[part]).toHaveLength(4);
      expect(featureSet.partFeatures[part][0]).toHaveLength(
        SYMBOL_FEATURE_SIZE * SYMBOL_FEATURE_SIZE,
      );
    }

    const candidates = findSymbolCandidates(
      featureSet,
      { row: 0, column: 0, part: 'topRight' },
      0.8,
      new Set(['0:0:topRight']),
    );
    expect(candidates.map(({ row, column, part }) => `${row}:${column}:${part}`)).toEqual([
      '0:2:topRight',
    ]);
    expect(candidates[0]?.similarity).toBeGreaterThan(0.95);

    const blockedBase = findSymbolCandidates(
      featureSet,
      { row: 0, column: 0, part: 'topRight' },
      0.8,
      new Set(['0:0:topRight', '0:2']),
    );
    expect(blockedBase).toHaveLength(0);
  });
});
