import type { Project } from '../../domain/project/model';
import { createEmptyHistory, limitHistory } from '../history/project-history';
import type { ProjectRepository } from '../storage/project-repository';
import {
  type BuildProjectArchiveInput,
  buildProjectArchive,
  buildProjectArchiveFileName,
} from './project-archive';

export interface ExportedProjectArchive {
  fileName: string;
  bytes: Uint8Array;
}

export async function exportProjectToArchive(
  repository: ProjectRepository,
  project: Project,
  now: Date = new Date(),
): Promise<ExportedProjectArchive> {
  const history = limitHistory(
    (await repository.getHistory(project.id)) ?? createEmptyHistory(project.id),
  );
  const images: BuildProjectArchiveInput['images'] = [];
  for (const image of project.images) {
    const blob = await repository.getImageBlob(image.id);
    if (!blob) {
      throw new Error(`Bilddatei für „${image.fileName}“ wurde nicht gefunden.`);
    }
    images.push({ imageId: image.id, blob });
  }
  const bytes = await buildProjectArchive({ project, history, images, now });
  return {
    fileName: buildProjectArchiveFileName(project, now),
    bytes,
  };
}

export function downloadProjectArchive(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
