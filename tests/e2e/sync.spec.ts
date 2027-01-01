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
const TEST_SUPABASE_URL = 'https://mock-supabase.test';
const TEST_SUPABASE_STORAGE_KEY = 'sb-mock-supabase-auth-token';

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
  postgresTimestamps = false;
  readonly projects = new Map<string, MockProjectRow>();
  readonly images = new Map<string, MockImageRow>();
  readonly storage = new Map<string, Uint8Array>();
  projectUpserts = 0;
  failStorageUpload = false;
  private storageGate: {
    kind: 'upload' | 'download';
    promise: Promise<void>;
    release: () => void;
    markHit: () => void;
  } | null = null;
  private projectsListGate: {
    promise: Promise<void>;
    release: () => void;
    markHit: () => void;
  } | null = null;

  holdNextStorageUpload(): { requested: Promise<void>; release: () => void } {
    return this.holdStorage('upload');
  }

  holdNextStorageDownload(): { requested: Promise<void>; release: () => void } {
    return this.holdStorage('download');
  }

  private holdStorage(kind: 'upload' | 'download'): {
    requested: Promise<void>;
    release: () => void;
  } {
    let release!: () => void;
    let markHit!: () => void;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requested = new Promise<void>((resolve) => {
      markHit = resolve;
    });
    this.storageGate = { kind, promise, release, markHit };
    return { requested, release };
  }

  private async waitForStorageGate(kind: 'upload' | 'download'): Promise<void> {
    const gate = this.storageGate;
    if (!gate || gate.kind !== kind) return;
    this.storageGate = null;
    gate.markHit();
    await gate.promise;
  }

  holdNextProjectsList(): { requested: Promise<void>; release: () => void } {
    let release!: () => void;
    let markHit!: () => void;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requested = new Promise<void>((resolve) => {
      markHit = resolve;
    });
    this.projectsListGate = { promise, release, markHit };
    return { requested, release };
  }

  private storeTimestamp(value: string): string {
    if (!this.postgresTimestamps) return value;
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) return value;
    return new Date(timestamp).toISOString().replace(/Z$/, '+00:00');
  }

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
        const metaColumns = new Set(['project_id', 'name', 'revision', 'updated_at', 'deleted_at']);
        const columns = select
          .split(',')
          .map((column) => column.trim())
          .filter(Boolean);
        if (columns.length > 0 && columns.every((column) => metaColumns.has(column))) {
          if (
            this.projectsListGate &&
            select === 'project_id,name,revision,updated_at,deleted_at'
          ) {
            const gate = this.projectsListGate;
            this.projectsListGate = null;
            gate.markHit();
            await gate.promise;
          }
          const projected = rows.map((row) =>
            Object.fromEntries(
              columns.map((column) => [column, row[column as keyof MockProjectRow]]),
            ),
          );
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(projected),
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
          updated_at: this.storeTimestamp(String(row.updated_at)),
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
            if (typeof patch.updated_at === 'string') {
              row.updated_at = this.storeTimestamp(patch.updated_at);
            }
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
        await this.waitForStorageGate('upload');
        if (this.failStorageUpload) {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Mock upload failed' }),
          });
          return;
        }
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
        await this.waitForStorageGate('download');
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

async function prepareSignedInSession(
  page: Page,
  options: { signedIn?: boolean } = {},
): Promise<void> {
  const session = createSession();
  await page.addInitScript(
    ({ storageKey, sessionValue, signedIn }) => {
      if (signedIn) {
        localStorage.setItem(storageKey, JSON.stringify(sessionValue));
      }
    },
    {
      storageKey: TEST_SUPABASE_STORAGE_KEY,
      sessionValue: session,
      signedIn: options.signedIn !== false,
    },
  );
}

function createRemoteProject(id: string, name: string, timestamp: string, revision = 1) {
  return {
    schemaVersion: 1,
    id,
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    revision,
    activeStep: 'images',
    images: [],
    grids: [],
    flosses: [],
    assignments: [],
    markings: [],
    keyFlossCandidates: [],
    keyFlossDiscards: [],
    symbolThreshold: 0.8,
  };
}

function setRemoteProject(
  backend: MockSupabase,
  project: ReturnType<typeof createRemoteProject>,
  timestamp: string,
  revision = project.revision,
): void {
  backend.projects.set(project.id, {
    project_id: project.id,
    name: project.name,
    revision,
    updated_at: timestamp,
    deleted_at: null,
    project_json: project,
  });
}

