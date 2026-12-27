import type { IDBPDatabase } from 'idb';
import type { Project } from '../../domain/project/model';
import { makeUniqueProjectName } from '../../domain/project/project-name';
import type { ProjectHistory } from '../history/project-history';
import { createEmptyHistory, limitHistory } from '../history/project-history';
import { APP_DATABASE_NAME, type CsFairyDatabase, openAppDatabase } from './database';
import { normalizeProject } from './project-normalization';
import {
  type DeleteProjectOptions,
  type ImportProjectOptions,
  type ImportProjectPayload,
  ProjectAlreadyExistsError,
  type ProjectRepository,
  type RectifiedImageBlobInput,
  type RectifiedImageRecord,
  type TrashProjectRecord,
} from './project-repository';
import { isTrashEntryExpired, TRASH_MAX_ENTRIES } from './trash-policy';

export class IndexedDbProjectRepository implements ProjectRepository {
  private readonly databaseName: string;
  private databasePromise: Promise<IDBPDatabase<CsFairyDatabase>> | null = null;

  constructor(databaseName: string = APP_DATABASE_NAME) {
    this.databaseName = databaseName;
  }

  async listProjects(): Promise<Project[]> {
    const database = await this.getDatabase();
    const projects = await database.getAll('projects');
    return projects
      .map(normalizeProject)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async getProject(projectId: string): Promise<Project | undefined> {
    const database = await this.getDatabase();
    const project = await database.get('projects', projectId);
    return project ? normalizeProject(project) : undefined;
  }

  async getHistory(projectId: string): Promise<ProjectHistory | undefined> {
    const database = await this.getDatabase();
    const history = await database.get('projectHistory', projectId);
    return history ? limitHistory(history) : undefined;
  }

  async saveEditorState(project: Project, history: ProjectHistory): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(['projects', 'projectHistory'], 'readwrite');
    transaction.objectStore('projects').put(project);
    transaction.objectStore('projectHistory').put(limitHistory(history));
    await transaction.done;
  }

  async importProject(
    payload: ImportProjectPayload,
    options: ImportProjectOptions = {},
  ): Promise<void> {
    const database = await this.getDatabase();
    const { history, images, rectifiedImages = [] } = payload;
    const project = normalizeProject(payload.project);
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs', 'rectifiedImages', 'projectTrash'],
      'readwrite',
    );
    const projects = transaction.objectStore('projects');
    const histories = transaction.objectStore('projectHistory');
    const blobs = transaction.objectStore('imageBlobs');
    const rectified = transaction.objectStore('rectifiedImages');
    const trash = transaction.objectStore('projectTrash');

    const existingProject = await projects.get(project.id);
    if (existingProject && !options.replaceExisting) {
      throw new ProjectAlreadyExistsError(project.id);
    }
    const projectImageIds = new Set(project.images.map((image) => image.id));
    for (const image of images) {
      const existingBlob = await blobs.get(image.imageId);
      if (existingBlob && existingBlob.projectId !== project.id) {
        throw new Error(`Image id ${image.imageId} already belongs to another project.`);
      }
    }
    for (const rectifiedImage of rectifiedImages) {
      if (!projectImageIds.has(rectifiedImage.imageId)) {
        throw new Error(`Rectified image id ${rectifiedImage.imageId} is not part of the project.`);
      }
    }

    if (existingProject) {
      const oldImageIds = (await blobs.index('by-projectId').getAllKeys(project.id)) as string[];
      for (const imageId of oldImageIds) {
        await blobs.delete(imageId);
        await rectified.delete(imageId);
      }
      await histories.delete(project.id);
      await projects.delete(project.id);
    }

