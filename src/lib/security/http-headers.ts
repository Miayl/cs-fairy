const SCRIPT_SOURCE =
  "'self' 'sha256-LDcLoBoByllNvld+sCK3wR7DFcCXMD61gZFlJXnyFRk=' 'wasm-unsafe-eval'";

export interface ContentSecurityPolicyOptions {
  /** frame-ancestors is ignored in meta CSP and must be set via HTTP headers. */
  allowFrameAncestors?: boolean;
}

export function buildContentSecurityPolicy(
  connectSources: string,
  options: ContentSecurityPolicyOptions = {},
): string {
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    ...(options.allowFrameAncestors ? ["frame-ancestors 'none'"] : []),
    "form-action 'self'",
    `script-src ${SCRIPT_SOURCE}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src ${connectSources}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ];
  return directives.join('; ');
}

export interface HttpSecurityHeaderOptions {
  hsts?: boolean;
}

export function buildHttpSecurityHeaders(
  connectSources: string,
  options: HttpSecurityHeaderOptions = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': buildContentSecurityPolicy(connectSources, {
      allowFrameAncestors: true,
    }),
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  if (options.hsts !== false) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

export function formatStaticHostHeaders(headers: Record<string, string>): string {
  const lines = ['/*'];
  for (const [name, value] of Object.entries(headers)) {
    lines.push(`  ${name}: ${value}`);
  }
  return `${lines.join('\n')}\n`;
}
