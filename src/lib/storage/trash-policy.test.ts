import { describe, expect, it } from 'vitest';
import {
  isTrashEntryExpired,
  shouldDiscardTrashEntry,
  sortTrashEntries,
  TRASH_MAX_ENTRIES,
  TRASH_RETENTION_DAYS,
} from './trash-policy';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('trash retention policy', () => {
  it('expires trash entries after 30 days', () => {
    expect(TRASH_RETENTION_DAYS).toBe(30);
    const now = Date.parse('2026-03-31T12:00:00.000Z');
    expect(isTrashEntryExpired('2026-03-01T12:00:00.000Z', now)).toBe(false);
    expect(isTrashEntryExpired(new Date(now - 30 * DAY_MS - 1).toISOString(), now)).toBe(true);
    expect(isTrashEntryExpired('not-a-date', now)).toBe(true);
  });

  it('sorts entries newest first and ties by id without mutating input', () => {
    const entries = [
      { id: 'b', deletedAt: '2026-03-01T00:00:00.000Z' },
      { id: 'a', deletedAt: '2026-03-01T00:00:00.000Z' },
      { id: 'c', deletedAt: '2026-03-02T00:00:00.000Z' },
    ];
    expect(sortTrashEntries(entries).map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
    expect(entries.map((entry) => entry.id)).toEqual(['b', 'a', 'c']);
  });

  it('discards entries beyond the maximum count or after expiry', () => {
    const now = Date.parse('2026-03-31T12:00:00.000Z');
    const fresh = '2026-03-20T12:00:00.000Z';
    const expired = new Date(now - 30 * DAY_MS - 1).toISOString();
    expect(shouldDiscardTrashEntry(fresh, 0, now)).toBe(false);
    expect(shouldDiscardTrashEntry(fresh, TRASH_MAX_ENTRIES, now)).toBe(true);
    expect(shouldDiscardTrashEntry(expired, 0, now)).toBe(true);
  });
});
