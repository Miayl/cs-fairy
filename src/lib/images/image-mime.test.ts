import { describe, expect, it } from 'vitest';
import {
  extensionForImageMimeType,
  imageMimeTypeFromFileName,
  normalizeImageMimeType,
  resolveImageMimeType,
} from './image-mime';

describe('image MIME types', () => {
  it('normalizes supported image types and maps legacy aliases', () => {
    expect(normalizeImageMimeType('image/png')).toBe('image/png');
    expect(normalizeImageMimeType(' image/jpg ')).toBe('image/jpeg');
    expect(normalizeImageMimeType('image/svg+xml')).toBe('image/svg+xml');
    expect(normalizeImageMimeType('text/html')).toBeNull();
    expect(normalizeImageMimeType('image/unknown')).toBeNull();
    expect(normalizeImageMimeType(42)).toBeNull();
  });

  it('derives MIME types from file names only for missing or generic declared types', () => {
    expect(imageMimeTypeFromFileName('chart.SVG')).toBe('image/svg+xml');
    expect(imageMimeTypeFromFileName('photo.jpeg')).toBe('image/jpeg');
    expect(imageMimeTypeFromFileName('archive.bin')).toBeNull();
    expect(resolveImageMimeType('', 'chart.png')).toBe('image/png');
    expect(resolveImageMimeType('application/octet-stream', 'chart.heic')).toBe('image/heic');
    expect(resolveImageMimeType('image/jpg', 'chart.jpg')).toBe('image/jpeg');
    expect(resolveImageMimeType('text/plain', 'chart.png')).toBeNull();
    expect(resolveImageMimeType('image/unknown', 'chart.png')).toBeNull();
    expect(resolveImageMimeType('', 'unknown.bin')).toBeNull();
  });

  it('maps known image types to extensions and falls back to bin', () => {
    expect(extensionForImageMimeType('image/png')).toBe('png');
    expect(extensionForImageMimeType('image/jpeg; charset=binary')).toBe('jpg');
    expect(extensionForImageMimeType('image/jpg')).toBe('jpg');
    expect(extensionForImageMimeType('image/svg+xml')).toBe('svg');
    expect(extensionForImageMimeType('image/avif')).toBe('avif');
    expect(extensionForImageMimeType('application/octet-stream')).toBe('bin');
  });
});
