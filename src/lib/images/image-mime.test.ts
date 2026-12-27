import { describe, expect, it } from 'vitest';
import { extensionForImageMimeType } from './image-mime';

describe('image MIME extensions', () => {
  it('maps known image types including parameters and falls back to bin', () => {
    expect(extensionForImageMimeType('image/png')).toBe('png');
    expect(extensionForImageMimeType('image/jpeg; charset=binary')).toBe('jpg');
    expect(extensionForImageMimeType('image/svg+xml')).toBe('svg');
    expect(extensionForImageMimeType('image/avif')).toBe('avif');
    expect(extensionForImageMimeType('application/octet-stream')).toBe('bin');
  });
});
