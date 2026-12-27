import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';
import { connectSourcesForEnvironment } from './src/lib/security/connect-sources.ts';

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
