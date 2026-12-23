import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type Route, test } from '@playwright/test';
import {
  decodeSyncAssets,
  decodeSyncJson,
  encodeSyncJson,
  getSyncJsonAssetRef,
} from '../../src/lib/sync/sync-json';

const chartFixture = fileURLToPath(new URL('./fixtures/chart.svg', import.meta.url));
const USER_ID = '11111111-1111-4111-8111-111111111111';
const STORAGE_BUCKET = 'project-images';

interface MockProjectRow {
  project_id: string;
  name: string;
  revision: number;
  updated_at: string;
  deleted_at: string | null;
  project_json: Record<string, unknown>;
}

interface MockImageRow {
  project_id: string;
  image_id: string;
  mime_type: string;
  size: number;
  sha256: string | null;
  storage_path: string;
}

class MockSupabase {
  offline = false;
  readonly projects = new Map<string, MockProjectRow>();
  readonly images = new Map<string, MockImageRow>();
  readonly storage = new Map<string, Uint8Array>();
  projectUpserts = 0;

  async handle(route: Route): Promise<void> {
    if (this.offline) {
      await route.abort('failed');
      return;
    }
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === '/auth/v1/token' || path === '/auth/v1/signup') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(createSession()),
      });
      return;
    }

    if (path === '/rest/v1/projects') {
      if (request.method() === 'GET') {
        const select = url.searchParams.get('select') ?? '';
        const filter = url.searchParams.get('project_id');
        let rows = [...this.projects.values()];
        if (filter?.startsWith('eq.')) {
          const id = filter.slice(3);
          rows = rows.filter((row) => row.project_id === id);
        }
        rows.sort((left, right) => left.project_id.localeCompare(right.project_id));
        if (select === 'updated_at' || select === 'updated_at,revision') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(
              select === 'updated_at'
                ? rows.map((row) => ({ updated_at: row.updated_at }))
                : rows.map((row) => ({ updated_at: row.updated_at, revision: row.revision })),
            ),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rows),
        });
        return;
      }
      if (request.method() === 'POST') {
        const row = request.postDataJSON() as Record<string, unknown>;
        if ('history_json' in row) {
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'PGRST204',
              message: "Could not find the 'history_json' column of 'projects' in the schema cache",
            }),
          });
          return;
        }
        this.projectUpserts += 1;
        const projectId = String(row.project_id);
        this.projects.set(projectId, {
          project_id: projectId,
          name: String(row.name),
          revision: Number(row.revision),
          updated_at: String(row.updated_at),
          deleted_at: typeof row.deleted_at === 'string' ? row.deleted_at : null,
          project_json: row.project_json as Record<string, unknown>,
        });
        await route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
        return;
      }
      if (request.method() === 'PATCH') {
        const patch = request.postDataJSON() as Record<string, unknown>;
        const filter = url.searchParams.get('project_id');
        if (filter?.startsWith('eq.')) {
          const row = this.projects.get(filter.slice(3));
          if (row) {
            if (typeof patch.deleted_at === 'string') row.deleted_at = patch.deleted_at;
            if (typeof patch.updated_at === 'string') row.updated_at = patch.updated_at;
          }
        }
        await route.fulfill({ status: 204, body: '' });
        return;
      }
    }

    if (path === '/rest/v1/project_images') {
      if (request.method() === 'GET') {
        const rows = [...this.images.values()].sort((left, right) =>
          left.image_id.localeCompare(right.image_id),
        );
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rows),
        });
        return;
      }
      if (request.method() === 'POST') {
        const row = request.postDataJSON() as MockImageRow;
        this.images.set(row.image_id, {
          project_id: row.project_id,
          image_id: row.image_id,
          mime_type: row.mime_type,
          size: Number(row.size),
          sha256: row.sha256 ?? null,
          storage_path: row.storage_path,
        });
        await route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
        return;
      }
    }

    const storagePrefix = `/storage/v1/object/${STORAGE_BUCKET}/`;
    if (path.startsWith(storagePrefix)) {
      const storagePath = decodeURIComponent(path.slice(storagePrefix.length));
      if (request.method() === 'POST' || request.method() === 'PUT') {
        const body = request.postDataBuffer();
        if (!body) {
          await route.fulfill({ status: 400, contentType: 'application/json', body: '{}' });
          return;
        }
        this.storage.set(storagePath, new Uint8Array(body));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ Key: `${STORAGE_BUCKET}/${storagePath}` }),
        });
        return;
      }
      if (request.method() === 'GET') {
        const bytes = this.storage.get(storagePath);
        if (!bytes) {
          await route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Not found' }),
          });
          return;
        }
        const imageRow = [...this.images.values()].find(
          (image) => image.storage_path === storagePath,
        );
        await route.fulfill({
          status: 200,
          contentType: imageRow?.mime_type ?? 'application/octet-stream',
          body: Buffer.from(bytes),
        });
        return;
      }
    }

    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ message: `Unhandled mock request: ${request.method()} ${url}` }),
    });
  }
}

