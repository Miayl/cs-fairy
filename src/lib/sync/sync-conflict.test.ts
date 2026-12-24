import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearSyncBase,
  getPushDecision,
  loadSyncBase,
  saveSyncBase,
  syncBaseStorageKey,
} from './sync-conflict';

function mockLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sync base storage', () => {
  it('stores, reads and clears a base state per user and project', () => {
    const store = mockLocalStorage();
    const key = syncBaseStorageKey('user-1', 'project-1');

    expect(loadSyncBase('user-1', 'project-1')).toBeNull();
    saveSyncBase('user-1', 'project-1', {
      updatedAt: '2026-01-02T03:04:05.000Z',
      revision: 3,
    });
    expect(loadSyncBase('user-1', 'project-1')).toEqual({
      updatedAt: '2026-01-02T03:04:05.000Z',
      revision: 3,
    });
    expect(store.get(key)).toContain('2026-01-02T03:04:05.000Z');

    clearSyncBase('user-1', 'project-1');
    expect(loadSyncBase('user-1', 'project-1')).toBeNull();
    expect(store.has(key)).toBe(false);
  });

  it('ignores malformed stored base values', () => {
    const store = mockLocalStorage();
    store.set(syncBaseStorageKey('user-1', 'project-1'), '{"updatedAt":1,"revision":"x"}');
    expect(loadSyncBase('user-1', 'project-1')).toBeNull();

    store.set(syncBaseStorageKey('user-1', 'project-1'), 'not-json');
    expect(loadSyncBase('user-1', 'project-1')).toBeNull();
  });
});

describe('push conflict decisions', () => {
  const local = { updatedAt: '2026-01-02T03:04:05.000Z', revision: 2 };
  const remote = {
    updatedAt: '2026-01-01T00:00:00.000Z',
    revision: 1,
    deletedAt: null,
  };

  it('pushes when there is no remote row', () => {
    expect(getPushDecision(null, local, null)).toBe('push');
  });

  it('skips and updates the base when local and remote already match', () => {
    expect(getPushDecision(null, local, local)).toBe('skip');
    expect(getPushDecision(null, local, { ...local, deletedAt: null })).toBe('skip');
    expect(
      getPushDecision({ updatedAt: remote.updatedAt, revision: remote.revision }, local, local),
    ).toBe('skip');
  });

  it('pushes when the remote still matches the last synced base', () => {
    expect(
      getPushDecision({ updatedAt: remote.updatedAt, revision: remote.revision }, local, remote),
    ).toBe('push');
  });

  it('treats cloud timestamptz formatting and local ISO timestamps as the same instant', () => {
    const localAfterEdit = {
      updatedAt: '2026-01-02T03:04:05.123Z',
      revision: 3,
    };
    const remoteBase = {
      updatedAt: '2026-01-02T03:04:05.123+00:00',
      revision: 2,
      deletedAt: null,
    };
    expect(
      getPushDecision(
        { updatedAt: '2026-01-02T03:04:05.123Z', revision: 2 },
        localAfterEdit,
        remoteBase,
      ),
    ).toBe('push');
    expect(
      getPushDecision(null, localAfterEdit, {
        updatedAt: '2026-01-02T04:04:05.123+01:00',
        revision: 3,
        deletedAt: null,
      }),
    ).toBe('skip');
  });

  it('reports a conflict when the remote changed since the last synced base', () => {
    expect(
      getPushDecision({ updatedAt: remote.updatedAt, revision: remote.revision }, local, {
        updatedAt: '2026-01-03T00:00:00.000Z',
        revision: 2,
        deletedAt: null,
      }),
    ).toBe('conflict');
  });

  it('treats remote deletions as conflicts and falls back safely without a base', () => {
    expect(
      getPushDecision(null, local, {
        updatedAt: '2026-01-03T00:00:00.000Z',
        revision: 2,
        deletedAt: '2026-01-03T00:00:00.000Z',
      }),
    ).toBe('conflict');

    expect(
      getPushDecision(null, local, {
        updatedAt: '2026-01-03T00:00:00.000Z',
        revision: 2,
        deletedAt: null,
      }),
    ).toBe('conflict');

    expect(
      getPushDecision(null, local, {
        updatedAt: local.updatedAt,
        revision: 3,
        deletedAt: null,
      }),
    ).toBe('conflict');

    expect(
      getPushDecision(null, local, {
        updatedAt: '2026-01-01T00:00:00.000Z',
        revision: 2,
        deletedAt: null,
      }),
    ).toBe('push');
  });
});
