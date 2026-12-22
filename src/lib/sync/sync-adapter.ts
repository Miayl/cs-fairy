import type { Project } from '../../domain/project/model';

// Boundary for the future Supabase sync. The local repository remains the source of truth.
export interface SyncAdapter {
  loadProject(projectId: string): Promise<Project | null>;
  saveProject(project: Project): Promise<void>;
}
