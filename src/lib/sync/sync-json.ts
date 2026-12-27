import { Gunzip, gzipSync, strFromU8, strToU8 } from 'fflate';
import { sha256Hex } from '../crypto/sha256';
import { sanitizeInlineIconDataUrl } from '../security/validation';
import { isRecord } from '../type-guards';
import { MAX_CLOUD_STORAGE_FILE_BYTES } from './cloud-limits';

const COMPRESSED_KEY = '__csFairyGzip';
const ASSET_REF_KEY = '__csFairyAssets';
const ASSET_SENTINEL_PREFIX = '__csFairyAsset:';
const ASSET_SENTINEL_PATTERN = /^__csFairyAsset:([0-9a-f]{64})$/;
const ASSET_REF_PATTERN = /^[0-9a-f]{64}$/;

export const MAX_SYNC_PROJECT_COMPRESSED_BYTES = 32 * 1024 * 1024;
export const MAX_SYNC_PROJECT_BYTES = 64 * 1024 * 1024;
// Storage objects must stay within the Supabase Free per-file limit.
export const MAX_SYNC_ASSETS_COMPRESSED_BYTES = MAX_CLOUD_STORAGE_FILE_BYTES;
export const MAX_SYNC_ASSETS_BYTES = 128 * 1024 * 1024;

export function gunzipWithLimit(data: Uint8Array, maxBytes: number): Uint8Array {
  if (data.byteLength === 0) throw new Error('Leere Gzip-Daten.');
  let total = 0;
  let exceeded = false;
  const chunks: Uint8Array[] = [];
  const stream = new Gunzip((chunk) => {
    total += chunk.byteLength;
    if (total > maxBytes) {
      exceeded = true;
      throw new Error('Dekomprimierte Daten sind zu groß.');
    }
    chunks.push(chunk.slice());
  });
  try {
    stream.push(data, true);
  } catch (error) {
    if (exceeded) throw new Error('Dekomprimierte Daten sind zu groß.', { cause: error });
    throw error;
  }
  if (exceeded) throw new Error('Dekomprimierte Daten sind zu groß.');
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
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
    if (sanitizeInlineIconDataUrl(value) !== undefined) result.add(value);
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
// blow up project_json. Replace them with small content-addressed sentinels;
// the actual data URLs live in compressed Storage blobs alongside the project
// row.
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
    const safeDataUrl = sanitizeInlineIconDataUrl(dataUrl);
    if (typeof dataUrl !== 'string' || safeDataUrl === undefined) {
      throw new Error('Verknüpftes Symbol-Asset fehlt in Cloud.');
    }
    return safeDataUrl;
  });
}

function gzipJsonWithSizeLimit(value: unknown, maxBytes: number, errorMessage: string): Uint8Array {
  const compressed = gzipSync(strToU8(JSON.stringify(value)), { level: 6 });
  if (compressed.byteLength > maxBytes) throw new Error(errorMessage);
  return compressed;
}

export function encodeSyncAssets(assets: Record<string, string>): Uint8Array {
  return gzipJsonWithSizeLimit(
    assets,
    MAX_SYNC_ASSETS_COMPRESSED_BYTES,
    'Symbol-Assets sind zu groß für Cloud-Speicher.',
  );
}

export function decodeSyncAssets(bytes: Uint8Array): Record<string, string> {
  try {
    if (bytes.byteLength > MAX_SYNC_ASSETS_COMPRESSED_BYTES) {
      throw new Error('Symbol-Assets von Cloud sind zu groß.');
    }
    const unpacked = gunzipWithLimit(bytes, MAX_SYNC_ASSETS_BYTES);
    const parsed: unknown = JSON.parse(strFromU8(unpacked));
    if (!isRecord(parsed)) throw new Error('Invalid asset map');
    for (const value of Object.values(parsed)) {
      if (typeof value !== 'string') throw new Error('Invalid asset map entry');
    }
    return parsed as Record<string, string>;
  } catch (error) {
    throw new Error('Symbol-Assets von Cloud konnten nicht gelesen werden.', {
      cause: error,
    });
  }
}

export function getSyncJsonAssetRef(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const assetRef = value[ASSET_REF_KEY];
  return typeof assetRef === 'string' && ASSET_REF_PATTERN.test(assetRef) ? assetRef : null;
}

// Compress project JSON before the Supabase upsert to keep the JSONB payload
// small enough for PostgREST/Postgres statement timeouts.
export function encodeSyncJson(value: unknown, assetRef?: string): Record<string, string> {
  const compressed = gzipJsonWithSizeLimit(
    value,
    MAX_SYNC_PROJECT_COMPRESSED_BYTES,
    'Komprimierte Projektdaten sind zu groß für Cloud-Speicher.',
  );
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
      if (base64.length > Math.ceil(MAX_SYNC_PROJECT_COMPRESSED_BYTES / 3) * 4 + 4) {
        throw new Error('Komprimierte Projektdaten von Cloud sind zu groß.');
      }
      const compressed = base64ToBytes(base64);
      if (compressed.byteLength > MAX_SYNC_PROJECT_COMPRESSED_BYTES) {
        throw new Error('Komprimierte Projektdaten von Cloud sind zu groß.');
      }
      const unpacked = gunzipWithLimit(compressed, MAX_SYNC_PROJECT_BYTES);
      return JSON.parse(strFromU8(unpacked));
    } catch (error) {
      throw new Error('Komprimierte Projektdaten von Cloud konnten nicht gelesen werden.', {
        cause: error,
      });
    }
  }
  return value;
}
