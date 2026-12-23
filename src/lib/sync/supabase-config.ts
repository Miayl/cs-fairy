export type SupabaseSyncMode = 'local' | 'supabase';

export interface SupabaseSyncConfig {
  url: string;
  anonKey: string;
}

const CONFIG_STORAGE_KEY = 'cs-fairy.supabase-sync';
const MODE_STORAGE_KEY = 'cs-fairy.sync-mode';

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
    throw new Error('Bitte eine Supabase-URL angeben.');
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Die Supabase-URL ist ungültig.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Die Supabase-URL muss mit http:// oder https:// beginnen.');
  }
  if (!anonKey) {
    throw new Error('Bitte den Supabase-Anon-Key angeben.');
  }
  if (isSecretKey(anonKey)) {
    throw new Error(
      'Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.',
    );
  }
  return { url, anonKey };
}

export function loadSupabaseSyncConfig(): SupabaseSyncConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw === null) return defaultSupabaseSyncConfig();
    if (raw === 'null') return null;
    const parsed = JSON.parse(raw) as Partial<SupabaseSyncConfig>;
    if (typeof parsed.url !== 'string' || typeof parsed.anonKey !== 'string') return null;
    return normalizeSupabaseSyncConfig({ url: parsed.url, anonKey: parsed.anonKey });
  } catch {
    return null;
  }
}

export function saveSupabaseSyncConfig(config: SupabaseSyncConfig | null): void {
  try {
    if (!config) {
      localStorage.setItem(CONFIG_STORAGE_KEY, 'null');
      return;
    }
    const normalized = normalizeSupabaseSyncConfig(config);
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error('Die Supabase-Konfiguration konnte nicht gespeichert werden.');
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

export function defaultSupabaseSyncConfig(): SupabaseSyncConfig | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (typeof url !== 'string' || typeof anonKey !== 'string') return null;
  try {
    return normalizeSupabaseSyncConfig({ url, anonKey });
  } catch {
    return null;
  }
}
