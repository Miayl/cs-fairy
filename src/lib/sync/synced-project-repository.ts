import type { Project } from '../../domain/project/model';
import type { ProjectHistory } from '../history/project-history';
import type {
  DeleteProjectOptions,
  ImportProjectOptions,
  ImportProjectPayload,
  ProjectRepository,
  RectifiedImageBlobInput,
  RectifiedImageRecord,
  TrashProjectRecord,
} from '../storage/project-repository';
import type { IndexedDbSyncOutbox } from './sync-outbox';

export class SyncedProjectRepository implements ProjectRepository {
  constructor(
    private readonly local: ProjectRepository,
    private readonly outbox: IndexedDbSyncOutbox,
    private readonly onQueued: () => void,
  ) {}

  listProjects(): Promise<Project[]> {
    return this.local.listProjects();
  }

  getProject(projectId: string): Promise<Project | undefined> {
    return this.local.getProject(projectId);
  }

  getHistory(projectId: string): Promise<ProjectHistory | undefined> {
    return this.local.getHistory(projectId);
  }

  async saveEditorState(project: Project, history: ProjectHistory): Promise<void> {
    await this.local.saveEditorState(project, history);
    await this.outbox.enqueueProject(project.id);
    this.onQueued();
  }

  async importProject(
    payload: ImportProjectPayload,
    options?: ImportProjectOptions,
  ): Promise<void> {
    await this.local.importProject(payload, options);
    await this.outbox.enqueueProject(payload.project.id);
    for (const image of payload.images) {
      await this.outbox.enqueueImage(payload.project.id, image.imageId);
    }
    this.onQueued();
  }

  async deleteProject(projectId: string, options?: DeleteProjectOptions): Promise<void> {
    await this.local.deleteProject(projectId, {
      archive: options?.archive ?? true,
      source: options?.source ?? 'local',
    });
    await this.outbox.enqueueDelete(projectId);
    this.onQueued();
  }

  listTrash(): Promise<TrashProjectRecord[]> {
    return this.local.listTrash();
  }

  async restoreTrashProject(trashId: string): Promise<Project> {
    const project = await this.local.restoreTrashProject(trashId);
    await this.outbox.enqueueProject(project.id, { restore: true });
    for (const image of project.images) {
      await this.outbox.enqueueImage(project.id, image.id);
    }
    this.onQueued();
    return project;
  }

  removeTrashEntry(trashId: string): Promise<void> {
    return this.local.removeTrashEntry(trashId);
  }

  async putImageBlob(imageId: string, projectId: string, blob: Blob): Promise<void> {
    await this.local.putImageBlob(imageId, projectId, blob);
    await this.outbox.enqueueImage(projectId, imageId);
    this.onQueued();
  }

  getImageBlob(imageId: string): Promise<Blob | undefined> {
    return this.local.getImageBlob(imageId);
  }

  deleteImageBlob(imageId: string): Promise<void> {
    return this.local.deleteImageBlob(imageId);
  }

  putRectifiedImage(input: RectifiedImageBlobInput): Promise<void> {
    return this.local.putRectifiedImage(input);
  }

  getRectifiedImage(imageId: string): Promise<RectifiedImageRecord | undefined> {
    return this.local.getRectifiedImage(imageId);
  }
}
