<script lang="ts">
  import {
    type ImageGrid,
    createStraightenedGrid,
    isGridComplete,
  } from '../../../domain/gridding/model';
  import {
    getCachedRectifiedImageUrl,
    getRectificationKey,
    renderRectifiedImageCached,
  } from '../../../lib/image/rectify';
  import type { ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import GriddingCanvas from './GriddingCanvas.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    repository: ProjectRepository;
  }

  let { images, grids, repository }: Props = $props();

  let selectedImageId = $state<string | null>(null);
  let imageUrl = $state<string | null>(null);
  let sourceBlob = $state<Blob | null>(null);
  let imageLoading = $state(false);
  let imageError = $state<string | null>(null);
  let rectifiedUrl = $state<string | null>(null);
  let rectifiedKey = $state<string | null>(null);
  let rectifying = $state(false);
  let rectifyError = $state<string | null>(null);

  const chartImages = $derived(images.filter((image) => image.kind === 'chart'));
  const selectedImage = $derived(
    chartImages.find((image) => image.id === selectedImageId) ?? chartImages[0] ?? null,
  );
  const grid = $derived(
    selectedImage ? grids.find((candidate) => candidate.imageId === selectedImage.id) : undefined,
  );
  const currentRectifyKey = $derived.by(() => {
    if (!grid || !grid.straighteningEnabled || !isGridComplete(grid.corners)) return null;
    return getRectificationKey(grid);
  });
  const cachedRectifiedUrl = $derived.by(() => {
    if (!grid || !grid.straighteningEnabled || !isGridComplete(grid.corners)) return null;
    return getCachedRectifiedImageUrl(grid);
  });
  const displayedRectifiedUrl = $derived(
    rectifiedKey === currentRectifyKey && rectifiedUrl ? rectifiedUrl : cachedRectifiedUrl,
  );

  $effect(() => {
    const image = selectedImage;
    if (!image) {
      imageUrl = null;
      sourceBlob = null;
      imageLoading = false;
      imageError = null;
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    imageUrl = null;
    sourceBlob = null;
    imageLoading = true;
    imageError = null;

    repository
      .getImageBlob(image.id)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          imageError = 'Bilddatei wurde nicht gefunden.';
          imageLoading = false;
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        sourceBlob = blob;
        imageUrl = objectUrl;
        imageLoading = false;
      })
      .catch((error) => {
        console.error('Failed to load grid image', image.id, error);
        if (!cancelled) {
          imageError = 'Bild konnte nicht geladen werden.';
          imageLoading = false;
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });

  $effect(() => {
    const blob = sourceBlob;
    const currentGrid = grid;
    const key = currentRectifyKey;
    if (!blob || !currentGrid || !key) {
      rectifiedUrl = null;
      rectifiedKey = null;
      rectifying = false;
      rectifyError = null;
      return;
    }
    const cachedUrl = getCachedRectifiedImageUrl(currentGrid);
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

    renderRectifiedImageCached(blob, currentGrid)
      .then((url) => {
        if (cancelled) return;
        rectifiedUrl = url;
        rectifiedKey = key;
        rectifying = false;
      })
      .catch((error) => {
        console.error('Failed to straighten overlay image', currentGrid.imageId, error);
        if (!cancelled) {
          rectifyError = 'Bild konnte nicht begradigt werden.';
          rectifying = false;
        }
      });

    return () => {
      cancelled = true;
    };
  });

  function handleImageSelect(event: Event): void {
    selectedImageId = (event.currentTarget as HTMLSelectElement).value;
  }
</script>

<div class="chart-overlay-viewer">
  {#if chartImages.length === 0}
    <p class="empty-hint">Für die Overlay-Ansicht wird zuerst eine Stickvorlage benötigt.</p>
  {:else}
    <label class="field-label image-field">
      Stickvorlage
      <select class="input" value={selectedImage?.id ?? ''} onchange={handleImageSelect}>
        {#each chartImages as image (image.id)}
          <option value={image.id}>{image.fileName}</option>
        {/each}
      </select>
    </label>

    {#if imageLoading}
      <p class="status-text">Bild wird geladen …</p>
    {:else if imageError}
      <p class="error" role="alert">{imageError}</p>
    {:else if imageUrl && selectedImage}
      {#if grid?.straighteningEnabled && isGridComplete(grid.corners)}
        {#if rectifyError}
          <p class="error" role="alert">{rectifyError}</p>
        {:else if rectifying || !displayedRectifiedUrl}
          <p class="status-text">Bild wird begradigt …</p>
        {:else}
          <GriddingCanvas
            src={displayedRectifiedUrl}
            fileName={selectedImage.fileName}
            grid={createStraightenedGrid(grid)}
            readOnly
          />
        {/if}
      {:else}
        <GriddingCanvas
          src={imageUrl}
          fileName={selectedImage.fileName}
          {grid}
          readOnly
        />
      {/if}
    {/if}
  {/if}
</div>

<style>
  .chart-overlay-viewer {
    display: grid;
    gap: 0.75rem;
  }

  .image-field {
    max-width: 22rem;
  }

  .empty-hint,
  .status-text {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