async function mutateLocalProjectAndQueue(
  page: Page,
  projectId: string,
  changes: { name: string; updatedAt: string; revision: number },
): Promise<void> {
  await page.evaluate(
    async ({ projectId, changes }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('cs-fairy');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Database open failed'));
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(['projects', 'syncOutbox'], 'readwrite');
          const projects = transaction.objectStore('projects');
          const outbox = transaction.objectStore('syncOutbox');
          const request = projects.get(projectId);
          request.onsuccess = () => {
            const project = request.result as Record<string, unknown> | undefined;
            if (!project) {
              transaction.abort();
              reject(new Error('Local project missing'));
              return;
            }
            project.name = changes.name;
            project.updatedAt = changes.updatedAt;
            project.revision = changes.revision;
            projects.put(project);
            outbox.put({
              id: `project:${projectId}`,
              kind: 'project',
              projectId,
              token: crypto.randomUUID(),
              enqueuedAt: changes.updatedAt,
              attempts: 0,
            });
          };
          request.onerror = () => reject(request.error ?? new Error('Project read failed'));
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error ?? new Error('Transaction failed'));
          transaction.onabort = () => reject(transaction.error ?? new Error('Transaction aborted'));
        });
      } finally {
        database.close();
      }
    },
    { projectId, changes },
  );
}

async function openConflictScenario(
  page: Page,
  backend: MockSupabase,
  options: {
    projectId: string;
    initialName: string;
    localName: string;
    cloudName?: string;
    deleteRemote?: boolean;
  },
) {
  const initialTime = '2026-01-02T03:04:05.000Z';
  const localTime = '2026-01-02T04:00:00.000Z';
  const remoteTime = '2026-01-02T05:00:00.000Z';
  setRemoteProject(
    backend,
    createRemoteProject(options.projectId, options.initialName, initialTime, 1),
    initialTime,
    1,
  );
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await expect(page.locator('.project-card h3')).toHaveText(options.initialName);

  await mutateLocalProjectAndQueue(page, options.projectId, {
    name: options.localName,
    updatedAt: localTime,
    revision: 2,
  });

  if (options.deleteRemote) {
    const row = backend.projects.get(options.projectId);
    if (!row) throw new Error('Remote project missing');
    row.deleted_at = remoteTime;
    row.updated_at = remoteTime;
    row.revision = 2;
  } else {
    const cloudProject = createRemoteProject(
      options.projectId,
      options.cloudName ?? options.initialName,
      remoteTime,
      3,
    );
    cloudProject.createdAt = initialTime;
    setRemoteProject(backend, cloudProject, remoteTime, 3);
  }

  await page.reload();
  const dialog = page.locator('dialog.conflict-dialog');
  await expect(dialog).toBeVisible();
  return { dialog, projectId: options.projectId, localTime, remoteTime };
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
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Aktuell');
  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();

  const localButton = dialog.getByRole('button', { name: 'Lokal', exact: true });
  const supabaseButton = dialog.getByRole('button', { name: 'Cloud', exact: true });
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

test('keeps the editor header stable when the sync status changes in Zuordnung', async ({
  page,
}) => {
  const backend = new MockSupabase();
  await page.setViewportSize({ width: 820, height: 1180 });
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await page.getByLabel('Projektname').fill('Layout-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Layout-Projekt' })).toBeVisible();
  await page.getByRole('button', { name: 'Zuordnung', exact: true }).click();
  await expect(syncButton).toContainText('Sync: Aktuell');

  const readLayout = () =>
    page.evaluate(() => {
      const header = document.querySelector('.editor-header');
      const sync = document.querySelector('.sync-status-button');
      const save = document.querySelector('.save-status');
      const stepNav = document.querySelector('.step-nav');
      if (!header || !sync || !save || !stepNav) throw new Error('Editor header missing');
      return {
        headerHeight: header.getBoundingClientRect().height,
        syncWidth: sync.getBoundingClientRect().width,
        saveWidth: save.getBoundingClientRect().width,
        stepTop: stepNav.getBoundingClientRect().top,
      };
    });

  const online = await readLayout();
  expect(online.syncWidth).toBeLessThan(205);
  expect(online.saveWidth).toBeLessThan(140);
  const headerBox = await page.locator('.editor-header').boundingBox();
  const navBox = await page.locator('.step-nav').boundingBox();
  const saveBox = await page.locator('.save-status').boundingBox();
  const undoBox = await page.getByRole('button', { name: 'Rückgängig', exact: true }).boundingBox();
  const redoBox = await page
    .getByRole('button', { name: 'Wiederholen', exact: true })
    .boundingBox();
  expect(headerBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  expect(saveBox).not.toBeNull();
  expect(undoBox).not.toBeNull();
  expect(redoBox).not.toBeNull();
  if (headerBox && navBox && saveBox && undoBox && redoBox) {
    expect(headerBox.x + headerBox.width - saveBox.x).toBeLessThan(140);
    expect(undoBox.width).toBeGreaterThanOrEqual(43.5);
    expect(undoBox.height).toBeGreaterThanOrEqual(43.5);
    expect(redoBox.width).toBeGreaterThanOrEqual(43.5);
    expect(redoBox.height).toBeGreaterThanOrEqual(43.5);
    expect(undoBox.x).toBeGreaterThan(navBox.x + navBox.width);
    expect(redoBox.x).toBeGreaterThan(undoBox.x);
    expect(Math.abs(undoBox.y + undoBox.height / 2 - (navBox.y + navBox.height / 2))).toBeLessThan(
      8,
    );
    expect(redoBox.x + redoBox.width).toBeGreaterThan(headerBox.x + headerBox.width - 4);
  }
  backend.offline = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(syncButton).toContainText('Sync: Offline', { timeout: 10_000 });
  const offline = await readLayout();
  expect(offline.syncWidth).toBeCloseTo(online.syncWidth, 1);
  expect(offline.saveWidth).toBeCloseTo(online.saveWidth, 1);
  expect(offline.headerHeight).toBeCloseTo(online.headerHeight, 1);
  expect(offline.stepTop).toBeCloseTo(online.stepTop, 1);

  backend.offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(syncButton).toContainText('Sync: Aktuell', { timeout: 10_000 });
  const restored = await readLayout();
  expect(restored.syncWidth).toBeCloseTo(online.syncWidth, 1);
  expect(restored.saveWidth).toBeCloseTo(online.saveWidth, 1);
  expect(restored.headerHeight).toBeCloseTo(online.headerHeight, 1);
  expect(restored.stepTop).toBeCloseTo(online.stepTop, 1);
});

