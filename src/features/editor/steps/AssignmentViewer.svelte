<script lang="ts">
  import {
    type ImageGrid,
    createStraightenedGrid,
    isGridComplete,
  } from '../../../domain/gridding/model';
  import {
    createFloss,
    type Floss,
    type FlossAssignment,
    type GridCellRef,
    getFlossBrandLabel,
    getStitchTypeLabel,
    gridCellKey,
  } from '../../../domain/project/model';
  import {
    getCachedRectifiedImageUrl,
    getRectificationKey,
    renderRectifiedImageCached,
  } from '../../../lib/image/rectify';
  import {
    analyzeRectifiedImage,
    createCellIconDataUrl,
    findSymbolCandidates,
    type CellFeatureSet,
    type SymbolCandidate,
  } from '../../../lib/image/symbol-recognition';
  import type { ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import GriddingCanvas from './GriddingCanvas.svelte';

  interface AssignCellsInput {
    imageId: string;
    flossId: string;
    cells: GridCellRef[];
    symbolIcon?: string;
    newFloss?: Floss;
  }

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    flosses: Floss[];
    assignments: FlossAssignment[];
    activeFlossId: string | null;
    symbolThreshold: number;
    repository: ProjectRepository;
    onAssignCells: (input: AssignCellsInput) => void;
    onDismissCandidates: (imageId: string, flossId: string, cells: GridCellRef[]) => void;
    onSetSymbolThreshold: (threshold: number) => void;
  }

  let {
    images,
    grids,
    flosses,
    assignments,
    activeFlossId,
    symbolThreshold,
    repository,
    onAssignCells,
    onDismissCandidates,
    onSetSymbolThreshold,
  }: Props = $props();

  let selectedImageId = $state<string | null>(null);
  let imageUrl = $state<string | null>(null);
  let sourceBlob = $state<Blob | null>(null);
  let imageLoading = $state(false);
  let imageError = $state<string | null>(null);
  let rectifiedUrl = $state<string | null>(null);
  let rectifiedKey = $state<string | null>(null);
  let rectifying = $state(false);
  let rectifyError = $state<string | null>(null);
  let cellFeatures = $state<CellFeatureSet | null>(null);
  let analysisLoading = $state(false);
  let analysisError = $state<string | null>(null);
  let analysisCanvas: HTMLCanvasElement | null = null;
  let dismissMode = $state(false);
  let thresholdPercent = $state(80);

  const chartImages = $derived(images.filter((image) => image.kind === 'chart'));
  const selectedImage = $derived(
    chartImages.find((image) => image.id === selectedImageId) ?? chartImages[0] ?? null,
  );
  const grid = $derived(
    selectedImage ? grids.find((candidate) => candidate.imageId === selectedImage.id) : undefined,
  );
  const currentRectifyKey = $derived.by(() => {
    if (!grid || !isGridComplete(grid.corners)) return null;
    return getRectificationKey(grid);
  });
  const cachedRectifiedUrl = $derived.by(() => {
    if (!grid || !isGridComplete(grid.corners)) return null;
    return getCachedRectifiedImageUrl(grid);
  });
  const displayedRectifiedUrl = $derived(
    rectifiedKey === currentRectifyKey && rectifiedUrl ? rectifiedUrl : cachedRectifiedUrl,
  );
  const activeFloss = $derived(flosses.find((floss) => floss.id === activeFlossId) ?? null);
  const imageAssignments = $derived(
    selectedImage ? assignments.filter((assignment) => assignment.imageId === selectedImage.id) : [],
  );
  const activeAssignment = $derived(
    activeFloss
      ? imageAssignments.find((assignment) => assignment.flossId === activeFloss.id)
      : undefined,
  );
  const referenceCell = $derived(activeAssignment?.cells[0] ?? null);
  const candidateList = $derived.by<SymbolCandidate[]>(() => {
    if (!cellFeatures || !referenceCell || !activeFloss) return [];
    const excluded = new Set<string>();
    for (const assignment of imageAssignments) {
      for (const cell of assignment.cells) excluded.add(gridCellKey(cell));
      if (assignment.flossId === activeFloss.id) {
        for (const cell of assignment.dismissedCandidates) excluded.add(gridCellKey(cell));
      }
    }
    return findSymbolCandidates(cellFeatures, referenceCell, symbolThreshold, excluded);
  });
  const candidateCells = $derived(
    candidateList.map((candidate) => ({ row: candidate.row, column: candidate.column })),
  );

  $effect(() => {
    thresholdPercent = Math.round(symbolThreshold * 100);
  });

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
        console.error('Failed to load tracing image', image.id, error);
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
        console.error('Failed to straighten tracing image', currentGrid.imageId, error);
        if (!cancelled) {
          rectifyError = 'Bild konnte nicht begradigt werden.';
          rectifying = false;
        }
      });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const url = displayedRectifiedUrl;
    const currentGrid = grid;
    if (!url || !currentGrid) {
      cellFeatures = null;
      analysisCanvas = null;
      analysisError = null;
      analysisLoading = false;
      return;
    }

    let cancelled = false;
    analysisLoading = true;
    analysisError = null;
    analyzeRectifiedImage(url, currentGrid.rows, currentGrid.columns)
      .then((analysis) => {
        if (cancelled) return;
        analysisCanvas = analysis.canvas;
        cellFeatures = analysis.features;
        analysisLoading = false;
      })
      .catch((error) => {
        console.error('Failed to analyze symbols', currentGrid.imageId, error);
        if (!cancelled) {
          cellFeatures = null;
          analysisCanvas = null;
          analysisError = 'Symbole konnten nicht analysiert werden.';
          analysisLoading = false;
        }
      });
    return () => {
      cancelled = true;
    };
  });

  function handleImageSelect(event: Event): void {
    selectedImageId = (event.currentTarget as HTMLSelectElement).value;
    dismissMode = false;
  }

  function handleThresholdInput(event: Event): void {
    thresholdPercent = Number((event.currentTarget as HTMLInputElement).value);
  }

  function handleThresholdChange(event: Event): void {
    const percent = Number((event.currentTarget as HTMLInputElement).value);
    onSetSymbolThreshold(percent / 100);
  }

  function createIcon(cell: GridCellRef): string | undefined {
    if (!analysisCanvas || !grid) return undefined;
    return createCellIconDataUrl(analysisCanvas, grid.rows, grid.columns, cell);
  }

  function handleCellClick(cell: GridCellRef, event: MouseEvent | PointerEvent): void {
    if (!selectedImage || !grid) return;
    const clickedKey = gridCellKey(cell);
    const isCandidate = candidateList.some(
      (candidate) => gridCellKey(candidate) === clickedKey,
    );
    const shouldDismiss = isCandidate && (dismissMode || event.shiftKey);

    if (shouldDismiss) {
      if (activeFloss) onDismissCandidates(selectedImage.id, activeFloss.id, [cell]);
      return;
    }

    if (!activeFloss) {
      const newFloss = createFloss();
      onAssignCells({
        imageId: selectedImage.id,
        flossId: newFloss.id,
        cells: [cell],
        symbolIcon: createIcon(cell),
        newFloss,
      });
      return;
    }

    const symbolIcon = activeFloss.symbolIcon ? undefined : createIcon(cell);
    onAssignCells({
      imageId: selectedImage.id,
      flossId: activeFloss.id,
      cells: [cell],
      symbolIcon,
    });
  }

  function handleAcceptAll(): void {
    if (!selectedImage || !activeFloss || candidateCells.length === 0) return;
    onAssignCells({
      imageId: selectedImage.id,
      flossId: activeFloss.id,
      cells: candidateCells,
    });
  }
