import { describe, expect, it } from 'vitest';
import { connectSourcesForEnvironment } from './connect-sources';

describe('CSP connect-src', () => {
  it('allows only self when no Supabase URL is configured', () => {
    expect(connectSourcesForEnvironment({})).toBe("'self'");
    expect(connectSourcesForEnvironment({ VITE_SUPABASE_URL: '  ' })).toBe("'self'");
  });

  it('allows only the configured Supabase origin and matching websocket origin', () => {
    expect(
      connectSourcesForEnvironment({ VITE_SUPABASE_URL: 'https://demo.supabase.co/project?x=1' }),
    ).toBe("'self' https://demo.supabase.co wss://demo.supabase.co");
    expect(connectSourcesForEnvironment({ VITE_SUPABASE_URL: 'http://localhost:54321' })).toBe(
      "'self' http://localhost:54321 ws://localhost:54321",
    );
  });

  it('ignores invalid and non-http URLs', () => {
    expect(connectSourcesForEnvironment({ VITE_SUPABASE_URL: 'not a url' })).toBe("'self'");
    expect(connectSourcesForEnvironment({ VITE_SUPABASE_URL: 'javascript:alert(1)' })).toBe(
      "'self'",
    );
    expect(connectSourcesForEnvironment({ VITE_SUPABASE_URL: 'ftp://demo.supabase.co' })).toBe(
      "'self'",
    );
  });
});
