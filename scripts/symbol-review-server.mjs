#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const reviewDir = path.resolve(
  process.env.SYMBOL_REVIEW_DIR || path.join(projectRoot, '.symbol-review'),
);
const reviewPath = path.join(reviewDir, 'review.json');
const customSymbolsPath = path.resolve(
  process.env.SYMBOL_CUSTOM_TARGET ||
    path.join(projectRoot, 'src', 'lib', 'symbols', 'custom-symbols.ts'),
);
const builtinSymbolsPath = path.join(projectRoot, 'src', 'lib', 'symbols', 'stitch-symbols.ts');
const htmlPath = path.join(__dirname, 'symbol-review.html');
const port = Number(process.env.PORT || 4318);
const host = '127.0.0.1';
const csrfToken = randomBytes(32).toString('hex');
const allowedOrigins = new Set([`http://${host}:${port}`, `http://localhost:${port}`]);
const allowedStatuses = new Set(['pending', 'accepted', 'rejected']);
const responseSecurityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

async function loadCandidates() {
  try {
    const parsed = JSON.parse(await readFile(reviewPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function saveCandidates(candidates) {
  await mkdir(reviewDir, { recursive: true });
  await writeFile(reviewPath, `${JSON.stringify(candidates, null, 2)}\n`);
}

function escapeTsString(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderCustomSymbols(candidates) {
  const accepted = candidates.filter((candidate) => candidate.status === 'accepted');
  const lines = [
    '// Managed by scripts/symbol-review-server.mjs through the local vector',
    '// symbol review workflow. Accepted candidates are written to this file.',
    "import type { StitchSymbol } from './stitch-symbols';",
    '',
    'export const CUSTOM_STITCH_SYMBOLS: readonly StitchSymbol[] = [',
  ];
  for (const candidate of accepted) {
    lines.push('  {');
    lines.push(`    id: '${escapeTsString(candidate.id)}',`);
    lines.push(`    name: '${escapeTsString(candidate.name)}',`);
    lines.push(`    category: '${escapeTsString(candidate.category)}',`);
    lines.push(`    path: '${escapeTsString(candidate.path)}',`);
    lines.push('  },');
  }
  lines.push('];');
  lines.push('');
  return { content: lines.join('\n'), applied: accepted.length };
}

function decodeTsString(value) {
  return value.replace(/\\(['\\rnt])/g, (_match, code) => {
    if (code === 'n') return '\n';
    if (code === 'r') return '\r';
    if (code === 't') return '\t';
    return code;
  });
}

async function loadSymbolLibrary() {
  const symbols = [];
  for (const filePath of [builtinSymbolsPath, customSymbolsPath]) {
    try {
      const source = await readFile(filePath, 'utf8');
      const pattern =
        /\{\s*id:\s*'((?:[^'\\]|\\.)*)',\s*(?:character:\s*'((?:[^'\\]|\\.)*)',\s*)?name:\s*'((?:[^'\\]|\\.)*)',\s*category:\s*'((?:[^'\\]|\\.)*)',\s*path:\s*'((?:[^'\\]|\\.)*)',\s*\}/g;
      for (const match of source.matchAll(pattern)) {
        const symbol = {
          id: decodeTsString(match[1] || ''),
          name: decodeTsString(match[3] || ''),
          category: decodeTsString(match[4] || ''),
          path: decodeTsString(match[5] || ''),
        };
        if (match[2] !== undefined) symbol.character = decodeTsString(match[2]);
        if (symbol.id && symbol.name && symbol.path) symbols.push(symbol);
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
        throw error;
      }
    }
  }
  return symbols;
}

async function collectCategoriesFromFile(filePath, categories) {
  try {
    const source = await readFile(filePath, 'utf8');
    const pattern = /category:\s*'((?:[^'\\]|\\.)*)'/g;
    for (const match of source.matchAll(pattern)) {
      const category = decodeTsString(match[1] || '').trim();
      if (category && !categories.includes(category)) categories.push(category);
    }
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }
}

