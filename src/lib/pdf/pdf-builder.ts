import { zlibSync } from 'fflate';

export interface PdfImagePage {
  imageWidth: number;
  imageHeight: number;
  rgb?: Uint8Array;
  compressedRgb?: Uint8Array;
  pageWidth: number;
  pageHeight: number;
}

export interface PdfRasterImage {
  width: number;
  height: number;
  rgb?: Uint8Array;
  compressedRgb?: Uint8Array;
}

export interface PdfImageResource {
  name: string;
  key?: string;
  image: PdfRasterImage;
}

export interface PdfVectorPage {
  pageWidth: number;
  pageHeight: number;
  content: string | Uint8Array;
  images?: readonly PdfImageResource[];
}

export type PdfPage = PdfImagePage | PdfVectorPage;

export function compressPdfImageRgb(rgb: Uint8Array): Uint8Array {
  return zlibSync(rgb, { level: 6 });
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

function isPdfVectorPage(page: PdfPage): page is PdfVectorPage {
  return 'content' in page;
}

function getCompressedImageData(image: {
  width: number;
  height: number;
  rgb?: Uint8Array;
  compressedRgb?: Uint8Array;
}): Uint8Array | null {
  if (
    !Number.isFinite(image.width) ||
    !Number.isFinite(image.height) ||
    image.width <= 0 ||
    image.height <= 0
  ) {
    return null;
  }
  if (image.compressedRgb !== undefined) {
    return image.compressedRgb.byteLength > 0 ? image.compressedRgb : null;
  }
  if (
    image.rgb &&
    image.rgb.byteLength === image.width * image.height * 3 &&
    image.rgb.byteLength > 0
  ) {
    return compressPdfImageRgb(image.rgb);
  }
  return null;
}

interface NormalizedImage {
  image: PdfRasterImage;
  compressed: Uint8Array;
}

interface NormalizedPage {
  pageWidth: number;
  pageHeight: number;
  content: Uint8Array;
  compressContent: boolean;
  includeFonts: boolean;
  images: { name: string; imageIndex: number }[];
}

export function buildPdfFromPages(
  pages: readonly PdfPage[],
  options: BuildPdfOptions = {},
): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build a PDF without pages.');
  }

  const images: NormalizedImage[] = [];
  const keyedImages = new Map<string, number>();
  const identityImages = new Map<PdfRasterImage, number>();
  const normalizedPages: NormalizedPage[] = [];

  const registerImage = (resource: PdfImageResource | PdfRasterImage): number => {
    const isResource = 'image' in resource;
    const image = isResource ? resource.image : resource;
    const key = isResource ? resource.key : undefined;
    if (key !== undefined) {
      const existing = keyedImages.get(key);
      if (existing !== undefined) return existing;
    } else {
      const existing = identityImages.get(image);
      if (existing !== undefined) return existing;
    }
    const compressed = getCompressedImageData(image);
    if (!compressed) {
      throw new Error('Invalid PDF image dimensions or pixel data.');
    }
    const index = images.length;
    images.push({ image, compressed });
    if (key !== undefined) keyedImages.set(key, index);
    else identityImages.set(image, index);
    return index;
  };

  for (const page of pages) {
    if (!isPdfVectorPage(page)) {
      if (
        !Number.isFinite(page.pageWidth) ||
        !Number.isFinite(page.pageHeight) ||
        page.pageWidth <= 0 ||
        page.pageHeight <= 0
      ) {
        throw new Error('Invalid PDF image page dimensions or pixel data.');
      }
      const compressed = getCompressedImageData({
        width: page.imageWidth,
        height: page.imageHeight,
        rgb: page.rgb,
        compressedRgb: page.compressedRgb,
      });
      if (!compressed) {
        throw new Error('Invalid PDF image page dimensions or pixel data.');
      }
      const imageIndex = registerImage({
        width: page.imageWidth,
        height: page.imageHeight,
        compressedRgb: compressed,
      });
      const content = ascii(
        `q\n${formatNumber(page.pageWidth)} 0 0 ${formatNumber(
          page.pageHeight,
        )} 0 0 cm\n/Im0 Do\nQ\n`,
      );
      normalizedPages.push({
        pageWidth: page.pageWidth,
        pageHeight: page.pageHeight,
        content,
        compressContent: false,
        includeFonts: false,
        images: [{ name: 'Im0', imageIndex }],
      });
      continue;
    }

    if (
      !Number.isFinite(page.pageWidth) ||
      !Number.isFinite(page.pageHeight) ||
      page.pageWidth <= 0 ||
      page.pageHeight <= 0
    ) {
      throw new Error('Invalid PDF page dimensions.');
    }
    const content = typeof page.content === 'string' ? ascii(page.content) : page.content;
    if (!(content instanceof Uint8Array)) {
      throw new Error('Invalid PDF page content.');
    }
    const resourceNames = new Set<string>();
    const pageImages: { name: string; imageIndex: number }[] = [];
    for (const resource of page.images ?? []) {
      if (!/^[A-Za-z0-9_.-]+$/.test(resource.name) || resourceNames.has(resource.name)) {
        throw new Error('Invalid or duplicate PDF image resource name.');
      }
      resourceNames.add(resource.name);
      pageImages.push({ name: resource.name, imageIndex: registerImage(resource) });
    }
    normalizedPages.push({
      pageWidth: page.pageWidth,
      pageHeight: page.pageHeight,
      content,
      compressContent: true,
      includeFonts: true,
      images: pageImages,
    });
  }

  const pageCount = normalizedPages.length;
  const firstPageObject = 4;
  const firstFontObject = firstPageObject + pageCount * 2;
  const hasFonts = normalizedPages.some((page) => page.includeFonts);
  const regularFontObject = firstFontObject;
  const boldFontObject = firstFontObject + 1;
  const firstImageObject = firstFontObject + (hasFonts ? 2 : 0);
  const objects: Uint8Array[] = new Array(
    firstPageObject - 1 + pageCount * 2 + (hasFonts ? 2 : 0) + images.length,
  );
  const pageObjectNumbers: number[] = [];
  const imageObjectNumber = (imageIndex: number) => firstImageObject + imageIndex;

  objects[0] = ascii('<< /Type /Catalog /Pages 2 0 R >>');
  objects[2] = ascii(
    `<< /Title ${pdfTextString(options.title ?? 'Cross Stitch Chart')} /Producer ${pdfTextString(
      options.producer ?? 'Cross Stitch Fairy',
    )} /CreationDate (${pdfDate(options.now ?? new Date())}) >>`,
  );

  if (hasFonts) {
    objects[regularFontObject - 1] = ascii(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    );
    objects[boldFontObject - 1] = ascii(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    );
  }

  for (const [index, page] of normalizedPages.entries()) {
    const pageObject = firstPageObject + index * 2;
    const contentObject = pageObject + 1;
    pageObjectNumbers.push(pageObject);

    const resourceParts: string[] = [];
    if (page.includeFonts) {
      resourceParts.push(`/Font << /F1 ${regularFontObject} 0 R /F2 ${boldFontObject} 0 R >>`);
    }
    if (page.images.length > 0) {
      resourceParts.push(
        `/XObject << ${page.images
          .map(({ name, imageIndex }) => `/${name} ${imageObjectNumber(imageIndex)} 0 R`)
          .join(' ')} >>`,
      );
    }
    objects[pageObject - 1] = ascii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${formatNumber(
        page.pageWidth,
      )} ${formatNumber(page.pageHeight)}] /Resources << ${resourceParts.join(' ')} >> /Contents ${contentObject} 0 R >>`,
    );
    objects[contentObject - 1] = page.compressContent
      ? streamObject('<< /Filter /FlateDecode', zlibSync(page.content, { level: 6 }))
      : streamObject('<<', page.content);
  }

  for (const [index, entry] of images.entries()) {
    objects[imageObjectNumber(index) - 1] = streamObject(
      `<< /Type /XObject /Subtype /Image /Width ${entry.image.width} /Height ${
        entry.image.height
      } /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
      entry.compressed,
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

export function buildPdfFromImagePages(
  pages: readonly PdfImagePage[],
  options: BuildPdfOptions = {},
): Uint8Array {
  return buildPdfFromPages(pages, options);
}
