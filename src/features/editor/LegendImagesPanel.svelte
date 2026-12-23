<script lang="ts">
  import type { ProjectImage } from '../../domain/project/model';
  import type { ProjectRepository } from '../../lib/storage/project-repository';
  import Icon from '../../ui/Icon.svelte';
  import ImageViewport from '../../ui/ImageViewport.svelte';
  import ZoomControls from '../../ui/ZoomControls.svelte';
  import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../../ui/zoom';

  interface Props {
    images: ProjectImage[];
    repository: ProjectRepository;
    onClose: () => void;
  }

  let { images, repository, onClose }: Props = $props();

  let selectedImageId = $state('');
  let imageUrl = $state<string | null>(null);
  let imageLoading = $state(false);
  let imageError = $state<string | null>(null);
  let zoom = $state(MIN_ZOOM);

  const selectedImage = $derived(
    images.find((image) => image.id === selectedImageId) ?? images[0] ?? null,
  );

  $effect(() => {
    if (images.length === 0) {
      selectedImageId = '';
      return;
    }
    if (!images.some((image) => image.id === selectedImageId)) {
      selectedImageId = images[0]?.id ?? '';
    }
  });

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
          imageError = 'Legendenbilddatei wurde nicht gefunden.';
          imageLoading = false;
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        imageUrl = objectUrl;
        imageLoading = false;
      })
      .catch((error) => {
        console.error('Failed to load legend image', image.id, error);
        if (!cancelled) {
          imageError = 'Legendenbild konnte nicht geladen werden.';
          imageLoading = false;
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });

  function handleSelect(event: Event): void {
    selectedImageId = (event.currentTarget as HTMLSelectElement).value;
    zoom = MIN_ZOOM;
  }

  function zoomIn(): void {
    zoom = Math.min(MAX_ZOOM, zoom + ZOOM_STEP);
  }

  function zoomOut(): void {
    zoom = Math.max(MIN_ZOOM, zoom - ZOOM_STEP);
  }

  function resetZoom(): void {
    zoom = MIN_ZOOM;
  }
</script>

<aside class="legend-images-panel" aria-labelledby="legend-images-heading">
  <div class="panel-header">
    <div>
      <h2 id="legend-images-heading">Legendenbilder</h2>
      <p class="panel-subtitle">{images.length} {images.length === 1 ? 'Bild' : 'Bilder'}</p>
    </div>
    <button
      class="button button-ghost icon-button"
      type="button"
      onclick={onClose}
      aria-label="Legendenbilder schließen"
      title="Legendenbilder schließen"
    >
      <Icon name="close" />
    </button>
  </div>

  {#if images.length > 1}
    <label class="field-label panel-select">
      Legendenbild
      <select class="input" value={selectedImage?.id ?? ''} onchange={handleSelect}>
        {#each images as image (image.id)}
          <option value={image.id}>{image.fileName}</option>
        {/each}
      </select>
    </label>
  {/if}

  <div class="panel-toolbar">
    <span class="legend-file-name">{selectedImage?.fileName ?? 'Kein Bild'}</span>
    <ZoomControls zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut} onReset={resetZoom} />
  </div>

  <div class="legend-viewport">
    {#if imageLoading}
      <p class="status-text">Legendenbild wird geladen …</p>
    {:else if imageError}
      <p class="error" role="alert">{imageError}</p>
    {:else if imageUrl && selectedImage}
      <ImageViewport
        src={imageUrl}
        alt={selectedImage.fileName}
        title="Legendenbild als Referenz"
        bind:zoom
      />
    {/if}
  </div>

  <p class="panel-hint">
    Mit Mausrad, Doppelklick oder Zoom-Buttons vergrößern; mit Rechtsklick-Ziehen verschieben.
  </p>
</aside>

<style>
  .legend-images-panel {
    position: sticky;
    top: 1rem;
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.85rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .panel-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .panel-header h2 {
    margin: 0;
    font-size: 1rem;
  }

  .panel-subtitle {
    margin: 0.15rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.82rem;
  }

  .panel-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .legend-file-name {
    min-width: 0;
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: 0.82rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .legend-viewport {
    height: clamp(12rem, 38vh, 24rem);
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
  }

  .legend-viewport :global(.image-viewport) {
    height: 100%;
    border-radius: 0;
  }

  .panel-hint,
  .status-text {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.8rem;
  }
</style>
