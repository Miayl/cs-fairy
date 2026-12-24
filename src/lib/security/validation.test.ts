import { describe, expect, it } from 'vitest';
import {
  isSafeImageMimeType,
  isSafeStorageId,
  isSafeStoragePath,
  MAX_INLINE_ICON_DATA_URL_LENGTH,
  sanitizeInlineIconDataUrl,
} from './validation';

describe('security validation', () => {
  it('allows only bounded raster data URLs for inline icons', () => {
    expect(sanitizeInlineIconDataUrl('data:image/png;base64,AAAA')).toBe(
      'data:image/png;base64,AAAA',
    );
    expect(sanitizeInlineIconDataUrl('data:image/webp;base64,AAAA')).toContain('image/webp');
    expect(sanitizeInlineIconDataUrl('https://example.test/icon.png')).toBeUndefined();
    expect(sanitizeInlineIconDataUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeInlineIconDataUrl('data:image/svg+xml;base64,AAAA')).toBeUndefined();
    expect(sanitizeInlineIconDataUrl('data:text/html;base64,AAAA')).toBeUndefined();
    expect(
      sanitizeInlineIconDataUrl(
        `data:image/png;base64,${'A'.repeat(MAX_INLINE_ICON_DATA_URL_LENGTH)}`,
      ),
    ).toBeUndefined();
  });

  it('validates storage IDs and paths', () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    expect(isSafeStorageId('project-original')).toBe(true);
    expect(isSafeStorageId(userId)).toBe(true);
    expect(isSafeStorageId('../other')).toBe(false);
    expect(isSafeStorageId('a/b')).toBe(false);
    expect(isSafeStorageId('')).toBe(false);
    expect(isSafeStoragePath(`${userId}/image.png`, userId)).toBe(true);
    expect(
      isSafeStoragePath(`${userId}/project-assets/project-1/${'a'.repeat(64)}.json.gz`, userId),
    ).toBe(true);
    expect(isSafeStoragePath(`${userId}/../image.png`, userId)).toBe(false);
    expect(isSafeStoragePath(`${userId}/a//b.png`, userId)).toBe(false);
    expect(isSafeStoragePath(`${userId}\\image.png`, userId)).toBe(false);
    expect(isSafeStoragePath(`other-user/image.png`, userId)).toBe(false);
  });

  it('allows image MIME types only', () => {
    expect(isSafeImageMimeType('image/png')).toBe(true);
    expect(isSafeImageMimeType('image/svg+xml')).toBe(true);
    expect(isSafeImageMimeType('text/html')).toBe(false);
    expect(isSafeImageMimeType('image/png; charset=utf-8')).toBe(false);
    expect(isSafeImageMimeType('')).toBe(false);
  });
});