async function loadCategories(candidates) {
  const categories = [];
  await collectCategoriesFromFile(builtinSymbolsPath, categories);
  await collectCategoriesFromFile(customSymbolsPath, categories);
  for (const candidate of candidates) {
    if (typeof candidate.category === 'string') {
      const category = candidate.category.trim();
      if (category && !categories.includes(category)) categories.push(category);
    }
  }
  return categories;
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    ...responseSecurityHeaders,
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(payload));
}

function isAuthorizedMutation(request) {
  const origin = request.headers.origin;
  if (typeof origin === 'string' && !allowedOrigins.has(origin)) return false;
  const fetchSite = request.headers['sec-fetch-site'];
  if (typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false;
  }
  const contentType = String(request.headers['content-type'] ?? '')
    .toLowerCase()
    .trim();
  if (!contentType.startsWith('application/json')) return false;
  const token = request.headers['x-csrf-token'];
  if (typeof token !== 'string') return false;
  const provided = Buffer.from(token);
  const expected = Buffer.from(csrfToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

async function readJsonBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error('Anfrage zu groß.');
  }
  if (!body.trim()) return {};
  return JSON.parse(body);
}

function sanitizeCandidateUpdate(candidate, changes) {
  const next = { ...candidate };
  if (changes.name !== undefined) {
    const name = String(changes.name).trim();
    if (name.length > 0) next.name = name;
  }
  if (changes.category !== undefined) {
    const category = String(changes.category).trim();
    if (category.length > 0) next.category = category;
  }
  if (changes.path !== undefined) {
    const editedPath = String(changes.path).trim();
    if (editedPath.length === 0) throw new Error('Leerer Vektorpfad.');
    next.path = editedPath;
  }
  if (changes.originalPath !== undefined) {
    if (changes.originalPath === null) {
      delete next.originalPath;
    } else {
      const originalPath = String(changes.originalPath).trim();
      if (originalPath.length > 0) next.originalPath = originalPath;
    }
  }
  if (changes.status !== undefined) {
    const status = String(changes.status);
    if (!allowedStatuses.has(status)) throw new Error('Ungültiger Status.');
    next.status = status;
  }
  return next;
}

