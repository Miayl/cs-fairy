import type { IDBPDatabase } from 'idb';
import { createId } from '../../domain/id';
import {
  APP_DATABASE_NAME,
  type CsFairyDatabase,
  openAppDatabase,
  type SyncOutboxRecord,
} from '../storage/database';

function projectKey(projectId: string): string {
  return `project:${projectId}`;
}

function imageKey(imageId: string): string {
  return `image:${imageId}`;
}

function deleteKey(projectId: string): string {
  return `delete:${projectId}`;
}

export class IndexedDbSyncOutbox {
  private databasePromise: Promise<IDBPDatabase<CsFairyDatabase>> | null = null;

  constructor(private readonly databaseName: string = APP_DATABASE_NAME) {}

  async list(): Promise<SyncOutboxRecord[]> {
    const database = await this.getDatabase();
    const records = await database.getAll('syncOutbox');
    return records.sort(
      (left, right) =>
        left.enqueuedAt.localeCompare(right.enqueuedAt) || left.id.localeCompare(right.id),
    );
  }

  async enqueueProject(projectId: string, options: { restore?: boolean } = {}): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction('syncOutbox', 'readwrite');
    const store = transaction.objectStore('syncOutbox');
    const existing = await store.get(projectKey(projectId));
    const restore = options.restore === true || existing?.restore === true;
    await store.delete(deleteKey(projectId));
    await store.put({
      id: projectKey(projectId),
      kind: 'project',
      projectId,
      token: createId(),
      enqueuedAt: new Date().toISOString(),
      attempts: 0,
      ...(restore ? { restore: true } : {}),
    });
    await transaction.done;
  }

  async enqueueImage(projectId: string, imageId: string): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction('syncOutbox', 'readwrite');
    const store = transaction.objectStore('syncOutbox');
    const existing = await store.get(imageKey(imageId));
    await store.put({
      id: imageKey(imageId),
      kind: 'image',
      projectId: existing?.projectId ?? projectId,
      imageId,
      token: createId(),
      enqueuedAt: existing?.enqueuedAt ?? new Date().toISOString(),
      attempts: existing?.attempts ?? 0,
      ...(existing?.lastError ? { lastError: existing.lastError } : {}),
    });
    await transaction.done;
  }

  async enqueueDelete(projectId: string): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction('syncOutbox', 'readwrite');
    const store = transaction.objectStore('syncOutbox');
    const existing = await store.index('by-projectId').getAll(projectId);
    for (const record of existing) {
      await store.delete(record.id);
    }
    await store.put({
      id: deleteKey(projectId),
      kind: 'delete',
      projectId,
      token: createId(),
      enqueuedAt: new Date().toISOString(),
      attempts: 0,
    });
    await transaction.done;
  }

  async hasPendingDelete(projectId: string): Promise<boolean> {
    const database = await this.getDatabase();
    return (await database.get('syncOutbox', deleteKey(projectId))) !== undefined;
  }

  async clearProject(projectId: string): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction('syncOutbox', 'readwrite');
    const store = transaction.objectStore('syncOutbox');
    const records = await store.index('by-projectId').getAll(projectId);
    for (const record of records) {
      await store.delete(record.id);
    }
    await transaction.done;
  }

  async markAttempt(id: string, token: string, message: string): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction('syncOutbox', 'readwrite');
    const store = transaction.objectStore('syncOutbox');
    const current = await store.get(id);
    if (current && current.token === token) {
      await store.put({
        ...current,
        attempts: current.attempts + 1,
        lastError: message,
      });
    }
    await transaction.done;
  }

  async removeIfCurrent(id: string, token: string): Promise<boolean> {
    const database = await this.getDatabase();
    const transaction = database.transaction('syncOutbox', 'readwrite');
    const store = transaction.objectStore('syncOutbox');
    const current = await store.get(id);
    if (current?.token !== token) {
      await transaction.done;
      return false;
    }
    await store.delete(id);
    await transaction.done;
    return true;
  }

  async close(): Promise<void> {
    if (!this.databasePromise) return;
    const database = await this.databasePromise;
    database.close();
    this.databasePromise = null;
  }

  private getDatabase(): Promise<IDBPDatabase<CsFairyDatabase>> {
    this.databasePromise ??= openAppDatabase(this.databaseName);
    return this.databasePromise;
  }
}
