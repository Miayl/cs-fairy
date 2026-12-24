const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

const HEIC_EXTENSIONS = ['.heic', '.heif'];

const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

// HEIC files are ISO base media files; their major brand identifies the format.
// Reading it first avoids trusting mislabeled file names or MIME types.
async function readFtypBrand(blob: Blob): Promise<string | null> {
  if (blob.size < 12) return null;

  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (header.length < 12) return null;

  const boxType = String.fromCharCode(header[4], header[5], header[6], header[7]);
  if (boxType !== 'ftyp') return null;

  return String.fromCharCode(header[8], header[9], header[10], header[11]).toLowerCase();
}

export async function isHeicImage(
  blob: Blob,
  fileName = '',
  mimeType = blob.type,
): Promise<boolean> {
  const brand = await readFtypBrand(blob);
  if (brand !== null) {
    return HEIC_BRANDS.has(brand);
  }

  const normalizedMimeType = mimeType.split(';')[0].trim().toLowerCase();
  if (HEIC_MIME_TYPES.has(normalizedMimeType)) return true;

  const normalizedFileName = fileName.toLowerCase();
  return HEIC_EXTENSIONS.some((extension) => normalizedFileName.endsWith(extension));
}

// PNG keeps the decoded pixels lossless at full resolution, which matters for
// later symbol recognition on the stored image.
// The app enforces a CSP without 'unsafe-eval'; heic-to's CSP-safe build
// avoids eval/new Function and runs libheif in a same-origin blob worker.
// worker-src in index.html allows 'self' blob: for that worker.
export async function convertHeicToPng(blob: Blob): Promise<Blob> {
  const { heicTo } = await import('heic-to/csp');

  try {
    const png = await heicTo({
      blob,
      type: 'image/png',
    });
    if (!(png instanceof Blob) || png.size === 0) {
      throw new Error('HEIC conversion returned no image.');
    }
    return png;
  } catch (error) {
    throw new Error('HEIC image could not be decoded.', { cause: error });
  }
}