    await projects.put(project);
    await histories.put(limitHistory(history));
    const createdAt = new Date().toISOString();
    for (const image of images) {
      await blobs.put({
        imageId: image.imageId,
        projectId: project.id,
        blob: image.blob,
        createdAt,
      });
    }
    for (const rectifiedImage of rectifiedImages) {
      await rectified.put({
        imageId: rectifiedImage.imageId,
        gridKey: rectifiedImage.gridKey,
        blob: rectifiedImage.blob,
        createdAt,
      });
    }
    await trash.delete(project.id);
    await transaction.done;
  }

  async deleteProject(projectId: string, options: DeleteProjectOptions = {}): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs', 'rectifiedImages', 'projectTrash'],
      'readwrite',
    );
    const projects = transaction.objectStore('projects');
    const histories = transaction.objectStore('projectHistory');
    const blobs = transaction.objectStore('imageBlobs');
    const rectified = transaction.objectStore('rectifiedImages');
    const trash = transaction.objectStore('projectTrash');

    let imageIds: string[] | null = null;
    if (options.archive !== false) {
      const storedProject = await projects.get(projectId);
      if (storedProject) {
        const history = (await histories.get(projectId)) ?? createEmptyHistory(projectId);
        const imageRecords = await blobs.index('by-projectId').getAll(projectId);
        imageIds = imageRecords.map((record) => record.imageId);
        const deletedAt = new Date().toISOString();
        await trash.put({
          id: projectId,
          project: normalizeProject(storedProject),
          history: limitHistory(history),
          images: imageRecords.map((record) => ({
            imageId: record.imageId,
            blob: record.blob,
          })),
          deletedAt,
          source: options.source ?? 'local',
        });
        const entries = await trash.getAll();
        entries.sort(
          (left, right) =>
            right.deletedAt.localeCompare(left.deletedAt) || left.id.localeCompare(right.id),
        );
        for (const [index, expired] of entries.entries()) {
          if (index >= TRASH_MAX_ENTRIES || isTrashEntryExpired(expired.deletedAt)) {
            await trash.delete(expired.id);
          }
        }
      }
    }

    imageIds ??= (await blobs.index('by-projectId').getAllKeys(projectId)) as string[];
    projects.delete(projectId);
    histories.delete(projectId);
    for (const imageId of imageIds) {
      blobs.delete(imageId);
      rectified.delete(imageId);
    }

    await transaction.done;
  }

  async listTrash(): Promise<TrashProjectRecord[]> {
    const database = await this.getDatabase();
    const transaction = database.transaction('projectTrash', 'readwrite');
    const trash = transaction.objectStore('projectTrash');
    const entries = await trash.getAll();
    const active: TrashProjectRecord[] = [];
    for (const entry of entries) {
      if (isTrashEntryExpired(entry.deletedAt)) {
        await trash.delete(entry.id);
      } else {
        active.push(entry);
      }
    }
    await transaction.done;
    return active.sort(
      (left, right) =>
        right.deletedAt.localeCompare(left.deletedAt) || left.id.localeCompare(right.id),
    );
  }

  async restoreTrashProject(trashId: string): Promise<Project> {
    const database = await this.getDatabase();
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs', 'projectTrash'],
      'readwrite',
    );
    const projects = transaction.objectStore('projects');
    const histories = transaction.objectStore('projectHistory');
    const blobs = transaction.objectStore('imageBlobs');
    const trash = transaction.objectStore('projectTrash');

    const entry = await trash.get(trashId);
    if (!entry) throw new Error(`Deleted project ${trashId} was not found.`);
    if (isTrashEntryExpired(entry.deletedAt)) {
      throw new Error(`Deleted project ${trashId} has expired.`);
    }
    if (await projects.get(entry.project.id)) {
      throw new ProjectAlreadyExistsError(entry.project.id);
    }
    const existingNames = (await projects.getAll()).map((candidate) => candidate.name);
    const restoredAt = new Date().toISOString();
    const restored: Project = {
      ...entry.project,
      name: makeUniqueProjectName(entry.project.name, existingNames),
      updatedAt: restoredAt,
      revision: entry.project.revision + 1,
    };

    await projects.put(restored);
    await histories.put(limitHistory(entry.history ?? createEmptyHistory(restored.id)));
    for (const image of entry.images) {
      await blobs.put({
        imageId: image.imageId,
        projectId: restored.id,
        blob: image.blob,
        createdAt: restoredAt,
      });
    }
    await trash.delete(trashId);
    await transaction.done;
    return restored;
  }

  async removeTrashEntry(trashId: string): Promise<void> {
    const database = await this.getDatabase();
    await database.delete('projectTrash', trashId);
  }

  async putImageBlob(imageId: string, projectId: string, blob: Blob): Promise<void> {
    const database = await this.getDatabase();
    await database.put('imageBlobs', {
      imageId,
      projectId,
      blob,
      createdAt: new Date().toISOString(),
    });
  }

  async getImageBlob(imageId: string): Promise<Blob | undefined> {
    const database = await this.getDatabase();
    const record = await database.get('imageBlobs', imageId);
    return record?.blob;
  }

  async deleteImageBlob(imageId: string): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(['imageBlobs', 'rectifiedImages'], 'readwrite');
    transaction.objectStore('imageBlobs').delete(imageId);
    transaction.objectStore('rectifiedImages').delete(imageId);
    await transaction.done;
  }

  async putRectifiedImage(input: RectifiedImageBlobInput): Promise<void> {
    const database = await this.getDatabase();
    await database.put('rectifiedImages', {
      imageId: input.imageId,
      gridKey: input.gridKey,
      blob: input.blob,
      createdAt: new Date().toISOString(),
    });
  }

  async getRectifiedImage(imageId: string): Promise<RectifiedImageRecord | undefined> {
    const database = await this.getDatabase();
    return database.get('rectifiedImages', imageId);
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
