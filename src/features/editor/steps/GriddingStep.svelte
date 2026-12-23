<script lang="ts">
  import {
    DEFAULT_GRID_COLUMNS,
    DEFAULT_GRID_ROWS,
    MAX_GRID_SIZE,
    MIN_GRID_SIZE,
    type GridAxis,
    type GridBoundaryEdge,
    type GridCoordinate,
    type GridCornerId,
    type ImageGrid,
    type NormalizedPoint,
    createStraightenedGrid,
    getPlacedCornerCount,
    isGridComplete,
    normalizeGridSize,
  } from '../../../domain/gridding/model';
  import {
    getCachedRectifiedImageUrl,
    getRectificationKey,
    renderRectifiedImageCached,
  } from '../../../lib/image/rectify';
  import type { ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import GriddingCanvas from './GriddingCanvas.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    repository: ProjectRepository;
    onSetGridCorner: (imageId: string, corner: GridCornerId, point: NormalizedPoint) => void;
    onResetGridCorners: (imageId: string) => void;
    onSetGridSize: (imageId: string, size: { rows?: number; columns?: number }) => void;
    onMoveGridMajorLine: (
      imageId: string,
      axis: GridAxis,
      lineIndex: number,
      position: number,
    ) => void;
    onAddGridMajorLine: (imageId: string, axis: GridAxis, position: number) => void;
    onRemoveGridMajorLine: (imageId: string, axis: GridAxis, lineIndex: number) => void;
    onSetGridMajorLineIntersection: (
      imageId: string,
      verticalLineIndex: number,
      horizontalLineIndex: number,
      offset: GridCoordinate,
    ) => void;
    onSetGridMajorLineBoundaryPoint: (
      imageId: string,
      edge: GridBoundaryEdge,
      lineIndex: number,
      offset: GridCoordinate,
    ) => void;
    onAddGridBoundaryWavePoint: (
      imageId: string,
      edge: GridBoundaryEdge,
      position: number,
    ) => void;
    onSetGridBoundaryWavePoint: (
      imageId: string,
      edge: GridBoundaryEdge,
      waveIndex: number,
      offset: number,
    ) => void;
    onRemoveGridBoundaryWavePoint: (
      imageId: string,
      edge: GridBoundaryEdge,
      waveIndex: number,
    ) => void;
    onAddGridMajorLineWavePoint: (
      imageId: string,
      axis: GridAxis,
      lineIndex: number,
      segmentIndex: number,
      position: number,
    ) => void;
    onSetGridMajorLineWavePoint: (
      imageId: string,
      axis: GridAxis,
      lineIndex: number,
      waveIndex: number,
      offset: number,
    ) => void;
    onRemoveGridMajorLineWavePoint: (
      imageId: string,
      axis: GridAxis,
      lineIndex: number,
      waveIndex: number,
    ) => void;
    onResetGridWarp: (imageId: string) => void;
    onSetGridStraightening: (imageId: string, enabled: boolean) => void;
    onOpenImages: () => void;
  }

  let {
    images,
    grids,
    repository,
    onSetGridCorner,
    onResetGridCorners,
    onSetGridSize,
    onMoveGridMajorLine,
    onAddGridMajorLine,
    onRemoveGridMajorLine,
    onSetGridMajorLineIntersection,
    onSetGridMajorLineBoundaryPoint,
    onAddGridBoundaryWavePoint,
    onSetGridBoundaryWavePoint,
    onRemoveGridBoundaryWavePoint,
    onAddGridMajorLineWavePoint,
    onSetGridMajorLineWavePoint,
    onRemoveGridMajorLineWavePoint,
    onResetGridWarp,
    onSetGridStraightening,
    onOpenImages,
  }: Props = $props();

  type RasterView = 'straightened' | 'original';
  const RASTER_VIEW_STORAGE_KEY = 'cs-fairy.raster-view';

  function loadRasterView(): RasterView {
    try {
      if (typeof localStorage === 'undefined') return 'straightened';
      return localStorage.getItem(RASTER_VIEW_STORAGE_KEY) === 'original'
        ? 'original'
        : 'straightened';
    } catch {
      return 'straightened';
    }
  }

  function saveRasterView(view: RasterView): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(RASTER_VIEW_STORAGE_KEY, view);
    } catch {
      return;
    }
  }

  let selectedImageId = $state<string | null>(null);
  let imageUrl = $state<string | null>(null);
  let sourceBlob = $state<Blob | null>(null);
  let imageLoading = $state(false);
  let imageError = $state<string | null>(null);
  let rasterView = $state<RasterView>(loadRasterView());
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
  const placedCorners = $derived(grid ? getPlacedCornerCount(grid.corners) : 0);
  const currentRectifyKey = $derived.by(() => {
    if (!grid || !grid.straighteningEnabled || !isGridComplete(grid.corners)) return null;
    return getRectificationKey(grid);
  });
  const isStraightenedView = $derived(
    currentRectifyKey !== null && rasterView === 'straightened',
  );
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
    if (rasterView !== 'straightened') {
      rectifying = false;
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
        console.error('Failed to straighten grid image', currentGrid.imageId, error);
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

  function updateGridSize(field: 'rows' | 'columns', event: Event): void {
    if (!selectedImage) return;
    const input = event.currentTarget as HTMLInputElement;
    const fallback =
      field === 'rows'
        ? (grid?.rows ?? DEFAULT_GRID_ROWS)
        : (grid?.columns ?? DEFAULT_GRID_COLUMNS);
    const raw = input.value.trim();
    const value = raw === '' ? undefined : normalizeGridSize(Number(raw));

    if (value === undefined) {
      input.value = String(fallback);
      return;
    }

    input.value = String(value);
    if (value !== fallback) {
      onSetGridSize(selectedImage.id, { [field]: value });
    }
  }

  function handleSetCorner(corner: GridCornerId, point: NormalizedPoint): void {
    if (selectedImage) onSetGridCorner(selectedImage.id, corner, point);
  }

  function handleResetCorners(): void {
    if (selectedImage) onResetGridCorners(selectedImage.id);
  }

  function handleToggleStraightening(): void {
    if (!selectedImage || !grid) return;
    const nextEnabled = !grid.straighteningEnabled;
    if (nextEnabled) {
      rasterView = 'straightened';
      saveRasterView(rasterView);
    }
    onSetGridStraightening(selectedImage.id, nextEnabled);
  }

  function handleToggleRasterView(): void {
    rasterView = rasterView === 'straightened' ? 'original' : 'straightened';
    saveRasterView(rasterView);
  }

  function handleMoveMajorLine(axis: GridAxis, lineIndex: number, position: number): void {
    if (selectedImage) onMoveGridMajorLine(selectedImage.id, axis, lineIndex, position);
  }

  function handleAddMajorLine(axis: GridAxis, position: number): void {
    if (selectedImage) onAddGridMajorLine(selectedImage.id, axis, position);
  }

  function handleRemoveMajorLine(axis: GridAxis, lineIndex: number): void {
    if (selectedImage) onRemoveGridMajorLine(selectedImage.id, axis, lineIndex);
  }

  function handleSetMajorLineIntersection(
    verticalLineIndex: number,
    horizontalLineIndex: number,
    offset: GridCoordinate,
  ): void {
    if (selectedImage) {
      onSetGridMajorLineIntersection(
        selectedImage.id,
        verticalLineIndex,
        horizontalLineIndex,
        offset,
      );
    }
  }

  function handleSetMajorLineBoundaryPoint(
    edge: GridBoundaryEdge,
    lineIndex: number,
    offset: GridCoordinate,
  ): void {
    if (selectedImage) {
      onSetGridMajorLineBoundaryPoint(selectedImage.id, edge, lineIndex, offset);
    }
  }

  function handleAddBoundaryWavePoint(edge: GridBoundaryEdge, position: number): void {
    if (selectedImage) {
      onAddGridBoundaryWavePoint(selectedImage.id, edge, position);
    }
  }

  function handleSetBoundaryWavePoint(
    edge: GridBoundaryEdge,
    waveIndex: number,
    offset: number,
  ): void {
    if (selectedImage) {
      onSetGridBoundaryWavePoint(selectedImage.id, edge, waveIndex, offset);
    }
  }

  function handleRemoveBoundaryWavePoint(edge: GridBoundaryEdge, waveIndex: number): void {
    if (selectedImage) {
      onRemoveGridBoundaryWavePoint(selectedImage.id, edge, waveIndex);
    }
  }

  function handleAddMajorLineWavePoint(
    axis: GridAxis,
    lineIndex: number,
    segmentIndex: number,
    position: number,
  ): void {
    if (selectedImage) {
      onAddGridMajorLineWavePoint(
        selectedImage.id,
        axis,
        lineIndex,
        segmentIndex,
        position,
      );
    }
  }

  function handleSetMajorLineWavePoint(
    axis: GridAxis,
    lineIndex: number,
    waveIndex: number,
    offset: number,
  ): void {
    if (selectedImage) {
      onSetGridMajorLineWavePoint(selectedImage.id, axis, lineIndex, waveIndex, offset);
    }
  }

  function handleRemoveMajorLineWavePoint(
    axis: GridAxis,
    lineIndex: number,
    waveIndex: number,
  ): void {
    if (selectedImage) {
      onRemoveGridMajorLineWavePoint(selectedImage.id, axis, lineIndex, waveIndex);
    }
  }

  function handleResetWarp(): void {
    if (selectedImage) onResetGridWarp(selectedImage.id);
  }
</script>

<section class="gridding-step" aria-labelledby="gridding-heading">
  <div class="section-title">
    <h2 id="gridding-heading">Raster</h2>
    <p class="hint">
      Vier Grid-Ecken im Uhrzeigersinn ab oben links setzen und Zeilen sowie Spalten festlegen.
      Dicke Linien lassen sich im Raster verschieben und bei Bedarf hinzufügen.
    </p>
  </div>

  {#if chartImages.length === 0}
    <div class="empty-state">
      <p>Für das Raster wird zuerst ein Chart-Bild benötigt.</p>
      <button class="button button-primary" type="button" onclick={onOpenImages}>
        Zu den Bildern
      </button>
    </div>
  {:else}
    <div class="controls-panel">
      <label class="field-label image-field">
        Chart-Bild
        <select class="input" value={selectedImage?.id ?? ''} onchange={handleImageSelect}>
          {#each chartImages as image (image.id)}
            <option value={image.id}>{image.fileName}</option>
          {/each}
        </select>
      </label>

      <label
        class="field-label size-field"
        title="Spalten: Anzahl der senkrechten Reihen"
      >
        <span class="size-label"><Icon name="columns" /> Spalten</span>
        <input
          class="input"
          type="number"
          min={MIN_GRID_SIZE}
          max={MAX_GRID_SIZE}
          step="1"
          value={grid?.columns ?? DEFAULT_GRID_COLUMNS}
          onchange={(event) => updateGridSize('columns', event)}
        />
      </label>

      <label
        class="field-label size-field"
        title="Zeilen: Anzahl der waagerechten Reihen"
      >
        <span class="size-label"><Icon name="rows" /> Zeilen</span>
        <input
          class="input"
          type="number"
          min={MIN_GRID_SIZE}
          max={MAX_GRID_SIZE}
          step="1"
          value={grid?.rows ?? DEFAULT_GRID_ROWS}
          onchange={(event) => updateGridSize('rows', event)}
        />
      </label>

      <div class="reset-field">
        <button
          class={grid?.straighteningEnabled ? 'button active-toggle' : 'button'}
          type="button"
          onclick={handleToggleStraightening}
          disabled={placedCorners < 4}
          aria-pressed={grid?.straighteningEnabled ?? false}
          title={
            grid?.straighteningEnabled
              ? 'Begradigung deaktivieren (Originalbild bleibt erhalten)'
              : 'Bild anhand des Rasters nicht-destruktiv begradigen'
          }
        >
          <Icon name="straighten" />
          {grid?.straighteningEnabled ? 'Begradigt' : 'Begradigen'}
        </button>
        {#if grid?.straighteningEnabled && isGridComplete(grid.corners)}
          <button
            class="button"
            type="button"
            onclick={handleToggleRasterView}
            title={isStraightenedView
              ? 'Zur bearbeitbaren Originalansicht wechseln (Begradigung bleibt erhalten)'
              : 'Bereits berechnete begradigte Ansicht anzeigen'}
          >
            <Icon name={isStraightenedView ? 'pencil' : 'straighten'} />
            {isStraightenedView ? 'Originalansicht' : 'Begradigte Ansicht'}
          </button>
        {/if}
        <button
          class="button"
          type="button"
          onclick={handleResetCorners}
          disabled={placedCorners === 0}
        >
          <Icon name="rotate-ccw" />
          Ecken zurücksetzen
        </button>
      </div>
    </div>

    {#if imageLoading}
      <p class="status-text">Bild wird geladen …</p>
    {:else if imageError}
      <p class="error" role="alert">{imageError}</p>
    {:else if imageUrl && selectedImage}
      {#if isStraightenedView}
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
          onSetCorner={handleSetCorner}
          onMoveMajorLine={handleMoveMajorLine}
          onAddMajorLine={handleAddMajorLine}
          onRemoveMajorLine={handleRemoveMajorLine}
          onSetMajorLineIntersection={handleSetMajorLineIntersection}
          onSetMajorLineBoundaryPoint={handleSetMajorLineBoundaryPoint}
          onAddGridBoundaryWavePoint={handleAddBoundaryWavePoint}
          onSetGridBoundaryWavePoint={handleSetBoundaryWavePoint}
          onRemoveGridBoundaryWavePoint={handleRemoveBoundaryWavePoint}
          onAddMajorLineWavePoint={handleAddMajorLineWavePoint}
          onSetMajorLineWavePoint={handleSetMajorLineWavePoint}
          onRemoveMajorLineWavePoint={handleRemoveMajorLineWavePoint}
          onResetWarp={handleResetWarp}
        />
      {/if}
    {/if}
  {/if}
</section>

<style>
  .gridding-step {
    display: grid;
    gap: 1rem;
  }

  .section-title h2 {
    margin: 0;
    font-size: 1.25rem;
  }

  .hint {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .controls-panel {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .image-field {
    flex: 1 1 14rem;
    min-width: 0;
  }

  .size-field {
    flex: 0 1 7rem;
  }

  .size-label {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .reset-field {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem;
  }

  .empty-state {
    display: grid;
    justify-items: center;
    gap: 0.75rem;
    padding: 2rem;
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    text-align: center;
  }

  .empty-state p {
    margin: 0;
  }

  .status-text {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
