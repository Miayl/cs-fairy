import type { RealtimeChannel, Session, SupabaseClient } from '@supabase/supabase-js';
import { getImageDisplayName, type Project } from '../../domain/project/model';
import { makeUniqueProjectName } from '../../domain/project/project-name';
import { sha256Hex } from '../crypto/sha256';
import { getErrorMessage } from '../error-message';
import { createEmptyHistory } from '../history/project-history';
import { t } from '../i18n.svelte';
import { readImageHeaderDimensions } from '../images/image-header';
import { exceedsImageLimits } from '../images/image-limits';
import { extensionForImageMimeType } from '../images/image-mime';
import { createProjectCopy } from '../project-transfer/project-import';
import { isSafeStorageId, isSafeStoragePath } from '../security/validation';
import { normalizeProject } from '../storage/project-normalization';
import type { ProjectRepository } from '../storage/project-repository';
import { isRecord } from '../type-guards';
import {
  CLOUD_ASSET_MIME_TYPE,
  CLOUD_BUCKET_NAME,
  isCloudBucketImageMimeType,
  MAX_CLOUD_IMAGE_BYTES,
  MAX_CLOUD_STORAGE_FILE_BYTES,
  normalizeMimeType,
} from './cloud-limits';
import {
  type CloudSyncAvailability,
  getCloudSyncAvailability,
  loadSupabaseSyncConfig,
  loadSupabaseSyncMode,
  type SupabaseSyncConfig,
  type SupabaseSyncMode,
  saveSupabaseSyncMode,
} from './supabase-config';
import { clearSyncBase, getPushDecision, loadSyncBase, saveSyncBase } from './sync-conflict';
import {
  collectSyncAssetHashes,
  decodeSyncAssets,
  decodeSyncJson,
  encodeSyncAssets,
  encodeSyncJson,
  extractSyncAssets,
  getSyncJsonAssetRef,
  MAX_SYNC_ASSETS_COMPRESSED_BYTES,
  restoreSyncAssets,
} from './sync-json';
import type { IndexedDbSyncOutbox } from './sync-outbox';

const STORAGE_BUCKET = CLOUD_BUCKET_NAME;
const REQUEST_TIMEOUT_MS = 15000;
const TRANSFER_TIMEOUT_MS = 60000;
const MAX_RETRY_DELAY_MS = 30000;
const SYNC_DEBOUNCE_MS = 1000;
const POLL_INTERVAL_MS = 60000;
const PAGE_SIZE = 500;
const UPLOADED_ASSET_KEY_PREFIX = 'cs-fairy.sync-asset:';
const IMAGE_HASH_KEY_PREFIX = 'cs-fairy.sync-image-sha256:';
const REALTIME_ENABLED = import.meta.env.VITE_SUPABASE_REALTIME !== 'off';

class LocalImageMissingError extends Error {}

export type SupabaseSyncStatus =
  | 'local-only'
  | 'connecting'
  | 'signed-out'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'offline'
  | 'error'
  | 'conflict';

export type SyncConflictResolution = 'remote' | 'local' | 'copy';

export interface SyncProjectConflict {
  projectId: string;
  projectName: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string | null;
  remoteName: string | null;
  remoteDeleted: boolean;
  detectedAt: string;
}

export type ProjectSyncBadgeStatus = 'synced' | 'pending' | 'error' | 'conflict';

export interface ProjectSyncBadge {
  status: ProjectSyncBadgeStatus;
  pendingCount: number;
}

export type ImageTransferDirection = 'upload' | 'download';

export interface ImageTransfer {
  id: string;
  projectId: string;
  projectName: string;
  imageId: string;
  fileName: string;
  direction: ImageTransferDirection;
  loadedBytes: number;
  totalBytes: number;
  status: 'active' | 'error';
  error?: string;
}

interface RemoteProjectMeta {
  project_id: string;
  name: string;
  revision: number;
  updated_at: string;
  deleted_at: string | null;
}

interface RemoteProjectRow extends RemoteProjectMeta {
  project_json: unknown;
}

interface RemoteImageRow {
  project_id: string;
  image_id: string;
  mime_type: string;
  size: number;
  sha256: string | null;
  storage_path: string;
}

interface RemoteState {
  projects: Map<string, RemoteProjectMeta>;
  images: Map<string, RemoteImageRow>;
}

function errorMessage(error: unknown): string {
  const direct = getErrorMessage(error, '');
  if (direct) return direct;
  if (isRecord(error)) {
    const parts: string[] = [];
    if (typeof error.message === 'string' && error.message) parts.push(error.message);
    if (typeof error.details === 'string' && error.details) parts.push(error.details);
    if (typeof error.hint === 'string' && error.hint) parts.push(error.hint);
    if (parts.length > 0) return parts.join(' · ');
    if (typeof error.error_description === 'string' && error.error_description) {
      return error.error_description;
    }
    if (typeof error.error === 'string' && error.error) return error.error;
  }
  return 'Unbekannter Fehler';
}

function storageHttpError(status: number, body: string): Error {
  let message = body.trim();
  try {
    const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
    if (typeof parsed.message === 'string' && parsed.message) message = parsed.message;
    else if (typeof parsed.error === 'string' && parsed.error) message = parsed.error;
  } catch {
    // Keep the raw response text when it is not JSON.
  }
  return new Error(message || `Cloud storage request failed (HTTP ${status}).`);
}

function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  const message = errorMessage(error).toLowerCase();
  return /failed to fetch|networkerror|network error|load failed|fetch failed|zeitüberschreitung|timeout/.test(
    message,
  );
}

function isAuthError(error: unknown): boolean {
  const status = isRecord(error) ? error.status : undefined;
  const message = errorMessage(error).toLowerCase();
  return (
    status === 401 ||
    /jwt|invalid login|not authenticated|invalid api key|refresh token|email not confirmed/.test(
      message,
    )
  );
}

function logConnectionError(context: string, error: unknown): void {
  console.error(`Cloud connection error (${context}): ${errorMessage(error)}`, error);
}

function logConnectionErrorIfRelevant(context: string, error: unknown): void {
  if (isNetworkError(error)) logConnectionError(context, error);
}

function mapAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return t('E-Mail-Adresse oder Passwort ist falsch.');
  }
  if (lower.includes('email not confirmed')) {
    return t(
      'Bitte zuerst die E-Mail-Adresse bestätigen oder im Cloud-Projekt die Bestätigung deaktivieren.',
    );
  }
  if (lower.includes('user already registered')) {
    return t('Diese E-Mail-Adresse ist bereits registriert.');
  }
  if (lower.includes('password should be at least')) {
    return t('Das Passwort ist zu kurz (mindestens 6 Zeichen).');
  }
  if (lower.includes('signups not allowed')) {
    return t('Registrierungen sind in diesem Cloud-Projekt deaktiviert.');
  }
  return `Cloud-Anmeldung fehlgeschlagen: ${message}`;
}

function withTimeout<T>(
  promise: PromiseLike<T>,
  message: string,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            t('{message} (Zeitüberschreitung nach {seconds} s)', {
              message,
              seconds: Math.round(timeoutMs / 1000),
            }),
          ),
        ),
      timeoutMs,
    );
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function toStringOrThrow(value: unknown, message: string): string {
  if (typeof value !== 'string') throw new Error(message);
  return value;
}

function imageTooLargeError(fileName: string): Error {
  const max = Math.round(MAX_CLOUD_IMAGE_BYTES / (1024 * 1024));
  return new Error(
    t('Bilddatei für „{name}“ ist zu groß (maximal {max} MB).', { name: fileName, max }),
  );
}

