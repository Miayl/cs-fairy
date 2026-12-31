import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CLOUD_ASSET_MIME_TYPE,
  CLOUD_BUCKET_IMAGE_MIME_TYPES,
  CLOUD_BUCKET_MIME_TYPES,
  CLOUD_RETENTION_DAYS,
  isCloudBucketImageMimeType,
  isCloudBucketMimeType,
  MAX_CLOUD_IMAGE_BYTES,
  MAX_CLOUD_STORAGE_FILE_BYTES,
} from './cloud-limits';
import { MAX_SYNC_ASSETS_COMPRESSED_BYTES } from './sync-json';

const schemaPath = fileURLToPath(new URL('../../../supabase/schema.sql', import.meta.url));
const cleanupFunctionPath = fileURLToPath(
  new URL('../../../supabase/functions/cleanup-expired/index.ts', import.meta.url),
);
const denoConfigPath = fileURLToPath(
  new URL('../../../supabase/functions/deno.json', import.meta.url),
);
const denoLockPath = fileURLToPath(
  new URL('../../../supabase/functions/deno.lock', import.meta.url),
);

describe('Cloud storage limits', () => {
  it('keeps client and bucket limits within the Supabase Free per-file limit', () => {
    expect(MAX_CLOUD_STORAGE_FILE_BYTES).toBe(50 * 1024 * 1024);
    expect(MAX_CLOUD_IMAGE_BYTES).toBe(MAX_CLOUD_STORAGE_FILE_BYTES);
    expect(MAX_SYNC_ASSETS_COMPRESSED_BYTES).toBe(MAX_CLOUD_STORAGE_FILE_BYTES);
    expect(CLOUD_RETENTION_DAYS).toBe(30);
  });

  it('validates the allowed bucket MIME types', () => {
    expect(isCloudBucketImageMimeType('image/png')).toBe(true);
    expect(isCloudBucketImageMimeType('image/svg+xml; charset=utf-8')).toBe(true);
    expect(isCloudBucketImageMimeType('application/gzip')).toBe(false);
    expect(isCloudBucketImageMimeType('text/html')).toBe(false);
    expect(isCloudBucketMimeType(CLOUD_ASSET_MIME_TYPE)).toBe(true);
    expect(isCloudBucketMimeType('application/json')).toBe(false);
  });

  it('keeps schema bucket rules, retention cleanup and the Edge Function in sync', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const cleanupFunction = readFileSync(cleanupFunctionPath, 'utf8');
    const denoConfig = readFileSync(denoConfigPath, 'utf8');
    const denoLock = readFileSync(denoLockPath, 'utf8');

    expect(schema).toContain('file_size_limit');
    expect(schema).toContain(`${MAX_CLOUD_STORAGE_FILE_BYTES}`);
    expect(schema).toContain('allowed_mime_types');
    for (const mimeType of CLOUD_BUCKET_MIME_TYPES) {
      expect(schema).toContain(`'${mimeType}'`);
    }
    expect(CLOUD_BUCKET_IMAGE_MIME_TYPES).not.toContain('application/gzip');

    expect(schema).toContain('storage_cleanup_queue');
    expect(schema).toContain('claim_expired_projects');
    expect(schema).toContain('enqueue_deleted_user_storage_cleanup');
    expect(schema).toContain('on auth.users');
    expect(schema).toContain('enable row level security');

    expect(schema).toContain('projects_project_id_format_check');
    expect(schema).toContain('projects_project_json_size_check');
    expect(schema).toContain('project_images_mime_type_check');
    expect(schema).toContain('project_images_storage_path_check');
    expect(schema).toContain('storage_cleanup_queue_attempts_check');
    expect(schema).toContain('split_part(storage_path');
    expect(schema).toContain('not valid');

    expect(cleanupFunction).toContain('SUPABASE_SECRET_KEYS');
    expect(cleanupFunction).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(cleanupFunction).toContain('claim_expired_projects');
    expect(cleanupFunction).toContain('storage_cleanup_queue');
    expect(cleanupFunction).toContain('RETENTION_DAYS = 30');
    expect(cleanupFunction).toContain('MAX_QUEUE_ATTEMPTS = 5');
    expect(cleanupFunction).toContain('deadLetteredRows');
    expect(cleanupFunction).toContain('sha256Bytes');
    expect(cleanupFunction).toContain('npm:@supabase/supabase-js@2.121.0');
    expect(cleanupFunction).not.toContain("npm:@supabase/supabase-js@2'");
    expect(denoConfig).toContain('"lock": true');
    expect(denoLock).toContain('npm:@supabase/supabase-js@2.121.0');
  });
});