async function retraceImageDataUrl(dataUrl) {
  const match = /^data:image\/png;base64,(.+)$/s.exec(String(dataUrl));
  if (!match) throw new Error('Ungültige Bilddaten.');
  const bytes = Buffer.from(match[1] || '', 'base64');
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'cs-fairy-retrace-'));
  try {
    const imagePath = path.join(tempDir, 'edited.png');
    await writeFile(imagePath, bytes);
    const python = process.env.PYTHON || 'python3';
    const { stdout } = await execFileAsync(python, [
      path.join(__dirname, 'retrace-symbol-icon.py'),
      imagePath,
    ]);
    const editedPath = stdout.trim();
    if (!editedPath) throw new Error('Kein Vektorpfad erzeugt.');
    return editedPath;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

function isValidCandidate(candidate) {
  return (
    candidate &&
    typeof candidate === 'object' &&
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.name === 'string' &&
    candidate.name.length > 0 &&
    typeof candidate.category === 'string' &&
    candidate.category.length > 0 &&
    typeof candidate.path === 'string' &&
    candidate.path.length > 0 &&
    allowedStatuses.has(candidate.status)
  );
}

const server = createServer(async (request, response) => {
  try {
    const requestUrl = new URL(request.url || '/', `http://${host}:${port}`);
    if (request.method !== 'GET' && request.method !== 'HEAD' && !isAuthorizedMutation(request)) {
      sendJson(response, 403, { error: 'Ungültige oder fehlende CSRF-/Origin-Prüfung.' });
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/') {
      const html = (await readFile(htmlPath, 'utf8')).replace('__CSRF_TOKEN__', csrfToken);
      response.writeHead(200, {
        ...responseSecurityHeaders,
        'Content-Type': 'text/html; charset=utf-8',
      });
      response.end(html);
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/api/candidates') {
      sendJson(response, 200, await loadCandidates());
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/api/categories') {
      const candidates = await loadCandidates();
      sendJson(response, 200, await loadCategories(candidates));
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/api/library-symbols') {
      sendJson(response, 200, await loadSymbolLibrary());
      return;
    }
    const candidateMatch = requestUrl.pathname.match(/^\/api\/candidates\/([^/]+)$/);
    if (candidateMatch && request.method === 'PUT') {
      const id = decodeURIComponent(candidateMatch[1] || '');
      const candidates = await loadCandidates();
      const index = candidates.findIndex((candidate) => candidate.id === id);
      if (index < 0) {
        sendJson(response, 404, { error: 'Kandidat nicht gefunden.' });
        return;
      }
      const changes = await readJsonBody(request);
      const updated = sanitizeCandidateUpdate(candidates[index], changes);
      candidates[index] = updated;
      await saveCandidates(candidates);
      sendJson(response, 200, updated);
      return;
    }
    const retraceMatch = requestUrl.pathname.match(/^\/api\/candidates\/([^/]+)\/retrace$/);
    if (retraceMatch && request.method === 'POST') {
      const id = decodeURIComponent(retraceMatch[1] || '');
      const candidates = await loadCandidates();
      const index = candidates.findIndex((candidate) => candidate.id === id);
      if (index < 0) {
        sendJson(response, 404, { error: 'Kandidat nicht gefunden.' });
        return;
      }
      const body = await readJsonBody(request);
      const editedPath = await retraceImageDataUrl(body.imageDataUrl);
      const previous = candidates[index];
      candidates[index] = {
        ...previous,
        originalPath: previous.originalPath ?? previous.path,
        path: editedPath,
      };
      await saveCandidates(candidates);
      sendJson(response, 200, candidates[index]);
      return;
    }
    const restoreMatch = requestUrl.pathname.match(
      /^\/api\/candidates\/([^/]+)\/restore-original$/,
    );
    if (restoreMatch && request.method === 'POST') {
      const id = decodeURIComponent(restoreMatch[1] || '');
      const candidates = await loadCandidates();
      const index = candidates.findIndex((candidate) => candidate.id === id);
      if (index < 0) {
        sendJson(response, 404, { error: 'Kandidat nicht gefunden.' });
        return;
      }
      const candidate = { ...candidates[index] };
      if (typeof candidate.originalPath === 'string') {
        candidate.path = candidate.originalPath;
        delete candidate.originalPath;
      }
      candidates[index] = candidate;
      await saveCandidates(candidates);
      sendJson(response, 200, candidate);
      return;
    }
    if (request.method === 'POST' && requestUrl.pathname === '/api/apply') {
      const candidates = await loadCandidates();
      if (!candidates.every(isValidCandidate)) {
        sendJson(response, 500, { error: 'review.json enthält ungültige Kandidaten.' });
        return;
      }
      const { content, applied } = renderCustomSymbols(candidates);
      await mkdir(path.dirname(customSymbolsPath), { recursive: true });
      await writeFile(customSymbolsPath, content);
      sendJson(response, 200, {
        applied,
        target: path.relative(process.cwd(), customSymbolsPath) || customSymbolsPath,
      });
      return;
    }
    response.writeHead(404, {
      ...responseSecurityHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
    });
    response.end('Not found');
  } catch (error) {
    console.error('Symbol review server error', error);
    sendJson(response, 500, {
      error: error instanceof Error ? error.message : 'Unbekannter Serverfehler.',
    });
  }
});

server.listen(port, host, () => {
  console.log(`Vektor-Symbol Review läuft auf http://${host}:${port}/`);
  console.log(`Review-Datei: ${reviewPath}`);
  console.log(`Ziel: ${customSymbolsPath}`);
});
