import { isGridComplete } from '../../domain/gridding/model';
import { createId } from '../../domain/id';
import type { Project } from '../../domain/project/model';
import { makeUniqueProjectName } from '../../domain/project/project-name';
import { createEmptyHistory, limitHistory, type ProjectHistory } from '../history/project-history';
import { getRectificationKey } from '../image/rectify';
import type {
  ImportProjectPayload,
  ProjectRepository,
  RectifiedImageBlobInput,
} from '../storage/project-repository';
import { decodeProjectArchive, type ProjectArchiveData } from './project-archive';

export type ProjectImportMode = 'new' | 'replace' | 'copy';

export interface CreateProjectCopyOptions {
  now?: Date;
  createId?: () => string;
  rectifiedImages?: ReadonlyArray<RectifiedImageBlobInput>;
}

function remapStrings<T>(value: T, remap: (entry: string) => string): T {
  if (typeof value === 'string') return remap(value) as T;
  if (Array.isArray(value)) {
    return value.map((entry) => remapStrings(entry, remap)) as T;
  }
  if (value !== null && typeof value === 'object') {
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      next[key] = remapStrings(entry, remap);
    }
    return next as T;
  }
  return value;
}

export function createProjectCopy(
  project: Project,
  history: ProjectHistory | null,
  images: ReadonlyArray<{ imageId: string; blob: Blob }>,
  options: CreateProjectCopyOptions = {},
): ImportProjectPayload {
  const generateId = options.createId ?? createId;
  const now = (options.now ?? new Date()).toISOString();
  const projectId = generateId();
  const imageIdMap = new Map<string, string>();
  for (const image of project.images) {
    imageIdMap.set(image.id, generateId());
  }

  const remapImageId = (imageId: string): string => imageIdMap.get(imageId) ?? imageId;
  const remapReference = (value: string): string => {
    const direct = imageIdMap.get(value);
    if (direct !== undefined) return direct;
    for (const [oldId, newId] of imageIdMap) {
      if (value.startsWith(`${oldId}:`)) {
        return `${newId}${value.slice(oldId.length)}`;
      }
    }
    return value;
  };

  const copied = structuredClone(project);
  copied.id = projectId;
  copied.createdAt = now;
  copied.updatedAt = now;
  copied.revision = 1;
  copied.images = copied.images.map((image) => ({ ...image, id: remapImageId(image.id) }));
  copied.grids = copied.grids.map((grid) => ({
    ...grid,
    imageId: remapImageId(grid.imageId),
  }));
  copied.assignments = copied.assignments.map((assignment) => ({
    ...assignment,
    imageId: remapImageId(assignment.imageId),
  }));
  copied.keyFlossCandidates = copied.keyFlossCandidates.map((candidate) => ({
    ...candidate,
    id: remapReference(candidate.id),
    keyImageId: remapImageId(candidate.keyImageId),
  }));
  copied.keyFlossDiscards = copied.keyFlossDiscards.map((discard) => ({
    ...discard,
    id: remapReference(discard.id),
    keyImageId: remapImageId(discard.keyImageId),
  }));

  const copiedHistory = history ? structuredClone(history) : createEmptyHistory(projectId);
  copiedHistory.projectId = projectId;
  const limitedHistory = limitHistory(copiedHistory);
  copiedHistory.past = limitedHistory.past.map((entry) => remapStrings(entry, remapReference));
  copiedHistory.future = limitedHistory.future.map((entry) => remapStrings(entry, remapReference));

  const copiedImages = images.map((image) => {
    const imageId = imageIdMap.get(image.imageId);
    if (!imageId) {
      throw new Error(`Unbekannte Bild-ID im Projektarchiv: ${image.imageId}`);
    }
    return { imageId, blob: image.blob };
  });

  const copiedRectifiedImages = (options.rectifiedImages ?? [])
    .map((rectified) => {
      const imageId = imageIdMap.get(rectified.imageId);
      if (!imageId) {
        throw new Error(`Unbekannte Bild-ID im Projektarchiv: ${rectified.imageId}`);
      }
      const grid = copied.grids.find((candidate) => candidate.imageId === imageId);
      if (!grid || !isGridComplete(grid.corners)) return null;
      return {
        imageId,
        gridKey: getRectificationKey(grid),
        blob: rectified.blob,
      };
    })
    .filter((entry): entry is RectifiedImageBlobInput => entry !== null);

  return {
    project: copied,
    history: copiedHistory,
    images: copiedImages,
    rectifiedImages: copiedRectifiedImages,
  };
}

export async function decodeProjectArchiveFile(file: Blob): Promise<ProjectArchiveData> {
  return decodeProjectArchive(await file.arrayBuffer());
}

export async function importProjectArchive(
  repository: ProjectRepository,
  archive: ProjectArchiveData,
  mode: ProjectImportMode,
): Promise<Project> {
  const payload =
    mode === 'copy'
      ? createProjectCopy(archive.project, archive.history, archive.images, {
          rectifiedImages: archive.rectifiedImages,
        })
      : {
          project: archive.project,
          history: limitHistory(archive.history),
          images: archive.images,
          rectifiedImages: archive.rectifiedImages,
        };
  const existingProjects = await repository.listProjects();
  const existingNames = existingProjects
    .filter((project) => mode !== 'replace' || project.id !== payload.project.id)
    .map((project) => project.name);
  const uniqueName = makeUniqueProjectName(payload.project.name, existingNames);
  const project =
    uniqueName === payload.project.name
      ? payload.project
      : { ...payload.project, name: uniqueName };
  await repository.importProject({ ...payload, project }, { replaceExisting: mode === 'replace' });
  return project;
}
