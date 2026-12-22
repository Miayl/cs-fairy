import type { IDBPDatabase } from 'idb';
import { getDefaultMajorLines, type ImageGrid } from '../../domain/gridding/model';
import type { Floss, Project } from '../../domain/project/model';
import type { ProjectHistory } from '../history/project-history';
import { APP_DATABASE_NAME, type CsFairyDatabase, openAppDatabase } from './database';
import type { ProjectRepository } from './project-repository';

type StoredProject = Project & { threads?: Floss[] };
type StoredGrid = ImageGrid & {
  verticalMajorLines?: number[];
  horizontalMajorLines?: number[];
};

function normalizeGrid(grid: StoredGrid): ImageGrid {
  const verticalMajorLines = Array.isArray(grid.verticalMajorLines)
    ? grid.verticalMajorLines
    : getDefaultMajorLines(grid.columns);
  const horizontalMajorLines = Array.isArray(grid.horizontalMajorLines)
    ? grid.horizontalMajorLines
    : getDefaultMajorLines(grid.rows);

  if (
    grid.verticalMajorLines === verticalMajorLines &&
    grid.horizontalMajorLines === horizontalMajorLines
  ) {
    return grid;
  }
  return { ...grid, verticalMajorLines, horizontalMajorLines };
}

// Projects stored by older versions may miss newer collections or fields and
// may still use the legacy "threads" field for floss entries.
function normalizeProject(project: Project): Project {
  const stored = project as StoredProject;
  const flosses = Array.isArray(stored.flosses)
    ? stored.flosses
    : Array.isArray(stored.threads)
      ? stored.threads
      : [];
  const grids = (Array.isArray(stored.grids) ? stored.grids : []) as StoredGrid[];
  const normalizedGrids = grids.map(normalizeGrid);
  const gridsChanged = normalizedGrids.some((grid, index) => grid !== grids[index]);

  if (stored.flosses === flosses && !gridsChanged && !('threads' in stored)) {
    return project;
  }

  const normalized: StoredProject = { ...stored, grids: normalizedGrids, flosses };
  delete normalized.threads;
  return normalized;
}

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
    return database.get('projectHistory', projectId);
  }

  async saveEditorState(project: Project, history: ProjectHistory): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(['projects', 'projectHistory'], 'readwrite');
    transaction.objectStore('projects').put(project);
    transaction.objectStore('projectHistory').put(history);
    await transaction.done;
  }

  async deleteProject(projectId: string): Promise<void> {
    const database = await this.getDatabase();
    const imageIds = await database.getAllKeysFromIndex('imageBlobs', 'by-projectId', projectId);
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs'],
      'readwrite',
    );

    transaction.objectStore('projects').delete(projectId);
    transaction.objectStore('projectHistory').delete(projectId);

    for (const imageId of imageIds) {
      transaction.objectStore('imageBlobs').delete(imageId);
    }

    await transaction.done;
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
    await database.delete('imageBlobs', imageId);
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