test('uses env-configured Supabase and signs in through the sync settings dialog', async ({
  page,
}) => {
  const backend = new MockSupabase();
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');

  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Abgemeldet');
  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Cloud-Synchronisation' })).toBeVisible();
  await expect(dialog).toContainText('Optionaler Cloud-Sync zwischen Geräten.');
  await expect(dialog).not.toContainText('Umgebungskonfiguration');

  await expect(dialog.getByLabel('Cloud-URL')).toHaveCount(0);
  await expect(dialog.getByLabel('Anon-/Publishable-Key')).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'Konfiguration speichern', exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'Konfiguration entfernen', exact: true }),
  ).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /URL und Key/ })).toHaveCount(0);

  await dialog.getByLabel('E-Mail').fill('sync-test@example.com');
  const passwordInput = dialog.getByLabel('Passwort', { exact: true });
  await passwordInput.fill('secret123');
  await expect(passwordInput).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Passwort anzeigen', exact: true }).click();
  await expect(passwordInput).toHaveAttribute('type', 'text');
  await expect(passwordInput).toBeFocused();
  await expect(passwordInput).toHaveValue('secret123');
  await expect(
    dialog.getByRole('button', { name: 'Passwort verbergen', exact: true }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Passwort verbergen', exact: true }).click();
  await expect(passwordInput).toHaveAttribute('type', 'password');
  await expect(passwordInput).toBeFocused();
  await expect(passwordInput).toHaveValue('secret123');
  await dialog.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(dialog).toContainText('Angemeldet als');
  await expect(dialog).toContainText('sync-test@example.com');
  await expect(syncButton).toContainText('Sync: Aktuell');

  await dialog.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(dialog.locator('.sync-message')).toContainText('Abgemeldet');
  await expect(dialog.locator('.sync-status-line')).toContainText('Abgemeldet');
});

