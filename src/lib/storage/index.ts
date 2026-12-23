import { IndexedDbProjectRepository } from './indexed-db-project-repository';
import type { ProjectRepository } from './project-repository';

export function createProjectRepository(): ProjectRepository {
  return new IndexedDbProjectRepository();
}

export type {
  ImportProjectOptions,
  ImportProjectPayload,
  ProjectImageBlobInput,
  ProjectRepository,
  RectifiedImageBlobInput,
  RectifiedImageRecord,
} from './project-repository';
export { ProjectAlreadyExistsError } from './project-repository';