function createSession() {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: 'mock-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: 'mock-refresh-token',
    user: {
      id: USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'sync-test@example.com',
      email_confirmed_at: '2026-01-01T00:00:00.000Z',
      phone: '',
      confirmed_at: '2026-01-01T00:00:00.000Z',
      last_sign_in_at: '2026-01-01T00:00:00.000Z',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      identities: [],
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      is_anonymous: false,
    },
  };
}

async function prepareSyncStorage(
  page: Page,
  url: string,
  options: { signedIn?: boolean } = {},
): Promise<void> {
  const session = createSession();
  await page.addInitScript(
    ({ supabaseUrl, sessionValue, signedIn }) => {
      localStorage.setItem(
        'cs-fairy.supabase-sync',
        JSON.stringify({ url: supabaseUrl, anonKey: 'test-anon-key' }),
      );
      if (signedIn) {
        const host = new URL(supabaseUrl).hostname.split('.')[0];
        localStorage.setItem(`sb-${host}-auth-token`, JSON.stringify(sessionValue));
      }
    },
    { supabaseUrl: url, sessionValue: session, signedIn: options.signedIn !== false },
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-language-touched')) {
      localStorage.setItem('cs-fairy.language', 'de');
    }
  });
});

test('switches between local and Supabase mode and syncs queued changes on return', async ({
  page,
}) => {
  const backend = new MockSupabase();
  await prepareSyncStorage(page, 'https://mock-supabase.test');
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Aktuell');
  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();

  const localButton = dialog.getByRole('button', { name: 'Lokal', exact: true });
  const supabaseButton = dialog.getByRole('button', { name: 'Supabase', exact: true });
  await expect(supabaseButton).toHaveAttribute('aria-pressed', 'true');

  await localButton.click();
  await expect(localButton).toHaveAttribute('aria-pressed', 'true');
  await expect(supabaseButton).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.locator('.sync-status-line')).toContainText('Lokal');
  await expect(dialog.locator('.sync-message')).toContainText('Lokaler Modus aktiv');
  await dialog.getByRole('button', { name: 'Synchronisations-Einstellungen schließen' }).click();
  await expect(syncButton).toContainText('Sync: Lokal');

  await page.getByLabel('Projektname').fill('E2E-Lokal');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-Lokal' })).toBeVisible();
  await expect(syncButton).toContainText('Sync: Lokal');
  expect(backend.projects.size).toBe(0);

  await page.reload();
  await expect(syncButton).toContainText('Sync: Lokal');
  await expect(page.getByText('E2E-Lokal')).toBeVisible();
  await syncButton.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Ausstehende Änderungen: 1');
  await expect(dialog.getByText('Im lokalen Modus', { exact: false })).toBeVisible();

  await supabaseButton.click();
  await expect(supabaseButton).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog).toContainText('Ausstehende Änderungen: 0');
  await expect
    .poll(() => [...backend.projects.values()].map((project) => project.name))
    .toContain('E2E-Lokal');
  await expect(syncButton).toContainText('Sync: Aktuell');
});

