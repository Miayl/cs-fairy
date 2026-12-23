import type { Project } from '../../domain/project/model';
import type { ProjectHistory } from '../history/project-history';

export interface ProjectImageBlobInput {
  imageId: string;
  blob: Blob;
}

export interface RectifiedImageBlobInput {
  imageId: string;
  gridKey: string;
  blob: Blob;
}

export interface RectifiedImageRecord extends RectifiedImageBlobInput {
  createdAt: string;
}

export interface ImportProjectPayload {
  project: Project;
  history: ProjectHistory;
  images: ProjectImageBlobInput[];
  rectifiedImages?: RectifiedImageBlobInput[];
}

export interface ImportProjectOptions {
  replaceExisting?: boolean;
}

export class ProjectAlreadyExistsError extends Error {
  constructor(readonly projectId: string) {
    super(`Project ${projectId} already exists.`);
    this.name = 'ProjectAlreadyExistsError';
  }
}

export interface ProjectRepository {
  listProjects(): Promise<Project[]>;
  getProject(projectId: string): Promise<Project | undefined>;
  getHistory(projectId: string): Promise<ProjectHistory | undefined>;
  saveEditorState(project: Project, history: ProjectHistory): Promise<void>;
  importProject(payload: ImportProjectPayload, options?: ImportProjectOptions): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  putImageBlob(imageId: string, projectId: string, blob: Blob): Promise<void>;
  getImageBlob(imageId: string): Promise<Blob | undefined>;
  deleteImageBlob(imageId: string): Promise<void>;
  putRectifiedImage(input: RectifiedImageBlobInput): Promise<void>;
  getRectifiedImage(imageId: string): Promise<RectifiedImageRecord | undefined>;
}
