import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IndexedDbSyncOutbox } from './sync-outbox';

const outboxes: IndexedDbSyncOutbox[] = [];

function createOutbox(): IndexedDbSyncOutbox {
  const outbox = new IndexedDbSyncOutbox(`cs-fairy-sync-outbox-${crypto.randomUUID()}`);
  outboxes.push(outbox);
  return outbox;
}

afterEach(async () => {
  await Promise.all(outboxes.splice(0).map((outbox) => outbox.close()));
});

describe('IndexedDbSyncOutbox', () => {
  it('coalesces project and image updates per entity', async () => {
    const outbox = createOutbox();
    expect(await outbox.list()).toEqual([]);

    await outbox.enqueueProject('project-1');
    const first = (await outbox.list())[0];
    expect(first).toMatchObject({
      id: 'project:project-1',
      kind: 'project',
      projectId: 'project-1',
    });
    expect(first?.token).toBeTruthy();

    await outbox.enqueueProject('project-1');
    const second = await outbox.list();
    expect(second).toHaveLength(1);
    expect(second[0]?.token).not.toBe(first?.token);

    await outbox.enqueueImage('project-1', 'image-1');
    await outbox.enqueueImage('project-1', 'image-1');
    const items = await outbox.list();
    expect(items.filter((item) => item.kind === 'image')).toHaveLength(1);
    expect(items.find((item) => item.kind === 'image')).toMatchObject({
      imageId: 'image-1',
      projectId: 'project-1',
    });
  });

  it('replaces pending work with a delete entry and restores on recreate', async () => {
    const outbox = createOutbox();
    await outbox.enqueueProject('project-1');
    await outbox.enqueueImage('project-1', 'image-1');
    await outbox.enqueueImage('project-1', 'image-2');

    await outbox.enqueueDelete('project-1');
    const afterDelete = await outbox.list();
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0]).toMatchObject({ id: 'delete:project-1', kind: 'delete' });

    await outbox.enqueueProject('project-1');
    const afterRecreate = await outbox.list();
    expect(afterRecreate.map((item) => item.kind)).toEqual(['project']);
  });

  it('removes only the current token and tracks attempts conditionally', async () => {
    const outbox = createOutbox();
    await outbox.enqueueProject('project-1');
    const first = (await outbox.list())[0];
    if (!first) throw new Error('Expected outbox entry');

    await outbox.markAttempt(first.id, 'stale-token', 'old error');
    expect((await outbox.list())[0]?.attempts).toBe(0);

    await outbox.markAttempt(first.id, first.token, 'network error');
    const attempted = (await outbox.list())[0];
    expect(attempted).toMatchObject({ attempts: 1, lastError: 'network error' });

    await outbox.enqueueProject('project-1');
    const refreshed = (await outbox.list())[0];
    expect(refreshed?.attempts).toBe(0);
    expect(refreshed?.lastError).toBeUndefined();

    expect(await outbox.removeIfCurrent(first.id, first.token)).toBe(false);
    expect(await outbox.list()).toHaveLength(1);
    if (!refreshed) throw new Error('Expected refreshed outbox entry');
    expect(await outbox.removeIfCurrent(refreshed.id, refreshed.token)).toBe(true);
    expect(await outbox.list()).toEqual([]);
  });

  it('preserves the restore flag across later project updates', async () => {
    const outbox = createOutbox();
    await outbox.enqueueProject('project-1', { restore: true });
    expect((await outbox.list())[0]).toMatchObject({ restore: true });
    await outbox.enqueueProject('project-1');
    expect((await outbox.list())[0]).toMatchObject({ restore: true });

    await outbox.enqueueProject('project-2');
    expect(
      (await outbox.list()).find((item) => item.projectId === 'project-2')?.restore,
    ).toBeUndefined();
  });

  it('reports pending delete jobs per project', async () => {
    const outbox = createOutbox();
    await outbox.enqueueProject('project-1');
    expect(await outbox.hasPendingDelete('project-1')).toBe(false);
    await outbox.enqueueDelete('project-1');
    expect(await outbox.hasPendingDelete('project-1')).toBe(true);
    expect(await outbox.hasPendingDelete('project-2')).toBe(false);
    await outbox.enqueueProject('project-1');
    expect(await outbox.hasPendingDelete('project-1')).toBe(false);
  });

  it('clears all pending entries for a project', async () => {
    const outbox = createOutbox();
    await outbox.enqueueProject('project-1');
    await outbox.enqueueImage('project-1', 'image-1');
    await outbox.enqueueProject('project-2');
    await outbox.clearProject('project-1');
    expect((await outbox.list()).map((item) => item.projectId)).toEqual(['project-2']);
  });
});
