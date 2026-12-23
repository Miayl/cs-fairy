import type { Project } from '../../domain/project/model';
import type { ProjectHistory } from '../history/project-history';
import type {
  ImportProjectOptions,
  ImportProjectPayload,
  ProjectRepository,
  RectifiedImageBlobInput,
  RectifiedImageRecord,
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

  async deleteProject(projectId: string): Promise<void> {
    await this.local.deleteProject(projectId);
    await this.outbox.enqueueDelete(projectId);
    this.onQueued();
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
