export const TRASH_MAX_ENTRIES = 3;
export const TRASH_RETENTION_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface TrashRetentionEntry {
  id: string;
  deletedAt: string;
}

export function isTrashEntryExpired(deletedAt: string, now = Date.now()): boolean {
  const deletedTime = Date.parse(deletedAt);
  if (!Number.isFinite(deletedTime)) return true;
  return deletedTime < now - TRASH_RETENTION_DAYS * MS_PER_DAY;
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
