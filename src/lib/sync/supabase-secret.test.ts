import { describe, expect, it } from 'vitest';
import { assertNoSupabaseSecretsInPublicEnv, isSupabaseSecretKey } from './supabase-secret';

function fakeJwt(role: string, padding = false): string {
  const encode = (value: object) => btoa(JSON.stringify(value));
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ role }).replace(/=+$/, '');
  return `${header}.${padding ? `${payload}=` : payload}.signature`;
}

describe('Supabase secret-key guard', () => {
  it('detects secret keys and service-role JWTs, including unpadded tokens', () => {
    expect(isSupabaseSecretKey('sb_secret_1234567890')).toBe(true);
    expect(isSupabaseSecretKey('  sb_secret_1234567890  ')).toBe(true);
    expect(isSupabaseSecretKey(fakeJwt('service_role'))).toBe(true);
    expect(isSupabaseSecretKey(fakeJwt('service_role', true))).toBe(true);
    expect(isSupabaseSecretKey(fakeJwt('anon'))).toBe(false);
    expect(isSupabaseSecretKey('public-anon-key')).toBe(false);
  });

  it('allows safe public environments', () => {
    expect(() =>
      assertNoSupabaseSecretsInPublicEnv({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: fakeJwt('anon'),
        VITE_SUPABASE_REALTIME: 'off',
        SUPABASE_SECRET_KEY: 'sb_secret_server_only',
      }),
    ).not.toThrow();
  });

  it('rejects VITE_ variables containing secret keys without leaking the value', () => {
    const secret = 'sb_secret_do_not_ship';
    expect(() =>
      assertNoSupabaseSecretsInPublicEnv({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: secret,
      }),
    ).toThrow(/VITE_SUPABASE_ANON_KEY/);
    try {
      assertNoSupabaseSecretsInPublicEnv({ VITE_SUPABASE_ANON_KEY: secret });
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }

    const serviceRoleJwt = fakeJwt('service_role');
    expect(() =>
      assertNoSupabaseSecretsInPublicEnv({
        VITE_SUPABASE_ANON_KEY: serviceRoleJwt,
      }),
    ).toThrow(/VITE_SUPABASE_ANON_KEY/);
    expect(() =>
      assertNoSupabaseSecretsInPublicEnv({
        VITE_SUPABASE_URL: `https://demo.supabase.co/?token=${serviceRoleJwt}`,
      }),
    ).toThrow(/VITE_SUPABASE_URL/);
  });
});
