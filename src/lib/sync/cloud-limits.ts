// Supabase Free plan limits: 50 MB per uploaded Storage object. Keep the
// bucket rules in supabase/schema.sql and these client checks in sync.
export const MAX_CLOUD_STORAGE_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_CLOUD_IMAGE_BYTES = MAX_CLOUD_STORAGE_FILE_BYTES;
export const CLOUD_RETENTION_DAYS = 30;

export const CLOUD_BUCKET_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/svg+xml',
  'image/avif',
  'image/heic',
  'image/heif',
] as const;

export const CLOUD_ASSET_MIME_TYPE = 'application/gzip';

export const CLOUD_BUCKET_MIME_TYPES = [
  ...CLOUD_BUCKET_IMAGE_MIME_TYPES,
  CLOUD_ASSET_MIME_TYPE,
] as const;

export const CLOUD_BUCKET_NAME = 'project-images';

const CLOUD_BUCKET_IMAGE_MIME_TYPE_SET = new Set<string>(CLOUD_BUCKET_IMAGE_MIME_TYPES);
const CLOUD_BUCKET_MIME_TYPE_SET = new Set<string>(CLOUD_BUCKET_MIME_TYPES);

export function normalizeMimeType(value: string): string {
  return value.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function isCloudBucketImageMimeType(value: string): boolean {
  return CLOUD_BUCKET_IMAGE_MIME_TYPE_SET.has(normalizeMimeType(value));
}

export function isCloudBucketMimeType(value: string): boolean {
  return CLOUD_BUCKET_MIME_TYPE_SET.has(normalizeMimeType(value));
}