test('falls back to local mode and queues changes while Supabase is unreachable', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  const backend = new MockSupabase();
  backend.offline = true;
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Offline', { timeout: 15000 });
  await expect
    .poll(() => consoleErrors.some((text) => text.includes('Cloud connection error (sync)')))
    .toBe(true);

  await page.getByLabel('Projektname').fill('E2E-Offline-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(syncButton).toContainText('Sync: Offline · 1');
  await expect(page.getByRole('heading', { name: 'E2E-Offline-Projekt' })).toBeVisible();

  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Ausstehende Änderungen: 1');
  await expect(dialog).toContainText(
    'Ausstehende Änderungen werden automatisch nachgeholt, sobald Cloud erreichbar ist.',
  );

  backend.offline = false;
  await dialog.getByRole('button', { name: 'Synchronisieren', exact: true }).click();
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

  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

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

test('does not report a conflict when only the timestamp format differs after a local edit', async ({
  page,
}) => {
  const backend = new MockSupabase();
  backend.postgresTimestamps = true;
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await page.getByLabel('Projektname').fill('Format-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Format-Projekt' })).toBeVisible();
  await expect.poll(() => backend.projects.size).toBe(1);
  const remoteRow = [...backend.projects.values()][0];
  const projectId = remoteRow.project_id;
  await expect
    .poll(() =>
      page.evaluate(
        ({ userId, projectId }) =>
          localStorage.getItem(`cs-fairy.sync-base:${userId}:${projectId}`),
        { userId: USER_ID, projectId },
      ),
    )
    .toContain(remoteRow.updated_at);

  const gate = backend.holdNextProjectsList();
  await mutateLocalProjectAndQueue(page, projectId, {
    name: 'Erste Änderung',
    updatedAt: '2099-01-01T00:00:00.000Z',
    revision: 2,
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await gate.requested;
  await expect.poll(() => backend.projects.get(projectId)?.name).toBe('Erste Änderung');

  // Edit again while the first sync is still pulling its final state.
  await mutateLocalProjectAndQueue(page, projectId, {
    name: 'Zweite Änderung',
    updatedAt: '2099-01-01T00:01:00.000Z',
    revision: 3,
  });
  gate.release();

  await expect.poll(() => backend.projects.get(projectId)?.name).toBe('Zweite Änderung');
  await expect(page.locator('dialog.conflict-dialog')).not.toBeVisible();
  await expect(page.locator('.sync-conflict-banner')).toHaveCount(0);
  await expect(syncButton).toContainText('Sync: Aktuell');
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

  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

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
  await prepareSignedInSession(page);
  await page.addInitScript(() => {
    if (localStorage.getItem('e2e-asset-seeded')) return;
    localStorage.setItem('cs-fairy.sync-mode', 'local');
    localStorage.setItem('e2e-asset-seeded', '1');
  });
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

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

test('syncs on window focus and pageshow', async ({ page }) => {
  const backend = new MockSupabase();
  const projectId = '00000000-0000-4000-8000-000000000050';
  const initialTime = '2026-01-02T03:04:05.000Z';
  const focusTime = '2026-01-02T04:00:00.000Z';
  const pageshowTime = '2026-01-02T05:00:00.000Z';
  const initial = createRemoteProject(projectId, 'Fokus-Projekt', initialTime, 1);
  setRemoteProject(backend, initial, initialTime, 1);
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await expect(page.locator('.project-card h3')).toHaveText('Fokus-Projekt');

  const focused = createRemoteProject(projectId, 'Nach Fokus', focusTime, 2);
  focused.createdAt = initialTime;
  setRemoteProject(backend, focused, focusTime, 2);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.project-card h3')).toHaveText('Nach Fokus');

  const restored = createRemoteProject(projectId, 'Nach Pageshow', pageshowTime, 3);
  restored.createdAt = initialTime;
  setRemoteProject(backend, restored, pageshowTime, 3);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(page.locator('.project-card h3')).toHaveText('Nach Pageshow');
});

test('restores a locally deleted project from trash and revives it in the cloud', async ({
  page,
}) => {
  const backend = new MockSupabase();
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');

  await page.getByLabel('Projektname').fill('Trash-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Trash-Projekt' })).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await expect(page.locator('.project-card h3')).toHaveText('Trash-Projekt');
  await expect.poll(() => backend.projects.size).toBe(1);
  const projectId = [...backend.projects.keys()][0];
  if (!projectId) throw new Error('Remote project missing');

  await page.getByRole('button', { name: 'Projekt Trash-Projekt löschen', exact: true }).click();
  const deleteDialog = page.locator('dialog.delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);
  const trashSection = page.locator('section.trash-section');
  await expect(trashSection).toContainText('Trash-Projekt');
  await expect(trashSection).toContainText('Lokal gelöscht');
  await expect.poll(() => backend.projects.get(projectId)?.deleted_at ?? null).not.toBeNull();

  await trashSection.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
  await expect(page.locator('.project-card h3')).toHaveText('Trash-Projekt');
  await expect(page.locator('.page-message')).toContainText('wurde wiederhergestellt');
  await expect(trashSection).toContainText('Keine gelöschten Projekte.');
  await expect.poll(() => backend.projects.get(projectId)?.deleted_at ?? null).toBeNull();
  await expect.poll(() => backend.projects.get(projectId)?.revision ?? 1).toBeGreaterThan(1);
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('deleting a project during an in-flight sync does not make it reappear', async ({ page }) => {
  const backend = new MockSupabase();
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');

  await page.getByLabel('Projektname').fill('Race-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Race-Projekt' })).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await expect(page.locator('.project-card h3')).toHaveText('Race-Projekt');
  await expect.poll(() => backend.projects.size).toBe(1);
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Aktuell');
  const projectId = [...backend.projects.keys()][0];
  if (!projectId) throw new Error('Remote project missing');

  await page.evaluate(() => {
    const state = { sawZero: false, reappeared: false };
    (window as unknown as { __trashRace: typeof state }).__trashRace = state;
    const observer = new MutationObserver(() => {
      const count = document.querySelectorAll('.project-card').length;
      if (count === 0) state.sawZero = true;
      else if (state.sawZero) state.reappeared = true;
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

  const gate = backend.holdNextProjectsList();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await gate.requested;
  await page.getByRole('button', { name: 'Projekt Race-Projekt löschen', exact: true }).click();
  const deleteDialog = page.locator('dialog.delete-dialog');
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);
  await expect(page.locator('section.trash-section')).toContainText('Race-Projekt');

  gate.release();
  await expect.poll(() => backend.projects.get(projectId)?.deleted_at ?? null).not.toBeNull();
  await expect(syncButton).toContainText('Sync: Aktuell');
  await expect(page.locator('.project-card')).toHaveCount(0);
  await expect(page.locator('section.trash-section')).toContainText('Race-Projekt');
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __trashRace: { sawZero: boolean; reappeared: boolean } })
          .__trashRace,
    ),
  ).toEqual({ sawZero: true, reappeared: false });
});

test('keeps a remotely deleted project in trash and restores it', async ({ page }) => {
  const backend = new MockSupabase();
  const projectId = '00000000-0000-4000-8000-000000000054';
  const initialTime = '2026-01-02T03:04:05.000Z';
  const remoteTime = '2026-01-02T04:00:00.000Z';
  setRemoteProject(
    backend,
    createRemoteProject(projectId, 'Remote-Trash', initialTime, 1),
    initialTime,
    1,
  );
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await expect(page.locator('.project-card h3')).toHaveText('Remote-Trash');

  const row = backend.projects.get(projectId);
  if (!row) throw new Error('Remote project missing');
  row.deleted_at = remoteTime;
  row.updated_at = remoteTime;
  row.revision = 2;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.project-card')).toHaveCount(0);
  const trashSection = page.locator('section.trash-section');
  await expect(trashSection).toContainText('Remote-Trash');
  await expect(trashSection).toContainText('Auf anderem Gerät gelöscht');

  await trashSection.getByRole('button', { name: 'Wiederherstellen', exact: true }).click();
  await expect(page.locator('.project-card h3')).toHaveText('Remote-Trash');
  await expect(trashSection).toContainText('Keine gelöschten Projekte.');
  await expect.poll(() => backend.projects.get(projectId)?.deleted_at ?? null).toBeNull();
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('shows per-project sync badges for pending, error and synchronized states', async ({
  page,
}) => {
  const backend = new MockSupabase();
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );

  const gate = backend.holdNextProjectsList();
  await page.getByLabel('Projektname').fill('Status-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Status-Projekt' })).toBeVisible();
  await gate.requested;
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const pendingCard = page.locator('.project-card').filter({ hasText: 'Status-Projekt' });
  await expect(pendingCard.locator('.project-sync-badge')).toHaveText('1 ausstehend');
  gate.release();
  await expect.poll(() => backend.projects.size).toBe(1);
  await expect(pendingCard.locator('.project-sync-badge')).toHaveText('Synchronisiert');

  backend.offline = true;
  await page.getByLabel('Projektname').fill('Fehler-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fehler-Projekt' })).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const errorCard = page.locator('.project-card').filter({ hasText: 'Fehler-Projekt' });
  await expect(errorCard.locator('.project-sync-badge')).toHaveText('Fehler', {
    timeout: 10000,
  });
  await expect(pendingCard.locator('.project-sync-badge')).toHaveText('Synchronisiert');

  backend.offline = false;
  await page.getByRole('button', { name: /^Synchronisation:/ }).click();
  const dialog = page.locator('dialog.sync-dialog');
  await dialog.getByRole('button', { name: 'Synchronisieren', exact: true }).click();
  await expect(errorCard.locator('.project-sync-badge')).toHaveText('Synchronisiert', {
    timeout: 10000,
  });
  await expect.poll(() => backend.projects.size).toBe(2);
});

