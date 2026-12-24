import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCloudSyncAvailability,
  isGitHubPagesHost,
  loadSupabaseSyncConfig,
  loadSupabaseSyncMode,
  normalizeSupabaseSyncConfig,
  saveSupabaseSyncMode,
} from './supabase-config';

function fakeJwt(role: string): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ role }));
  return `${header}.${payload}.signature`;
}

function mockLocalStorage(initial: Record<string, string> = {}): Map<string, string> {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  });
  return store;
}

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Cloud sync config', () => {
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
      'Bitte eine Cloud-URL angeben.',
    );
    expect(() => normalizeSupabaseSyncConfig({ url: 'not a url', anonKey: 'key' })).toThrow(
      'Die Cloud-URL ist ungültig.',
    );
    expect(() =>
      normalizeSupabaseSyncConfig({ url: 'ftp://demo.supabase.co', anonKey: 'key' }),
    ).toThrow('Die Cloud-URL muss mit http:// oder https:// beginnen.');
    expect(() =>
      normalizeSupabaseSyncConfig({ url: 'http://demo.supabase.co', anonKey: 'key' }),
    ).toThrow('Die Cloud-URL muss mit https:// beginnen (http:// nur für localhost).');
    expect(() =>
      normalizeSupabaseSyncConfig({
        url: 'https://user:pass@demo.supabase.co/?x=1',
        anonKey: 'key',
      }),
    ).toThrow('Die Cloud-URL darf keine Zugangsdaten, Parameter oder Fragmente enthalten.');
    expect(normalizeSupabaseSyncConfig({ url: 'http://localhost:54321', anonKey: 'key' }).url).toBe(
      'http://localhost:54321',
    );
    expect(() =>
      normalizeSupabaseSyncConfig({ url: 'https://demo.supabase.co', anonKey: '  ' }),
    ).toThrow('Bitte den Cloud-Anon-Key angeben.');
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

  it('loads the connection from Vite environment variables and ignores legacy localStorage config', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockLocalStorage({
      'cs-fairy.supabase-sync': JSON.stringify({
        url: 'https://legacy.supabase.co',
        anonKey: 'legacy-anon-key',
      }),
    });
    vi.stubEnv('VITE_SUPABASE_URL', ' https://demo.supabase.co/ ');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', ' public-anon-key ');

    expect(loadSupabaseSyncConfig()).toEqual({
      url: 'https://demo.supabase.co',
      anonKey: 'public-anon-key',
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('detects GitHub Pages hostnames and cloud availability', () => {
    expect(isGitHubPagesHost('miayl.github.io')).toBe(true);
    expect(isGitHubPagesHost('miayl.github.io.')).toBe(true);
    expect(isGitHubPagesHost('github.io')).toBe(true);
    expect(isGitHubPagesHost('sub.miayl.github.io')).toBe(true);
    expect(isGitHubPagesHost('notgithub.io')).toBe(false);
    expect(isGitHubPagesHost('github.io.example.com')).toBe(false);
    expect(isGitHubPagesHost('localhost')).toBe(false);

    const config = { url: 'https://demo.supabase.co', anonKey: 'public-anon-key' };
    expect(getCloudSyncAvailability(config, 'localhost')).toBe('available');
    expect(getCloudSyncAvailability(null, 'localhost')).toBe('not-configured');
    expect(getCloudSyncAvailability(config, 'miayl.github.io')).toBe('github-pages');
    expect(getCloudSyncAvailability(null, 'miayl.github.io')).toBe('github-pages');
  });

  it('ignores Cloud environment values on GitHub Pages without logging', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('window', { location: { hostname: 'miayl.github.io' } });
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');

    expect(loadSupabaseSyncConfig()).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('returns null and logs when Cloud environment values are empty', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockLocalStorage({
      'cs-fairy.supabase-sync': JSON.stringify({
        url: 'https://legacy.supabase.co',
        anonKey: 'legacy-anon-key',
      }),
    });

    expect(loadSupabaseSyncConfig()).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY'),
    );
  });

  it('returns null and logs when Cloud environment values are invalid', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_secret_do_not_use');

    expect(loadSupabaseSyncConfig()).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Cloud configuration from .env.local is invalid'),
    );
  });

  it('defaults to local mode without config and Cloud mode with config', () => {
    const storage = mockLocalStorage();
    expect(loadSupabaseSyncMode(false)).toBe('local');
    expect(loadSupabaseSyncMode(true)).toBe('supabase');

    saveSupabaseSyncMode('local');
    expect(storage.get('cs-fairy.sync-mode')).toBe('local');
    expect(loadSupabaseSyncMode(true)).toBe('local');
    expect(loadSupabaseSyncMode(false)).toBe('local');

    saveSupabaseSyncMode('supabase');
    expect(loadSupabaseSyncMode(true)).toBe('supabase');
  });
});
