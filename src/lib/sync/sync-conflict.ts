export interface SyncBaseState {
  updatedAt: string;
  revision: number;
}

export interface SyncRemoteVersion extends SyncBaseState {
  deletedAt?: string | null;
}

export interface SyncLocalVersion {
  updatedAt: string;
  revision: number;
}

export type SyncPushDecision = 'push' | 'skip' | 'conflict';

const BASE_KEY_PREFIX = 'cs-fairy.sync-base:';

export function syncBaseStorageKey(userId: string, projectId: string): string {
  return `${BASE_KEY_PREFIX}${userId}:${projectId}`;
}

export function loadSyncBase(userId: string, projectId: string): SyncBaseState | null {
  try {
    const raw = localStorage.getItem(syncBaseStorageKey(userId, projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SyncBaseState>;
    if (typeof parsed.updatedAt !== 'string' || typeof parsed.revision !== 'number') return null;
    return { updatedAt: parsed.updatedAt, revision: parsed.revision };
  } catch {
    return null;
  }
}

export function saveSyncBase(userId: string, projectId: string, state: SyncBaseState): void {
  try {
    localStorage.setItem(syncBaseStorageKey(userId, projectId), JSON.stringify(state));
  } catch {
    // Local storage may be unavailable; the next sync falls back to timestamps.
  }
}

export function clearSyncBase(userId: string, projectId: string): void {
  try {
    localStorage.removeItem(syncBaseStorageKey(userId, projectId));
  } catch {
    // Ignore unavailable local storage.
  }
}

function timestampKey(value: string): string {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? `t:${parsed}` : `s:${value}`;
}

function isSameVersion(
  left: { updatedAt: string; revision: number },
  right: { updatedAt: string; revision: number },
): boolean {
  // The cloud returns timestamptz values in PostgreSQL's format
  // (for example `...+00:00`), while local projects store ISO `...Z` strings.
  // Compare instants, not raw strings, so the same version is not mistaken
  // for a conflict.
  return (
    left.revision === right.revision &&
    timestampKey(left.updatedAt) === timestampKey(right.updatedAt)
  );
}

export function getPushDecision(
  base: SyncBaseState | null,
  local: SyncLocalVersion,
  remote: SyncRemoteVersion | null,
): SyncPushDecision {
  if (!remote) return 'push';
  // A remote deletion is never a safe base for local edits.
  if (remote.deletedAt) return 'conflict';
  if (isSameVersion(local, remote)) return 'skip';
  if (base) {
    return isSameVersion(base, remote) ? 'push' : 'conflict';
  }

  const remoteTime = Date.parse(remote.updatedAt);
  const localTime = Date.parse(local.updatedAt);
  if (!Number.isFinite(remoteTime) || !Number.isFinite(localTime)) return 'conflict';
  if (remoteTime > localTime) return 'conflict';
  if (remoteTime === localTime && remote.revision !== local.revision) return 'conflict';
  return 'push';
}

export function shouldRegisterConflict(
  base: SyncBaseState | null,
  local: SyncLocalVersion,
  remote: SyncRemoteVersion | null,
): boolean {
  return getPushDecision(base, local, remote) === 'conflict';
}
