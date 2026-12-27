export const TRASH_MAX_ENTRIES = 3;
export const TRASH_RETENTION_DAYS = 30;
export const TRASH_EXPIRY_WARNING_DAYS = 3;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const RETENTION_MS = TRASH_RETENTION_DAYS * MS_PER_DAY;
const EXPIRY_WARNING_MS = TRASH_EXPIRY_WARNING_DAYS * MS_PER_DAY;

interface TrashRetentionEntry {
  id: string;
  deletedAt: string;
}

export interface TrashEntryRetention {
  daysRemaining: number | null;
  expiringSoon: boolean;
}

function getTrashRemainingMs(deletedAt: string, now: number): number | null {
  const deletedTime = Date.parse(deletedAt);
  if (!Number.isFinite(deletedTime)) return null;
  return deletedTime + RETENTION_MS - now;
}

export function isTrashEntryExpired(deletedAt: string, now = Date.now()): boolean {
  const remainingMs = getTrashRemainingMs(deletedAt, now);
  return remainingMs === null || remainingMs < 0;
}

export function getTrashEntryRetention(deletedAt: string, now = Date.now()): TrashEntryRetention {
  const remainingMs = getTrashRemainingMs(deletedAt, now);
  if (remainingMs === null) return { daysRemaining: null, expiringSoon: false };
  return {
    daysRemaining: Math.max(0, Math.ceil(remainingMs / MS_PER_DAY)),
    expiringSoon: remainingMs >= 0 && remainingMs <= EXPIRY_WARNING_MS,
  };
}

export function compareTrashEntries(left: TrashRetentionEntry, right: TrashRetentionEntry): number {
  return right.deletedAt.localeCompare(left.deletedAt) || left.id.localeCompare(right.id);
}

export function sortTrashEntries<T extends TrashRetentionEntry>(entries: T[]): T[] {
  return [...entries].sort(compareTrashEntries);
}

export function shouldDiscardTrashEntry(
  deletedAt: string,
  index: number,
  now = Date.now(),
): boolean {
  return index >= TRASH_MAX_ENTRIES || isTrashEntryExpired(deletedAt, now);
}
