<script lang="ts">
  import { untrack } from 'svelte';
  import {
    DEFAULT_GRID_COLUMNS,
    DEFAULT_GRID_ROWS,
    GRID_CORNERS,
    GRID_CORNER_LABELS,
    MAX_GRID_SIZE,
    MIN_GRID_SIZE,
    type GridAxis,
    type GridBoundaryEdge,
    type GridCoordinate,
    type GridCornerId,
    type ImageGrid,
    type NormalizedPoint,
    createStraightenedGrid,
    getNextGridCorner,
    getPlacedCornerCount,
    isDefaultMajorLineBoundaryOffsets,
    isDefaultMajorLineBoundaryWaves,
    isDefaultMajorLineIntersections,
    isDefaultWarpPoints,
    isGridComplete,
    normalizeGridSize,
  } from '../../../domain/gridding/model';
  import {
    detectGridSizeFromBlob,
    type GridSizeSuggestion,
  } from '../../../lib/image/grid-detection';
  import { getImageDisplayName, type ProjectImage } from '../../../domain/project/model';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import { readLocalStorage, writeLocalStorage } from '../../../lib/storage/local-storage';
  import Icon from '../../../ui/Icon.svelte';
  import { createChartImageView } from '../chart-image-view.svelte.ts';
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
    onContinue?: () => void;
    selectionStorageKey: string;
  }

  let {
    images,
    grids,
    repository,
    selectionStorageKey,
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
    onContinue,
  }: Props = $props();

  type RasterView = 'straightened' | 'original';
  const RASTER_VIEW_STORAGE_KEY = 'cs-fairy.raster-view';

  function loadRasterView(): RasterView {
    return readLocalStorage(RASTER_VIEW_STORAGE_KEY) === 'original' ? 'original' : 'straightened';
  }

  function saveRasterView(view: RasterView): void {
    writeLocalStorage(RASTER_VIEW_STORAGE_KEY, view);
  }

  let rasterView = $state<RasterView>(loadRasterView());
  let gridSuggestion = $state<GridSizeSuggestion | null>(null);
  let suggestionLoading = $state(false);
  let autoSuggestedKey: string | null = null;
  let manuallySizedImages = $state<Record<string, boolean>>({});
  let columnsDraft = $state<string | null>(null);
  let rowsDraft = $state<string | null>(null);
  let lastSelectedImageId: string | null = null;

  const chartView = createChartImageView(
    () => images,
    () => grids,
    () => repository,
    {
      imageLogLabel: 'grid image',
      rectificationLogLabel: 'grid image',
      rectifyWhen: () => rasterView === 'straightened',
      getSelectionStorageKey: () => selectionStorageKey,
    },
  );
  const chartImages = $derived(chartView.chartImages);
  const selectedImage = $derived(chartView.selectedImage);
  const grid = $derived(chartView.grid);
  const placedCorners = $derived(grid ? getPlacedCornerCount(grid.corners) : 0);
  const nextCorner = $derived(getNextGridCorner(grid?.corners ?? {}));
  const cornerProgressText = $derived(
    placedCorners >= 4
      ? t('Alle 4 Ecken gesetzt')
      : nextCorner
        ? t('Ecke {index} von 4 · Jetzt: {corner}', {
            index: placedCorners + 1,
            corner: t(GRID_CORNER_LABELS[nextCorner]),
          })
        : t('Ecke {index} von 4', { index: placedCorners + 1 }),
  );
  const cornerSteps = $derived(
    GRID_CORNERS.map((cornerId, index) => {
      const label = t(GRID_CORNER_LABELS[cornerId]);
      return {
        cornerId,
        number: index + 1,
        label: label.charAt(0).toUpperCase() + label.slice(1),
        placed: Boolean(grid?.corners[cornerId]),
        current: nextCorner === cornerId,
      };
    }),
  );
  const isStraightenedView = $derived(
    chartView.currentRectifyKey !== null && rasterView === 'straightened',
  );
  const cornerSignature = $derived.by(() => {
    const corners = grid?.corners;
    if (!corners || !isGridComplete(corners)) return '';
    return [corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft]
      .map((point) => `${point?.x.toFixed(6)},${point?.y.toFixed(6)}`)
      .join(';');
  });
  const emptySizeField = $derived(
    (columnsDraft !== null && columnsDraft.trim() === '') ||
      (rowsDraft !== null && rowsDraft.trim() === ''),
  );
  const isSelectedImageManuallySized = $derived(
    selectedImage ? manuallySizedImages[selectedImage.id] === true : false,
  );
  const suggestionDiffersFromGrid = $derived(
    Boolean(
      grid &&
        gridSuggestion &&
        (grid.columns !== gridSuggestion.columns || grid.rows !== gridSuggestion.rows),
    ),
  );
  const canApplySuggestion = $derived(
    Boolean(
      grid &&
        gridSuggestion &&
        cornerSignature &&
        (emptySizeField ||
          (!isSelectedImageManuallySized &&
            isPristineDefaultGrid(grid) &&
            suggestionDiffersFromGrid)),
    ),
  );

  $effect(() => {
    const imageId = selectedImage?.id ?? null;
    if (imageId === lastSelectedImageId) return;
    lastSelectedImageId = imageId;
    columnsDraft = null;
    rowsDraft = null;
  });

  function isPristineDefaultGrid(candidate: ImageGrid): boolean {
    return (
      candidate.rows === DEFAULT_GRID_ROWS &&
      candidate.columns === DEFAULT_GRID_COLUMNS &&
      candidate.verticalMajorPositions.length === 0 &&
      candidate.horizontalMajorPositions.length === 0 &&
      candidate.verticalMajorCurves.length === 0 &&
      candidate.horizontalMajorCurves.length === 0 &&
      candidate.verticalMajorWaves.length === 0 &&
      candidate.horizontalMajorWaves.length === 0 &&
      isDefaultMajorLineIntersections(candidate.majorLineIntersectionOffsets) &&
      isDefaultMajorLineBoundaryOffsets(candidate.majorLineBoundaryOffsets) &&
      isDefaultMajorLineBoundaryWaves(candidate.majorLineBoundaryWaves) &&
      isDefaultWarpPoints(candidate.warpPoints) &&
      !candidate.straighteningEnabled
    );
  }

  $effect(() => {
    const image = selectedImage;
    const blob = chartView.sourceBlob;
    const rotation = chartView.imageRotation;
    const signature = cornerSignature;
    if (!image || !blob || !signature) {
      gridSuggestion = null;
      suggestionLoading = false;
      return;
    }
    const corners = untrack(() => grid?.corners);
    if (!corners) return;

    let cancelled = false;
    suggestionLoading = true;
    detectGridSizeFromBlob(blob, corners, rotation)
      .then((suggestion) => {
        if (cancelled) return;
        gridSuggestion = suggestion;
        suggestionLoading = false;
        if (!suggestion) return;
        const currentGrid = untrack(() => grid);
        if (!currentGrid) return;
        const suggestionKey = `${image.id}:${signature}`;
        if (autoSuggestedKey === suggestionKey) return;
        if (manuallySizedImages[image.id]) return;
        if (!isPristineDefaultGrid(currentGrid)) return;
        autoSuggestedKey = suggestionKey;
        if (suggestion.columns !== currentGrid.columns || suggestion.rows !== currentGrid.rows) {
          columnsDraft = null;
          rowsDraft = null;
          onSetGridSize(image.id, { columns: suggestion.columns, rows: suggestion.rows });
        }
      })
      .catch((error) => {
        console.error('Failed to detect grid size', image.id, error);
        if (!cancelled) {
          gridSuggestion = null;
          suggestionLoading = false;
        }
      });

    return () => {
      cancelled = true;
    };
  });

  function setSizeDraft(field: 'rows' | 'columns', value: string | null): void {
    if (field === 'columns') columnsDraft = value;
    else rowsDraft = value;
  }

  function markManuallySized(imageId: string): void {
    if (manuallySizedImages[imageId]) return;
    manuallySizedImages = { ...manuallySizedImages, [imageId]: true };
  }

  function clearManuallySized(imageId: string): void {
    if (!manuallySizedImages[imageId]) return;
    const next = { ...manuallySizedImages };
    delete next[imageId];
    manuallySizedImages = next;
  }

  function handleGridSizeInput(field: 'rows' | 'columns', event: Event): void {
    setSizeDraft(field, (event.currentTarget as HTMLInputElement).value);
  }

  function updateGridSize(field: 'rows' | 'columns', event: Event): void {
    if (!selectedImage) return;
    const input = event.currentTarget as HTMLInputElement;
    const fallback =
      field === 'rows'
        ? (grid?.rows ?? DEFAULT_GRID_ROWS)
        : (grid?.columns ?? DEFAULT_GRID_COLUMNS);
    const raw = input.value.trim();
    if (raw === '') {
      setSizeDraft(field, '');
      return;
    }
    const value = normalizeGridSize(Number(raw));

    if (value === undefined) {
      input.value = String(fallback);
      setSizeDraft(field, null);
      return;
    }

    input.value = String(value);
    setSizeDraft(field, null);
    markManuallySized(selectedImage.id);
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

  function handleApplySuggestion(): void {
    if (!selectedImage || !gridSuggestion) return;
    clearManuallySized(selectedImage.id);
    columnsDraft = null;
    rowsDraft = null;
    onSetGridSize(selectedImage.id, {
      columns: gridSuggestion.columns,
      rows: gridSuggestion.rows,
    });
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
  <div class="section-title gridding-header">
    <div>
      <h2 id="gridding-heading">{t('Raster')}</h2>
      <p class="hint">
        {t('Vier Raster-Ecken im Uhrzeigersinn ab oben links setzen und Zeilen sowie Spalten festlegen. Dicke Linien lassen sich im Raster verschieben und bei Bedarf hinzufügen.')}
      </p>
    </div>
    {#if onContinue && grid && isGridComplete(grid.corners)}
      <button
        class="button workflow-next-button gridding-next-button"
        type="button"
        onclick={onContinue}
      >
        <Icon name="arrow-right" />
        {t('Weiter zur Zuordnung')}
      </button>
    {/if}
  </div>

  {#if chartImages.length === 0}
    <div class="empty-state">
      <p>{t('Für das Raster wird zuerst eine Stickvorlage benötigt.')}</p>
      <button class="button button-primary" type="button" onclick={onOpenImages}>
        {t('Zu den Bildern')}
      </button>
    </div>
  {:else}
    <div class="controls-panel">
      <div class="control-groups">
        <div
          class="control-group source-size-group"
          role="group"
          aria-label={t('Bild und Rastergröße')}
        >
          <label class="field-label image-field">
            {t('Stickvorlage')}
            <select class="input" value={selectedImage?.id ?? ''} onchange={chartView.selectImage}>
              {#each chartImages as image (image.id)}
                <option value={image.id}>{getImageDisplayName(image)}</option>
              {/each}
            </select>
          </label>

          <div class="size-fields">
            <label
              class="field-label size-field"
              title={t('Spalten: Anzahl der senkrechten Reihen')}
            >
              <span class="size-label"><Icon name="columns" /> {t('Spalten')}</span>
              <input
                class="input"
                type="number"
                min={MIN_GRID_SIZE}
                max={MAX_GRID_SIZE}
                step="1"
                value={columnsDraft ?? grid?.columns ?? DEFAULT_GRID_COLUMNS}
                oninput={(event) => handleGridSizeInput('columns', event)}
                onchange={(event) => updateGridSize('columns', event)}
              />
            </label>

            <label
              class="field-label size-field"
              title={t('Zeilen: Anzahl der waagerechten Reihen')}
            >
              <span class="size-label"><Icon name="rows" /> {t('Zeilen')}</span>
              <input
                class="input"
                type="number"
                min={MIN_GRID_SIZE}
                max={MAX_GRID_SIZE}
                step="1"
                value={rowsDraft ?? grid?.rows ?? DEFAULT_GRID_ROWS}
                oninput={(event) => handleGridSizeInput('rows', event)}
                onchange={(event) => updateGridSize('rows', event)}
              />
            </label>
          </div>
        </div>

        <div class="control-group view-group" role="group" aria-label={t('Ansicht und Begradigung')}>
          <div class="reset-field">
            <button
              class={grid?.straighteningEnabled ? 'button active-toggle' : 'button'}
              type="button"
              onclick={handleToggleStraightening}
              disabled={placedCorners < 4}
              aria-pressed={grid?.straighteningEnabled ?? false}
              title={
                grid?.straighteningEnabled
                  ? t('Begradigung zurücksetzen (Originalbild bleibt erhalten)')
                  : t('Bild anhand des Rasters nicht-destruktiv begradigen')
              }
            >
              <Icon name={grid?.straighteningEnabled ? 'rotate-ccw' : 'straighten'} />
              {grid?.straighteningEnabled ? t('Begradigung zurücksetzen') : t('Begradigen')}
            </button>
            {#if grid?.straighteningEnabled && isGridComplete(grid.corners)}
              <button
                class="button"
                type="button"
                onclick={handleToggleRasterView}
                title={isStraightenedView
                  ? t('Zur bearbeitbaren Originalansicht wechseln (Begradigung bleibt erhalten)')
                  : t('Bereits berechnete begradigte Ansicht anzeigen')}
              >
                <Icon name={isStraightenedView ? 'pencil' : 'straighten'} />
                {isStraightenedView ? t('Originalansicht') : t('Begradigte Ansicht')}
              </button>
            {/if}
            <button
              class="button"
              type="button"
              onclick={handleResetCorners}
              disabled={placedCorners === 0}
            >
              <Icon name="rotate-ccw" />
              {t('Ecken zurücksetzen')}
            </button>
          </div>
        </div>
      </div>

      <div class="grid-corner-progress" role="status" aria-live="polite">
        <span class="corner-progress-text">{cornerProgressText}</span>
        {#if nextCorner}
          <ol class="corner-progress-list" aria-hidden="true">
            {#each cornerSteps as step (step.cornerId)}
              <li
                class={`corner-progress-step${step.placed ? ' done' : ''}${
                  step.current ? ' current' : ''
                }`}
              >
                <span class="corner-progress-index">
                  {#if step.placed}
                    <Icon name="check" />
                  {:else}
                    {step.number}
                  {/if}
                </span>
                <span class="corner-progress-label">{step.label}</span>
                {#if step.current}
                  <span class="corner-progress-now">{t('Jetzt')}</span>
                {/if}
              </li>
            {/each}
          </ol>
        {/if}
      </div>
    </div>

    {#if placedCorners === 4}
      <div class="grid-suggestion">
        {#if suggestionLoading}
          <span role="status" aria-live="polite">{t('Raster wird per Bilderkennung geprüft …')}</span>
        {:else if gridSuggestion}
          <span role="status" aria-live="polite">
            {t('Vorschlag der Bilderkennung: {columns} Spalten × {rows} Zeilen', {
              columns: gridSuggestion.columns,
              rows: gridSuggestion.rows,
            })}
          </span>
          {#if canApplySuggestion}
            <button class="button button-primary button-small" type="button" onclick={handleApplySuggestion}>
              <Icon name="check" />
              {t('Vorschlag übernehmen')}
            </button>
          {:else if grid && !suggestionDiffersFromGrid && !emptySizeField}
            <span class="suggestion-applied" role="status" aria-live="polite">{t('übernommen')}</span>
          {/if}
        {:else}
          <span role="status" aria-live="polite">{t('Kein Rastervorschlag erkannt – Spalten und Zeilen manuell einstellen.')}</span>
        {/if}
      </div>
    {/if}

    {#if chartView.imageLoading}
      <p class="status-text">{t('Bild wird geladen …')}</p>
    {:else if chartView.imageError}
      <p class="error" role="alert" aria-live="assertive">{chartView.imageError}</p>
    {:else if chartView.imageUrl && selectedImage}
      {#if isStraightenedView}
        {#if chartView.rectifyError}
          <p class="error" role="alert" aria-live="assertive">{chartView.rectifyError}</p>
        {:else if chartView.rectifying || !chartView.displayedRectifiedUrl}
          <p class="status-text">{t('Bild wird begradigt …')}</p>
        {:else}
          <GriddingCanvas
            src={chartView.displayedRectifiedUrl}
            fileName={getImageDisplayName(selectedImage)}
            grid={createStraightenedGrid(grid)}
            readOnly
          />
        {/if}
      {:else}
        <GriddingCanvas
          src={chartView.imageUrl}
          fileName={getImageDisplayName(selectedImage)}
          rotation={chartView.imageRotation}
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
    gap: var(--space-4);
  }

  .gridding-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  .gridding-header > div {
    flex: 1 1 18rem;
    min-width: 0;
  }

  .gridding-next-button {
    flex: 0 0 auto;
    min-width: 12rem;
  }

  .section-title h2 {
    margin: 0;
    font-size: var(--font-size-xl);
  }

  .hint {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .controls-panel {
    position: sticky;
    top: 0.5rem;
    z-index: 6;
    display: grid;
    gap: var(--space-2);
    padding: 0.65rem var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .control-groups {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.6rem 0.9rem;
  }

  .control-group {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.6rem;
    min-width: 0;
  }

  .source-size-group {
    flex: 1 1 26rem;
  }

  .view-group {
    flex: 1 1 auto;
    justify-content: flex-end;
  }

  .image-field {
    flex: 1 1 12rem;
    min-width: 0;
  }

  .size-fields {
    display: flex;
    flex: 0 0 auto;
    align-items: flex-end;
    gap: 0.6rem;
  }

  .size-field {
    flex: 0 0 auto;
    width: 6.75rem;
    min-width: 0;
  }

  .size-field .input {
    width: 100%;
    min-width: 0;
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
    gap: var(--space-2);
  }

  .grid-corner-progress {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.65rem;
    padding-top: 0.35rem;
    border-top: 1px solid var(--color-border);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .corner-progress-text {
    color: var(--color-text);
  }

  .corner-progress-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .corner-progress-step {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.1rem 0.45rem 0.1rem 0.16rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-bg);
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
    line-height: 1.2;
  }

  .corner-progress-step.done {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-bg));
    color: var(--color-text);
  }

  .corner-progress-step.current {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 18%, var(--color-surface));
    color: var(--color-text);
    font-weight: 700;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 22%, transparent);
  }

  .corner-progress-index {
    display: inline-grid;
    flex: 0 0 auto;
    width: 1.25rem;
    height: 1.25rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-size: 0.72rem;
    font-weight: 700;
  }

  .corner-progress-index :global(svg) {
    width: 0.8rem;
    height: 0.8rem;
  }

  .corner-progress-step.done .corner-progress-index,
  .corner-progress-step.current .corner-progress-index {
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .corner-progress-step.current .corner-progress-index {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 30%, transparent);
  }

  .corner-progress-now {
    padding: 0.05rem 0.35rem;
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .grid-suggestion {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 0.65rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .grid-suggestion:has(.button-primary) {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-bg));
    color: var(--color-text);
  }

  .suggestion-applied {
    color: var(--color-success);
    font-weight: 600;
  }

  .empty-state {
    display: grid;
    justify-items: center;
    gap: var(--space-3);
    padding: var(--space-8);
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

  @media (max-width: 1100px), (pointer: coarse) {
    .gridding-next-button {
      width: 100%;
      min-height: 2.75rem;
    }
  }
</style>
