import { describe, expect, it } from 'vitest';
import {
  buildContentSecurityPolicy,
  buildHttpSecurityHeaders,
  formatStaticHostHeaders,
} from './http-headers';

describe('security headers', () => {
  it('builds meta CSP without frame-ancestors and header CSP with it', () => {
    const meta = buildContentSecurityPolicy("'self' https://demo.supabase.co");
    const headers = buildHttpSecurityHeaders("'self' https://demo.supabase.co");

    expect(meta).toContain("connect-src 'self' https://demo.supabase.co");
    expect(meta).toContain("worker-src 'self' blob:");
    expect(meta).not.toContain('frame-ancestors');
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['Content-Security-Policy']).toContain(
      "connect-src 'self' https://demo.supabase.co",
    );
  });

  it('adds standard hardening headers and HSTS outside local dev', () => {
    const production = buildHttpSecurityHeaders("'self'");
    expect(production).toMatchObject({
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    expect(production['Strict-Transport-Security']).toContain('max-age=31536000');

    const local = buildHttpSecurityHeaders("'self'", { hsts: false });
    expect(local).not.toHaveProperty('Strict-Transport-Security');
  });

  it('formats a static-host _headers file', () => {
    const text = formatStaticHostHeaders({ 'X-Frame-Options': 'DENY' });
    expect(text).toBe('/*\n  X-Frame-Options: DENY\n');
  });
});
