export type PublicEnvironment = Record<string, string | undefined>;

function decodeJwtPayloadRole(token: string): string | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = (parts[1] ?? '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

export function isSupabaseSecretKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) return true;
  return decodeJwtPayloadRole(trimmed) === 'service_role';
}

function containsSecretKey(value: string): boolean {
  if (value.includes('sb_secret_')) return true;
  if (isSupabaseSecretKey(value)) return true;
  const jwtPattern = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
  for (const match of value.matchAll(jwtPattern)) {
    if (isSupabaseSecretKey(match[0])) return true;
  }
  return false;
}

/**
 * Vite embeds every VITE_* value referenced by client code into the public
 * bundle. Secret keys must never reach that stage, even if a runtime check
 * would later reject them, so fail the dev server/build before bundling.
 */
export function assertNoSupabaseSecretsInPublicEnv(env: PublicEnvironment): void {
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith('VITE_') || typeof value !== 'string') continue;
    if (!containsSecretKey(value)) continue;
    throw new Error(
      `Refusing to expose a Supabase secret key through ${name}. ` +
        'VITE_* values are embedded in the public bundle; use the public anon/publishable key for VITE_SUPABASE_ANON_KEY and keep service-role/secret keys only on the server or in Supabase Vault.',
    );
  }
}
