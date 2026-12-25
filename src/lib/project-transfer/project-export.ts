import { isGridComplete } from '../../domain/gridding/model';
import { getImageRotation } from '../../domain/project/image-rotation';
import type { Project } from '../../domain/project/model';
import { getRectificationKey } from '../image/rectify';
import type { ProjectRepository } from '../storage/project-repository';
import { buildProjectArchive, buildProjectArchiveFileName } from './project-archive';

export interface ExportedProjectArchive {
  fileName: string;
  bytes: Uint8Array;
}

export async function exportProjectToArchive(
  repository: ProjectRepository,
  project: Project,
  now: Date = new Date(),
): Promise<ExportedProjectArchive> {
  const images: Array<{ imageId: string; blob: Blob }> = [];
  const rectifiedImages: Array<{ imageId: string; gridKey: string; blob: Blob }> = [];
  const gridsByImage = new Map(project.grids.map((grid) => [grid.imageId, grid]));
  for (const image of project.images) {
    const blob = await repository.getImageBlob(image.id);
    if (!blob) {
      throw new Error(`Bilddatei für „${image.fileName}“ wurde nicht gefunden.`);
    }
    images.push({ imageId: image.id, blob });

    const grid = gridsByImage.get(image.id);
    if (!grid || !isGridComplete(grid.corners)) continue;
    const rectified = await repository.getRectifiedImage(image.id);
    if (rectified && rectified.gridKey === getRectificationKey(grid, getImageRotation(image))) {
      rectifiedImages.push({
        imageId: image.id,
        gridKey: rectified.gridKey,
        blob: rectified.blob,
      });
    }
  }
  const bytes = await buildProjectArchive({
    project,
    images,
    rectifiedImages,
    now,
  });
  return {
    fileName: buildProjectArchiveFileName(project, now),
    bytes,
  };
}

export function downloadProjectArchive(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