function toRemoteProjectMeta(raw: unknown): RemoteProjectMeta {
  if (!isRecord(raw)) throw new Error(t('Ungültige Projektdaten von Cloud erhalten.'));
  return {
    project_id: toStringOrThrow(raw.project_id, t('Ungültige Projekt-ID von Cloud erhalten.')),
    name: typeof raw.name === 'string' ? raw.name : '',
    revision: typeof raw.revision === 'number' ? raw.revision : 1,
    updated_at: toStringOrThrow(raw.updated_at, t('Ungültiger Zeitstempel von Cloud erhalten.')),
    deleted_at: typeof raw.deleted_at === 'string' ? raw.deleted_at : null,
  };
}

function toRemoteProjectRow(raw: unknown): RemoteProjectRow {
  const meta = toRemoteProjectMeta(raw);
  if (!isRecord(raw)) throw new Error(t('Ungültige Projektdaten von Cloud erhalten.'));
  return {
    ...meta,
    project_json: raw.project_json,
  };
}

function toNullableSha256(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)) return value;
  throw new Error(t('Ungültige Bilddaten von Cloud erhalten.'));
}

function toRemoteImageRow(raw: unknown): RemoteImageRow {
  if (!isRecord(raw)) throw new Error(t('Ungültige Bilddaten von Cloud erhalten.'));
  return {
    project_id: toStringOrThrow(raw.project_id, t('Ungültige Bilddaten von Cloud erhalten.')),
    image_id: toStringOrThrow(raw.image_id, t('Ungültige Bilddaten von Cloud erhalten.')),
    mime_type: typeof raw.mime_type === 'string' ? raw.mime_type : 'application/octet-stream',
    size: typeof raw.size === 'number' ? raw.size : 0,
    sha256: toNullableSha256(raw.sha256),
    storage_path: toStringOrThrow(raw.storage_path, t('Ungültige Bilddaten von Cloud erhalten.')),
  };
}

async function parseRemoteProject(
  row: RemoteProjectRow,
  loadAssets: (assetRef: string) => Promise<Record<string, string>>,
): Promise<Project> {
  const decodedProject = decodeSyncJson(row.project_json);
  const assetRef = getSyncJsonAssetRef(row.project_json);
  const assetHashes = collectSyncAssetHashes(decodedProject);
  let rawProject = decodedProject;
  if (assetHashes.length > 0) {
    if (!assetRef) {
      throw new Error(t('Verknüpfte Symbol-Assets von Cloud fehlen (Asset-Referenz fehlt).'));
    }
    const assets = await loadAssets(assetRef);
    for (const hash of assetHashes) {
      if (typeof assets[hash] !== 'string') {
        throw new Error(t('Symbol-Assets von Cloud sind unvollständig.'));
      }
    }
    rawProject = restoreSyncAssets(decodedProject, assets);
  }
  if (
    !isRecord(rawProject) ||
    typeof rawProject.id !== 'string' ||
    !isSafeStorageId(rawProject.id) ||
    rawProject.id !== row.project_id ||
    typeof rawProject.name !== 'string' ||
    typeof rawProject.updatedAt !== 'string' ||
    typeof rawProject.revision !== 'number' ||
    !Array.isArray(rawProject.images) ||
    !Array.isArray(rawProject.grids) ||
    !Array.isArray(rawProject.flosses) ||
    !Array.isArray(rawProject.assignments)
  ) {
    throw new Error(t('Ungültiger Projektzustand von Cloud erhalten.'));
  }
  if (
    rawProject.images.some(
      (image) =>
        !isRecord(image) ||
        typeof image.width !== 'number' ||
        typeof image.height !== 'number' ||
        exceedsImageLimits(image.width, image.height),
    )
  ) {
    throw new Error(t('Ungültiger Projektzustand von Cloud erhalten.'));
  }
  return normalizeProject(structuredClone(rawProject) as unknown as Project);
}

function projectAssetsStoragePath(userId: string, projectId: string, assetRef: string): string {
  if (!isSafeStorageId(userId) || !isSafeStorageId(projectId) || !/^[0-9a-f]{64}$/.test(assetRef)) {
    throw new Error(t('Ungültige Cloud-Speicher-ID.'));
  }
  return `${userId}/project-assets/${projectId}/${assetRef}.json.gz`;
}

function uploadedAssetStorageKey(userId: string, projectId: string): string {
  return `${UPLOADED_ASSET_KEY_PREFIX}${userId}:${projectId}`;
}

function readUploadedAssetRef(userId: string, projectId: string): string | null {
  try {
    return localStorage.getItem(uploadedAssetStorageKey(userId, projectId));
  } catch {
    return null;
  }
}

function writeUploadedAssetRef(userId: string, projectId: string, assetRef: string): void {
  try {
    localStorage.setItem(uploadedAssetStorageKey(userId, projectId), assetRef);
  } catch {
    // Local storage may be unavailable; the next push simply uploads again.
  }
}

function imageHashStorageKey(userId: string, imageId: string): string {
  return `${IMAGE_HASH_KEY_PREFIX}${userId}:${imageId}`;
}

