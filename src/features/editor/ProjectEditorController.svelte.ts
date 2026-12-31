import { createId } from '../../domain/id';
import { type ProjectAction, transitionProject } from '../../domain/project/actions';
import {
  type ImageKind,
  MAX_PROJECT_IMAGES,
  type Project,
  type ProjectImage,
} from '../../domain/project/model';
import {
  createEmptyHistory,
  createHistoryEntry,
  limitHistory,
  type ProjectHistory,
  recordHistoryEntry,
  redoProject,
  undoProject,
} from '../../lib/history/project-history';
import { t } from '../../lib/i18n.svelte';
import { detectChartColorMode } from '../../lib/image/chart-color-mode';
import { convertHeicToPng, isHeicImage } from '../../lib/images/heic';
import { readImageHeaderDimensions } from '../../lib/images/image-header';
import type { ImageImportResult } from '../../lib/images/image-import';
import { exceedsImageLimits, MAX_IMAGE_FILE_BYTES } from '../../lib/images/image-limits';
import { normalizeImageMimeType, resolveImageMimeType } from '../../lib/images/image-mime';
import { readImageDimensions } from '../../lib/images/read-image-dimensions';
import type { ProjectRepository } from '../../lib/storage/project-repository';

export type EditorLoadStatus = 'loading' | 'ready' | 'not-found' | 'error';
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export class ProjectEditorController {
  project = $state.raw<Project | null>(null);
  history = $state.raw<ProjectHistory | null>(null);
  loadStatus = $state<EditorLoadStatus>('loading');
  loadError = $state<string | null>(null);
  saveStatus = $state<SaveStatus>('idle');
  locked = $state(false);

  private readonly repository: ProjectRepository;
  private pendingSaves = 0;
  private saveQueue: Promise<void> = Promise.resolve();

  constructor(repository: ProjectRepository) {
    this.repository = repository;
  }

  get canUndo(): boolean {
    return (this.history?.past.length ?? 0) > 0;
  }

  get canRedo(): boolean {
    return (this.history?.future.length ?? 0) > 0;
  }

  async load(projectId: string): Promise<void> {
    this.locked = false;
    this.loadStatus = 'loading';
    this.loadError = null;

    try {
      const [project, history] = await Promise.all([
        this.repository.getProject(projectId),
        this.repository.getHistory(projectId),
      ]);

      if (!project) {
        this.project = null;
        this.history = null;
        this.loadStatus = 'not-found';
        return;
      }

      const coloredCharts =
        project.coloredCharts || (await this.detectProjectColoredCharts(project));
      this.project =
        coloredCharts === project.coloredCharts ? project : { ...project, coloredCharts };
      this.history = limitHistory(history ?? createEmptyHistory(projectId));
      this.saveStatus = 'saved';
      this.loadStatus = 'ready';
    } catch (error) {
      console.error('Failed to load project', error);
      this.loadStatus = 'error';
      this.loadError = error instanceof Error ? error.message : 'Unknown error';
    }
  }

  private async detectChartImagesColored(project: Project): Promise<boolean> {
    const chartImages = project.images.filter((image) => image.kind === 'chart');
    for (const chartImage of chartImages) {
      try {
        const blob = await this.repository.getImageBlob(chartImage.id);
        if (blob && (await detectChartColorMode(blob)) === 'colored') return true;
      } catch (error) {
        console.error('Failed to detect chart colors', chartImage.id, error);
      }
    }
    return false;
  }

  private async detectProjectColoredCharts(project: Project): Promise<boolean> {
    if (project.coloredChartsManual || project.coloredCharts) return false;
    return this.detectChartImagesColored(project);
  }

  async resetColoredChartsToAuto(): Promise<void> {
    const project = this.project;
    if (!project || this.locked) return;
    const colored = await this.detectChartImagesColored(project);
    if (this.locked || this.project?.id !== project.id) return;
    this.dispatch({ type: 'resetColoredCharts', colored }, 'Reset chart colors to automatic');
  }

  lock(): void {
    this.locked = true;
  }

  async waitForSaves(): Promise<void> {
    while (this.pendingSaves > 0) {
      await this.saveQueue;
    }
  }

  async importImages(files: File[], kind: ImageKind): Promise<ImageImportResult> {
    if (this.locked) return { importedCount: 0, errors: [] };
    const errors: ImageImportResult['errors'] = [];
    let importedCount = 0;

    for (const file of files) {
      try {
        const project = this.project;
        if (!project) {
          throw new Error(t('Kein Projekt geladen.'));
        }
        if (project.images.length >= MAX_PROJECT_IMAGES) {
          throw new Error(
            t('Bildlimit erreicht (maximal {count} Bilder pro Projekt).', {
              count: MAX_PROJECT_IMAGES,
            }),
          );
        }
        if (file.size <= 0 || file.size > MAX_IMAGE_FILE_BYTES) {
          throw new Error(t('Die Bilddatei ist leer oder zu groß.'));
        }

        const fileHeaderDimensions = await readImageHeaderDimensions(file);
        if (
          fileHeaderDimensions &&
          exceedsImageLimits(fileHeaderDimensions.width, fileHeaderDimensions.height)
        ) {
          throw new Error(t('Die Bilddatei ist zu groß.'));
        }

        const isHeic = await isHeicImage(file, file.name, file.type);
        const sourceBlob = isHeic ? await convertHeicToPng(file) : file;
        if (sourceBlob.size > MAX_IMAGE_FILE_BYTES) {
          throw new Error(t('Die Bilddatei ist zu groß.'));
        }
        const headerDimensions = isHeic
          ? await readImageHeaderDimensions(sourceBlob)
          : fileHeaderDimensions;
        if (
          headerDimensions &&
          exceedsImageLimits(headerDimensions.width, headerDimensions.height)
        ) {
          throw new Error(t('Die Bilddatei ist zu groß.'));
        }
        const dimensions = headerDimensions ?? (await readImageDimensions(sourceBlob));
        if (exceedsImageLimits(dimensions.width, dimensions.height)) {
          throw new Error(t('Die Bilddatei ist zu groß.'));
        }
        const mimeType = isHeic
          ? (normalizeImageMimeType(sourceBlob.type) ?? 'image/png')
          : (resolveImageMimeType(file.type, file.name) ??
            resolveImageMimeType(sourceBlob.type, file.name));
        if (!mimeType) {
          throw new Error(t('Dieser Bilddateityp wird nicht unterstützt.'));
        }
        const storedBlob =
          sourceBlob.type === mimeType ? sourceBlob : new Blob([sourceBlob], { type: mimeType });
        const image: ProjectImage = {
          id: createId(),
          kind,
          fileName: file.name,
          mimeType,
          size: storedBlob.size,
          width: dimensions.width,
          height: dimensions.height,
          createdAt: new Date().toISOString(),
        };

        const detectedColorMode =
          kind === 'chart'
            ? await detectChartColorMode(sourceBlob).catch(() => 'monochrome' as const)
            : 'monochrome';

        await this.repository.putImageBlob(image.id, project.id, storedBlob);
        const added = this.dispatch(
          {
            type: 'addImage',
            image,
            detectedColoredCharts: kind === 'chart' && detectedColorMode === 'colored',
          },
          'Add image',
        );
        if (!added) {
          await this.repository.deleteImageBlob(image.id);
          continue;
        }

        importedCount += 1;
      } catch (error) {
        errors.push({
          fileName: file.name,
          message: error instanceof Error ? error.message : t('Unbekannter Fehler.'),
        });
      }
    }

    return { importedCount, errors };
  }

  dispatch(action: ProjectAction, label: string): boolean {
    if (this.locked || !this.project || !this.history) return false;

    const transition = transitionProject(this.project, action);
    if (transition.patches.length === 0) return false;

    const entry = createHistoryEntry(label, transition.patches, transition.inversePatches);
    const nextHistory = recordHistoryEntry(this.history, entry);
    const nextProject = this.withUpdatedMetadata(transition.project, this.project);

    this.commit(nextProject, nextHistory);
    return true;
  }

  undo(): void {
    if (this.locked || !this.project || !this.history) return;

    const result = undoProject(this.project, this.history);
    if (!result) return;

    this.commit(this.withUpdatedMetadata(result.project, this.project), result.history);
  }

  redo(): void {
    if (this.locked || !this.project || !this.history) return;

    const result = redoProject(this.project, this.history);
    if (!result) return;

    this.commit(this.withUpdatedMetadata(result.project, this.project), result.history);
  }

  private withUpdatedMetadata(project: Project, previous: Project): Project {
    return {
      ...project,
      updatedAt: new Date().toISOString(),
      revision: previous.revision + 1,
    };
  }

  private commit(project: Project, history: ProjectHistory): void {
    this.project = project;
    this.history = history;
    this.queuePersist(project, history);
  }

  private queuePersist(project: Project, history: ProjectHistory): void {
    this.pendingSaves += 1;
    this.saveStatus = 'saving';

    this.saveQueue = this.saveQueue.then(async () => {
      try {
        await this.repository.saveEditorState(project, history);
        if (this.pendingSaves === 1) {
          this.saveStatus = 'saved';
        }
      } catch (error) {
        console.error('Failed to save project state', error);
        if (this.pendingSaves === 1) {
          this.saveStatus = 'error';
        }
      } finally {
        this.pendingSaves -= 1;
      }
    });
  }
}
