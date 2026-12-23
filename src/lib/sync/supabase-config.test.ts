import { describe, expect, it } from 'vitest';
import { normalizeSupabaseSyncConfig } from './supabase-config';

function fakeJwt(role: string): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ role }));
  return `${header}.${payload}.signature`;
}

describe('Supabase sync config', () => {
  it('trims values and removes trailing slashes', () => {
    expect(
      normalizeSupabaseSyncConfig({
        url: '  https://demo.supabase.co/  ',
        anonKey: '  public-anon-key  ',
      }),
    ).toEqual({
      url: 'https://demo.supabase.co',
      anonKey: 'public-anon-key',
    });
  });

  it('validates URL and key and rejects secret keys', () => {
    expect(() => normalizeSupabaseSyncConfig({ url: '', anonKey: 'key' })).toThrow(
      'Bitte eine Supabase-URL angeben.',
    );
    expect(() => normalizeSupabaseSyncConfig({ url: 'not a url', anonKey: 'key' })).toThrow(
      'Die Supabase-URL ist ungültig.',
    );
    expect(() =>
      normalizeSupabaseSyncConfig({ url: 'ftp://demo.supabase.co', anonKey: 'key' }),
    ).toThrow('Die Supabase-URL muss mit http:// oder https:// beginnen.');
    expect(() =>
      normalizeSupabaseSyncConfig({ url: 'https://demo.supabase.co', anonKey: '  ' }),
    ).toThrow('Bitte den Supabase-Anon-Key angeben.');
    expect(() =>
      normalizeSupabaseSyncConfig({
        url: 'https://demo.supabase.co',
        anonKey: 'sb_secret_1234567890',
      }),
    ).toThrow('Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.');
    expect(() =>
      normalizeSupabaseSyncConfig({
        url: 'https://demo.supabase.co',
        anonKey: fakeJwt('service_role'),
      }),
    ).toThrow('Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.');
    expect(
      normalizeSupabaseSyncConfig({
        url: 'https://demo.supabase.co',
        anonKey: fakeJwt('anon'),
      }).anonKey,
    ).toBe(fakeJwt('anon'));
  });
});
