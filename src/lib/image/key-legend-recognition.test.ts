import { describe, expect, it } from 'vitest';
import {
  detectSymbolBoxes,
  estimateSkewAngleDegrees,
  extractNumbersFromOcrText,
  type KeyLegendOcrWord,
  parseKeyLegendRows,
} from './key-legend-recognition';

function word(text: string, x0: number, y0: number, x1: number, y1: number): KeyLegendOcrWord {
  return { text, confidence: 90, bbox: { x0, y0, x1, y1 } };
}

describe('key legend OCR parsing', () => {
  it('extracts numbers from OCR tokens and common confusable glyphs', () => {
    expect(extractNumbersFromOcrText('310')).toEqual(['310']);
    expect(extractNumbersFromOcrText('31O')).toEqual(['310']);
    expect(extractNumbersFromOcrText('310+379')).toEqual(['310', '379']);
    expect(extractNumbersFromOcrText('DMC 5200')).toEqual(['5200']);
    expect(extractNumbersFromOcrText('abc')).toEqual([]);
  });

  it('parses single and blend number rows from OCR words', () => {
    const rows = parseKeyLegendRows(
      [
        word('310', 300, 85, 370, 110),
        word('379', 300, 145, 370, 170),
        word('310', 260, 205, 330, 230),
        word('379', 340, 206, 410, 231),
        word('12', 50, 80, 80, 105),
      ],
      800,
      480,
      'left',
    );
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => [row.number, row.number2])).toEqual([
      ['310', undefined],
      ['379', undefined],
      ['310', '379'],
    ]);
    expect(rows[0]?.confidence).toBeCloseTo(0.9);
    expect(rows[0]?.bandTop).toBeLessThan(85);
    expect(rows[0]?.bandBottom).toBeGreaterThan(110);
  });

  it('ignores digit-like OCR tokens on the symbol side', () => {
    const rows = parseKeyLegendRows(
      [word('22', 500, 80, 540, 105), word('310', 110, 84, 190, 109)],
      800,
      300,
      'right',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.number).toBe('310');
  });

  it('estimates a slight rotation of long horizontal lines', () => {
    const width = 400;
    const height = 200;
    const mask = new Uint8Array(width * height);
    const radians = (3 * Math.PI) / 180;
    const slope = Math.tan(radians);
    for (const baseY of [40, 100, 160]) {
      for (let x = 20; x < width - 20; x += 1) {
        const y = Math.round(baseY + (x - width / 2) * slope);
        for (let thickness = -1; thickness <= 1; thickness += 1) {
          const targetY = y + thickness;
          if (targetY >= 0 && targetY < height) mask[targetY * width + x] = 1;
        }
      }
    }
    const angle = estimateSkewAngleDegrees(mask, width, height, 8, 0.2);
    expect(Math.abs(angle - 3)).toBeLessThanOrEqual(0.3);
  });

  it('detects small rectangular symbol boxes in a dark mask', () => {
    const width = 420;
    const height = 320;
    const mask = new Uint8Array(width * height);
    const drawBox = (left: number, top: number, size: number, thickness = 3): void => {
      for (let offset = 0; offset < thickness; offset += 1) {
        for (let x = left; x < left + size; x += 1) {
          mask[(top + offset) * width + x] = 1;
          mask[(top + size - 1 - offset) * width + x] = 1;
        }
        for (let y = top; y < top + size; y += 1) {
          mask[y * width + left + offset] = 1;
          mask[y * width + left + size - 1 - offset] = 1;
        }
      }
    };
    for (const [left, top] of [
      [40, 40],
      [150, 42],
      [40, 130],
      [150, 132],
    ] as const) {
      drawBox(left, top, 42);
    }
    const boxes = detectSymbolBoxes(mask, width, height);
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(38);
      expect(box.width).toBeLessThanOrEqual(46);
      expect(box.height).toBeGreaterThanOrEqual(38);
      expect(box.height).toBeLessThanOrEqual(46);
    }
  });

  it('keeps the larger repeated symbol boxes when text-like rectangles dominate', () => {
    const width = 520;
    const height = 360;
    const mask = new Uint8Array(width * height);
    const drawBox = (
      left: number,
      top: number,
      boxWidth: number,
      boxHeight: number,
      thickness = 3,
    ): void => {
      for (let offset = 0; offset < thickness; offset += 1) {
        for (let x = left; x < left + boxWidth; x += 1) {
          mask[(top + offset) * width + x] = 1;
          mask[(top + boxHeight - 1 - offset) * width + x] = 1;
        }
        for (let y = top; y < top + boxHeight; y += 1) {
          mask[y * width + left + offset] = 1;
          mask[y * width + left + boxWidth - 1 - offset] = 1;
        }
      }
    };
    for (const [left, top] of [
      [40, 30],
      [220, 30],
      [40, 110],
      [220, 110],
      [40, 190],
      [220, 190],
    ] as const) {
      drawBox(left, top, 44, 44);
    }
    // Many smaller boxes simulate closed loops inside digits.
    for (let row = 0; row < 4; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        drawBox(280 + column * 36, 20 + row * 70, 18, 22, 2);
      }
    }
    const boxes = detectSymbolBoxes(mask, width, height);
    expect(boxes).toHaveLength(6);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(40);
      expect(box.width).toBeLessThanOrEqual(48);
      expect(box.height).toBeGreaterThanOrEqual(40);
      expect(box.height).toBeLessThanOrEqual(48);
    }
  });
});
