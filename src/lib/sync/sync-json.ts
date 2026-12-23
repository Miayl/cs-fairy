import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { sha256Hex } from '../crypto/sha256';

const COMPRESSED_KEY = '__csFairyGzip';
const ASSET_REF_KEY = '__csFairyAssets';
const ASSET_SENTINEL_PREFIX = '__csFairyAsset:';
const ASSET_SENTINEL_PATTERN = /^__csFairyAsset:([0-9a-f]{64})$/;
const ASSET_REF_PATTERN = /^[0-9a-f]{64}$/;
const INLINE_IMAGE_DATA_URL_PATTERN = /^data:image\/[a-z0-9.+-]+;base64,/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x2000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function collectInlineImageDataUrls(value: unknown, result: Set<string>): void {
  if (typeof value === 'string') {
    if (INLINE_IMAGE_DATA_URL_PATTERN.test(value)) result.add(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectInlineImageDataUrls(item, result);
    return;
  }
  if (isRecord(value)) {
    for (const item of Object.values(value)) collectInlineImageDataUrls(item, result);
  }
}

function collectAssetHashes(value: unknown, result: Set<string>): void {
  if (typeof value === 'string') {
    const match = ASSET_SENTINEL_PATTERN.exec(value);
    if (match?.[1]) result.add(match[1]);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectAssetHashes(item, result);
    return;
  }
  if (isRecord(value)) {
    for (const item of Object.values(value)) collectAssetHashes(item, result);
  }
}

function replaceStrings(value: unknown, replacer: (text: string) => string): unknown {
  if (typeof value === 'string') return replacer(value);
  if (Array.isArray(value)) return value.map((item) => replaceStrings(item, replacer));
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = replaceStrings(item, replacer);
    }
    return result;
  }
  return value;
}

export function collectSyncAssetHashes(value: unknown): string[] {
  const result = new Set<string>();
  collectAssetHashes(value, result);
  return [...result];
}

export interface ExtractedSyncAssets<T> {
  value: T;
  assets: Record<string, string>;
}

// Large inline image data URLs (extracted symbol icons and legend previews)
// blow up both project_json and repeated history patches. Replace them with
// small content-addressed sentinels; the actual data URLs live in compressed
// Storage blobs alongside the project row.
export async function extractSyncAssets<T>(value: T): Promise<ExtractedSyncAssets<T>> {
  const dataUrls = new Set<string>();
  collectInlineImageDataUrls(value, dataUrls);
  if (dataUrls.size === 0) return { value, assets: {} };

  const ordered = [...dataUrls];
  const hashes = await Promise.all(
    ordered.map(async (dataUrl) => {
      const hash = await sha256Hex(strToU8(dataUrl));
      if (!hash) {
        throw new Error('Symbol-Assets konnten nicht gehasht werden (Web Crypto fehlt).');
      }
      return hash;
    }),
  );
  const assets: Record<string, string> = {};
  const replacements = new Map<string, string>();
  for (const [index, dataUrl] of ordered.entries()) {
    const hash = hashes[index];
    if (!hash || replacements.has(dataUrl)) continue;
    assets[hash] = dataUrl;
    replacements.set(dataUrl, `${ASSET_SENTINEL_PREFIX}${hash}`);
  }
  const replaced = replaceStrings(value, (text) => replacements.get(text) ?? text) as T;
  return { value: replaced, assets };
}

export function restoreSyncAssets(value: unknown, assets: Record<string, string>): unknown {
  return replaceStrings(value, (text) => {
    const match = ASSET_SENTINEL_PATTERN.exec(text);
    if (!match?.[1]) return text;
    const dataUrl = assets[match[1]];
    if (typeof dataUrl !== 'string' || !INLINE_IMAGE_DATA_URL_PATTERN.test(dataUrl)) {
      throw new Error('Verknüpftes Symbol-Asset fehlt in Supabase.');
    }
    return dataUrl;
  });
}

export function encodeSyncAssets(assets: Record<string, string>): Uint8Array {
  return gzipSync(strToU8(JSON.stringify(assets)), { level: 6 });
}

export function decodeSyncAssets(bytes: Uint8Array): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(strFromU8(gunzipSync(bytes)));
    if (!isRecord(parsed)) throw new Error('Invalid asset map');
    for (const value of Object.values(parsed)) {
      if (typeof value !== 'string') throw new Error('Invalid asset map entry');
    }
    return parsed as Record<string, string>;
  } catch (error) {
    throw new Error('Symbol-Assets von Supabase konnten nicht gelesen werden.', {
      cause: error,
    });
  }
}

export function getSyncJsonAssetRef(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const assetRef = value[ASSET_REF_KEY];
  return typeof assetRef === 'string' && ASSET_REF_PATTERN.test(assetRef) ? assetRef : null;
}

// Project JSON and especially history patches can contain many repeated
// preview/image data URLs. Compressing them before the Supabase upsert keeps
// the JSONB payload small enough for PostgREST/Postgres statement timeouts.
export function encodeSyncJson(value: unknown, assetRef?: string): Record<string, string> {
  const compressed = gzipSync(strToU8(JSON.stringify(value)), { level: 6 });
  const encoded: Record<string, string> = { [COMPRESSED_KEY]: bytesToBase64(compressed) };
  if (assetRef) encoded[ASSET_REF_KEY] = assetRef;
  return encoded;
}

export function decodeSyncJson(value: unknown): unknown {
  if (
    isRecord(value) &&
    typeof value[COMPRESSED_KEY] === 'string' &&
    Object.keys(value).every((key) => key === COMPRESSED_KEY || key === ASSET_REF_KEY)
  ) {
    try {
      const base64 = value[COMPRESSED_KEY] ?? '';
      return JSON.parse(strFromU8(gunzipSync(base64ToBytes(base64))));
    } catch (error) {
      throw new Error('Komprimierte Projektdaten von Supabase konnten nicht gelesen werden.', {
        cause: error,
      });
    }
  }
  return value;
}
