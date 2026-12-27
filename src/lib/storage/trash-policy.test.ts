import { describe, expect, it } from 'vitest';
import { isTrashEntryExpired, TRASH_RETENTION_DAYS } from './trash-policy';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('trash retention policy', () => {
  it('expires trash entries after 30 days', () => {
    expect(TRASH_RETENTION_DAYS).toBe(30);
    const now = Date.parse('2026-03-31T12:00:00.000Z');
    expect(isTrashEntryExpired('2026-03-01T12:00:00.000Z', now)).toBe(false);
    expect(isTrashEntryExpired(new Date(now - 30 * DAY_MS - 1).toISOString(), now)).toBe(true);
    expect(isTrashEntryExpired('not-a-date', now)).toBe(true);
  });
});
