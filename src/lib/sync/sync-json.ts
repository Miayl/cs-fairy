import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';

const COMPRESSED_KEY = '__csFairyGzip';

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

// Project JSON and especially history patches can contain many repeated
// preview/image data URLs. Compressing them before the Supabase upsert keeps
// the JSONB payload small enough for PostgREST/Postgres statement timeouts.
export function encodeSyncJson(value: unknown): Record<string, string> {
  const compressed = gzipSync(strToU8(JSON.stringify(value)), { level: 6 });
  return { [COMPRESSED_KEY]: bytesToBase64(compressed) };
}

export function decodeSyncJson(value: unknown): unknown {
  if (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    typeof (value as Record<string, unknown>)[COMPRESSED_KEY] === 'string'
  ) {
    try {
      const base64 = (value as Record<string, string>)[COMPRESSED_KEY] ?? '';
      return JSON.parse(strFromU8(gunzipSync(base64ToBytes(base64))));
    } catch (error) {
      throw new Error('Komprimierte Projektdaten von Supabase konnten nicht gelesen werden.', {
        cause: error,
      });
    }
  }
  return value;
}
