import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createProject, type ProjectImage } from '../../domain/project/model';
import { createEmptyHistory } from '../history/project-history';
import { IndexedDbProjectRepository } from '../storage/indexed-db-project-repository';
import { IndexedDbSyncOutbox } from './sync-outbox';
import { SyncedProjectRepository } from './synced-project-repository';

const cleanups: Array<() => Promise<void>> = [];

function createRepositories() {
  const databaseName = `cs-fairy-synced-repo-${crypto.randomUUID()}`;
  const local = new IndexedDbProjectRepository(databaseName);
  const outbox = new IndexedDbSyncOutbox(databaseName);
  let queued = 0;
  const repository = new SyncedProjectRepository(local, outbox, () => {
    queued += 1;
  });
  cleanups.push(async () => {
    await local.close();
    await outbox.close();
  });
  return { local, outbox, repository, getQueued: () => queued };
}

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

describe('SyncedProjectRepository', () => {
  it('saves locally first and queues project, image and delete work', async () => {
    const { local, outbox, repository, getQueued } = createRepositories();
    const project = createProject('Sync-Test', { id: 'project-1' });
    const history = createEmptyHistory(project.id);
    const image: ProjectImage = {
      id: 'image-1',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [image];

    await repository.saveEditorState(project, history);
    expect(await local.getProject(project.id)).toEqual(project);
    expect((await outbox.list()).map((item) => item.kind)).toEqual(['project']);

    await repository.putImageBlob(image.id, project.id, new Blob(['abc'], { type: 'image/png' }));
    expect(await (await local.getImageBlob(image.id))?.text()).toBe('abc');
    expect((await outbox.list()).map((item) => item.kind).sort()).toEqual(['image', 'project']);

    await repository.deleteProject(project.id);
    expect(await local.getProject(project.id)).toBeUndefined();
    const queue = await outbox.list();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ kind: 'delete', projectId: project.id });
    expect(getQueued()).toBe(3);
  });

  it('queues imported projects together with their images', async () => {
    const { repository, outbox } = createRepositories();
    const project = createProject('Import', { id: 'imported-project' });
    const image: ProjectImage = {
      id: 'imported-image',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [image];

    await repository.importProject({
      project,
      history: createEmptyHistory(project.id),
      images: [{ imageId: image.id, blob: new Blob(['abc'], { type: 'image/png' }) }],
    });

    const queue = await outbox.list();
    expect(queue.map((item) => item.kind).sort()).toEqual(['image', 'project']);
    expect(await repository.getProject(project.id)).toEqual(project);
  });

  it('restores a deleted project and queues it with images for sync', async () => {
    const { repository, outbox } = createRepositories();
    const project = createProject('Restore', { id: 'restore-project' });
    project.images = [
      {
        id: 'restore-image',
        kind: 'chart',
        fileName: 'chart.png',
        mimeType: 'image/png',
        size: 3,
        width: 10,
        height: 10,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    await repository.saveEditorState(project, createEmptyHistory(project.id));
    await repository.putImageBlob(
      'restore-image',
      project.id,
      new Blob(['abc'], { type: 'image/png' }),
    );
    await repository.deleteProject(project.id);
    expect((await outbox.list()).map((item) => item.kind)).toEqual(['delete']);

    const restored = await repository.restoreTrashProject(project.id);
    expect(restored.id).toBe(project.id);
    const queue = await outbox.list();
    expect(queue.find((item) => item.kind === 'project')).toMatchObject({
      kind: 'project',
      restore: true,
    });
    expect(queue.find((item) => item.kind === 'image')).toMatchObject({
      kind: 'image',
      imageId: 'restore-image',
    });
    expect(queue.some((item) => item.kind === 'delete')).toBe(false);
  });

  it('does not add outbox entries for read-only calls', async () => {
    const { repository, outbox, getQueued } = createRepositories();
    await repository.listProjects();
    await repository.getProject('missing');
    await repository.getHistory('missing');
    await repository.getImageBlob('missing');
    expect(await outbox.list()).toEqual([]);
    expect(getQueued()).toBe(0);
  });
});
