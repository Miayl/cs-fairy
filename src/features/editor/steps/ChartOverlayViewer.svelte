<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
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
  let imageLoading = $state(false);
  let imageError = $state<string | null>(null);

  const chartImages = $derived(images.filter((image) => image.kind === 'chart'));
  const selectedImage = $derived(
    chartImages.find((image) => image.id === selectedImageId) ?? chartImages[0] ?? null,
  );
  const grid = $derived(
    selectedImage ? grids.find((candidate) => candidate.imageId === selectedImage.id) : undefined,
  );

  $effect(() => {
    const image = selectedImage;
    if (!image) {
      imageUrl = null;
      imageLoading = false;
      imageError = null;
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    imageUrl = null;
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

  function handleImageSelect(event: Event): void {
    selectedImageId = (event.currentTarget as HTMLSelectElement).value;
  }
</script>

<div class="chart-overlay-viewer">
  {#if chartImages.length === 0}
    <p class="empty-hint">Für die Overlay-Ansicht wird zuerst ein Chart-Bild benötigt.</p>
  {:else}
    <label class="field-label image-field">
      Chart-Bild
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
      <GriddingCanvas
        src={imageUrl}
        fileName={selectedImage.fileName}
        {grid}
        readOnly
      />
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