test('configures Supabase and signs in through the sync settings dialog', async ({ page }) => {
  const backend = new MockSupabase();
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));
  await page.goto('/');

  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Nur lokal');
  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();

  const urlInput = dialog.getByLabel('Supabase-URL');
  const keyInput = dialog.getByLabel('Anon-/Publishable-Key');
  await expect(urlInput).toHaveAttribute('type', 'password');
  await expect(keyInput).toHaveAttribute('type', 'password');
  const toggleSecrets = dialog.getByRole('button', { name: 'URL und Key anzeigen', exact: true });
  await expect(toggleSecrets.locator('svg[data-icon="eye"]')).toBeVisible();
  await toggleSecrets.click();
  await expect(urlInput).toHaveAttribute('type', 'url');
  await expect(keyInput).toHaveAttribute('type', 'text');
  const hideSecrets = dialog.getByRole('button', { name: 'URL und Key verbergen', exact: true });
  await expect(hideSecrets.locator('svg[data-icon="eye-off"]')).toBeVisible();
  await hideSecrets.click();
  await expect(urlInput).toHaveAttribute('type', 'password');
  await expect(keyInput).toHaveAttribute('type', 'password');

  await urlInput.fill('https://mock-supabase.test');
  await keyInput.fill('sb_secret_do_not_use');
  const saveConfigButton = dialog.getByRole('button', {
    name: 'Konfiguration speichern',
    exact: true,
  });
  await expect(saveConfigButton.locator('svg[data-icon="save"]')).toBeVisible();
  await expect(saveConfigButton).toHaveText('');
  await saveConfigButton.click();
  await expect(dialog.locator('.sync-message.error')).toContainText(
    'Bitte den Anon-/Publishable-Key verwenden, niemals den Service-Role-/Secret-Key.',
  );
  await expect(syncButton).toContainText('Sync: Nur lokal');

  await keyInput.fill('test-anon-key');
  await dialog.getByRole('button', { name: 'Konfiguration speichern' }).click();
  await expect(dialog.locator('.sync-message')).toContainText(
    'Supabase-Konfiguration gespeichert.',
  );
  await expect(dialog.locator('.sync-status-line')).toContainText('Supabase: abgemeldet');
  await expect(dialog.locator('.sync-url')).toHaveText('••••••••••••');
  await expect(dialog.getByText('Nur der öffentliche Anon-/Publishable-Key')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'URL und Key anzeigen', exact: true }).click();
  await expect(dialog.locator('.sync-url')).toHaveText('https://mock-supabase.test');
  await expect(urlInput).toHaveValue('https://mock-supabase.test');
  await expect(keyInput).toHaveValue('test-anon-key');
  await dialog.getByRole('button', { name: 'URL und Key verbergen', exact: true }).click();
  await expect(dialog.locator('.sync-url')).toHaveText('••••••••••••');

  await dialog.getByLabel('E-Mail').fill('sync-test@example.com');
  await dialog.getByLabel('Passwort').fill('secret123');
  await dialog.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(dialog).toContainText('Angemeldet als');
  await expect(dialog).toContainText('sync-test@example.com');
  await expect(syncButton).toContainText('Sync: Aktuell');

  await dialog.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(dialog.locator('.sync-message')).toContainText('Abgemeldet');
  await expect(dialog.locator('.sync-status-line')).toContainText('Supabase: abgemeldet');
});