test('shows image upload progress and clears it after success', async ({ page }) => {
  const backend = new MockSupabase();
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('Upload-Projekt');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Upload-Projekt' })).toBeVisible();
  await expect.poll(() => backend.projects.size).toBe(1);

  const gate = backend.holdNextStorageUpload();
  await page.locator('input[type="file"]').setInputFiles(chartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await gate.requested;
  const card = page.locator('.project-card').filter({ hasText: 'Upload-Projekt' });
  await expect(card).toContainText('Bild wird hochgeladen: chart.svg');
  await expect(card).toContainText('%');
  gate.release();
  await expect.poll(() => backend.storage.size).toBe(1);
  await expect(card).not.toContainText('Bild wird hochgeladen');
  await expect(card.locator('.project-sync-badge')).toHaveText('Synchronisiert');
});

test('shows image upload errors and clears them after manual sync succeeds', async ({ page }) => {
  const backend = new MockSupabase();
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await page.getByLabel('Projektname').fill('Fehler-Upload');
  await page.getByRole('button', { name: 'Projekt anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fehler-Upload' })).toBeVisible();
  await expect.poll(() => backend.projects.size).toBe(1);

  backend.failStorageUpload = true;
  await page.locator('input[type="file"]').setInputFiles(chartFixture);
  await expect(page.getByText('1 Bild importiert.')).toBeVisible();
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const card = page.locator('.project-card').filter({ hasText: 'Fehler-Upload' });
  await expect(card.locator('.project-transfer.transfer-error')).toContainText(
    'Fehler: chart.svg – Mock upload failed',
    { timeout: 10000 },
  );
  await expect(card.locator('.project-sync-badge')).toHaveText('Fehler');

  await page.getByRole('button', { name: /^Synchronisation:/ }).click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toContainText('Bildübertragungen');
  await expect(dialog).toContainText('Mock upload failed');
  backend.failStorageUpload = false;
  await dialog.getByRole('button', { name: 'Synchronisieren', exact: true }).click();
  await expect.poll(() => backend.storage.size, { timeout: 10000 }).toBe(1);
  await expect(card).not.toContainText('Bild wird hochgeladen');
  await expect(card.locator('.project-transfer')).toHaveCount(0);
  await expect(card.locator('.project-sync-badge')).toHaveText('Synchronisiert');
});

