import { zlibSync } from 'fflate';

export interface PdfImagePage {
  imageWidth: number;
  imageHeight: number;
  rgb: Uint8Array;
  pageWidth: number;
  pageHeight: number;
}

export interface BuildPdfOptions {
  title?: string;
  producer?: string;
  now?: Date;
}

const encoder = new TextEncoder();

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/\.?0+$/, '');
}

function pdfTextString(value: string): string {
  let hex = 'FEFF';
  for (let index = 0; index < value.length; index += 1) {
    hex += value.charCodeAt(index).toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

function pdfDate(date: Date): string {
  const iso = date.toISOString();
  return `D:${iso.replace(/[-:T]/g, '').replace(/\.\d{3}Z$/, 'Z')}`;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function ascii(value: string): Uint8Array {
  return encoder.encode(value);
}

function streamObject(dictionary: string, data: Uint8Array): Uint8Array {
  return concatBytes([
    ascii(`${dictionary} /Length ${data.byteLength} >>\nstream\n`),
    data,
    ascii('\nendstream'),
  ]);
}

export function buildPdfFromImagePages(
  pages: readonly PdfImagePage[],
  options: BuildPdfOptions = {},
): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build a PDF without pages.');
  }

  const pageCount = pages.length;
  const firstPageObject = 4;
  const objects: Uint8Array[] = new Array(3 + pageCount * 3);
  const pageObjectNumbers: number[] = [];

  objects[0] = ascii('<< /Type /Catalog /Pages 2 0 R >>');
  objects[2] = ascii(
    `<< /Title ${pdfTextString(options.title ?? 'Cross Stitch Chart')} /Producer ${pdfTextString(
      options.producer ?? 'Cross Stitch Fairy',
    )} /CreationDate (${pdfDate(options.now ?? new Date())}) >>`,
  );

  for (const [index, page] of pages.entries()) {
    if (
      page.imageWidth <= 0 ||
      page.imageHeight <= 0 ||
      page.pageWidth <= 0 ||
      page.pageHeight <= 0 ||
      page.rgb.byteLength !== page.imageWidth * page.imageHeight * 3
    ) {
      throw new Error('Invalid PDF image page dimensions or pixel data.');
    }
    const pageObject = firstPageObject + index * 3;
    const contentObject = pageObject + 1;
    const imageObject = pageObject + 2;
    pageObjectNumbers.push(pageObject);

    const compressed = zlibSync(page.rgb, { level: 6 });
    const content = ascii(
      `q\n${formatNumber(page.pageWidth)} 0 0 ${formatNumber(
        page.pageHeight,
      )} 0 0 cm\n/Im0 Do\nQ\n`,
    );
    objects[pageObject - 1] = ascii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${formatNumber(
        page.pageWidth,
      )} ${formatNumber(page.pageHeight)}] /Resources << /XObject << /Im0 ${imageObject} 0 R >> >> /Contents ${contentObject} 0 R >>`,
    );
    objects[contentObject - 1] = streamObject(`<<`, content);
    objects[imageObject - 1] = streamObject(
      `<< /Type /XObject /Subtype /Image /Width ${page.imageWidth} /Height ${
        page.imageHeight
      } /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
      compressed,
    );
  }

  objects[1] = ascii(
    `<< /Type /Pages /Kids [${pageObjectNumbers
      .map((number) => `${number} 0 R`)
      .join(' ')}] /Count ${pageCount} >>`,
  );

  const chunks: Uint8Array[] = [ascii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
  let offset = chunks[0]?.byteLength ?? 0;
  const objectOffsets: number[] = [];

  for (const [index, body] of objects.entries()) {
    const objectNumber = index + 1;
    objectOffsets.push(offset);
    const header = ascii(`${objectNumber} 0 obj\n`);
    const footer = ascii('\nendobj\n');
    chunks.push(header, body, footer);
    offset += header.byteLength + body.byteLength + footer.byteLength;
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const objectOffset of objectOffsets) {
    xref += `${String(objectOffset).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(ascii(xref));

  return concatBytes(chunks);
}
