<script lang="ts">
  import { getImageRotation } from '../../domain/project/image-rotation';
  import { getImageDisplayName, type ProjectImage } from '../../domain/project/model';
  import { t } from '../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../lib/storage/project-repository';
  import Icon from '../../ui/Icon.svelte';
  import ImageViewport from '../../ui/ImageViewport.svelte';
  import ZoomControls from '../../ui/ZoomControls.svelte';
  import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from '../../ui/zoom';
  import { createImageBlobResource } from './image-blob-resource.svelte.ts';

  interface Props {
    images: ProjectImage[];
    repository: ProjectRepository;
    onClose: () => void;
  }

  let { images, repository, onClose }: Props = $props();

  let selectedImageId = $state('');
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

  const legendImage = createImageBlobResource(() => repository, () => selectedImage?.id, {
    notFoundError: t('Legendendatei wurde nicht gefunden.'),
    loadError: t('Legende konnte nicht geladen werden.'),
    logLabel: 'legend image',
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
      <h2 id="legend-images-heading">{t('Legenden')}</h2>
      <p class="panel-subtitle">{images.length} {images.length === 1 ? t('Bild') : t('Bilder')}</p>
    </div>
    <button
      class="button button-ghost icon-button"
      type="button"
      onclick={onClose}
      aria-label={t('Legenden schließen')}
      title={t('Legenden schließen')}
    >
      <Icon name="close" />
    </button>
  </div>

  {#if images.length > 1}
    <label class="field-label panel-select">
      {t('Legende')}
      <select class="input" value={selectedImage?.id ?? ''} onchange={handleSelect}>
        {#each images as image (image.id)}
          <option value={image.id}>{getImageDisplayName(image)}</option>
        {/each}
      </select>
    </label>
  {/if}

  <div class="panel-toolbar">
    <span class="legend-file-name"
      >{selectedImage ? getImageDisplayName(selectedImage) : t('Kein Bild')}</span
    >
    <ZoomControls zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut} onReset={resetZoom} />
  </div>

  <div class="legend-viewport">
    {#if legendImage.loading}
      <p class="status-text">{t('Legende wird geladen …')}</p>
    {:else if legendImage.error}
      <p class="error" role="alert" aria-live="assertive">{legendImage.error}</p>
    {:else if legendImage.url && selectedImage}
      <ImageViewport
        src={legendImage.url}
        alt={getImageDisplayName(selectedImage)}
        title={t('Legende als Referenz')}
        rotation={getImageRotation(selectedImage)}
        bind:zoom
        rerasterizeZoom
      />
    {/if}
  </div>

  <p class="panel-hint">
    {t('Mit Mausrad, Doppelklick oder Zoom-Buttons vergrößern; mit Rechtsklick-Ziehen verschieben.')}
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
    gap: var(--space-2);
  }

  .panel-header h2 {
    margin: 0;
    font-size: var(--font-size-md);
  }

  .panel-subtitle {
    margin: 0.15rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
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
    font-size: var(--font-size-sm);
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
    font-size: var(--font-size-xs);
  }
</style>