</script>

<div class="chart-overlay-viewer assignment-viewer">
  {#if chartImages.length === 0}
    <p class="empty-hint">Für die Zuordnung wird zuerst ein Chart-Bild benötigt.</p>
  {:else}
    <div class="assignment-controls">
      <label class="field-label image-field">
        Chart-Bild
        <select class="input" value={selectedImage?.id ?? ''} onchange={handleImageSelect}>
          {#each chartImages as image (image.id)}
            <option value={image.id}>{image.fileName}</option>
          {/each}
        </select>
      </label>

      <label class="field-label threshold-field">
        Erkennungsschwelle
        <span class="threshold-input">
          <input
            class="input"
            type="range"
            min="0"
            max="100"
            step="1"
            value={thresholdPercent}
            oninput={handleThresholdInput}
            onchange={handleThresholdChange}
          />
          <span class="threshold-value">{thresholdPercent} %</span>
        </span>
      </label>

      <div class="assignment-active">
        {#if activeFloss}
          Aktiver Faden:
          <strong>
            {getStitchTypeLabel(activeFloss.stitchType)} · {getFlossBrandLabel(activeFloss.brand)}{activeFloss.number
              ? ` · ${activeFloss.number}`
              : ''}
          </strong>
        {:else}
          Noch kein Faden ausgewählt – Klick auf ein Kästchen legt einen neuen Faden an.
        {/if}
      </div>
    </div>

    <div class="assignment-hint-row">
      <p class="assignment-hint">
        Kästchen anklicken, um es dem aktiven Faden zuzuordnen. Gestrichelte Kandidaten werden
        per Klick übernommen; mit aktivem Verwerfen-Modus oder Shift-Klick werden sie abgelehnt.
      </p>
      {#if activeFloss && candidateList.length > 0}
        <div class="candidate-actions">
          <span class="candidate-count">{candidateList.length} Kandidaten</span>
          <button class="button button-small" type="button" onclick={handleAcceptAll}>
            <Icon name="check" />
            Alle übernehmen
          </button>
          <button
            class={dismissMode ? 'button button-small active-toggle' : 'button button-small'}
            type="button"
            aria-pressed={dismissMode}
            onclick={() => (dismissMode = !dismissMode)}
            title="Kandidaten im Bild anklicken, um sie zu verwerfen"
          >
            <Icon name="close" />
            Verwerfen
          </button>
        </div>
      {/if}
    </div>

    {#if imageLoading}
      <p class="status-text">Bild wird geladen …</p>
    {:else if imageError}
      <p class="error" role="alert">{imageError}</p>
    {:else if imageUrl && selectedImage}
      {#if grid && isGridComplete(grid.corners)}
        {#if rectifyError}
          <p class="error" role="alert">{rectifyError}</p>
        {:else if rectifying || !displayedRectifiedUrl}
          <p class="status-text">Bild wird begradigt …</p>
        {:else if analysisError}
          <p class="error" role="alert">{analysisError}</p>
        {:else if analysisLoading}
          <p class="status-text">Symbole werden analysiert …</p>
        {:else}
          <GriddingCanvas
            src={displayedRectifiedUrl}
            fileName={selectedImage.fileName}
            grid={createStraightenedGrid(grid)}
            readOnly
            assignmentRows={grid.rows}
            assignmentColumns={grid.columns}
            assignedCells={activeAssignment?.cells ?? []}
            {candidateCells}
            onCellClick={handleCellClick}
          />
        {/if}
      {:else}
        <p class="status-text">
          Für die Zuordnung wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.
        </p>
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

  .assignment-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.75rem;
    padding: 0.85rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }

  .image-field {
    flex: 1 1 14rem;
    min-width: 0;
  }

  .threshold-field {
    flex: 0 1 16rem;
  }

  .threshold-input {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .threshold-input input[type='range'] {
    flex: 1;
    padding: 0;
  }

  .threshold-value {
    min-width: 3.1rem;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .assignment-active {
    flex: 1 1 16rem;
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .assignment-active strong {
    color: var(--color-text);
  }

  .assignment-hint-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .assignment-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .candidate-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .candidate-count {
    color: var(--color-text-muted);
    font-size: 0.88rem;
    font-weight: 600;
  }

  .empty-hint,
  .status-text {
    margin: 0;
    color: var(--color-text-muted);
  }
</style>
