export type ConnectSourceEnv = Record<string, string | undefined>;

// Only configured origins are allowed; never fall back to broad wildcard
// domains. Local builds without Supabase configuration stay on 'self'.
export function connectSourcesForEnvironment(env: ConnectSourceEnv): string {
  const sources = ["'self'"];
  const configured = env.VITE_SUPABASE_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        sources.push(url.origin);
        sources.push(`${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`);
      }
    } catch {
      // Invalid URLs are rejected by the sync configuration at runtime.
    }
  }
  return sources.join(' ');
}
