import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { createPwaManifest, resolvePwaVariant } from './src/lib/pwa/config.ts';
import { connectSourcesForEnvironment } from './src/lib/security/connect-sources.ts';
import {
  buildContentSecurityPolicy,
  buildHttpSecurityHeaders,
  formatStaticHostHeaders,
} from './src/lib/security/http-headers.ts';
import { assertNoSupabaseSecretsInPublicEnv } from './src/lib/sync/supabase-secret.ts';

function readPackageVersion(): string {
  try {
    const raw = readFileSync(resolve(process.cwd(), 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const GITHUB_SHA_PATTERN = /^[0-9a-f]{40}$/i;
const GITHUB_REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function resolveBuildCommit(): { commit: string; commitUrl: string } {
  const githubSha = process.env.GITHUB_SHA?.trim();
  if (githubSha) {
    const commit = githubSha.slice(0, 7);
    if (!GITHUB_SHA_PATTERN.test(githubSha)) return { commit, commitUrl: '' };
    const repository = process.env.GITHUB_REPOSITORY?.trim();
    const repoPath =
      repository && GITHUB_REPOSITORY_PATTERN.test(repository) ? repository : 'Miayl/cs-fairy';
    return {
      commit,
      commitUrl: `https://github.com/${repoPath}/commit/${githubSha}`,
    };
  }
  try {
    const commit = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!commit) return { commit: 'local', commitUrl: '' };
    const status = execFileSync('git', ['status', '--porcelain'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return {
      commit: status.length > 0 ? `${commit}-dirty` : commit,
      commitUrl: '',
    };
  } catch {
    return { commit: 'local', commitUrl: '' };
  }
}

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  assertNoSupabaseSecretsInPublicEnv(env);
  const connectSources = connectSourcesForEnvironment(env);
  const devConnectSources =
    command === 'serve' ? `${connectSources} ws://localhost:* ws://127.0.0.1:*` : connectSources;
  const htmlCsp = buildContentSecurityPolicy(devConnectSources);
  const devSecurityHeaders = buildHttpSecurityHeaders(devConnectSources, { hsts: false });
  const previewSecurityHeaders = buildHttpSecurityHeaders(connectSources, { hsts: false });
  const productionSecurityHeaders = buildHttpSecurityHeaders(connectSources);
  const buildCommit = resolveBuildCommit();
  const pwaVariant = resolvePwaVariant(env);
  const pwaManifest = createPwaManifest(pwaVariant);
  const basePath = process.env.BASE_PATH || '/';
  const basePrefix = basePath.endsWith('/') ? basePath : `${basePath}/`;

  return {
    define: {
      __APP_VERSION__: JSON.stringify(readPackageVersion()),
      __APP_COMMIT__: JSON.stringify(buildCommit.commit),
      __APP_COMMIT_URL__: JSON.stringify(buildCommit.commitUrl),
    },
    plugins: [
      svelte(),
      {
        name: 'inject-pwa-html-placeholders',
        transformIndexHtml(html) {
          return html
            .replace('__CSP_POLICY__', htmlCsp)
            .replaceAll('__PWA_APP_NAME__', pwaVariant.name)
            .replaceAll('__PWA_THEME_COLOR__', pwaVariant.themeColor)
            .replaceAll(
              '__PWA_APPLE_TOUCH_ICON__',
              `${basePrefix}icons/${pwaVariant.id}/apple-touch-icon.png`,
            );
        },
        configureServer(server) {
          server.middlewares.use((_request, response, next) => {
            for (const [name, value] of Object.entries(devSecurityHeaders)) {
              response.setHeader(name, value);
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((_request, response, next) => {
            for (const [name, value] of Object.entries(previewSecurityHeaders)) {
              response.setHeader(name, value);
            }
            next();
          });
        },
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: '_headers',
            source: formatStaticHostHeaders(productionSecurityHeaders),
          });
        },
      },
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        devOptions: { enabled: false },
        manifest: pwaManifest,
        // Manifest icons are added to the precache automatically by VitePWA.
        includeAssets: ['favicon.ico', `icons/${pwaVariant.id}/apple-touch-icon.png`],
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,gz}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          clientsClaim: true,
          skipWaiting: false,
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    base: basePath,
  };
});