test('shows image download progress while pulling a remote image', async ({ page }) => {
  const backend = new MockSupabase();
  const chartBytes = new Uint8Array(readFileSync(chartFixture));
  const projectId = '00000000-0000-4000-8000-000000000055';
  const imageId = '00000000-0000-4000-8000-000000000056';
  const initialTime = '2026-01-02T03:04:05.000Z';
  const remoteTime = '2026-01-02T04:00:00.000Z';
  const storagePath = `${USER_ID}/${imageId}.svg`;
  setRemoteProject(
    backend,
    createRemoteProject(projectId, 'Bild-Projekt', initialTime, 1),
    initialTime,
    1,
  );
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(page.locator('.project-card h3')).toHaveText('Bild-Projekt');
  await expect(syncButton).toContainText('Sync: Aktuell');

  const updated = createRemoteProject(projectId, 'Bild-Projekt', remoteTime, 2);
  updated.createdAt = initialTime;
  updated.images = [
    {
      id: imageId,
      kind: 'chart',
      fileName: 'chart.svg',
      mimeType: 'image/svg+xml',
      size: chartBytes.byteLength,
      width: 500,
      height: 400,
      createdAt: remoteTime,
    },
  ];
  backend.projects.set(projectId, {
    project_id: projectId,
    name: 'Bild-Projekt',
    revision: 2,
    updated_at: remoteTime,
    deleted_at: null,
    project_json: updated,
  });
  backend.images.set(imageId, {
    project_id: projectId,
    image_id: imageId,
    mime_type: 'image/svg+xml',
    size: chartBytes.byteLength,
    sha256: null,
    storage_path: storagePath,
  });
  backend.storage.set(storagePath, chartBytes);

  const gate = backend.holdNextStorageDownload();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await gate.requested;
  const card = page.locator('.project-card').filter({ hasText: 'Bild-Projekt' });
  await expect(card).toContainText('Bild wird heruntergeladen: chart.svg');
  await expect(card).toContainText('%');
  gate.release();
  await expect(card).not.toContainText('Bild wird heruntergeladen');
  await expect(card.locator('.project-sync-badge')).toHaveText('Synchronisiert');
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Bilder', exact: true }).click();
  await expect(page.locator('.image-card img')).toBeVisible();
});

test('rejects remote images whose checksum does not match', async ({ page }) => {
  const backend = new MockSupabase();
  const chartBytes = new Uint8Array(readFileSync(chartFixture));
  const projectId = '00000000-0000-4000-8000-000000000057';
  const imageId = '00000000-0000-4000-8000-000000000058';
  const timestamp = '2026-01-02T03:04:05.000Z';
  const storagePath = `${USER_ID}/${imageId}.svg`;
  backend.projects.set(projectId, {
    project_id: projectId,
    name: 'Prüfsummen-Projekt',
    revision: 1,
    updated_at: timestamp,
    deleted_at: null,
    project_json: {
      ...createRemoteProject(projectId, 'Prüfsummen-Projekt', timestamp, 1),
      images: [
        {
          id: imageId,
          kind: 'chart',
          fileName: 'chart.svg',
          mimeType: 'image/svg+xml',
          size: chartBytes.byteLength,
          width: 500,
          height: 400,
          createdAt: timestamp,
        },
      ],
    },
  });
  backend.images.set(imageId, {
    project_id: projectId,
    image_id: imageId,
    mime_type: 'image/svg+xml',
    size: chartBytes.byteLength,
    sha256: '0'.repeat(64),
    storage_path: storagePath,
  });
  backend.storage.set(storagePath, chartBytes);

  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');

  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });
  await expect(syncButton).toContainText('Sync: Fehler');
  await expect(page.locator('.project-card')).toHaveCount(0);
  await syncButton.click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog.locator('.sync-message')).toContainText(
    'stimmt nicht mit der Cloud-Prüfsumme überein',
  );
});

