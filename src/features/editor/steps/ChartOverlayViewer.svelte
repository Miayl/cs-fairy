<script lang="ts">
  import {
    createStraightenedGrid,
    type ImageGrid,
    isGridComplete,
  } from '../../../domain/gridding/model';
  import {
    cellPartFromCornerPoint,
    type Floss,
    type FlossAssignment,
    type GridCellRef,
    getImageDisplayName,
    gridCellBaseKey,
    gridCellKey,
    type ImageMarking,
    type ParkedFloss,
    type ProjectImage,
  } from '../../../domain/project/model';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import StepHeader from '../../../ui/StepHeader.svelte';
  import ActiveFlossBadge from '../ActiveFlossBadge.svelte';
  import ActiveFlossPicker from '../ActiveFlossPicker.svelte';
  import ChartColorSetting from '../ChartColorSetting.svelte';
  import { createChartImageView } from '../chart-image-view.svelte.ts';
  import GriddingCanvas from './GriddingCanvas.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    flosses: Floss[];
    assignments: FlossAssignment[];
    markings: ImageMarking[];
    parkedFlosses: ParkedFloss[];
    parkingAutoAdvance: boolean;
    activeFlossId: string | null;
    coloredCharts: boolean;
    coloredChartsManual?: boolean;
    onSetColoredCharts?: (colored: boolean) => void;
    onResetColoredCharts?: () => Promise<void> | void;
    repository: ProjectRepository;
    onToggleMarkedCell: (imageId: string, cell: GridCellRef) => void;
    onMarkCells: (imageId: string, cells: GridCellRef[]) => void;
    onUnmarkCells: (imageId: string, cells: GridCellRef[]) => void;
    onToggleParkedCell: (imageId: string, flossId: string, cell: GridCellRef) => void;
    onSetParkingAutoAdvance: (enabled: boolean) => void;
    onActivateFloss?: (flossId: string) => void;
    onSelectedImageChange?: (imageId: string | null) => void;
    onOpenImages?: () => void;
    onOpenGridding?: () => void;
    selectionStorageKey: string;
  }

  let {
    images,
    grids,
    flosses,
    assignments,
    markings,
    parkedFlosses,
    parkingAutoAdvance,
    activeFlossId,
    coloredCharts,
    coloredChartsManual = false,
    onSetColoredCharts,
    onResetColoredCharts,
    repository,
    onToggleMarkedCell,
    onMarkCells,
    onUnmarkCells,
    onToggleParkedCell,
    onSetParkingAutoAdvance,
    onActivateFloss,
    onSelectedImageChange,
    onOpenImages,
    onOpenGridding,
    selectionStorageKey,
  }: Props = $props();

  const view = createChartImageView(
    () => images,
    () => grids,
    () => repository,
    {
      imageLogLabel: 'grid image',
      rectificationLogLabel: 'overlay image',
      // Marking always uses the straightened chart image once the grid is
      // complete, just like Assignment, so cell overlays stay aligned.
      requireStraighteningEnabled: false,
      getSelectionStorageKey: () => selectionStorageKey,
    },
  );

  let toolMode = $state<'toggle' | 'area' | 'erase'>('toggle');
  let splitMode = $state(false);
  let parkMode = $state(false);
  let toolbarHeight = $state(0);
  let sweepCells = $state<GridCellRef[]>([]);
  let sweepKeys = new Set<string>();
  let sweepBaseKeys = new Set<string>();
  let sweepImageId: string | null = null;
  let sweepMode: 'area' | 'erase' | null = null;
  let lastSweepCell: GridCellRef | null = null;

  const selectedGrid = $derived(view.grid);
  const activeFloss = $derived(
    flosses.find((floss) => floss.id === activeFlossId) ?? null,
  );
  const gridComplete = $derived(!!selectedGrid && isGridComplete(selectedGrid.corners));
  const detailSource = $derived(
    view.sourceBlob && selectedGrid && isGridComplete(selectedGrid.corners)
      ? { blob: view.sourceBlob, grid: selectedGrid, rotation: view.imageRotation }
      : null,
  );
  const currentMarkingCells = $derived(
    view.selectedImage
      ? (markings.find((marking) => marking.imageId === view.selectedImage?.id)?.cells ?? [])
      : [],
  );
  const baseMarkedCellMap = $derived.by(() => {
    const map = new Map<string, GridCellRef>();
    for (const cell of currentMarkingCells) map.set(gridCellKey(cell), cell);
    return map;
  });
  const displayedMarkedCells = $derived.by(() => {
    const sweepLength = sweepCells.length;
    if (sweepMode === null && sweepLength === 0) return currentMarkingCells;
    const merged = new Map(baseMarkedCellMap);
    if (sweepMode === 'erase') {
      for (const [key, cell] of merged) {
        if (sweepBaseKeys.has(gridCellBaseKey(cell))) merged.delete(key);
      }
    } else if (sweepMode === 'area') {
      for (const [key, cell] of merged) {
        if (cell.part && sweepBaseKeys.has(gridCellBaseKey(cell))) merged.delete(key);
      }
      for (const cell of sweepCells) merged.set(gridCellKey(cell), cell);
    }
    return [...merged.values()];
  });
  const markedCellCount = $derived(
    new Set(currentMarkingCells.map((cell) => gridCellBaseKey(cell))).size,
  );
  const highlightedCells = $derived.by(() => {
    const image = view.selectedImage;
    if (!image || !activeFlossId) return [];
    return (
      assignments.find(
        (assignment) => assignment.imageId === image.id && assignment.flossId === activeFlossId,
      )?.cells ?? []
    );
  });
  const selectedParkedFlosses = $derived.by(() => {
    const image = view.selectedImage;
    if (!image) return [];
    return parkedFlosses.filter((parked) => parked.imageId === image.id);
  });
  const parkedCells = $derived(selectedParkedFlosses.map((parked) => parked.cell));

  $effect(() => {
    onSelectedImageChange?.(view.selectedImage?.id ?? null);
  });

  $effect(() => {
    if (!activeFloss) parkMode = false;
  });

  function clearSweep(): void {
    sweepCells = [];
    sweepKeys = new Set();
    sweepBaseKeys = new Set();
    sweepImageId = null;
    sweepMode = null;
    lastSweepCell = null;
  }

  function handleImageSelect(event: Event): void {
    clearSweep();
    view.selectImage(event);
  }

  function toggleTool(mode: 'area' | 'erase'): void {
    clearSweep();
    splitMode = false;
    parkMode = false;
    toolMode = toolMode === mode ? 'toggle' : mode;
  }

  function toggleSplitMode(): void {
    clearSweep();
    parkMode = false;
    splitMode = !splitMode;
    if (splitMode) toolMode = 'toggle';
  }

  function toggleParkMode(): void {
    if (!activeFloss) return;
    clearSweep();
    splitMode = false;
    toolMode = 'toggle';
    parkMode = !parkMode;
  }

  function markingCellAt(
    cell: GridCellRef,
    localPoint: { x: number; y: number },
  ): GridCellRef {
    return splitMode
      ? {
          row: cell.row,
          column: cell.column,
          part: cellPartFromCornerPoint(localPoint.x, localPoint.y),
        }
      : { row: cell.row, column: cell.column };
  }

  function handleCellClick(
    cell: GridCellRef,
    _event?: MouseEvent | PointerEvent,
    localPoint: { x: number; y: number } = { x: 0.5, y: 0.5 },
  ): void {
    const image = view.selectedImage;
    if (!image || !selectedGrid) return;
    if (parkMode) {
      if (!activeFloss) return;
      onToggleParkedCell(image.id, activeFloss.id, { row: cell.row, column: cell.column });
      return;
    }
    onToggleMarkedCell(image.id, markingCellAt(cell, localPoint));
  }

  function handleCellRightClick(
    cell: GridCellRef,
    _event?: MouseEvent | PointerEvent,
    localPoint: { x: number; y: number } = { x: 0.5, y: 0.5 },
  ): void {
    if (parkMode) return;
    const image = view.selectedImage;
    if (!image || !selectedGrid) return;
    onUnmarkCells(image.id, [markingCellAt(cell, localPoint)]);
  }

  function appendSweepCells(cells: readonly GridCellRef[]): void {
    const additions: GridCellRef[] = [];
    for (const cell of cells) {
      const normalized: GridCellRef = { row: cell.row, column: cell.column };
      const key = gridCellKey(normalized);
      if (sweepKeys.has(key)) continue;
      sweepKeys.add(key);
      sweepBaseKeys.add(gridCellBaseKey(normalized));
      additions.push(normalized);
    }
    for (const cell of additions) sweepCells.push(cell);
  }

  function cellsAlongLine(from: GridCellRef, to: GridCellRef): GridCellRef[] {
    const cells: GridCellRef[] = [];
    let column = from.column;
    let row = from.row;
    const deltaColumn = Math.abs(to.column - column);
    const stepColumn = column < to.column ? 1 : -1;
    const deltaRow = -Math.abs(to.row - row);
    const stepRow = row < to.row ? 1 : -1;
    let error = deltaColumn + deltaRow;
    while (true) {
      cells.push({ row, column });
      if (column === to.column && row === to.row) break;
      const doubled = 2 * error;
      if (doubled >= deltaRow) {
        error += deltaRow;
        column += stepColumn;
      }
      if (doubled <= deltaColumn) {
        error += deltaColumn;
        row += stepRow;
      }
    }
    return cells;
  }

  function handleSweepStart(cell: GridCellRef): void {
    const image = view.selectedImage;
    if (!image || !selectedGrid) return;
    clearSweep();
    sweepImageId = image.id;
    sweepMode = toolMode === 'erase' ? 'erase' : 'area';
    const start: GridCellRef = { row: cell.row, column: cell.column };
    lastSweepCell = start;
    appendSweepCells([start]);
  }

  function handleSweepMove(cell: GridCellRef): void {
    if (!sweepImageId) return;
    const target: GridCellRef = { row: cell.row, column: cell.column };
    const from = lastSweepCell ?? target;
    appendSweepCells(cellsAlongLine(from, target));
    lastSweepCell = target;
  }

  function handleSweepEnd(): void {
    const imageId = sweepImageId;
    const cells = sweepCells;
    const mode = sweepMode;
    clearSweep();
    if (!imageId || cells.length === 0) return;
    if (mode === 'erase') onUnmarkCells(imageId, cells);
    else onMarkCells(imageId, cells);
  }
