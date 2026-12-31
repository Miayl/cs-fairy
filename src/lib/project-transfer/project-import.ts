import { isGridComplete } from '../../domain/gridding/model';
import { createId } from '../../domain/id';
import { getImageRotation } from '../../domain/project/image-rotation';
import type { Project } from '../../domain/project/model';
import { makeUniqueProjectName } from '../../domain/project/project-name';
import { createEmptyHistory } from '../history/project-history';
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

export function createProjectCopy(
  project: Project,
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
  copied.markings = (copied.markings ?? []).map((marking) => ({
    ...marking,
    imageId: remapImageId(marking.imageId),
  }));
  copied.parkedFlosses = (copied.parkedFlosses ?? []).map((parked) => ({
    ...parked,
    imageId: remapImageId(parked.imageId),
  }));
  copied.xsdImagePositions = (copied.xsdImagePositions ?? []).map((position) => ({
    ...position,
    imageId: remapImageId(position.imageId),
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

  const copiedImages = images.map((image) => {
    const imageId = imageIdMap.get(image.imageId);
    if (!imageId) {
      throw new Error(`Unbekannte Bild-ID im Projektarchiv: ${image.imageId}`);
    }
    return { imageId, blob: image.blob };
  });

  const copiedImagesById = new Map(copied.images.map((image) => [image.id, image]));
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
        gridKey: getRectificationKey(grid, getImageRotation(copiedImagesById.get(imageId))),
        blob: rectified.blob,
      };
    })
    .filter((entry): entry is RectifiedImageBlobInput => entry !== null);

  return {
    project: copied,
    history: createEmptyHistory(projectId),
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
      ? createProjectCopy(archive.project, archive.images, {
          rectifiedImages: archive.rectifiedImages,
        })
      : {
          project: archive.project,
          history: createEmptyHistory(archive.project.id),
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
