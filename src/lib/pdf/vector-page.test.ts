import { describe, expect, it } from 'vitest';
import { STITCH_SYMBOLS } from '../symbols/stitch-symbols';
import {
  encodePdfHexText,
  encodeWinAnsi,
  fitPdfText,
  measurePdfTextWidth,
  svgPathToPdf,
  VectorPageBuilder,
} from './vector-page';

describe('svgPathToPdf', () => {
  it('converts absolute move, line, horizontal and vertical commands', () => {
    expect(svgPathToPdf('M12.97 51.03V12.97H51.03V51.03Z')).toBe(
      '12.97 51.03 m 12.97 12.97 l 51.03 12.97 l 51.03 51.03 l h',
    );
  });

  it('converts quadratic and relative commands to PDF path operators', () => {
    expect(svgPathToPdf('M0 0Q3 0 3 3Z')).toBe('0 0 m 2 0 3 1 3 3 c h');
    expect(svgPathToPdf('M10 10h5v5l-5 5z')).toBe('10 10 m 15 10 l 15 15 l 10 20 l h');
  });

  it('parses every built-in stitch symbol path', () => {
    expect(STITCH_SYMBOLS.length).toBeGreaterThan(0);
    for (const symbol of STITCH_SYMBOLS) {
      const converted = svgPathToPdf(symbol.path);
      expect(converted, symbol.id).not.toBeNull();
      expect(converted?.length ?? 0, symbol.id).toBeGreaterThan(0);
    }
  });

  it('returns null for malformed or unsupported paths', () => {
    expect(svgPathToPdf('M0 0A1 1 0 0 0 2 2')).toBeNull();
    expect(svgPathToPdf('M0 0L')).toBeNull();
    expect(svgPathToPdf('0 0L1 1')).toBeNull();
  });
});

describe('PDF text encoding and measurement', () => {
  it('encodes WinAnsi text and rejects unsupported characters', () => {
    expect(encodePdfHexText('Fäden · 3')).toBe('<46E464656E20B72033>');
    expect(Array.from(encodeWinAnsi('Legende …') ?? [])).toEqual([
      76, 101, 103, 101, 110, 100, 101, 32, 0x85,
    ]);
    expect(encodePdfHexText('Cross ✨')).toBeNull();
  });

  it('measures Helvetica text and truncates with an ellipsis', () => {
    expect(measurePdfTextWidth('A', 10, true)).toBeCloseTo(7.22, 5);
    expect(fitPdfText('Test', 1000, 9)).toBe('Test');
    const fitted = fitPdfText('Sehr langer Garnname', 30, 9, true);
    expect(fitted.endsWith('…')).toBe(true);
    expect(measurePdfTextWidth(fitted, 9, true)).toBeLessThanOrEqual(30);
  });
});

describe('VectorPageBuilder', () => {
  it('builds vector paths, clipped shapes, images and text in PDF coordinates', () => {
    const page = new VectorPageBuilder(200, 100);
    page.line(10, 20, 30, 40, '#000000', 1);
    page.fillRect(10, 20, 30, 40, '#ffffff');
    page.strokeRect(10, 20, 30, 40, '#9ca3af', 0.5);
    page.save();
    page.clipPolygon([
      [10, 20],
      [40, 20],
      [10, 60],
    ]);
    page.fillSymbolPath('0 0 m 64 64 l 0 64 l h', 50, 50, 64, '#111111');
    page.restore();
    const image = { width: 2, height: 1, compressedRgb: new Uint8Array([1, 2, 3]) };
    const name = page.addImage('icon-a', image);
    expect(page.addImage('icon-a', image)).toBe(name);
    page.drawImageContain(name, 2, 1, 100, 20, 40, 40);
    expect(
      page.drawText('Legende', 10, 10, 12, {
        bold: true,
        color: '#111111',
        align: 'center',
      }),
    ).toBe(true);
    expect(page.drawText('Cross ✨', 10, 10, 12, { color: '#111111' })).toBe(false);

    const built = page.build();
    expect(built.pageWidth).toBe(200);
    expect(built.pageHeight).toBe(100);
    expect(built.images).toHaveLength(1);
    expect(built.images?.[0]).toMatchObject({ name: 'Im0', key: 'icon-a' });
    expect(typeof built.content).toBe('string');
    const content = String(built.content);
    const compact = content.replace(/\s+/g, ' ');
    expect(compact).toContain('0 0 200 100 re');
    expect(compact).toContain('10 80 m 30 60 l');
    expect(compact).toContain('10 40 30 40 re');
    expect(compact).toContain('10 80 m 40 80 l 10 40 l h W n');
    expect(content).toContain('1 0 0 -1 18 82 cm');
    expect(content).toContain('40 0 0 20 100 50 cm');
    expect(content).toContain('/Im0 Do');
    expect(content).toContain('BT');
    expect(content).toContain('/F2 12 Tf');
    expect(content).toContain('1 0 0 1 -14.67 90 Tm');
    expect(content).toContain('<4C6567656E6465> Tj');
    expect(content).not.toContain('✨');
  });
});