</script>

{#snippet markingCanvas(
  src: string,
  fileName: string,
  canvasGrid: ImageGrid,
  rows: number,
  columns: number,
)}
  <GriddingCanvas
    {src}
    {fileName}
    grid={canvasGrid}
    {detailSource}
    readOnly
    assignmentRows={rows}
    assignmentColumns={columns}
    {coloredCharts}
    markedCells={displayedMarkedCells}
    highlightedCells={highlightedCells}
    parkedCells={parkedCells}
    onCellClick={toolMode === 'toggle' || parkMode ? handleCellClick : undefined}
    onCellRightClick={parkMode ? undefined : handleCellRightClick}
    onCellSweepStart={toolMode === 'toggle' || parkMode ? undefined : handleSweepStart}
    onCellSweepMove={toolMode === 'toggle' || parkMode ? undefined : handleSweepMove}
    onCellSweepEnd={toolMode === 'toggle' || parkMode ? undefined : handleSweepEnd}
  />
{/snippet}

<div class="chart-overlay-viewer" style={`--sticky-toolbar-height: ${toolbarHeight}px`}>
  <StepHeader
    headingId="marking-heading"
    title={t('Markieren')}
    hint={t('Fertige Kästchen markieren, 3/4-Stiche setzen und den Fortschritt im Blick behalten.')}
  />

  {#if view.chartImages.length === 0}
    <div class="empty-actions">
      <p class="empty-hint">{t('Für das Markieren wird zuerst eine Stickvorlage benötigt.')}</p>
      {#if onOpenImages}
        <button class="button button-primary button-small" type="button" onclick={onOpenImages}>
          {t('Zu den Bildern')}
        </button>
      {/if}
    </div>
  {:else}
    <div class="marking-toolbar" bind:offsetHeight={toolbarHeight}>
      <label class="field-label image-field">
        {t('Stickvorlage')}
        <select class="input" value={view.selectedImage?.id ?? ''} onchange={handleImageSelect}>
          {#each view.chartImages as image (image.id)}
            <option value={image.id}>{getImageDisplayName(image)}</option>
          {/each}
        </select>
      </label>

      <div class="marking-controls">
        <button
          class={splitMode ? 'button button-small active-toggle' : 'button button-small'}
          type="button"
          onclick={toggleSplitMode}
          aria-pressed={splitMode}
          title={t('3/4-Stiche als geteilte Dreiecke an der angeklickten Kästchenecke markieren')}
        >
          <Icon name="split-cell" />
          {t('3/4-Stich')}
        </button>
        <button
          class={parkMode ? 'button button-small active-toggle' : 'button button-small'}
          type="button"
          onclick={toggleParkMode}
          aria-pressed={parkMode}
          disabled={!activeFloss}
          title={activeFloss
            ? t('Parkmodus: ein unmarkiertes Kästchen des aktiven Garns oder ein unzugeordnetes Kästchen antippen, um es zu parken oder den Parkplatz aufzuheben')
            : t('Zum Parken zuerst ein Garn auswählen')}
        >
          <Icon name="pin" />
          {t('Parken')}
        </button>
        <button
          class={toolMode === 'area' ? 'button button-small active-toggle' : 'button button-small'}
          type="button"
          onclick={() => toggleTool('area')}
          aria-pressed={toolMode === 'area'}
          title={t('Flächenmodus: mit gedrückter Maustaste über Kästchen ziehen, um sie als fertig zu markieren')}
        >
          <Icon name="pencil" />
          {t('Flächenmodus')}
        </button>
        <button
          class={toolMode === 'erase' ? 'button button-small active-toggle' : 'button button-small'}
          type="button"
          onclick={() => toggleTool('erase')}
          aria-pressed={toolMode === 'erase'}
          title={t('Markierungen entfernen: Kästchen anklicken oder mit gedrückter Maustaste überstreichen; Rechtsklick entfernt eine Markierung')}
        >
          <Icon name="minus" />
          {t('Markierung entfernen')}
        </button>
      </div>

      <div class="marking-status-row">
        {#if selectedGrid && gridComplete}
          <span class="marking-count" role="status" aria-live="polite">
            {t('{marked} von {total} Kästchen markiert', {
              marked: markedCellCount,
              total: selectedGrid.rows * selectedGrid.columns,
            })}
          </span>
        {/if}
        <div class="marking-active">
          {#if activeFloss}
            <span class="marking-active-floss">
              <ActiveFlossBadge floss={activeFloss} />
            </span>
          {:else}
            <span class="marking-active-floss muted">{t('Kein Garn aktiv')}</span>
          {/if}
          {#if onActivateFloss}
            <ActiveFlossPicker {flosses} {activeFlossId} onSelect={onActivateFloss} />
          {/if}
        </div>
      </div>

      <div class="toolbar-meta">
        <details class="toolbar-options">
          <summary>{t('Optionen')}</summary>
          <div class="toolbar-options-body">
            {#if onSetColoredCharts}
              <ChartColorSetting
                variant="compact"
                {coloredCharts}
                manual={coloredChartsManual}
                hasImages={images.some((image) => image.kind === 'chart')}
                {onSetColoredCharts}
                {onResetColoredCharts}
              />
            {/if}
            <label
              class="parking-advance-toggle"
              title={t('Geparktes Garn nach dem Markieren automatisch zur nächsten freien Zelle desselben Garns weiterrücken')}
            >
              <input
                type="checkbox"
                checked={parkingAutoAdvance}
                onchange={(event) => onSetParkingAutoAdvance(event.currentTarget.checked)}
              />
              {t('Geparktes Garn automatisch weiterrücken')}
            </label>
          </div>
        </details>
        <details class="toolbar-help">
          <summary>{t('Hinweis')}</summary>
          <p class="marking-hint">
            {#if parkMode}
              {t('Im Parkmodus ein unmarkiertes Kästchen des aktiven Garns oder ein unzugeordnetes Kästchen antippen, um es zu parken oder den Parkplatz aufzuheben.')}
            {:else if splitMode}
              {t('In die Ecke des Kästchens klicken (z. B. oben links), um das Dreieck an dieser Ecke als fertig zu markieren oder die Markierung aufzuheben. Rechtsklick entfernt ein markiertes Dreieck.')}
            {:else if toolMode === 'area'}
              {t('Mit gedrückter Maustaste über die Kästchen ziehen, um sie als fertig zu markieren.')}
            {:else if toolMode === 'erase'}
              {t('Kästchen anklicken oder mit gedrückter Maustaste überstreichen, um Markierungen zu entfernen. Rechtsklick entfernt eine Markierung.')}
            {:else}
              {t('Kästchen anklicken, um sie als fertig zu markieren oder die Markierung aufzuheben. Rechtsklick entfernt eine Markierung.')}
            {/if}
          </p>
        </details>
      </div>

      <div class="marking-legend" aria-label={t('Farblegende')}>
        <span class="legend-item">
          <span class="legend-swatch legend-marked" aria-hidden="true"></span>
          {t('fertig markiert')}
        </span>
        <span class="legend-item">
          <span class="legend-swatch legend-parked" aria-hidden="true"></span>
          {t('geparktes Garn')}
        </span>
        {#if activeFlossId}
          <span class="legend-item">
            <span class="legend-swatch legend-highlighted" aria-hidden="true"></span>
            {t('Kästchen des aktiven Garns')}
          </span>
        {:else}
          <span class="legend-item legend-muted">
            {t('Kein Garn aktiv – Garn auswählen, um Kästchen hervorzuheben')}
          </span>
        {/if}
      </div>
    </div>

    {#if view.imageLoading}
      <p class="status-text">{t('Bild wird geladen …')}</p>
    {:else if view.imageError}
      <p class="error" role="alert" aria-live="assertive">{view.imageError}</p>
    {:else if view.imageUrl && view.selectedImage}
      {#if selectedGrid && gridComplete}
        {#if view.rectifyError}
          <p class="error" role="alert" aria-live="assertive">{view.rectifyError}</p>
        {:else if view.rectifying || !view.displayedRectifiedUrl}
          <p class="status-text">{t('Bild wird begradigt …')}</p>
        {:else}
          {@render markingCanvas(
            view.displayedRectifiedUrl,
            getImageDisplayName(view.selectedImage),
            createStraightenedGrid(selectedGrid),
            selectedGrid.rows,
            selectedGrid.columns,
          )}
        {/if}
      {:else}
        <div class="empty-actions">
          <p class="status-text">
            {t('Für das Markieren wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.')}
          </p>
          {#if onOpenGridding}
            <button class="button button-primary button-small" type="button" onclick={onOpenGridding}>
              {t('Zum Raster')}
            </button>
          {/if}
        </div>
        <GriddingCanvas
          src={view.imageUrl}
          fileName={getImageDisplayName(view.selectedImage)}
          rotation={view.imageRotation}
          grid={selectedGrid}
          readOnly
        />
      {/if}
    {/if}
  {/if}
</div>

<style>
  .chart-overlay-viewer {
    display: grid;
    gap: var(--space-3);
  }

  .marking-toolbar {
    position: sticky;
    top: 0.5rem;
    z-index: 6;
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  /* Keep the image viewport clear of the sticky toolbar: cap its height so
     even maximum page scroll cannot push it underneath. 11rem reserves the
     footer, page padding and toolbar offset. */
  @media (max-width: 1100px), (pointer: coarse) {
    .chart-overlay-viewer :global(.canvas-viewport) {
      --sticky-safe-height: max(
        14rem,
        calc(100dvh - var(--sticky-toolbar-height, 0px) - 11rem)
      );
      height: min(70dvh, 44rem, var(--sticky-safe-height));
      min-height: min(22rem, var(--sticky-safe-height));
    }
  }

  .marking-status-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.9rem;
    min-width: 0;
  }

  .marking-active {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.65rem;
    min-width: 0;
  }

  .marking-active-floss {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.3;
  }

  .marking-active-floss.muted {
    font-style: italic;
  }

  .toolbar-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.35rem 0.8rem;
    min-width: 0;
  }

  .toolbar-options {
    font-size: var(--font-size-sm);
  }

  .toolbar-options summary {
    width: fit-content;
    cursor: pointer;
    color: var(--color-text-muted);
    font-weight: 600;
    user-select: none;
  }

  .toolbar-options[open] summary {
    margin-bottom: 0.3rem;
    color: var(--color-text);
  }

  .toolbar-options-body {
    display: grid;
    gap: var(--space-3);
    max-width: 20rem;
  }

  .parking-advance-toggle {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.35;
    cursor: pointer;
  }

  .parking-advance-toggle input {
    width: 1.05rem;
    height: 1.05rem;
    flex: 0 0 auto;
    margin: 0;
    accent-color: var(--color-accent);
    cursor: pointer;
  }

  .toolbar-help {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .toolbar-help summary {
    width: fit-content;
    cursor: pointer;
    color: var(--color-text-muted);
    font-weight: 600;
    user-select: none;
  }

  .toolbar-help[open] summary {
    margin-bottom: 0.3rem;
    color: var(--color-text);
  }

  .toolbar-help .marking-hint {
    margin: 0;
  }

  .image-field {
    max-width: 22rem;
  }

  .marking-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }

  .marking-count {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .marking-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .marking-legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .legend-swatch {
    width: 0.9rem;
    height: 0.9rem;
    border-radius: 0.2rem;
  }

  .legend-marked {
    border: 1px solid #0072b2;
    background: repeating-linear-gradient(
      45deg,
      rgb(0 114 178 / 32%) 0 2px,
      rgb(0 114 178 / 12%) 2px 4px
    );
  }

  .legend-highlighted {
    border: 2px dashed #d55e00;
    background: rgb(213 94 0 / 30%);
  }

  .legend-parked {
    width: 0.72rem;
    height: 0.72rem;
    margin: 0.09rem;
    border: 1px solid #003b2c;
    border-radius: 0;
    background: #009e73;
    transform: rotate(45deg);
  }

  .legend-muted {
    font-style: italic;
  }

  .empty-actions {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }

  .empty-hint,
  .status-text {
    margin: 0;
    color: var(--color-text-muted);
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .marking-status-row {
      display: grid;
      gap: 0.35rem;
    }

    .marking-active {
      width: 100%;
    }

    .toolbar-options summary,
    .toolbar-help summary {
      display: flex;
      align-items: center;
      min-height: 2.75rem;
    }

    .parking-advance-toggle {
      min-height: 2.75rem;
    }
  }
</style>
