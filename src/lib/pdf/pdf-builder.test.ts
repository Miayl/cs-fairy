import { unzlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildPdfFromImagePages, buildPdfFromPages, compressPdfImageRgb } from './pdf-builder';

function decodeAscii(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function decodeLatin1(bytes: Uint8Array): string {
  let result = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    result += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return result;
}

function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff;
  }
  return bytes;
}

function getContentStream(bytes: Uint8Array, pageIndex: number): Uint8Array {
  const text = decodeLatin1(bytes);
  let pageStart = -1;
  for (let index = 0; index <= pageIndex; index += 1) {
    pageStart = text.indexOf('/Type /Page /Parent 2 0 R', pageStart + 1);
  }
  if (pageStart < 0) throw new Error('Page not found');
  const pageEnd = text.indexOf('endobj', pageStart);
  const pageDictionary = text.slice(pageStart, pageEnd);
  const contentMatch = /\/Contents (\d+) 0 R/.exec(pageDictionary);
  if (!contentMatch) throw new Error('Content reference not found');
  const objectHeader = `\n${contentMatch[1]} 0 obj\n`;
  const objectStart = text.indexOf(objectHeader);
  if (objectStart < 0) throw new Error('Content object not found');
  const dictionaryEnd = text.indexOf('>>\nstream\n', objectStart);
  const dictionary = text.slice(objectStart, dictionaryEnd);
  const streamStart = dictionaryEnd + '>>\nstream\n'.length;
  const streamEnd = text.indexOf('\nendstream', streamStart);
  const streamBytes = latin1Bytes(text.slice(streamStart, streamEnd));
  return dictionary.includes('/Filter /FlateDecode') ? unzlibSync(streamBytes) : streamBytes;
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

  it('accepts precompressed RGB data', () => {
    const rgb = new Uint8Array([10, 20, 30, 40, 50, 60]);
    const compressedRgb = compressPdfImageRgb(rgb);
    const bytes = buildPdfFromImagePages([
      {
        ...createPage(2, 1),
        rgb: undefined,
        compressedRgb,
      },
    ]);
    const imageDictionary = indexOfBytes(bytes, '/ColorSpace /DeviceRGB');
    const imageStreamStart = indexOfBytes(bytes.slice(imageDictionary), 'stream\n');
    const streamStart = imageDictionary + imageStreamStart + 'stream\n'.length;
    const streamEnd = indexOfBytes(bytes.slice(streamStart), '\nendstream') + streamStart;
    expect(new Uint8Array(unzlibSync(bytes.slice(streamStart, streamEnd)))).toEqual(rgb);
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

describe('buildPdfFromPages', () => {
  it('writes vector pages with compressed content, fonts and deduplicated images', () => {
    const image = { width: 1, height: 1, rgb: new Uint8Array([255, 0, 0]) };
    const bytes = buildPdfFromPages([
      {
        pageWidth: 200,
        pageHeight: 100,
        content: '1 0 0 rg\n10 20 m 30 40 l S\n',
        images: [{ name: 'Im0', key: 'shared-icon', image }],
      },
      {
        pageWidth: 100,
        pageHeight: 200,
        content: 'q 1 0 0 1 0 0 cm /Im0 Do Q',
        images: [{ name: 'Im0', key: 'shared-icon', image }],
      },
    ]);
    const text = decodeLatin1(bytes);

    expect(decodeAscii(bytes.subarray(0, 8))).toBe('%PDF-1.4');
    expect(text).toContain('/Count 2');
    expect(text).toContain('/MediaBox [0 0 200 100]');
    expect(text).toContain('/MediaBox [0 0 100 200]');
    expect(text).toContain('/BaseFont /Helvetica');
    expect(text).toContain('/BaseFont /Helvetica-Bold');
    expect(text).toContain('/Encoding /WinAnsiEncoding');
    expect(text).toContain('/XObject << /Im0');
    expect(text.match(/\/Subtype \/Image/g)).toHaveLength(1);
    expect(decodeAscii(getContentStream(bytes, 0))).toBe('1 0 0 rg\n10 20 m 30 40 l S\n');
    expect(decodeAscii(getContentStream(bytes, 1))).toBe('q 1 0 0 1 0 0 cm /Im0 Do Q');
  });

  it('rejects invalid vector pages and image resources', () => {
    expect(() => buildPdfFromPages([{ pageWidth: 0, pageHeight: 100, content: '' }])).toThrow(
      'Invalid PDF page dimensions.',
    );
    expect(() =>
      buildPdfFromPages([
        {
          pageWidth: 100,
          pageHeight: 100,
          content: '',
          images: [
            { name: 'Im0', image: { width: 1, height: 1, compressedRgb: new Uint8Array() } },
          ],
        },
      ]),
    ).toThrow('Invalid PDF image dimensions or pixel data.');
    expect(() =>
      buildPdfFromPages([
        {
          pageWidth: 100,
          pageHeight: 100,
          content: '',
          images: [
            {
              name: 'Im0',
              image: { width: 1, height: 1, rgb: new Uint8Array([1, 2, 3]) },
            },
            {
              name: 'Im0',
              image: { width: 1, height: 1, rgb: new Uint8Array([4, 5, 6]) },
            },
          ],
        },
      ]),
    ).toThrow('Invalid or duplicate PDF image resource name.');
  });
});
