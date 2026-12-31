import type { ImageDimensions } from './image-limits';

const IMAGE_HEADER_SCAN_BYTES = 512 * 1024;

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function dimensions(width: number, height: number): ImageDimensions | null {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

function parsePng(bytes: Uint8Array): ImageDimensions | null {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47 ||
    bytes[4] !== 0x0d ||
    bytes[5] !== 0x0a ||
    bytes[6] !== 0x1a ||
    bytes[7] !== 0x0a ||
    !matchesAscii(bytes, 12, 'IHDR')
  ) {
    return null;
  }
  return dimensions(readUint32BE(bytes, 16), readUint32BE(bytes, 20));
}

function parseGif(bytes: Uint8Array): ImageDimensions | null {
  if (
    bytes.length < 10 ||
    (!matchesAscii(bytes, 0, 'GIF87a') && !matchesAscii(bytes, 0, 'GIF89a'))
  ) {
    return null;
  }
  return dimensions(readUint16LE(bytes, 6), readUint16LE(bytes, 8));
}

function parseJpeg(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 1 < bytes.length) {
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset] ?? 0;
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const length = readUint16BE(bytes, offset);
    if (length < 2 || offset + length > bytes.length) return null;
    const isStartOfFrame =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isStartOfFrame) {
      if (length < 7) return null;
      return dimensions(readUint16BE(bytes, offset + 5), readUint16BE(bytes, offset + 3));
    }
    offset += length;
  }
  return null;
}

function parseWebp(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 25 || !matchesAscii(bytes, 0, 'RIFF') || !matchesAscii(bytes, 8, 'WEBP')) {
    return null;
  }
  if (matchesAscii(bytes, 12, 'VP8X')) {
    if (bytes.length < 30) return null;
    return dimensions(readUint24LE(bytes, 24) + 1, readUint24LE(bytes, 27) + 1);
  }
  if (matchesAscii(bytes, 12, 'VP8 ')) {
    if (bytes.length < 30 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
      return null;
    }
    return dimensions(readUint16LE(bytes, 26) & 0x3fff || 0, readUint16LE(bytes, 28) & 0x3fff || 0);
  }
  if (matchesAscii(bytes, 12, 'VP8L')) {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    const bits = readUint32LE(bytes, 21);
    return dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  return null;
}

function parseBmp(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 26 || !matchesAscii(bytes, 0, 'BM')) return null;
  const dibSize = readUint32LE(bytes, 14);
  if (dibSize === 12) {
    return dimensions(readUint16LE(bytes, 18), readUint16LE(bytes, 20));
  }
  if (dibSize < 40) return null;
  const width = readUint32LE(bytes, 18) | 0;
  const height = readUint32LE(bytes, 22) | 0;
  return dimensions(width, Math.abs(height));
}

function parseIsoBmff(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 24 || !matchesAscii(bytes, 4, 'ftyp')) return null;
  // Thumbnails can have their own, smaller `ispe` boxes. Use the largest
  // declared image to avoid accepting an oversized primary image by mistake.
  let largest: ImageDimensions | null = null;
  let largestPixels = 0;
  for (let offset = 4; offset + 16 <= bytes.length; offset += 1) {
    if (!matchesAscii(bytes, offset, 'ispe')) continue;
    const boxSize = readUint32BE(bytes, offset - 4);
    if (boxSize < 16) continue;
    const width = readUint32BE(bytes, offset + 8);
    const height = readUint32BE(bytes, offset + 12);
    const result = dimensions(width, height);
    if (!result) continue;
    const pixels = result.width * result.height;
    if (pixels > largestPixels) {
      largest = result;
      largestPixels = pixels;
    }
  }
  return largest;
}

export function parseImageHeaderDimensions(bytes: Uint8Array): ImageDimensions | null {
  return (
    parsePng(bytes) ??
    parseGif(bytes) ??
    parseJpeg(bytes) ??
    parseWebp(bytes) ??
    parseBmp(bytes) ??
    parseIsoBmff(bytes)
  );
}

export async function readImageHeaderDimensions(image: Blob): Promise<ImageDimensions | null> {
  if (image.size < 4) return null;
  const bytes = new Uint8Array(
    await image.slice(0, Math.min(image.size, IMAGE_HEADER_SCAN_BYTES)).arrayBuffer(),
  );
  return parseImageHeaderDimensions(bytes);
}
