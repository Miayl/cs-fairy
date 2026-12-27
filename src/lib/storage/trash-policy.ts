export const TRASH_MAX_ENTRIES = 3;
export const TRASH_RETENTION_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isTrashEntryExpired(deletedAt: string, now = Date.now()): boolean {
  const deletedTime = Date.parse(deletedAt);
  if (!Number.isFinite(deletedTime)) return true;
  return deletedTime < now - TRASH_RETENTION_DAYS * MS_PER_DAY;
}
