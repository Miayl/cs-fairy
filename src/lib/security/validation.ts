import { normalizeImageMimeType } from '../images/image-mime';

export const MAX_INLINE_ICON_DATA_URL_LENGTH = 4 * 1024 * 1024;

const INLINE_ICON_DATA_URL_PATTERN =
  /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const SAFE_STORAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_STORAGE_SEGMENT_PATTERN = /^[A-Za-z0-9._-]{1,160}$/;
const SAFE_IMAGE_MIME_PATTERN = /^image\/[a-z0-9][a-z0-9.+-]{0,80}$/i;

export function sanitizeInlineIconDataUrl(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length > MAX_INLINE_ICON_DATA_URL_LENGTH ||
    !INLINE_ICON_DATA_URL_PATTERN.test(value)
  ) {
    return undefined;
  }
  return value;
}

export function isSafeStorageId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_STORAGE_ID_PATTERN.test(value);
}

export function isSafeStoragePath(storagePath: unknown, userId: string): storagePath is string {
  if (typeof storagePath !== 'string' || storagePath.length === 0 || storagePath.length > 512) {
    return false;
  }
  if (!isSafeStorageId(userId)) return false;
  const segments = storagePath.split('/');
  if (segments.length < 2 || segments[0] !== userId) return false;
  return segments.every(
    (segment) =>
      segment !== '.' &&
      segment !== '..' &&
      SAFE_STORAGE_SEGMENT_PATTERN.test(segment) &&
      !segment.includes('..'),
  );
}

export function isSafeImageMimeType(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    SAFE_IMAGE_MIME_PATTERN.test(value) &&
    normalizeImageMimeType(value) !== null
  );
}
