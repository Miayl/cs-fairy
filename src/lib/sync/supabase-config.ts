export type SupabaseSyncMode = 'local' | 'supabase';

export interface SupabaseSyncConfig {
  url: string;
  anonKey: string;
}

export type CloudSyncAvailability = 'available' | 'not-configured' | 'github-pages';

export function isGitHubPagesHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, '');
  return normalized === 'github.io' || normalized.endsWith('.github.io');
}

export function getCloudSyncAvailability(
  config: SupabaseSyncConfig | null,
  hostname: string,
): CloudSyncAvailability {
  if (isGitHubPagesHost(hostname)) return 'github-pages';
  return config ? 'available' : 'not-configured';
}

function currentHostname(): string {
  if (typeof window === 'undefined' || typeof window.location?.hostname !== 'string') return '';
  return window.location.hostname;
}

const MODE_STORAGE_KEY = 'cs-fairy.sync-mode';
const ENV_NAMES = 'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY';

function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      role?: unknown;
    };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

export function normalizeSupabaseSyncConfig(input: SupabaseSyncConfig): SupabaseSyncConfig {
  const url = input.url.trim().replace(/\/+$/, '');
  const anonKey = input.anonKey.trim();
  if (!url) {
    throw new Error('Bitte eine Cloud-URL angeben.');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Die Cloud-URL ist ungültig.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Die Cloud-URL muss mit http:// oder https:// beginnen.');
  }
  if (
    parsed.protocol === 'http:' &&
    parsed.hostname !== 'localhost' &&
    parsed.hostname !== '127.0.0.1' &&
    parsed.hostname !== '::1'
  ) {
    throw new Error('Die Cloud-URL muss mit https:// beginnen (http:// nur für localhost).');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Die Cloud-URL darf keine Zugangsdaten, Parameter oder Fragmente enthalten.');
  }
  if (!anonKey) {
    throw new Error('Bitte den Cloud-Anon-Key angeben.');
  }
  if (isSecretKey(anonKey)) {
    throw new Error(
      'Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.',
    );
  }
  return { url, anonKey };
}

export function loadSupabaseSyncConfig(): SupabaseSyncConfig | null {
  if (isGitHubPagesHost(currentHostname())) return null;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (typeof url !== 'string' || typeof anonKey !== 'string') return null;
  if (!url.trim() || !anonKey.trim()) {
    console.error(
      `Cloud configuration is missing. Set ${ENV_NAMES} in .env.local and restart the app.`,
    );
    return null;
  }
  try {
    return normalizeSupabaseSyncConfig({ url, anonKey });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Cloud configuration from .env.local is invalid: ${message}`);
    return null;
  }
}

export function loadSupabaseSyncMode(hasConfig: boolean): SupabaseSyncMode {
  if (!hasConfig) return 'local';
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === 'local' ? 'local' : 'supabase';
  } catch {
    return 'supabase';
  }
}

export function saveSupabaseSyncMode(mode: SupabaseSyncMode): void {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Storage may be unavailable in restricted browser modes.
  }
}
