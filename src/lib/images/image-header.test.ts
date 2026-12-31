import { describe, expect, it } from 'vitest';
import { parseImageHeaderDimensions, readImageHeaderDimensions } from './image-header';
import { readImageDimensions } from './read-image-dimensions';

function writeUint32LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function writeUint32BE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

function ascii(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}

function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  writeUint32BE(bytes, 8, 13);
  bytes.set(ascii('IHDR'), 12);
  writeUint32BE(bytes, 16, width);
  writeUint32BE(bytes, 20, height);
  return bytes;
}

describe('image header dimensions', () => {
  it('reads PNG and GIF dimensions', async () => {
    const png = pngHeader(1200, 800);
    expect(parseImageHeaderDimensions(png)).toEqual({ width: 1200, height: 800 });
    expect(await readImageHeaderDimensions(new Blob([png as BlobPart]))).toEqual({
      width: 1200,
      height: 800,
    });
    expect(await readImageDimensions(new Blob([png as BlobPart]))).toEqual({
      width: 1200,
      height: 800,
    });

    const gif = new Uint8Array(10);
    gif.set(ascii('GIF89a'), 0);
    gif[6] = 0x40;
    gif[7] = 0x01;
    gif[8] = 0xc8;
    gif[9] = 0x00;
    expect(parseImageHeaderDimensions(gif)).toEqual({ width: 320, height: 200 });
  });

  it('reads JPEG dimensions after metadata segments', () => {
    const bytes = new Uint8Array(27);
    bytes.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00], 0);
    bytes.set([0xff, 0xc2, 0x00, 0x11, 0x08], 8);
    bytes[13] = 0x02;
    bytes[14] = 0x58;
    bytes[15] = 0x03;
    bytes[16] = 0x20;
    expect(parseImageHeaderDimensions(bytes)).toEqual({ width: 800, height: 600 });
  });

  it('reads WebP and BMP dimensions', () => {
    const webp = new Uint8Array(30);
    webp.set(ascii('RIFF'), 0);
    webp.set(ascii('WEBP'), 8);
    webp.set(ascii('VP8X'), 12);
    const widthMinusOne = 999;
    const heightMinusOne = 699;
    webp[24] = widthMinusOne & 0xff;
    webp[25] = (widthMinusOne >>> 8) & 0xff;
    webp[26] = (widthMinusOne >>> 16) & 0xff;
    webp[27] = heightMinusOne & 0xff;
    webp[28] = (heightMinusOne >>> 8) & 0xff;
    webp[29] = (heightMinusOne >>> 16) & 0xff;
    expect(parseImageHeaderDimensions(webp)).toEqual({ width: 1000, height: 700 });

    const bmp = new Uint8Array(26);
    bmp.set(ascii('BM'), 0);
    writeUint32LE(bmp, 14, 40);
    writeUint32LE(bmp, 18, 640);
    writeUint32LE(bmp, 22, 0xfffffe20);
    expect(parseImageHeaderDimensions(bmp)).toEqual({ width: 640, height: 480 });
  });

  it('reads ISO BMFF (HEIC/AVIF) ispe dimensions', () => {
    const bytes = new Uint8Array(40);
    writeUint32BE(bytes, 0, 20);
    bytes.set(ascii('ftyp'), 4);
    bytes.set(ascii('heic'), 8);
    writeUint32BE(bytes, 20, 20);
    bytes.set(ascii('ispe'), 24);
    writeUint32BE(bytes, 32, 4032);
    writeUint32BE(bytes, 36, 3024);
    expect(parseImageHeaderDimensions(bytes)).toEqual({ width: 4032, height: 3024 });

    const withThumbnail = new Uint8Array(60);
    writeUint32BE(withThumbnail, 0, 20);
    withThumbnail.set(ascii('ftyp'), 4);
    withThumbnail.set(ascii('heic'), 8);
    writeUint32BE(withThumbnail, 20, 20);
    withThumbnail.set(ascii('ispe'), 24);
    writeUint32BE(withThumbnail, 32, 160);
    writeUint32BE(withThumbnail, 36, 120);
    writeUint32BE(withThumbnail, 40, 20);
    withThumbnail.set(ascii('ispe'), 44);
    writeUint32BE(withThumbnail, 52, 4032);
    writeUint32BE(withThumbnail, 56, 3024);
    expect(parseImageHeaderDimensions(withThumbnail)).toEqual({ width: 4032, height: 3024 });
  });

  it('returns null for unsupported, truncated or invalid headers', () => {
    expect(parseImageHeaderDimensions(new Uint8Array())).toBeNull();
    expect(parseImageHeaderDimensions(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(parseImageHeaderDimensions(pngHeader(0, 100))).toBeNull();
    expect(parseImageHeaderDimensions(pngHeader(100, 100).slice(0, 20))).toBeNull();
    expect(parseImageHeaderDimensions(new TextEncoder().encode('<svg></svg>'))).toBeNull();
  });
});
