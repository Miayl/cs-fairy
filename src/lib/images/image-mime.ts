const IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const IMAGE_EXTENSION_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const SUPPORTED_IMAGE_MIME_TYPES = new Set(Object.keys(IMAGE_MIME_EXTENSIONS));

export function normalizeImageMimeType(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.split(';')[0]?.trim().toLowerCase() ?? '';
  const canonical = normalized === 'image/jpg' ? 'image/jpeg' : normalized;
  return SUPPORTED_IMAGE_MIME_TYPES.has(canonical) ? canonical : null;
}

export function imageMimeTypeFromFileName(fileName: string): string | null {
  const extension = fileName
    .trim()
    .toLowerCase()
    .match(/\.([a-z0-9]+)$/)?.[1];
  return extension ? (IMAGE_EXTENSION_MIME_TYPES[extension] ?? null) : null;
}

export function resolveImageMimeType(mimeType: unknown, fileName = ''): string | null {
  const normalized = normalizeImageMimeType(mimeType);
  if (normalized) return normalized;
  if (
    typeof mimeType === 'string' &&
    mimeType.trim() !== '' &&
    mimeType.split(';')[0]?.trim().toLowerCase() !== 'application/octet-stream'
  ) {
    return null;
  }
  return imageMimeTypeFromFileName(fileName);
}

export function extensionForImageMimeType(mimeType: string): string {
  const normalized = normalizeImageMimeType(mimeType);
  return normalized ? (IMAGE_MIME_EXTENSIONS[normalized] ?? 'bin') : 'bin';
}
