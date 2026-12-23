import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type { Project } from '../../domain/project/model';
import type { ProjectHistory } from '../history/project-history';

export interface ImageBlobRecord {
  imageId: string;
  projectId: string;
  blob: Blob;
  createdAt: string;
}

export type SyncOutboxKind = 'project' | 'image' | 'delete';

export interface SyncOutboxRecord {
  id: string;
  kind: SyncOutboxKind;
  projectId: string;
  imageId?: string;
  token: string;
  enqueuedAt: string;
  attempts: number;
  lastError?: string;
}

export interface CsFairyDatabase extends DBSchema {
  projects: {
    key: string;
    value: Project;
  };
  projectHistory: {
    key: string;
    value: ProjectHistory;
  };
  imageBlobs: {
    key: string;
    value: ImageBlobRecord;
    indexes: {
      'by-projectId': string;
    };
  };
  syncOutbox: {
    key: string;
    value: SyncOutboxRecord;
    indexes: {
      'by-projectId': string;
    };
  };
}

export const APP_DATABASE_NAME = 'cs-fairy';
export const APP_DATABASE_VERSION = 3;

export function openAppDatabase(
  name: string = APP_DATABASE_NAME,
): Promise<IDBPDatabase<CsFairyDatabase>> {
  return openDB<CsFairyDatabase>(name, APP_DATABASE_VERSION, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        if (!database.objectStoreNames.contains('projects')) {
          database.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('projectHistory')) {
          database.createObjectStore('projectHistory', { keyPath: 'projectId' });
        }
      }

      // Separate blob store keeps project state and history small and allows
      // deleting all image data of a project through the project index.
      if (oldVersion < 2) {
        if (database.objectStoreNames.contains('imageBlobs')) {
          database.deleteObjectStore('imageBlobs');
        }
        const imageBlobs = database.createObjectStore('imageBlobs', { keyPath: 'imageId' });
        imageBlobs.createIndex('by-projectId', 'projectId');
      }

      // Pending sync operations survive reloads and keep working offline.
      if (oldVersion < 3 && !database.objectStoreNames.contains('syncOutbox')) {
        const syncOutbox = database.createObjectStore('syncOutbox', { keyPath: 'id' });
        syncOutbox.createIndex('by-projectId', 'projectId');
      }
    },
  });
}
