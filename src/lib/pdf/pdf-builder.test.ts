import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildPdfFromImagePages } from './pdf-builder';

function decodeAscii(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function createPage(width = 2, height = 2) {
  return {
    imageWidth: width,
    imageHeight: height,
    rgb: new Uint8Array(width * height * 3).fill(128),
    pageWidth: 595.28,
    pageHeight: 841.89,
  };
}

function indexOfBytes(haystack: Uint8Array, needle: string): number {
  const target = new TextEncoder().encode(needle);
  for (let index = 0; index <= haystack.length - target.length; index += 1) {
    let matched = true;
    for (let offset = 0; offset < target.length; offset += 1) {
      if (haystack[index + offset] !== target[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return index;
  }
  return -1;
}

describe('buildPdfFromImagePages', () => {
  it('builds a valid PDF skeleton with one image per page', () => {
    const bytes = buildPdfFromImagePages([createPage(), createPage(1, 3)], {
      title: 'Testprojekt – chart.svg',
      producer: 'Cross Stitch Fairy',
      now: new Date('2026-01-02T03:04:05.000Z'),
    });
    const text = decodeAscii(bytes);

    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/Type /Catalog /Pages 2 0 R');
    expect(text).toContain('/Count 2');
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(text).toContain('/Width 2 /Height 2');
    expect(text).toContain('/Width 1 /Height 3');
    expect(text).toContain('/Filter /FlateDecode');
    expect(text).toContain('/CreationDate (D:20260102030405Z)');
    expect(text).toContain(
      '/Title <FEFF005400650073007400700072006F006A0065006B007400202013002000630068006100720074002E007300760067>',
    );
    expect(text.endsWith('%%EOF\n')).toBe(true);

    const xrefIndex = indexOfBytes(bytes, 'xref\n');
    expect(xrefIndex).toBeGreaterThan(0);
    const tail = decodeAscii(bytes.slice(xrefIndex));
    const startxrefMatch = /startxref\n(\d+)\n%%EOF/.exec(tail);
    expect(startxrefMatch).not.toBeNull();
    expect(Number(startxrefMatch?.[1])).toBe(xrefIndex);
  });

  it('compresses pixel streams losslessly with zlib', () => {
    const page = createPage(2, 1);
    page.rgb = new Uint8Array([255, 0, 0, 0, 255, 0]);
    const bytes = buildPdfFromImagePages([page]);
    const imageDictionary = indexOfBytes(bytes, '/ColorSpace /DeviceRGB');
    const streamStart = indexOfBytes(bytes, 'stream\n') + 'stream\n'.length;
    const imageStreamStart = indexOfBytes(bytes.slice(imageDictionary), 'stream\n');
    expect(imageDictionary).toBeGreaterThan(0);
    expect(streamStart).toBeGreaterThan('stream\n'.length - 1);
    expect(imageStreamStart).toBeGreaterThan(0);
    const actualStart = imageDictionary + imageStreamStart + 'stream\n'.length;
    const streamEnd = indexOfBytes(bytes.slice(actualStart), '\nendstream') + actualStart;
    expect(streamEnd).toBeGreaterThan(actualStart);
    const streamBytes = bytes.slice(actualStart, streamEnd);
    expect(new Uint8Array(unzlibSync(streamBytes))).toEqual(page.rgb);
  });

  it('rejects empty documents and invalid image data', () => {
    expect(() => buildPdfFromImagePages([])).toThrow('Cannot build a PDF without pages.');
    expect(() =>
      buildPdfFromImagePages([
        {
          ...createPage(),
          rgb: new Uint8Array(2),
        },
      ]),
    ).toThrow('Invalid PDF image page dimensions or pixel data.');
  });
});