function readKnownImageSha(userId: string, imageId: string): string | null {
  try {
    const value = localStorage.getItem(imageHashStorageKey(userId, imageId));
    return value && /^[0-9a-f]{64}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

function writeKnownImageSha(userId: string, imageId: string, sha256: string): void {
  try {
    localStorage.setItem(imageHashStorageKey(userId, imageId), sha256);
  } catch {
    // Local storage may be unavailable; unchanged images are verified again next sync.
  }
}

function clearKnownImageSha(userId: string, imageId: string): void {
  try {
    localStorage.removeItem(imageHashStorageKey(userId, imageId));
  } catch {
    // Local storage may be unavailable.
  }
}

export class SupabaseSyncService {
  config = $state<SupabaseSyncConfig | null>(loadSupabaseSyncConfig());
  mode = $state<SupabaseSyncMode>('local');
  userId = $state<string | null>(null);
  userEmail = $state<string | null>(null);
  authLoading = $state(true);
  syncing = $state(false);
  pendingCount = $state(0);
  offline = $state(false);
  lastError = $state<string | null>(null);
  lastSyncAt = $state<string | null>(null);
  dataVersion = $state(0);
  remoteChangedProjectIds = $state<string[]>([]);
  conflicts = $state<SyncProjectConflict[]>([]);
  projectSyncStates = $state<Record<string, { pendingCount: number; hasError: boolean }>>({});
  imageTransfers = $state<ImageTransfer[]>([]);

  private accessToken: string | null = null;
  private client: SupabaseClient | null = null;
  private realtimeChannel: RealtimeChannel | null = null;
  private realtimeUserId: string | null = null;
  private unsubscribeAuth: (() => void) | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 2000;
  private nextRetryAt = 0;
  private syncQueued = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private configGeneration = 0;
  private disposed = false;
  private lifecycleCleanup: Array<() => void> = [];

  constructor(
    private readonly repository: ProjectRepository,
    private readonly outbox: IndexedDbSyncOutbox,
  ) {
    this.mode = loadSupabaseSyncMode(this.config !== null);
    void this.initialize();
  }

  get syncEnabled(): boolean {
    return this.config !== null && this.mode === 'supabase';
  }

  get cloudSyncAvailability(): CloudSyncAvailability {
    const hostname = typeof window === 'undefined' ? '' : (window.location?.hostname ?? '');
    return getCloudSyncAvailability(this.config, hostname);
  }

  getProjectSyncBadge(projectId: string): ProjectSyncBadge | null {
    if (!this.config || this.mode !== 'supabase' || !this.userId) return null;
    const state = this.projectSyncStates[projectId];
    if (this.conflicts.some((conflict) => conflict.projectId === projectId)) {
      return { status: 'conflict', pendingCount: state?.pendingCount ?? 0 };
    }
    const transferError = this.imageTransfers.some(
      (transfer) => transfer.projectId === projectId && transfer.status === 'error',
    );
    if (state?.hasError || transferError || this.status === 'error') {
      return { status: 'error', pendingCount: state?.pendingCount ?? 0 };
    }
    if (state && state.pendingCount > 0) {
      return { status: 'pending', pendingCount: state.pendingCount };
    }
    return { status: 'synced', pendingCount: 0 };
  }

  getProjectImageTransfer(projectId: string): ImageTransfer | null {
    return (
      this.imageTransfers.find(
        (transfer) => transfer.projectId === projectId && transfer.status === 'active',
      ) ??
      this.imageTransfers.find((transfer) => transfer.projectId === projectId) ??
      null
    );
  }

  get status(): SupabaseSyncStatus {
    if (!this.config || this.mode !== 'supabase') return 'local-only';
    if (this.authLoading) return 'connecting';
    if (!this.userId) return 'signed-out';
    if (this.syncing) return 'syncing';
    if (this.conflicts.length > 0) return 'conflict';
    if (this.offline) return 'offline';
    if (this.lastError) return 'error';
    if (this.pendingCount > 0) return 'pending';
    return 'synced';
  }

  setMode(mode: SupabaseSyncMode): void {
    if (mode === 'supabase' && !this.config) {
      throw new Error(t('Cloud ist nicht konfiguriert (siehe .env.local).'));
    }
    this.mode = mode;
    saveSupabaseSyncMode(mode);
    this.lastError = null;
    this.offline = false;
    this.clearRetry();
    if (mode === 'supabase') {
      this.requestSync(true);
    } else {
      this.clearSyncDebounce();
      this.syncQueued = false;
    }
  }

  queueChanged(): void {
    void this.refreshPendingCount();
    if (!this.syncEnabled) return;
    if (this.syncing) {
      this.syncQueued = true;
      return;
    }
    this.scheduleQueuedSync();
  }

  requestSync(force = false): void {
    if (!this.syncEnabled || !this.client || !this.userId || this.syncing) return;
    if (!force && Date.now() < this.nextRetryAt) return;
    this.clearSyncDebounce();
    void this.runSync();
  }

  async syncNow(): Promise<void> {
    if (!this.config) throw new Error(t('Cloud ist nicht konfiguriert (siehe .env.local).'));
    if (this.mode !== 'supabase') {
      throw new Error(t('Der Cloud-Sync ist im lokalen Modus deaktiviert.'));
    }
    if (!this.client || !this.userId) {
      throw new Error(t('Bitte zuerst bei Cloud anmelden.'));
    }
    this.clearSyncDebounce();
    this.nextRetryAt = 0;
    await this.runSync();
  }

  private async applyAuthenticatedSession(session: Session): Promise<void> {
    this.applySession(session);
    this.lastError = null;
    this.offline = false;
    if (this.syncEnabled) await this.runSync();
  }

  async signIn(email: string, password: string): Promise<void> {
    try {
      const client = this.requireClient();
      const { data, error } = await withTimeout(
        client.auth.signInWithPassword({ email: email.trim(), password }),
        t('Die Anmeldung dauert zu lange.'),
      );
      if (error) throw new Error(mapAuthError(error.message));
      if (data.session) await this.applyAuthenticatedSession(data.session);
    } catch (error) {
      logConnectionErrorIfRelevant('sign-in', error);
      throw error;
    }
  }

  async signUp(email: string, password: string): Promise<string> {
    try {
      const client = this.requireClient();
      const { data, error } = await withTimeout(
        client.auth.signUp({ email: email.trim(), password }),
        'Die Registrierung dauert zu lange.',
      );
      if (error) throw new Error(mapAuthError(error.message));
      if (data.session) {
        await this.applyAuthenticatedSession(data.session);
        return t('Konto erstellt und angemeldet.');
      }
      return t('Konto erstellt. Bitte bestätige die E-Mail-Adresse und melde dich danach an.');
    } catch (error) {
      logConnectionErrorIfRelevant('sign-up', error);
      throw error;
    }
  }

  async signOut(): Promise<void> {
    try {
      const client = this.client;
      if (client) {
        await withTimeout(client.auth.signOut(), 'Die Abmeldung dauert zu lange.');
      }
      this.applySession(null);
      this.lastError = null;
      this.offline = false;
    } catch (error) {
      logConnectionErrorIfRelevant('sign-out', error);
      throw error;
    }
  }

  async resolveConflict(projectId: string, resolution: SyncConflictResolution): Promise<void> {
    if (this.syncing) {
      throw new Error(t('Während der Synchronisierung kann kein Konflikt aufgelöst werden.'));
    }
    const conflict = this.conflicts.find((candidate) => candidate.projectId === projectId);
    if (!conflict) throw new Error(t('Der Konflikt wurde nicht gefunden.'));
    const client = this.requireClient();
    const userId = this.userId;
    if (!userId) throw new Error(t('Bitte zuerst bei Cloud anmelden.'));

    this.syncing = true;
    this.clearRetry();
    this.clearSyncDebounce();
    this.nextRetryAt = 0;
    try {
      if (resolution === 'remote') {
        await this.applyRemoteResolution(projectId, userId, client);
      } else if (resolution === 'local') {
        await this.applyLocalResolution(projectId, userId);
      } else {
        await this.applyCopyResolution(projectId, userId, client);
      }
      this.conflicts = this.conflicts.filter((candidate) => candidate.projectId !== projectId);
      this.remoteChangedProjectIds = [];
      this.dataVersion += 1;
    } finally {
      this.syncing = false;
      await this.refreshPendingCount();
    }

    if (this.syncEnabled && this.client && this.userId) {
      this.nextRetryAt = 0;
      await this.runSync();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.configGeneration += 1;
    this.disposeClient();
    this.clearRetry();
    this.clearSyncDebounce();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    for (const cleanup of this.lifecycleCleanup.splice(0)) {
      cleanup();
    }
  }

  private async initialize(): Promise<void> {
    await this.refreshPendingCount();
    if (this.disposed) return;
    if (typeof window !== 'undefined') {
      const listen = (target: EventTarget, type: string, listener: EventListener): void => {
        target.addEventListener(type, listener);
        this.lifecycleCleanup.push(() => target.removeEventListener(type, listener));
      };
      listen(window, 'online', () => {
        this.offline = false;
        this.nextRetryAt = 0;
        this.requestSync(true);
      });
      listen(window, 'offline', () => {
        this.offline = true;
      });
      listen(document, 'visibilitychange', () => {
        if (document.visibilityState === 'visible') this.requestSync();
      });
      listen(window, 'focus', () => {
        if (document.visibilityState === 'visible') this.requestSync();
      });
      listen(window, 'pageshow', () => {
        this.requestSync();
      });
    }
    if (this.config) {
      this.pollTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        if (this.userId) this.requestSync();
      }, POLL_INTERVAL_MS);
    }
    await this.configureClient();
  }

  private requireClient(): SupabaseClient {
    if (!this.client) throw new Error(t('Cloud ist nicht konfiguriert (siehe .env.local).'));
    return this.client;
  }

  private async configureClient(): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.configGeneration;
    this.disposeClient();
    this.applySession(null);
    this.authLoading = true;
    const config = this.config;
    if (!config) {
      this.authLoading = false;
      return;
    }
    let createClient: typeof import('@supabase/supabase-js').createClient;
    try {
      ({ createClient } = await import('@supabase/supabase-js'));
    } catch (error) {
      if (generation !== this.configGeneration) return;
      logConnectionError('loading client', error);
      this.lastError = t('Cloud-Client konnte nicht geladen werden.');
      this.authLoading = false;
      return;
    }
    if (generation !== this.configGeneration) return;
    const client = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    this.client = client;
    const { data: authListener } = client.auth.onAuthStateChange((_event, session) => {
      const hadUser = this.userId !== null;
      this.applySession(session);
      if (session) {
        this.requestSync();
      } else if (hadUser) {
        this.clearRetry();
      }
    });
    this.unsubscribeAuth = () => authListener.subscription.unsubscribe();
    try {
      const { data, error } = await withTimeout(
        client.auth.getSession(),
        t('Die Anmeldung dauert zu lange.'),
      );
      if (generation !== this.configGeneration) return;
      if (error) throw error;
      this.applySession(data.session);
      if (data.session) this.requestSync();
    } catch (error) {
      if (generation !== this.configGeneration) return;
      logConnectionError('restoring session', error);
      this.lastError = errorMessage(error);
      this.offline = isNetworkError(error);
    } finally {
      if (generation === this.configGeneration) this.authLoading = false;
    }
  }

  private disposeClient(): void {
    this.unsubscribeRealtime();
    if (this.client) {
      try {
        this.client.auth.stopAutoRefresh();
      } catch {
        // The client may already be closed.
      }
    }
    this.unsubscribeAuth?.();
    this.unsubscribeAuth = null;
    this.client = null;
    this.accessToken = null;
  }

  private applySession(session: Session | null): void {
    this.userId = session?.user.id ?? null;
    this.userEmail = session?.user.email ?? null;
    this.accessToken = session?.access_token ?? null;
    if (session) {
      this.subscribeRealtime(session.user.id);
    } else {
      this.unsubscribeRealtime();
      this.clearRetry();
      this.clearSyncDebounce();
      this.conflicts = [];
      this.imageTransfers = [];
    }
  }

  private subscribeRealtime(userId: string): void {
    if (!REALTIME_ENABLED || !this.client || this.realtimeUserId === userId) return;
    this.unsubscribeRealtime();
    this.realtimeUserId = userId;
    this.realtimeChannel = this.client
      .channel(`cs-fairy-projects:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'projects',
          filter: `user_id=eq.${userId}`,
        },
        () => this.handleRemoteChange(),
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(
            `Cloud realtime subscription unavailable (${status}); 60 s polling continues.`,
          );
        }
      });
  }

  private unsubscribeRealtime(): void {
    if (this.realtimeChannel && this.client) {
      void this.client.removeChannel(this.realtimeChannel).catch(() => {
        // The client may already be closed.
      });
    }
    this.realtimeChannel = null;
    this.realtimeUserId = null;
  }

  private handleRemoteChange(): void {
    if (!this.syncEnabled || !this.userId) return;
    if (this.syncing) {
      this.syncQueued = true;
      return;
    }
    this.requestSync();
  }

  private isConflicted(projectId: string): boolean {
    return this.conflicts.some((conflict) => conflict.projectId === projectId);
  }

  private registerConflict(project: Project, remote: Record<string, unknown>): void {
    const conflict: SyncProjectConflict = {
      projectId: project.id,
      projectName: project.name,
      localUpdatedAt: project.updatedAt,
      remoteUpdatedAt: typeof remote.updated_at === 'string' ? remote.updated_at : null,
      remoteName: typeof remote.name === 'string' ? remote.name : null,
      remoteDeleted: typeof remote.deleted_at === 'string',
      detectedAt: new Date().toISOString(),
    };
    this.conflicts = [
      ...this.conflicts.filter((candidate) => candidate.projectId !== project.id),
      conflict,
    ];
  }

  private async pruneMissingConflicts(): Promise<void> {
    if (this.conflicts.length === 0) return;
    const remaining: SyncProjectConflict[] = [];
    for (const conflict of this.conflicts) {
      if (await this.repository.getProject(conflict.projectId)) remaining.push(conflict);
    }
    if (remaining.length !== this.conflicts.length) this.conflicts = remaining;
  }

  private clearRetry(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.nextRetryAt = 0;
  }

  private clearSyncDebounce(): void {
    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }
  }

  private scheduleQueuedSync(): void {
    if (!this.syncEnabled || !this.client || !this.userId || this.retryTimer) return;
    this.clearSyncDebounce();
    this.syncDebounceTimer = setTimeout(() => {
      this.syncDebounceTimer = null;
      this.requestSync();
    }, SYNC_DEBOUNCE_MS);
  }

  private scheduleRetry(): void {
    if (this.retryTimer || !this.config || !this.userId) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(MAX_RETRY_DELAY_MS, this.retryDelay * 2);
    this.nextRetryAt = Date.now() + delay;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.nextRetryAt = 0;
      void this.runSync();
    }, delay);
  }

  private async refreshPendingCount(): Promise<void> {
    try {
      const items = await this.outbox.list();
      this.pendingCount = items.length;
      const states: Record<string, { pendingCount: number; hasError: boolean }> = {};
      for (const item of items) {
        const state = states[item.projectId] ?? { pendingCount: 0, hasError: false };
        state.pendingCount += 1;
        if (item.lastError) state.hasError = true;
        states[item.projectId] = state;
      }
      this.projectSyncStates = states;
    } catch (error) {
      console.error('Failed to read sync outbox', error);
    }
  }

  private beginImageTransfer(input: {
    projectId: string;
    projectName: string;
    imageId: string;
    fileName: string;
    direction: ImageTransferDirection;
    totalBytes: number;
  }): string {
    const id = `${input.direction}:${input.projectId}:${input.imageId}`;
    this.imageTransfers = [
      ...this.imageTransfers.filter((transfer) => transfer.id !== id),
      {
        ...input,
        id,
        loadedBytes: 0,
        totalBytes: Math.max(0, input.totalBytes),
        status: 'active',
      },
    ];
    return id;
  }

  private updateImageTransfer(id: string, loadedBytes: number, totalBytes?: number): void {
    this.imageTransfers = this.imageTransfers.map((transfer) =>
      transfer.id === id
        ? {
            ...transfer,
            loadedBytes: Math.max(0, loadedBytes),
            totalBytes: Math.max(0, totalBytes ?? transfer.totalBytes),
          }
        : transfer,
    );
  }

  private failImageTransfer(id: string, error: unknown): void {
    this.imageTransfers = this.imageTransfers.map((transfer) =>
      transfer.id === id ? { ...transfer, status: 'error', error: errorMessage(error) } : transfer,
    );
  }

  private finishImageTransfer(id: string): void {
    this.imageTransfers = this.imageTransfers.filter((transfer) => transfer.id !== id);
  }

  private storageObjectUrl(storagePath: string): string {
    const config = this.config;
    if (!config) throw new Error(t('Cloud ist nicht konfiguriert (siehe .env.local).'));
    const segments = storagePath.split('/');
    if (
      segments.length < 2 ||
      segments.some(
        (segment) =>
          segment.length === 0 ||
          segment === '.' ||
          segment === '..' ||
          segment.includes('\\') ||
          segment.includes('\0'),
      )
    ) {
      throw new Error(t('Ungültiger Cloud-Speicherpfad.'));
    }
    const encodedPath = segments.map((segment) => encodeURIComponent(segment)).join('/');
    return `${config.url.replace(/\/+$/, '')}/storage/v1/object/${STORAGE_BUCKET}/${encodedPath}`;
  }

  private async uploadStorageFile(
    storagePath: string,
    bytes: Uint8Array,
    mimeType: string,
    onProgress: (loaded: number, total: number) => void,
    client: SupabaseClient,
  ): Promise<void> {
    const config = this.config;
    const token = this.accessToken;
    const userId = this.userId;
    if (!userId || !isSafeStoragePath(storagePath, userId)) {
      throw new Error(t('Ungültiger Cloud-Speicherpfad.'));
    }
    const normalizedMimeType = normalizeMimeType(mimeType);
    if (!isCloudBucketImageMimeType(normalizedMimeType)) {
      throw new Error(t('Ungültiger Bildtyp für Cloud-Speicher.'));
    }
    if (bytes.byteLength > MAX_CLOUD_STORAGE_FILE_BYTES) {
      throw new Error(
        t('Datei ist zu groß für Cloud-Speicher (maximal {max} MB).', {
          max: Math.round(MAX_CLOUD_STORAGE_FILE_BYTES / (1024 * 1024)),
        }),
      );
    }
    if (!config || !token || typeof XMLHttpRequest === 'undefined') {
      const upload = await withTimeout(
        client.storage.from(STORAGE_BUCKET).upload(storagePath, bytes, {
          upsert: true,
          contentType: normalizedMimeType,
        }),
        t('Bild-Upload zu Cloud dauert zu lange.'),
        TRANSFER_TIMEOUT_MS,
      );
      if (upload.error) throw upload.error;
      onProgress(bytes.byteLength, bytes.byteLength);
      return;
    }

    const url = this.storageObjectUrl(storagePath);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        xhr.abort();
        reject(new Error(t('Bild-Upload zu Cloud dauert zu lange.')));
      }, TRANSFER_TIMEOUT_MS);
      const settle = (next: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        next();
      };

      xhr.open('POST', url, true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('apikey', config.anonKey);
      xhr.setRequestHeader('x-upsert', 'true');
      xhr.setRequestHeader('cache-control', 'max-age=3600');
      xhr.setRequestHeader('Content-Type', normalizedMimeType);
      xhr.upload.onprogress = (event) => {
        const total = event.lengthComputable && event.total > 0 ? event.total : bytes.byteLength;
        onProgress(Math.min(event.loaded, total), total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(bytes.byteLength, bytes.byteLength);
          settle(resolve);
        } else {
          settle(() => reject(storageHttpError(xhr.status, xhr.responseText)));
        }
      };
      xhr.onerror = () => {
        settle(() => reject(new TypeError('NetworkError when attempting to fetch resource.')));
      };
      xhr.onabort = () => {
        settle(() => reject(new DOMException('Upload aborted', 'AbortError')));
      };
      xhr.send(bytes as unknown as XMLHttpRequestBodyInit);
    });
  }

  private async downloadStorageFile(
    storagePath: string,
    expectedBytes: number,
    fileName: string,
    onProgress: (loaded: number, total: number) => void,
    client: SupabaseClient,
  ): Promise<Blob> {
    const config = this.config;
    const token = this.accessToken;
    const userId = this.userId;
    if (!userId || !isSafeStoragePath(storagePath, userId)) {
      throw new Error(t('Ungültiger Cloud-Speicherpfad.'));
    }
    if (Number.isFinite(expectedBytes) && expectedBytes > MAX_CLOUD_IMAGE_BYTES) {
      throw imageTooLargeError(fileName);
    }
    const sizeLimit =
      Number.isFinite(expectedBytes) && expectedBytes > 0
        ? Math.min(expectedBytes, MAX_CLOUD_IMAGE_BYTES)
        : MAX_CLOUD_IMAGE_BYTES;
    if (!config || !token || typeof fetch === 'undefined') {
      const result = await withTimeout(
        client.storage.from(STORAGE_BUCKET).download(storagePath),
        t('Bild-Download von Cloud dauert zu lange.'),
        TRANSFER_TIMEOUT_MS,
      );
      if (result.error) throw result.error;
      if (!result.data) {
        throw new Error(
          t('Bilddatei für „{name}“ konnte nicht heruntergeladen werden.', { name: fileName }),
        );
      }
      if (result.data.size > sizeLimit) {
        throw imageTooLargeError(fileName);
      }
      onProgress(result.data.size, result.data.size || expectedBytes);
      return result.data;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TRANSFER_TIMEOUT_MS);
    try {
      const response = await fetch(this.storageObjectUrl(storagePath), {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: config.anonKey,
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw storageHttpError(response.status, body);
      }
      const headerLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(headerLength) && headerLength > 0 && headerLength > sizeLimit) {
        throw imageTooLargeError(fileName);
      }
      const totalBytes =
        Number.isFinite(headerLength) && headerLength > 0 ? headerLength : expectedBytes;
      const contentType = response.headers.get('content-type') || 'application/octet-stream';
      if (!response.body) {
        const blob = await response.blob();
        if (blob.size > sizeLimit) {
          throw imageTooLargeError(fileName);
        }
        onProgress(blob.size, totalBytes || blob.size);
        return new Blob([blob], { type: contentType });
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let loadedBytes = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          loadedBytes += value.byteLength;
          if (loadedBytes > sizeLimit) {
            await reader.cancel().catch(() => undefined);
            throw imageTooLargeError(fileName);
          }
          chunks.push(value);
          onProgress(loadedBytes, totalBytes || loadedBytes);
        }
      } finally {
        reader.releaseLock();
      }
      return new Blob(chunks as BlobPart[], { type: contentType });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(t('Bild-Download von Cloud dauert zu lange.'));
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  private async runSync(): Promise<void> {
    if (!this.syncEnabled || !this.client || !this.userId || this.syncing) return;
    this.syncing = true;
    this.syncQueued = false;
    try {
      await this.performSync();
      this.offline = false;
      this.lastError = null;
      this.lastSyncAt = new Date().toISOString();
      this.retryDelay = 2000;
      this.clearRetry();
    } catch (error) {
      logConnectionError('sync', error);
      this.lastError = errorMessage(error);
      this.offline = isNetworkError(error);
      if (isAuthError(error)) {
        this.authLoading = false;
      }
      if (this.client && this.userId) this.scheduleRetry();
    } finally {
      this.syncing = false;
      await this.refreshPendingCount();
      if (this.syncQueued) {
        this.syncQueued = false;
        this.scheduleQueuedSync();
      }
    }
  }

  private async performSync(): Promise<void> {
    await this.pruneMissingConflicts();
    await this.drainOutbox();
    let remoteState = await this.fetchRemoteState();
    if (await this.reconcileLocalProjects(remoteState)) {
      await this.drainOutbox();
      remoteState = await this.fetchRemoteState();
    }
    await this.pullRemoteState(remoteState);
  }

  private async drainOutbox(): Promise<void> {
    if (!this.userId) return;
    const items = await this.outbox.list();
    let pendingItemError: unknown = null;
    for (const item of items) {
      if (!this.userId) return;
      try {
        let completed = true;
        if (this.isConflicted(item.projectId)) {
          completed = false;
        } else if (item.kind === 'delete') {
          completed = await this.pushDelete(item);
        } else if (item.kind === 'image') {
          completed = await this.pushImage(item);
        } else {
          completed = await this.pushProject(item);
        }
        if (completed) await this.outbox.removeIfCurrent(item.id, item.token);
      } catch (error) {
        await this.outbox.markAttempt(item.id, item.token, errorMessage(error));
        if (error instanceof LocalImageMissingError) {
          pendingItemError ??= error;
          continue;
        }
        throw error;
      }
    }
    if (pendingItemError) throw pendingItemError;
  }

  private async pushDelete(item: { projectId: string }): Promise<boolean> {
    const userId = this.userId;
    if (!userId) return false;
    const client = this.requireClient();
    const now = new Date().toISOString();
    const { error } = await withTimeout(
      client
        .from('projects')
        .update({ deleted_at: now, updated_at: now })
        .eq('project_id', item.projectId),
      t('Cloud-Löschung dauert zu lange.'),
    );
    if (error) throw error;
    clearSyncBase(userId, item.projectId);
    return true;
  }

  private async pushImage(item: { projectId: string; imageId?: string }): Promise<boolean> {
    const client = this.requireClient();
    const userId = this.userId;
    if (!item.imageId) return true;
    if (!userId) return false;
    if (!isSafeStorageId(item.imageId)) {
      throw new Error(t('Ungültige Cloud-Speicher-ID.'));
    }
    const project = await this.repository.getProject(item.projectId);
    if (!project) return true;
    const projectImage = project.images.find((image) => image.id === item.imageId);
    if (!projectImage) return true;
    const blob = await this.repository.getImageBlob(item.imageId);
    if (!blob) {
      throw new LocalImageMissingError(
        t('Lokale Bilddatei für „{name}“ wurde nicht gefunden.', {
          name: getImageDisplayName(projectImage),
        }),
      );
    }
    const transferId = this.beginImageTransfer({
      projectId: item.projectId,
      projectName: project.name,
      imageId: item.imageId,
      fileName: getImageDisplayName(projectImage),
      direction: 'upload',
      totalBytes: blob.size,
    });
    try {
      if (blob.size > MAX_CLOUD_IMAGE_BYTES) {
        throw imageTooLargeError(getImageDisplayName(projectImage));
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mimeType = normalizeMimeType(
        projectImage.mimeType || blob.type || 'application/octet-stream',
      );
      const sha256 = await sha256Hex(bytes);
      const storagePath = `${userId}/${item.imageId}.${extensionForImageMimeType(mimeType)}`;

      await this.uploadStorageFile(
        storagePath,
        bytes,
        mimeType,
        (loaded, total) => this.updateImageTransfer(transferId, loaded, total),
        client,
      );

      const { error } = await withTimeout(
        client.from('project_images').upsert(
          {
            user_id: userId,
            project_id: item.projectId,
            image_id: item.imageId,
            mime_type: mimeType,
            size: blob.size,
            sha256: sha256 ?? null,
            storage_path: storagePath,
          },
          { onConflict: 'user_id,image_id' },
        ),
        t('Bild-Metadaten konnten nicht zu Cloud übertragen werden.'),
        TRANSFER_TIMEOUT_MS,
      );
      if (error) throw error;
      if (sha256) writeKnownImageSha(userId, item.imageId, sha256);
      this.finishImageTransfer(transferId);
      return true;
    } catch (error) {
      this.failImageTransfer(transferId, error);
      throw error;
    }
  }

  private async pushProject(item: { projectId: string; restore?: boolean }): Promise<boolean> {
    const client = this.requireClient();
    const userId = this.userId;
    if (!userId) return false;
    const project = await this.repository.getProject(item.projectId);
    if (!project) return true;

    const remote = await withTimeout(
      client
        .from('projects')
        .select('name,updated_at,revision,deleted_at')
        .eq('project_id', project.id)
        .maybeSingle(),
      t('Cloud-Abfrage dauert zu lange.'),
    );
    if (remote.error) throw remote.error;
    if (remote.data) {
      const remoteData = remote.data as Record<string, unknown>;
      const remoteState =
        typeof remoteData.updated_at === 'string'
          ? {
              updatedAt: remoteData.updated_at,
              revision: typeof remoteData.revision === 'number' ? remoteData.revision : 1,
              deletedAt: typeof remoteData.deleted_at === 'string' ? remoteData.deleted_at : null,
            }
          : null;
      if (remoteState) {
        if (item.restore && remoteState.deletedAt) {
          await this.uploadProject(project, userId, client);
          return true;
        }
        const base = loadSyncBase(userId, project.id);
        const decision = getPushDecision(base, project, remoteState);
        if (decision === 'skip') {
          saveSyncBase(userId, project.id, {
            updatedAt: remoteState.updatedAt,
            revision: remoteState.revision,
          });
          return true;
        }
        if (decision === 'conflict') {
          this.registerConflict(project, remoteData);
          return false;
        }
      }
    }

    await this.uploadProject(project, userId, client);
    return true;
  }

  private async uploadProject(
    project: Project,
    userId: string,
    client: SupabaseClient = this.requireClient(),
  ): Promise<void> {
    const prepared = await extractSyncAssets(project);
    let assetRef: string | undefined;
    if (Object.keys(prepared.assets).length > 0) {
      const assetBytes = encodeSyncAssets(prepared.assets);
      const assetHash = await sha256Hex(assetBytes);
      if (!assetHash) {
        throw new Error(t('Symbol-Assets konnten nicht vorbereitet werden.'));
      }
      assetRef = assetHash;
      if (readUploadedAssetRef(userId, project.id) !== assetRef) {
        const assetPath = projectAssetsStoragePath(userId, project.id, assetHash);
        const upload = await withTimeout(
          client.storage.from(STORAGE_BUCKET).upload(assetPath, assetBytes, {
            upsert: true,
            contentType: CLOUD_ASSET_MIME_TYPE,
          }),
          t('Symbol-Assets-Upload zur Cloud dauert zu lange.'),
          TRANSFER_TIMEOUT_MS,
        );
        if (upload.error) throw upload.error;
        writeUploadedAssetRef(userId, project.id, assetRef);
      }
    }

    const { error } = await withTimeout(
      client.from('projects').upsert(
        {
          user_id: userId,
          project_id: project.id,
          name: project.name,
          revision: project.revision,
          updated_at: project.updatedAt,
          deleted_at: null,
          project_json: encodeSyncJson(prepared.value, assetRef),
        },
        { onConflict: 'user_id,project_id' },
      ),
      t('Projekt konnte nicht zur Cloud übertragen werden.'),
      TRANSFER_TIMEOUT_MS,
    );
    if (error) throw error;
    saveSyncBase(userId, project.id, {
      updatedAt: project.updatedAt,
      revision: project.revision,
    });
  }

  private async fetchRemoteImages(projectId: string): Promise<Map<string, RemoteImageRow>> {
    const client = this.requireClient();
    const result = await withTimeout(
      client
        .from('project_images')
        .select('project_id,image_id,mime_type,size,sha256,storage_path')
        .eq('project_id', projectId),
      t('Cloud-Abfrage dauert zu lange.'),
    );
    if (result.error) throw result.error;
    const images = new Map<string, RemoteImageRow>();
    for (const raw of result.data ?? []) {
      const row = toRemoteImageRow(raw);
      images.set(row.image_id, row);
    }
    return images;
  }

  private async prepareRemoteReplacement(
    projectId: string,
    client: SupabaseClient,
  ): Promise<
    | { deleted: true }
    | {
        deleted: false;
        project: Project;
        updatedAt: string;
        revision: number;
      }
  > {
    const fullRow = await this.fetchRemoteProjectContent(projectId);
    if (!fullRow || fullRow.deleted_at !== null) return { deleted: true };
    const project = await parseRemoteProject(fullRow, (assetRef) =>
      this.downloadProjectAssets(projectId, assetRef),
    );
    const images = await this.fetchRemoteImages(projectId);
    await this.downloadMissingImages(project, images, client, true);
    return {
      deleted: false,
      project,
      updatedAt: fullRow.updated_at,
      revision: fullRow.revision,
    };
  }

  private async applyRemoteOutcome(
    projectId: string,
    userId: string,
    outcome:
      | { deleted: true }
      | { deleted: false; project: Project; updatedAt: string; revision: number },
    options: { archiveDeleted?: boolean } = {},
  ): Promise<void> {
    const previousProject = outcome.deleted
      ? undefined
      : await this.repository.getProject(projectId);
    await this.outbox.clearProject(projectId);
    if (outcome.deleted) {
      await this.repository.deleteProject(projectId, {
        archive: options.archiveDeleted !== false,
        source: 'remote',
      });
      clearSyncBase(userId, projectId);
      return;
    }
    const localProjects = await this.repository.listProjects();
    const otherNames = localProjects
      .filter((candidate) => candidate.id !== projectId)
      .map((candidate) => candidate.name);
    const uniqueName = makeUniqueProjectName(outcome.project.name, otherNames);
    const project =
      uniqueName === outcome.project.name
        ? outcome.project
        : { ...outcome.project, name: uniqueName };
    await this.repository.saveEditorState(project, createEmptyHistory(project.id));
    await this.deleteObsoleteImageBlobs(previousProject, project);
    await this.repository.removeTrashEntry(projectId);
    saveSyncBase(userId, projectId, {
      updatedAt: outcome.updatedAt,
      revision: outcome.revision,
    });
  }

  private async deleteObsoleteImageBlobs(
    previous: Project | undefined,
    next: Project,
  ): Promise<void> {
    if (!previous) return;
    const userId = this.userId;
    const nextImageIds = new Set(next.images.map((image) => image.id));
    for (const image of previous.images) {
      if (nextImageIds.has(image.id)) continue;
      await this.repository.deleteImageBlob(image.id);
      if (userId) clearKnownImageSha(userId, image.id);
    }
  }

  private async applyRemoteResolution(
    projectId: string,
    userId: string,
    client: SupabaseClient,
  ): Promise<void> {
    const outcome = await this.prepareRemoteReplacement(projectId, client);
    await this.applyRemoteOutcome(projectId, userId, outcome);
  }

  private async applyLocalResolution(projectId: string, userId: string): Promise<void> {
    const project = await this.repository.getProject(projectId);
    if (!project) throw new Error(t('Das lokale Projekt wurde nicht gefunden.'));
    const client = this.requireClient();
    await this.uploadProject(project, userId, client);
  }

  private async applyCopyResolution(
    projectId: string,
    userId: string,
    client: SupabaseClient,
  ): Promise<void> {
    const project = await this.repository.getProject(projectId);
    if (!project) throw new Error(t('Das lokale Projekt wurde nicht gefunden.'));
    const outcome = await this.prepareRemoteReplacement(projectId, client);

    const images: Array<{ imageId: string; blob: Blob }> = [];
    for (const image of project.images) {
      const blob = await this.repository.getImageBlob(image.id);
      if (!blob) {
        throw new Error(
          t('Lokale Bilddatei für „{name}“ wurde nicht gefunden.', {
            name: getImageDisplayName(image),
          }),
        );
      }
      images.push({ imageId: image.id, blob });
    }
    const copy = createProjectCopy(project, images);
    const projects = await this.repository.listProjects();
    const otherNames = projects
      .filter((candidate) => candidate.id !== projectId)
      .map((candidate) => candidate.name);
    copy.project.name = makeUniqueProjectName(project.name, otherNames);
    await this.repository.importProject(copy);
    await this.outbox.enqueueProject(copy.project.id);
    for (const image of copy.images) {
      await this.outbox.enqueueImage(copy.project.id, image.imageId);
    }

    await this.applyRemoteOutcome(projectId, userId, outcome, { archiveDeleted: false });
  }

  private async downloadProjectAssets(
    projectId: string,
    assetRef: string,
  ): Promise<Record<string, string>> {
    const client = this.requireClient();
    const userId = this.userId;
    if (!userId) throw new Error(t('Nicht bei Cloud angemeldet.'));
    const assetPath = projectAssetsStoragePath(userId, projectId, assetRef);
    const result = await withTimeout(
      client.storage.from(STORAGE_BUCKET).download(assetPath),
      t('Symbol-Assets von Cloud konnten nicht geladen werden.'),
      TRANSFER_TIMEOUT_MS,
    );
    if (result.error) throw result.error;
    if (!result.data) {
      throw new Error(t('Symbol-Assets konnten nicht von Cloud geladen werden.'));
    }
    if (result.data.size > MAX_SYNC_ASSETS_COMPRESSED_BYTES) {
      throw new Error(t('Symbol-Assets von Cloud sind zu groß.'));
    }
    return decodeSyncAssets(new Uint8Array(await result.data.arrayBuffer()));
  }

  private async fetchRemoteState(): Promise<RemoteState> {
    const client = this.requireClient();
    const projects = new Map<string, RemoteProjectMeta>();
    for (let from = 0; ; from += PAGE_SIZE) {
      const result = await withTimeout(
        client
          .from('projects')
          .select('project_id,name,revision,updated_at,deleted_at')
          .order('project_id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1),
        t('Projektliste von Cloud konnte nicht geladen werden.'),
      );
      if (result.error) throw result.error;
      const page = result.data ?? [];
      for (const raw of page) {
        const row = toRemoteProjectMeta(raw);
        projects.set(row.project_id, row);
      }
      if (page.length < PAGE_SIZE) break;
    }

    const images = new Map<string, RemoteImageRow>();
    for (let from = 0; ; from += PAGE_SIZE) {
      const result = await withTimeout(
        client
          .from('project_images')
          .select('project_id,image_id,mime_type,size,sha256,storage_path')
          .order('image_id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1),
        t('Cloud-Abfrage dauert zu lange.'),
      );
      if (result.error) throw result.error;
      const page = result.data ?? [];
      for (const raw of page) {
        const row = toRemoteImageRow(raw);
        images.set(row.image_id, row);
      }
      if (page.length < PAGE_SIZE) break;
    }
    return { projects, images };
  }

  private async fetchRemoteProjectContent(projectId: string): Promise<RemoteProjectRow | null> {
    const client = this.requireClient();
    const result = await withTimeout(
      client
        .from('projects')
        .select('project_id,name,revision,updated_at,deleted_at,project_json')
        .eq('project_id', projectId)
        .limit(1),
      t('Projektinhalt von Cloud konnte nicht geladen werden.'),
      TRANSFER_TIMEOUT_MS,
    );
    if (result.error) throw result.error;
    const page = result.data ?? [];
    const raw = page[0];
    return raw ? toRemoteProjectRow(raw) : null;
  }

  private async enqueueProjectWithImages(
    project: Project,
    remoteState: RemoteState,
  ): Promise<void> {
    if (await this.outbox.hasPendingDelete(project.id)) return;
    await this.outbox.enqueueProject(project.id);
    for (const image of project.images) {
      if (!remoteState.images.has(image.id)) {
        await this.outbox.enqueueImage(project.id, image.id);
      }
    }
  }

  private async reconcileLocalProjects(remoteState: RemoteState): Promise<boolean> {
    let enqueued = false;
    const localProjects = await this.repository.listProjects();
    for (const project of localProjects) {
      if (this.isConflicted(project.id)) continue;
      if (await this.outbox.hasPendingDelete(project.id)) continue;
      const remote = remoteState.projects.get(project.id);
      const localTime = Date.parse(project.updatedAt);
      if (remote?.deleted_at) {
        const remoteTime = Date.parse(remote.updated_at);
        if (Number.isFinite(localTime) && Number.isFinite(remoteTime) && localTime > remoteTime) {
          await this.enqueueProjectWithImages(project, remoteState);
          enqueued = true;
        }
        continue;
      }
      if (!remote) {
        await this.enqueueProjectWithImages(project, remoteState);
        enqueued = true;
        continue;
      }
      const remoteTime = Date.parse(remote.updated_at);
      if (Number.isFinite(localTime) && Number.isFinite(remoteTime) && localTime > remoteTime) {
        await this.outbox.enqueueProject(project.id);
        enqueued = true;
      }
      for (const image of project.images) {
        if (!remoteState.images.has(image.id)) {
          await this.outbox.enqueueImage(project.id, image.id);
          enqueued = true;
        }
      }
    }
    return enqueued;
  }

  private async downloadMissingImages(
    project: Project,
    remoteImages: Map<string, RemoteImageRow>,
    client: SupabaseClient = this.requireClient(),
    refreshExisting = false,
  ): Promise<boolean> {
    const userId = this.userId;
    if (!userId) return false;
    let changed = false;
    for (const image of project.images) {
      const remote = remoteImages.get(image.id);
      if (!remote) continue;
      const localBlob = await this.repository.getImageBlob(image.id);
      if (localBlob) {
        if (!refreshExisting) continue;
        const unchanged = remote.sha256
          ? readKnownImageSha(userId, image.id) === remote.sha256
          : remote.size > 0 && localBlob.size === remote.size;
        if (unchanged) continue;
      }
      const transferId = this.beginImageTransfer({
        projectId: project.id,
        projectName: project.name,
        imageId: image.id,
        fileName: getImageDisplayName(image),
        direction: 'download',
        totalBytes: remote.size,
      });
      try {
        const downloaded = await this.downloadStorageFile(
          remote.storage_path,
          remote.size,
          getImageDisplayName(image),
          (loaded, total) => this.updateImageTransfer(transferId, loaded, total),
          client,
        );
        if (remote.size > 0 && downloaded.size !== remote.size) {
          throw new Error(
            t('Die Bilddatei „{name}“ ist unvollständig oder beschädigt.', {
              name: getImageDisplayName(image),
            }),
          );
        }
        const needsBytes = Boolean(remote.sha256) || downloaded.type !== image.mimeType;
        const downloadedBytes = needsBytes ? await downloaded.arrayBuffer() : null;
        if (remote.sha256 && downloadedBytes) {
          const digest = await sha256Hex(new Uint8Array(downloadedBytes));
          if (digest && digest !== remote.sha256) {
            throw new Error(
              t('Die Bilddatei „{name}“ stimmt nicht mit der Cloud-Prüfsumme überein.', {
                name: getImageDisplayName(image),
              }),
            );
          }
        }
        const blob =
          downloaded.type === image.mimeType
            ? downloaded
            : new Blob([downloadedBytes as ArrayBuffer], { type: image.mimeType });
        const headerDimensions = await readImageHeaderDimensions(blob);
        if (
          headerDimensions &&
          exceedsImageLimits(headerDimensions.width, headerDimensions.height)
        ) {
          throw new Error(
            t('Die Bilddatei „{name}“ hat zu große Abmessungen.', {
              name: getImageDisplayName(image),
            }),
          );
        }
        await this.repository.putImageBlob(image.id, project.id, blob);
        if (remote.sha256) writeKnownImageSha(userId, image.id, remote.sha256);
        this.finishImageTransfer(transferId);
        changed = true;
      } catch (error) {
        this.failImageTransfer(transferId, error);
        throw error;
      }
    }
    return changed;
  }

  private async localIsAtLeastRemote(
    projectId: string,
    fullRow: RemoteProjectRow,
    remoteImages: Map<string, RemoteImageRow>,
  ): Promise<boolean> {
    const local = await this.repository.getProject(projectId);
    if (!local) return false;
    const localTime = Date.parse(local.updatedAt);
    const remoteTime = Date.parse(fullRow.updated_at);
    if (!Number.isFinite(localTime) || !Number.isFinite(remoteTime) || localTime < remoteTime) {
      return false;
    }
    if (localTime === remoteTime && local.revision < fullRow.revision) return false;
    if (localTime === remoteTime && local.revision === fullRow.revision) {
      const userId = this.userId;
      if (userId) {
        saveSyncBase(userId, projectId, {
          updatedAt: fullRow.updated_at,
          revision: fullRow.revision,
        });
      }
    }
    if (localTime > remoteTime || local.revision > fullRow.revision) {
      await this.outbox.enqueueProject(projectId);
      this.syncQueued = true;
    }
    await this.downloadMissingImages(local, remoteImages);
    return true;
  }

  private async pullRemoteState(remoteState: RemoteState): Promise<void> {
    const userId = this.userId;
    if (!userId) return;
    const localProjects = await this.repository.listProjects();
    const localById = new Map(localProjects.map((project) => [project.id, project]));
    const remoteChangedProjectIds = new Set<string>();
    let changed = false;

    for (const remote of remoteState.projects.values()) {
      if (this.isConflicted(remote.project_id)) continue;
      if (await this.outbox.hasPendingDelete(remote.project_id)) continue;
      const remoteTime = Date.parse(remote.updated_at);
      if (remote.deleted_at !== null) {
        const local = localById.get(remote.project_id);
        if (!local) continue;
        const localTime = Date.parse(local.updatedAt);
        if (Number.isFinite(localTime) && Number.isFinite(remoteTime) && localTime > remoteTime) {
          continue;
        }
        const latestLocal = await this.repository.getProject(remote.project_id);
        if (!latestLocal) {
          localById.delete(remote.project_id);
          continue;
        }
        const latestLocalTime = Date.parse(latestLocal.updatedAt);
        if (
          Number.isFinite(latestLocalTime) &&
          Number.isFinite(remoteTime) &&
          latestLocalTime > remoteTime
        ) {
          await this.outbox.enqueueProject(remote.project_id);
          this.syncQueued = true;
          localById.set(remote.project_id, latestLocal);
          continue;
        }
        if (await this.outbox.hasPendingDelete(remote.project_id)) continue;
        await this.outbox.clearProject(remote.project_id);
        await this.repository.deleteProject(remote.project_id, {
          archive: true,
          source: 'remote',
        });
        clearSyncBase(userId, remote.project_id);
        localById.delete(remote.project_id);
        remoteChangedProjectIds.add(remote.project_id);
        changed = true;
        continue;
      }

      const local = localById.get(remote.project_id);
      if (local) {
        const localTime = Date.parse(local.updatedAt);
        if (Number.isFinite(localTime) && Number.isFinite(remoteTime) && localTime >= remoteTime) {
          if (localTime === remoteTime && local.revision === remote.revision) {
            saveSyncBase(userId, remote.project_id, {
              updatedAt: remote.updated_at,
              revision: remote.revision,
            });
          }
          if (await this.downloadMissingImages(local, remoteState.images)) changed = true;
          continue;
        }
      }

      const fullRow = await this.fetchRemoteProjectContent(remote.project_id);
      if (!fullRow || fullRow.deleted_at !== null) continue;
      if (await this.localIsAtLeastRemote(remote.project_id, fullRow, remoteState.images)) {
        const currentLocal = await this.repository.getProject(remote.project_id);
        if (currentLocal) localById.set(remote.project_id, currentLocal);
        continue;
      }
      const remoteProject = await parseRemoteProject(fullRow, (assetRef) =>
        this.downloadProjectAssets(remote.project_id, assetRef),
      );

      const otherNames = [...localById.values()]
        .filter((project) => project.id !== remoteProject.id)
        .map((project) => project.name);
      const uniqueName = makeUniqueProjectName(remoteProject.name, otherNames);
      const project =
        uniqueName === remoteProject.name ? remoteProject : { ...remoteProject, name: uniqueName };
      if (await this.downloadMissingImages(project, remoteState.images, undefined, true)) {
        changed = true;
      }
      if (await this.outbox.hasPendingDelete(remote.project_id)) continue;
      const latestLocal = await this.repository.getProject(remote.project_id);
      if (latestLocal) {
        const latestTime = Date.parse(latestLocal.updatedAt);
        const remoteTimeFromRow = Date.parse(fullRow.updated_at);
        if (
          Number.isFinite(latestTime) &&
          Number.isFinite(remoteTimeFromRow) &&
          (latestTime > remoteTimeFromRow ||
            (latestTime === remoteTimeFromRow && latestLocal.revision >= fullRow.revision))
        ) {
          if (latestTime > remoteTimeFromRow || latestLocal.revision > fullRow.revision) {
            await this.outbox.enqueueProject(remote.project_id);
            this.syncQueued = true;
          }
          await this.deleteObsoleteImageBlobs(project, latestLocal);
          localById.set(remote.project_id, latestLocal);
          continue;
        }
      }
      await this.repository.saveEditorState(project, createEmptyHistory(project.id));
      await this.deleteObsoleteImageBlobs(latestLocal, project);
      await this.repository.removeTrashEntry(remote.project_id);
      saveSyncBase(userId, remote.project_id, {
        updatedAt: fullRow.updated_at,
        revision: fullRow.revision,
      });
      localById.set(project.id, project);
      remoteChangedProjectIds.add(project.id);
      changed = true;
    }

    if (changed) {
      this.remoteChangedProjectIds = [...remoteChangedProjectIds];
      this.dataVersion += 1;
    }
  }
}