test('shows a remote update banner in an open editor and reloads safely', async ({ page }) => {
  const backend = new MockSupabase();
  const projectId = '00000000-0000-4000-8000-000000000051';
  const initialTime = '2026-01-02T03:04:05.000Z';
  const remoteTime = '2026-01-02T04:00:00.000Z';
  setRemoteProject(
    backend,
    createRemoteProject(projectId, 'Editor-Projekt', initialTime, 1),
    initialTime,
    1,
  );
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await expect(page.locator('.project-card h3')).toHaveText('Editor-Projekt');
  await expect(page.locator('.project-sync-badge')).toHaveText('Synchronisiert');
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Editor-Projekt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Synchronisieren', exact: true })).toHaveCount(0);

  const updated = createRemoteProject(projectId, 'Remote Neu', remoteTime, 2);
  updated.createdAt = initialTime;
  setRemoteProject(backend, updated, remoteTime, 2);
  await page.getByRole('button', { name: /^Synchronisation:/ }).click();
  const dialog = page.locator('dialog.sync-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Synchronisieren', exact: true }).click();
  await expect(dialog.locator('.sync-success')).toContainText('Synchronisierung abgeschlossen');
  await dialog.getByRole('button', { name: 'Synchronisations-Einstellungen schließen' }).click();
  await expect(dialog).not.toBeVisible();

  await expect(
    page.getByText('Neuere Version von einem anderen Gerät verfügbar', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Editor-Projekt' })).toBeVisible();
  await page.getByRole('button', { name: 'Neu laden', exact: true }).click();
  await expect(
    page.getByText('Neuere Version von einem anderen Gerät verfügbar', { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Remote Neu' })).toBeVisible();
});

test('can save the open editor state as a copy before loading the remote update', async ({
  page,
}) => {
  const backend = new MockSupabase();
  const projectId = '00000000-0000-4000-8000-000000000052';
  const initialTime = '2026-01-02T03:04:05.000Z';
  const remoteTime = '2026-01-02T04:00:00.000Z';
  setRemoteProject(
    backend,
    createRemoteProject(projectId, 'Editor-Projekt', initialTime, 1),
    initialTime,
    1,
  );
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Editor-Projekt' })).toBeVisible();

  const updated = createRemoteProject(projectId, 'Remote Neu', remoteTime, 2);
  updated.createdAt = initialTime;
  setRemoteProject(backend, updated, remoteTime, 2);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByText('Neuere Version von einem anderen Gerät verfügbar', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Als Kopie speichern', exact: true }).click();
  await expect(
    page.getByText('Neuere Version von einem anderen Gerät verfügbar', { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Remote Neu' })).toBeVisible();
  await expect(page.getByText('Als Kopie „Editor-Projekt“ gespeichert.')).toBeVisible();

  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await expect
    .poll(async () => (await page.locator('.project-card h3').allTextContents()).sort())
    .toEqual(['Editor-Projekt', 'Remote Neu']);
  await expect
    .poll(() => [...backend.projects.values()].map((project) => project.name).sort())
    .toEqual(['Editor-Projekt', 'Remote Neu']);
});

test('locks an open editor when the project was deleted remotely', async ({ page }) => {
  const backend = new MockSupabase();
  const projectId = '00000000-0000-4000-8000-000000000053';
  const initialTime = '2026-01-02T03:04:05.000Z';
  const remoteTime = '2026-01-02T04:00:00.000Z';
  setRemoteProject(
    backend,
    createRemoteProject(projectId, 'Editor-Projekt', initialTime, 1),
    initialTime,
    1,
  );
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));
  await page.goto('/');
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Editor-Projekt' })).toBeVisible();

  const row = backend.projects.get(projectId);
  if (!row) throw new Error('Remote project missing');
  row.deleted_at = remoteTime;
  row.updated_at = remoteTime;
  row.revision = 2;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  await expect(
    page.getByText('Dieses Projekt wurde auf einem anderen Gerät gelöscht.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Zurück zu den Projekten', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);
});

test('offers a conflict dialog and keeps both versions as a copy', async ({ page }) => {
  const backend = new MockSupabase();
  const { dialog, projectId } = await openConflictScenario(page, backend, {
    projectId: '00000000-0000-4000-8000-000000000045',
    initialName: 'Konflikt-Projekt',
    localName: 'Lokale Fassung',
    cloudName: 'Cloud-Fassung',
  });
  const syncButton = page.getByRole('button', { name: /^Synchronisation:/ });

  await expect(syncButton).toContainText('Sync: Konflikt (1)');
  await expect(dialog).toContainText('Lokale Fassung');
  await expect(dialog).toContainText(
    'wurde auf einem anderen Gerät geändert. Hier gibt es noch nicht hochgeladene Änderungen.',
  );

  await dialog.getByRole('button', { name: 'Später', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const banner = page.locator('.sync-conflict-banner');
  await expect(banner).toContainText('Sync-Konflikte: 1');
  await banner.getByRole('button', { name: 'Konflikt auflösen', exact: true }).click();
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Beide behalten', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.project-card')).toHaveCount(2);
  await expect
    .poll(async () => (await page.locator('.project-card h3').allTextContents()).sort())
    .toEqual(['Cloud-Fassung', 'Lokale Fassung']);
  await expect
    .poll(() => [...backend.projects.values()].map((project) => project.name).sort())
    .toEqual(['Cloud-Fassung', 'Lokale Fassung']);

  const original = backend.projects.get(projectId);
  expect(original).toMatchObject({
    name: 'Cloud-Fassung',
    revision: 3,
    updated_at: '2026-01-02T05:00:00.000Z',
  });
  const copy = [...backend.projects.values()].find((project) => project.project_id !== projectId);
  expect(copy).toMatchObject({ name: 'Lokale Fassung', revision: 1 });
  await expect(syncButton).toContainText('Sync: Aktuell');
});

test('resolves a conflict by taking the cloud version', async ({ page }) => {
  const backend = new MockSupabase();
  const { dialog, projectId } = await openConflictScenario(page, backend, {
    projectId: '00000000-0000-4000-8000-000000000046',
    initialName: 'Konflikt-Projekt',
    localName: 'Lokale Fassung',
    cloudName: 'Cloud-Fassung',
  });

  await dialog.getByRole('button', { name: 'Cloud-Stand übernehmen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('Cloud-Fassung');
  expect(backend.projects.size).toBe(1);
  expect(backend.projects.get(projectId)).toMatchObject({
    name: 'Cloud-Fassung',
    revision: 3,
  });
  expect(backend.projectUpserts).toBe(0);
  await expect(page.locator('.sync-conflict-banner')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('resolves a conflict by uploading the local version', async ({ page }) => {
  const backend = new MockSupabase();
  const { dialog, projectId } = await openConflictScenario(page, backend, {
    projectId: '00000000-0000-4000-8000-000000000047',
    initialName: 'Konflikt-Projekt',
    localName: 'Lokale Fassung',
    cloudName: 'Cloud-Fassung',
  });

  await dialog.getByRole('button', { name: 'Lokalen Stand hochladen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('Lokale Fassung');
  await expect
    .poll(() => backend.projects.get(projectId))
    .toMatchObject({
      name: 'Lokale Fassung',
      revision: 2,
      updated_at: '2026-01-02T04:00:00.000Z',
      deleted_at: null,
    });
  expect(backend.projectUpserts).toBe(1);
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('offers conflict resolution when the remote project was deleted', async ({ page }) => {
  const backend = new MockSupabase();
  const { dialog, projectId, remoteTime } = await openConflictScenario(page, backend, {
    projectId: '00000000-0000-4000-8000-000000000048',
    initialName: 'Gelöschtes Projekt',
    localName: 'Lokale Fassung',
    deleteRemote: true,
  });

  await expect(dialog).toContainText(
    'wurde auf einem anderen Gerät gelöscht. Hier gibt es noch nicht hochgeladene Änderungen.',
  );
  await dialog.getByRole('button', { name: 'Cloud-Löschung übernehmen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.project-card')).toHaveCount(0);
  expect(backend.projects.get(projectId)?.deleted_at).toBe(remoteTime);
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('revives a remotely deleted project when uploading the local version', async ({ page }) => {
  const backend = new MockSupabase();
  const { dialog, projectId, localTime } = await openConflictScenario(page, backend, {
    projectId: '00000000-0000-4000-8000-000000000049',
    initialName: 'Gelöschtes Projekt',
    localName: 'Lokale Fassung',
    deleteRemote: true,
  });

  await dialog.getByRole('button', { name: 'Lokalen Stand hochladen', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.project-card')).toHaveCount(1);
  await expect(page.locator('.project-card h3')).toHaveText('Lokale Fassung');
  await expect
    .poll(() => backend.projects.get(projectId))
    .toMatchObject({
      name: 'Lokale Fassung',
      revision: 2,
      updated_at: localTime,
      deleted_at: null,
    });
  await expect(page.getByRole('button', { name: /^Synchronisation:/ })).toContainText(
    'Sync: Aktuell',
  );
});

test('does not sync when only switching between workflow steps', async ({ page }) => {
  const backend = new MockSupabase();
  await prepareSignedInSession(page);
  await page.route(`${TEST_SUPABASE_URL}/**`, (route) => backend.handle(route));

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
    'Statistiken',
    'Exportieren',
    'Bilder',
    'Zuordnung',
    'Raster',
    'Markieren',
    'Statistiken',
    'Exportieren',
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
