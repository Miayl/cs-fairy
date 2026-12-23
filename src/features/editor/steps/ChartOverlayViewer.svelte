<script lang="ts">
  import { createStraightenedGrid, type ImageGrid } from '../../../domain/gridding/model';
  import type { ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import { createChartImageView } from '../chart-image-view.svelte.ts';
  import GriddingCanvas from './GriddingCanvas.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    repository: ProjectRepository;
  }

  let { images, grids, repository }: Props = $props();

  const view = createChartImageView(
    () => images,
    () => grids,
    () => repository,
    { imageLogLabel: 'grid image', rectificationLogLabel: 'overlay image' },
  );
</script>

<div class="chart-overlay-viewer">
  {#if view.chartImages.length === 0}
    <p class="empty-hint">Für die Overlay-Ansicht wird zuerst eine Stickvorlage benötigt.</p>
  {:else}
    <label class="field-label image-field">
      Stickvorlage
      <select class="input" value={view.selectedImage?.id ?? ''} onchange={view.selectImage}>
        {#each view.chartImages as image (image.id)}
          <option value={image.id}>{image.fileName}</option>
        {/each}
      </select>
    </label>

    {#if view.imageLoading}
      <p class="status-text">Bild wird geladen …</p>
    {:else if view.imageError}
      <p class="error" role="alert">{view.imageError}</p>
    {:else if view.imageUrl && view.selectedImage}
      {#if view.currentRectifyKey}
        {#if view.rectifyError}
          <p class="error" role="alert">{view.rectifyError}</p>
        {:else if view.rectifying || !view.displayedRectifiedUrl}
          <p class="status-text">Bild wird begradigt …</p>
        {:else}
          <GriddingCanvas
            src={view.displayedRectifiedUrl}
            fileName={view.selectedImage.fileName}
            grid={createStraightenedGrid(view.grid)}
            readOnly
          />
        {/if}
      {:else}
        <GriddingCanvas
          src={view.imageUrl}
          fileName={view.selectedImage.fileName}
          grid={view.grid}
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
