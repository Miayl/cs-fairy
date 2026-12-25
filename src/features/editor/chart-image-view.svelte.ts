import { type ImageGrid, isGridComplete } from '../../domain/gridding/model';
import { getImageRotation } from '../../domain/project/image-rotation';
import type { ProjectImage } from '../../domain/project/model';
import {
  getCachedRectifiedImageUrl,
  getRectificationKey,
  primeRectifiedImageCache,
  renderRectifiedImageCached,
} from '../../lib/image/rectify';
import type { ProjectRepository, RectifiedImageRecord } from '../../lib/storage/project-repository';
import { readChartSelection, writeChartSelection } from './chart-selection-storage';
import { createImageBlobResource } from './image-blob-resource.svelte.ts';

interface ChartImageViewOptions {
  imageLogLabel: string;
  rectificationLogLabel: string;
  requireStraighteningEnabled?: boolean;
  rectifyWhen?: () => boolean;
  getSelectionStorageKey?: () => string;
}

export function createChartImageView(
  getImages: () => ProjectImage[],
  getGrids: () => ImageGrid[],
  getRepository: () => ProjectRepository,
  options: ChartImageViewOptions,
) {
  let selectedImageId = $state<string | null>(
    options.getSelectionStorageKey ? readChartSelection(options.getSelectionStorageKey()) : null,
  );
  let rectifiedUrl = $state<string | null>(null);
  let rectifiedKey = $state<string | null>(null);
  let rectifying = $state(false);
  let rectifyError = $state<string | null>(null);

  const chartImages = $derived(getImages().filter((image) => image.kind === 'chart'));
  const selectedImage = $derived(
    chartImages.find((image) => image.id === selectedImageId) ?? chartImages[0] ?? null,
  );
  const grid = $derived(
    selectedImage
      ? getGrids().find((candidate) => candidate.imageId === selectedImage.id)
      : undefined,
  );
  const image = createImageBlobResource(getRepository, () => selectedImage?.id, {
    notFoundError: 'Bilddatei wurde nicht gefunden.',
    loadError: 'Bild konnte nicht geladen werden.',
    logLabel: options.imageLogLabel,
  });
  const imageRotation = $derived(selectedImage ? getImageRotation(selectedImage) : 0);
  const rectificationAllowed = $derived.by(() => {
    if (!grid || !isGridComplete(grid.corners)) return false;
    return options.requireStraighteningEnabled === false || grid.straighteningEnabled;
  });
  const currentRectifyKey = $derived.by(() => {
    if (!grid || !rectificationAllowed) return null;
    return getRectificationKey(grid, imageRotation);
  });
  const cachedRectifiedUrl = $derived.by(() => {
    if (!grid || !rectificationAllowed) return null;
    return getCachedRectifiedImageUrl(grid, imageRotation);
  });
  const displayedRectifiedUrl = $derived(
    rectifiedKey === currentRectifyKey && rectifiedUrl ? rectifiedUrl : cachedRectifiedUrl,
  );

  $effect(() => {
    const sourceBlob = image.blob;
    const currentGrid = grid;
    const key = currentRectifyKey;
    const rotation = imageRotation;
    if (!sourceBlob || !currentGrid || !key) {
      rectifiedUrl = null;
      rectifiedKey = null;
      rectifying = false;
      rectifyError = null;
      return;
    }
    if (options.rectifyWhen && !options.rectifyWhen()) {
      rectifying = false;
      return;
    }
    const cachedUrl = getCachedRectifiedImageUrl(currentGrid, rotation);
    if (cachedUrl) {
      rectifiedUrl = cachedUrl;
      rectifiedKey = key;
      rectifying = false;
      rectifyError = null;
      return;
    }
    if (rectifiedKey === key && rectifiedUrl) {
      rectifying = false;
      rectifyError = null;
      return;
    }

    let cancelled = false;
    rectifying = true;
    rectifyError = null;
    const repository = getRepository();

    const loadRectified = async (): Promise<void> => {
      let stored: RectifiedImageRecord | undefined;
      try {
        stored = await repository.getRectifiedImage(currentGrid.imageId);
      } catch (error) {
        console.error('Failed to read cached rectified image', currentGrid.imageId, error);
      }
      if (cancelled) return;
      if (stored && stored.gridKey === key) {
        const primedUrl = primeRectifiedImageCache(currentGrid, stored.blob, rotation);
        if (primedUrl) {
          rectifiedUrl = primedUrl;
          rectifiedKey = key;
          rectifying = false;
          return;
        }
      }

      try {
        const rendered = await renderRectifiedImageCached(sourceBlob, currentGrid, rotation);
        if (cancelled) return;
        rectifiedUrl = rendered.url;
        rectifiedKey = key;
        rectifying = false;
        void repository
          .putRectifiedImage({
            imageId: currentGrid.imageId,
            gridKey: key,
            blob: rendered.blob,
          })
          .catch((error) => {
            console.error('Failed to cache rectified image', currentGrid.imageId, error);
          });
      } catch (error) {
        if (cancelled) return;
        console.error(
          `Failed to straighten ${options.rectificationLogLabel}`,
          currentGrid.imageId,
          error,
        );
        rectifyError = 'Bild konnte nicht begradigt werden.';
        rectifying = false;
      }
    };

    void loadRectified();

    return () => {
      cancelled = true;
    };
  });

  function selectImage(event: Event): void {
    const nextImageId = (event.currentTarget as HTMLSelectElement).value;
    selectedImageId = nextImageId;
    const storageKey = options.getSelectionStorageKey?.();
    if (storageKey) writeChartSelection(storageKey, nextImageId);
  }

  return {
    get chartImages() {
      return chartImages;
    },
    get selectedImage() {
      return selectedImage;
    },
    get grid() {
      return grid;
    },
    get imageRotation() {
      return imageRotation;
    },
    get imageUrl() {
      return image.url;
    },
    get sourceBlob() {
      return image.blob;
    },
    get imageLoading() {
      return image.loading;
    },
    get imageError() {
      return image.error;
    },
    get currentRectifyKey() {
      return currentRectifyKey;
    },
    get displayedRectifiedUrl() {
      return displayedRectifiedUrl;
    },
    get rectifying() {
      return rectifying;
    },
    get rectifyError() {
      return rectifyError;
    },
    selectImage,
  };
}
