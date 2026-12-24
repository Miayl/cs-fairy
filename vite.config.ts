import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';

function connectSourcesForEnvironment(env: Record<string, string | undefined>): string {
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
  if (sources.length === 1) {
    sources.push('https://*.supabase.co', 'wss://*.supabase.co');
  }
  return sources.join(' ');
}

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const connectSources = connectSourcesForEnvironment(env);
  const devConnectSources =
    command === 'serve' ? `${connectSources} ws://localhost:* ws://127.0.0.1:*` : connectSources;

  return {
    plugins: [
      svelte(),
      {
        name: 'inject-csp-connect-src',
        transformIndexHtml(html) {
          return html.replace('__CSP_CONNECT_SRC__', devConnectSources);
        },
      },
    ],
    base: process.env.BASE_PATH || '/',
  };
});
