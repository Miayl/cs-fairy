import { describe, expect, it } from 'vitest';
import { isHeicImage } from './heic';

function createFtypBlob(brand: string): Blob {
  const bytes = new Uint8Array(16);
  bytes.set([0, 0, 0, 16], 0);
  bytes.set(
    Array.from('ftyp', (char) => char.charCodeAt(0)),
    4,
  );
  bytes.set(
    Array.from(brand, (char) => char.charCodeAt(0)),
    8,
  );
  return new Blob([bytes]);
}

describe('isHeicImage', () => {
  it.each(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'])(
    'detects the HEIC brand "%s" from the file header',
    async (brand) => {
      expect(await isHeicImage(createFtypBlob(brand))).toBe(true);
    },
  );

  it('detects HEIC content even when the file name and MIME type are misleading', async () => {
    expect(await isHeicImage(createFtypBlob('heic'), 'photo.jpg', 'image/jpeg')).toBe(true);
  });

  it('does not treat AVIF files as HEIC even if they are named like HEIC files', async () => {
    expect(await isHeicImage(createFtypBlob('avif'), 'photo.heic', 'image/heic')).toBe(false);
  });

  it('falls back to the file extension when no ftyp header is present', async () => {
    const blob = new Blob(['not an image']);

    expect(await isHeicImage(blob, 'photo.HEIC')).toBe(true);
    expect(await isHeicImage(blob, 'photo.heif')).toBe(true);
    expect(await isHeicImage(blob, 'photo.png')).toBe(false);
  });

  it('falls back to the MIME type when no ftyp header is present', async () => {
    const blob = new Blob(['not an image']);

    expect(await isHeicImage(blob, 'photo', 'image/heic')).toBe(true);
    expect(await isHeicImage(blob, 'photo', 'image/heif-sequence')).toBe(true);
    expect(await isHeicImage(blob, 'photo', 'image/jpeg')).toBe(false);
  });

  it('rejects regular image data', async () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    expect(await isHeicImage(new Blob([pngHeader]), 'chart.png', 'image/png')).toBe(false);
  });
});