test('falls back to local storage and queues changes while Supabase is unreachable', async ({
  page,
}) => {
  const backend = new MockSupabase();
  backend.offline = true;
  await prepareSyncStorage(page, 'https://mock-supabase.test');
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Offline', { timeout: 15000 });

  await page.getByLabel('Projektname').fill('E2E-Offline-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(syncButton).toContainText('1 ausstehend');
  await expect(page.getByRole('heading', { name: 'E2E-Offline-Projekt' })).toBeVisible();

  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Ausstehende Änderungen: 1');
  await expect(dialog).toContainText(
    'Ausstehende Änderungen werden automatisch nachgeholt, sobald Supabase erreichbar ist.',
  );

  backend.offline = false;
  await dialog.getByRole('button', { name: 'Jetzt synchronisieren', exact: true }).click();
  await expect(dialog.locator('.sync-success')).toContainText('Synchronisierung abgeschlossen');
  await expect(dialog).toContainText('Ausstehende Änderungen: 0');
  await expect
    .poll(() => [...backend.projects.values()].map((project) => project.name))
    .toContain('E2E-Offline-Projekt');
  await expect(syncButton).toContainText('Sync: Aktuell');

  await page.getByRole('button', { name: 'Synchronisations-Einstellungen schließen' }).click();
  await page.reload();
  await expect(page.getByText('E2E-Offline-Projekt')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('pulls and pushes projects and images through a mocked Supabase backend', async ({ page }) => {
  const backend = new MockSupabase();
  const chartBytes = new Uint8Array(readFileSync(chartFixture));
  const remoteProjectId = '00000000-0000-4000-8000-000000000042';
  const remoteImageId = '00000000-0000-4000-8000-000000000043';
  const remoteTimestamp = '2026-01-02T03:04:05.000Z';
  const remoteStoragePath = `${USER_ID}/${remoteImageId}.svg`;
  const remoteProject = {
    schemaVersion: 1,
    id: remoteProjectId,
    name: 'Remote-Projekt',
    createdAt: remoteTimestamp,
    updatedAt: remoteTimestamp,
    revision: 1,
    activeStep: 'tracing',
    images: [
      {
        id: remoteImageId,
        kind: 'chart',
        fileName: 'chart.svg',
        mimeType: 'image/svg+xml',
        size: chartBytes.byteLength,
        width: 500,
        height: 400,
        createdAt: remoteTimestamp,
      },
    ],
    grids: [],
    flosses: [
      {
        id: 'floss-remote',
        stitchType: 'cross',
        brand: 'anchor',
        count: 2,
        number: '310',
        createdAt: remoteTimestamp,
      },
    ],
    assignments: [],
    keyFlossCandidates: [],
    keyFlossDiscards: [],
    symbolThreshold: 0.8,
  };
  backend.projects.set(remoteProjectId, {
    project_id: remoteProjectId,
    name: remoteProject.name,
    revision: 1,
    updated_at: remoteTimestamp,
    deleted_at: null,
    project_json: remoteProject,
  });
  backend.images.set(remoteImageId, {
    project_id: remoteProjectId,
    image_id: remoteImageId,
    mime_type: 'image/svg+xml',
    size: chartBytes.byteLength,
    sha256: null,
    storage_path: remoteStoragePath,
  });
  backend.storage.set(remoteStoragePath, chartBytes);

  await prepareSyncStorage(page, 'https://mock-supabase.test');
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('Remote-Projekt');
  await expect(syncButton).toContainText('Sync: Aktuell');

  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Remote-Projekt' })).toBeVisible();
  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await expect(page.locator('.image-card img')).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();

  await page.getByLabel('Projektname').fill('Lokales Sync-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lokales Sync-Projekt' })).toBeVisible();
  await expect
    .poll(() => [...backend.projects.values()].map((project) => project.name).sort())
    .toEqual(['Lokales Sync-Projekt', 'Remote-Projekt']);
  await expect(syncButton).toContainText('Sync: Aktuell');

  await page.locator('input[type="file"]').setInputFiles(chartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();
  await expect.poll(() => backend.images.size).toBe(2);
  await expect.poll(() => backend.storage.size).toBe(2);
  await expect
    .poll(() => {
      const localProject = [...backend.projects.values()].find(
        (project) => project.name === 'Lokales Sync-Projekt',
      );
      const decoded = decodeSyncJson(localProject?.project_json) as
        | Record<string, unknown>
        | undefined;
      const images = decoded?.images;
      return Array.isArray(images) ? images.length : 0;
    })
    .toBe(1);
  await expect(syncButton).toContainText('Sync: Aktuell');

  const localRemote = [...backend.projects.values()].find(
    (project) => project.name === 'Lokales Sync-Projekt',
  );
  expect(Object.keys(localRemote?.project_json ?? {})).toEqual(['__csFairyGzip']);
  expect(decodeSyncJson(localRemote?.project_json)).toMatchObject({
    name: 'Lokales Sync-Projekt',
  });
});

test('reads compressed project JSON pushed by another device', async ({ page }) => {
  const backend = new MockSupabase();
  const projectId = '00000000-0000-4000-8000-000000000044';
  const timestamp = '2026-01-03T04:05:06.000Z';
  const remoteProject = {
    schemaVersion: 1,
    id: projectId,
    name: 'Komprimiertes Remote-Projekt',
    createdAt: timestamp,
    updatedAt: timestamp,
    revision: 1,
    activeStep: 'tracing',
    images: [],
    grids: [],
    flosses: [],
    assignments: [],
    keyFlossCandidates: [],
    keyFlossDiscards: [],
    symbolThreshold: 0.8,
  };
  backend.projects.set(projectId, {
    project_id: projectId,
    name: remoteProject.name,
    revision: 1,
    updated_at: timestamp,
    deleted_at: null,
    project_json: encodeSyncJson(remoteProject),
  });

  await prepareSyncStorage(page, 'https://mock-supabase.test');
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));

  await page.goto('/');
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('Komprimiertes Remote-Projekt');
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Komprimiertes Remote-Projekt' })).toBeVisible();
});

test('extracts inline image assets into Storage and restores them on another device', async ({
  page,
}) => {
  const backend = new MockSupabase();
  const icon =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3G1QAAAABJRU5ErkJggg==';
  const preview = `data:image/png;base64,${'A'.repeat(12000)}`;
  await prepareSyncStorage(page, 'https://mock-supabase.test');
  await page.addInitScript(() => {
    if (localStorage.getItem('e2e-asset-seeded')) return;
    localStorage.setItem('cs-fairy.sync-mode', 'local');
    localStorage.setItem('e2e-asset-seeded', '1');
  });
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toBeVisible();
  await page.getByLabel('Projektname').fill('E2E-AssetSync');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-AssetSync' })).toBeVisible();

  const seeded = await page.evaluate(
    async ({ iconDataUrl, previewDataUrl }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('cs-fairy');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Database open failed'));
      });
      try {
        return await new Promise<{ projectId: string; timestamp: string }>((resolve, reject) => {
          const transaction = database.transaction(
            ['projects', 'projectHistory', 'syncOutbox'],
            'readwrite',
          );
          const projects = transaction.objectStore('projects');
          const histories = transaction.objectStore('projectHistory');
          const outbox = transaction.objectStore('syncOutbox');
          const request = projects.getAll();
          request.onsuccess = () => {
            const project = request.result[0] as Record<string, unknown> | undefined;
            if (!project || typeof project.id !== 'string') {
              reject(new Error('Project missing'));
              return;
            }
            const timestamp = new Date(Date.now() + 60_000).toISOString();
            project.updatedAt = timestamp;
            project.revision = Number(project.revision ?? 1) + 1;
            project.flosses = [
              {
                id: 'floss-icon',
                stitchType: 'cross',
                count: 2,
                brand: 'anchor',
                number: '310',
                symbolIcon: iconDataUrl,
                createdAt: timestamp,
              },
            ];
            project.keyFlossDiscards = [
              {
                id: 'discard-1',
                keyImageId: 'key-image-1',
                reason: 'number-unreadable',
                previewImage: previewDataUrl,
              },
            ];
            projects.put(project);
            histories.put({
              projectId: project.id,
              past: [
                {
                  id: 'history-1',
                  label: 'Symbol',
                  patches: [
                    { op: 'replace', path: ['flosses', 0, 'symbolIcon'], value: iconDataUrl },
                  ],
                  inversePatches: [],
                  createdAt: timestamp,
                },
              ],
              future: [],
            });
            outbox.put({
              id: `project:${project.id}`,
              kind: 'project',
              projectId: project.id,
              token: 'seed-token',
              enqueuedAt: timestamp,
              attempts: 0,
            });
            transaction.oncomplete = () => resolve({ projectId: project.id, timestamp });
          };
          transaction.onerror = () => reject(transaction.error ?? new Error('Transaction failed'));
          transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'));
        });
      } finally {
        database.close();
      }
    },
    { iconDataUrl: icon, previewDataUrl: preview },
  );

  await page.evaluate(() => localStorage.setItem('cs-fairy.sync-mode', 'supabase'));
  await page.reload();
  await expect.poll(() => backend.projects.size).toBe(1);
  await expect(syncButton).toContainText('Sync: Aktuell');

  const row = backend.projects.get(seeded.projectId);
  expect(row).toBeDefined();
  if (!row) return;
  expect(row.name).toBe('E2E-AssetSync');
  const assetRef = getSyncJsonAssetRef(row.project_json);
  expect(assetRef).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(row.project_json)).not.toContain('data:image');

  const storedAssets = backend.storage.get(
    `${USER_ID}/project-assets/${seeded.projectId}/${assetRef}.json.gz`,
  );
  expect(storedAssets).toBeDefined();
  if (!storedAssets) return;
  const assets = decodeSyncAssets(storedAssets);
  expect(Object.values(assets)).toEqual(expect.arrayContaining([icon, preview]));
  const remoteProject = decodeSyncJson(row.project_json) as {
    flosses: Array<{ symbolIcon?: string }>;
    keyFlossDiscards: Array<{ previewImage?: string }>;
  };
  expect(remoteProject.flosses[0]?.symbolIcon).toMatch(/^__csFairyAsset:[0-9a-f]{64}$/);
  expect(remoteProject.keyFlossDiscards[0]?.previewImage).toMatch(/^__csFairyAsset:[0-9a-f]{64}$/);

  // Simulate a fresh device: drop all local data, reload and pull from Supabase.
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(
          ['projects', 'projectHistory', 'syncOutbox'],
          'readwrite',
        );
        transaction.objectStore('projects').clear();
        transaction.objectStore('projectHistory').clear();
        transaction.objectStore('syncOutbox').clear();
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('Transaction failed'));
      });
    } finally {
      database.close();
    }
  });
  await page.reload();
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('E2E-AssetSync');
  await expect(syncButton).toContainText('Sync: Aktuell');

  const restored = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cs-fairy');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    try {
      return await new Promise<{
        flossIcon?: string;
        previewImage?: string;
        historyPastLength?: number;
      }>((resolve, reject) => {
        const transaction = database.transaction(['projects', 'projectHistory'], 'readonly');
        const projectsRequest = transaction.objectStore('projects').getAll();
        const historiesRequest = transaction.objectStore('projectHistory').getAll();
        transaction.oncomplete = () => {
          const projects = projectsRequest.result as Array<{
            flosses?: Array<{ symbolIcon?: string }>;
            keyFlossDiscards?: Array<{ previewImage?: string }>;
          }>;
          const histories = historiesRequest.result as Array<{ past?: unknown[] }>;
          resolve({
            flossIcon: projects[0]?.flosses?.[0]?.symbolIcon,
            previewImage: projects[0]?.keyFlossDiscards?.[0]?.previewImage,
            historyPastLength: histories[0]?.past?.length,
          });
        };
        transaction.onerror = () => reject(transaction.error ?? new Error('Transaction failed'));
      });
    } finally {
      database.close();
    }
  });
  expect(restored.flossIcon).toBe(icon);
  expect(restored.previewImage).toBe(preview);
  expect(restored.historyPastLength).toBe(0);
});

test('does not sync when only switching between workflow steps', async ({ page }) => {
  const backend = new MockSupabase();
  await prepareSyncStorage(page, 'https://mock-supabase.test');
  await page.route('https://mock-supabase.test/**', (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Aktuell');
  await page.getByLabel('Projektname').fill('E2E-StepNav');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'E2E-StepNav' })).toBeVisible();
  await expect.poll(() => backend.projects.size).toBe(1);
  await expect(syncButton).toContainText('Sync: Aktuell');

  const initialRow = [...backend.projects.values()][0];
  const initialUpserts = backend.projectUpserts;
  expect(initialRow).toBeDefined();

  for (const step of [
    'Raster',
    'Zuordnung',
    'Markieren',
    'Bilder',
    'Zuordnung',
    'Raster',
    'Markieren',
  ]) {
    await page.getByRole('button', { name: step, exact: true }).click();
  }
  await page.waitForTimeout(1300);

  expect(backend.projectUpserts).toBe(initialUpserts);
  expect(backend.projects.size).toBe(1);
  expect([...backend.projects.values()][0]).toMatchObject({
    revision: initialRow?.revision,
    updated_at: initialRow?.updated_at,
  });
  await expect(syncButton).toContainText('Sync: Aktuell');
});
