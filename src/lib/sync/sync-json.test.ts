import { describe, expect, it } from 'vitest';
import { decodeSyncJson, encodeSyncJson } from './sync-json';

describe('sync JSON compression', () => {
  it('round-trips project-like JSON through a compressed JSONB wrapper', () => {
    const payload = {
      name: 'Projekt',
      images: [{ id: 'image-1', symbolIcon: 'data:image/png;base64,AAAA'.repeat(50) }],
      history: Array.from({ length: 20 }, (_, index) => ({
        label: `Aktion ${index}`,
        value: 'data:image/png;base64,AAAA'.repeat(50),
      })),
    };
    const encoded = encodeSyncJson(payload);
    expect(Object.keys(encoded)).toEqual(['__csFairyGzip']);
    expect(JSON.stringify(encoded).length).toBeLessThan(JSON.stringify(payload).length);
    expect(decodeSyncJson(encoded)).toEqual(payload);
  });

  it('keeps plain legacy JSON objects readable', () => {
    const legacy = { id: 'project-1', name: 'Alt' };
    expect(decodeSyncJson(legacy)).toBe(legacy);
    expect(decodeSyncJson([1, 2, 3])).toEqual([1, 2, 3]);
    expect(decodeSyncJson(null)).toBeNull();
  });

  it('reports invalid compressed payloads', () => {
    expect(() => decodeSyncJson({ __csFairyGzip: 'not-valid-base64-or-gzip' })).toThrow(
      'Komprimierte Projektdaten von Supabase konnten nicht gelesen werden.',
    );
  });
});
