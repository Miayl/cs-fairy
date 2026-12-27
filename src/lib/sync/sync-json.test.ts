import { gzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  collectSyncAssetHashes,
  decodeSyncAssets,
  decodeSyncJson,
  encodeSyncAssets,
  encodeSyncJson,
  extractSyncAssets,
  getSyncJsonAssetRef,
  gunzipWithLimit,
  restoreSyncAssets,
} from './sync-json';

const ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3G1QAAAABJRU5ErkJggg==';
const PREVIEW_DATA_URL = `data:image/png;base64,${'A'.repeat(4000)}`;

describe('sync JSON compression', () => {
  it('round-trips project-like JSON through a compressed JSONB wrapper', () => {
    const payload = {
      name: 'Projekt',
      images: [{ id: 'image-1', symbolIcon: 'data:image/png;base64,AAAA'.repeat(50) }],
      nested: Array.from({ length: 20 }, (_, index) => ({
        label: `Aktion ${index}`,
        value: 'data:image/png;base64,AAAA'.repeat(50),
      })),
    };
    const encoded = encodeSyncJson(payload);
    expect(Object.keys(encoded)).toEqual(['__csFairyGzip']);
    expect(JSON.stringify(encoded).length).toBeLessThan(JSON.stringify(payload).length);
    expect(decodeSyncJson(encoded)).toEqual(payload);
  });

  it('stores the asset blob reference next to the compressed payload', () => {
    const assetRef = 'a'.repeat(64);
    const encoded = encodeSyncJson({ name: 'Projekt' }, assetRef);
    expect(Object.keys(encoded).sort()).toEqual(['__csFairyAssets', '__csFairyGzip']);
    expect(getSyncJsonAssetRef(encoded)).toBe(assetRef);
    expect(decodeSyncJson(encoded)).toEqual({ name: 'Projekt' });
  });

  it('keeps plain legacy JSON objects readable', () => {
    const legacy = { id: 'project-1', name: 'Alt' };
    expect(decodeSyncJson(legacy)).toBe(legacy);
    expect(decodeSyncJson([1, 2, 3])).toEqual([1, 2, 3]);
    expect(decodeSyncJson(null)).toBeNull();
  });

  it('reports invalid compressed payloads', () => {
    expect(() => decodeSyncJson({ __csFairyGzip: 'not-valid-base64-or-gzip' })).toThrow(
      'Komprimierte Projektdaten von Cloud konnten nicht gelesen werden.',
    );
  });

  it('rejects malformed asset references', () => {
    expect(getSyncJsonAssetRef({ __csFairyAssets: '../../secret' })).toBeNull();
    expect(getSyncJsonAssetRef({ __csFairyAssets: 'abc' })).toBeNull();
  });

  it('limits decompressed gzip data', () => {
    const bytes = gzipSync(new TextEncoder().encode('a'.repeat(2000)));
    expect(new TextDecoder().decode(gunzipWithLimit(bytes, 2000))).toBe('a'.repeat(2000));
    expect(() => gunzipWithLimit(bytes, 1000)).toThrow('Dekomprimierte Daten sind zu groß.');
  });

  it('round-trips a multi-megabyte project payload in compressed form', () => {
    const payload = {
      name: 'Großes Projekt',
      entries: Array.from({ length: 50_000 }, (_, index) => ({
        index,
        label: `Eintrag-${index}-${'x'.repeat(40)}`,
      })),
    };
    const encoded = encodeSyncJson(payload);
    expect(encoded.__csFairyGzip?.length).toBeLessThan(JSON.stringify(payload).length);
    expect(decodeSyncJson(encoded)).toEqual(payload);
  });
});

describe('sync asset extraction', () => {
  it('replaces inline image data URLs with deduplicated sentinels and restores them', async () => {
    const project = {
      name: 'Projekt',
      flosses: [{ symbolIcon: ICON_DATA_URL }, { symbolIcon: ICON_DATA_URL }],
      keyFlossDiscards: [{ previewImage: PREVIEW_DATA_URL }],
      nested: [
        { patches: [{ value: ICON_DATA_URL }] },
        { inversePatches: [{ value: PREVIEW_DATA_URL }] },
      ],
      untouched: 'text',
    };
    const extracted = await extractSyncAssets(project);
    expect(Object.keys(extracted.assets)).toHaveLength(2);
    const stripped = extracted.value;
    const serialized = JSON.stringify(stripped);
    expect(serialized).not.toContain('data:image/png;base64');
    expect(serialized).not.toContain(PREVIEW_DATA_URL);
    expect(stripped.flosses[0]?.symbolIcon).toMatch(/^__csFairyAsset:[0-9a-f]{64}$/);
    expect(stripped.flosses[0]?.symbolIcon).toBe(stripped.flosses[1]?.symbolIcon);
    expect(stripped.untouched).toBe('text');
    expect(new Set(collectSyncAssetHashes(stripped)).size).toBe(2);
    expect(restoreSyncAssets(stripped, extracted.assets)).toEqual(project);
  });

  it('leaves payloads without inline images unchanged', async () => {
    const payload = { name: 'Projekt', flosses: [{ number: '310' }] };
    const extracted = await extractSyncAssets(payload);
    expect(extracted.assets).toEqual({});
    expect(extracted.value).toBe(payload);
    expect(collectSyncAssetHashes(payload)).toEqual([]);
  });

  it('round-trips the compressed asset blob and rejects invalid blobs', () => {
    const assets = { ['b'.repeat(64)]: ICON_DATA_URL, ['c'.repeat(64)]: PREVIEW_DATA_URL };
    const bytes = encodeSyncAssets(assets);
    expect(decodeSyncAssets(bytes)).toEqual(assets);
    expect(() => decodeSyncAssets(new Uint8Array([1, 2, 3]))).toThrow(
      'Symbol-Assets von Cloud konnten nicht gelesen werden.',
    );
    expect(() =>
      decodeSyncAssets(encodeSyncAssets({ bad: 1 } as unknown as Record<string, string>)),
    ).toThrow('Symbol-Assets von Cloud konnten nicht gelesen werden.');
  });

  it('reports missing or invalid assets when restoring sentinels', async () => {
    const extracted = await extractSyncAssets({ icon: ICON_DATA_URL });
    expect(() => restoreSyncAssets(extracted.value, {})).toThrow(
      'Verknüpftes Symbol-Asset fehlt in Cloud.',
    );
    const hash = Object.keys(extracted.assets)[0] ?? '';
    expect(() =>
      restoreSyncAssets(extracted.value, { [hash]: 'https://tracker.example/icon.png' }),
    ).toThrow('Verknüpftes Symbol-Asset fehlt in Cloud.');
  });
});
