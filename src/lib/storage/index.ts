import { IndexedDbProjectRepository } from './indexed-db-project-repository';
import type { ProjectRepository } from './project-repository';

export function createProjectRepository(): ProjectRepository {
  return new IndexedDbProjectRepository();
}

export type { ProjectRepository } from './project-repository';
