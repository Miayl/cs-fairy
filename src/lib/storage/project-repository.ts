import type { Project } from '../../domain/project/model';
import type { ProjectHistory } from '../history/project-history';

export interface ProjectRepository {
  listProjects(): Promise<Project[]>;
  getProject(projectId: string): Promise<Project | undefined>;
  getHistory(projectId: string): Promise<ProjectHistory | undefined>;
  saveEditorState(project: Project, history: ProjectHistory): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
  putImageBlob(imageId: string, projectId: string, blob: Blob): Promise<void>;
  getImageBlob(imageId: string): Promise<Blob | undefined>;
  deleteImageBlob(imageId: string): Promise<void>;
}
