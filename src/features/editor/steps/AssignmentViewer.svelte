<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import {
    type ImageGrid,
    createStraightenedGrid,
    isGridComplete,
  } from '../../../domain/gridding/model';
  import {
    CELL_PARTS,
    type CellPart,
    cellPartFromCornerPoint,
    createFloss,
    type Floss,
    type FlossAssignment,
    type GridCellRef,
    getFlossBrandLabel,
    getImageDisplayName,
    getStitchTypeLabel,
    gridCellKey,
    gridCellRefsConflict,
    isPointInCellPart,
  } from '../../../domain/project/model';
  import {
    countUnassignedCells,
    getUnassignedCells,
  } from '../../../domain/project/assignment';
  import {
    analyzeRectifiedImage,
    createCellIconDataUrl,
    findSymbolCandidatesForReferences,
    type CellFeatureSet,
    type SymbolCandidate,
  } from '../../../lib/image/symbol-recognition';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import { captureFocus, restoreFocus } from '../../../ui/focus-return';
  import StepHeader from '../../../ui/StepHeader.svelte';
  import ActiveFlossBadge from '../ActiveFlossBadge.svelte';
  import { createChartImageView } from '../chart-image-view.svelte.ts';
  import ActiveFlossPicker from '../ActiveFlossPicker.svelte';
  import ChartColorSetting from '../ChartColorSetting.svelte';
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
    coloredCharts: boolean;
    coloredChartsManual?: boolean;
    onSetColoredCharts?: (colored: boolean) => void;
    onResetColoredCharts?: () => Promise<void> | void;
    repository: ProjectRepository;
    onAssignCells: (input: AssignCellsInput) => void;
    onRemoveCells: (
      imageId: string,
      flossId: string,
      cells: GridCellRef[],
    ) => void;
    onResolveCandidates: (
      imageId: string,
      flossId: string,
      acceptedCells: GridCellRef[],
      dismissedCells: GridCellRef[],
    ) => void;
    onSetSymbolThreshold: (threshold: number) => void;
    onActivateFloss: (flossId: string) => void;
    onContinue?: () => void;
    onOpenImages?: () => void;
    onOpenGridding?: () => void;
    selectionStorageKey: string;
  }

  let {
    images,
    grids,
    flosses,
    assignments,
    activeFlossId,
    symbolThreshold,
    coloredCharts,
    coloredChartsManual = false,
    onSetColoredCharts,
    onResetColoredCharts,
    repository,
    onAssignCells,
    onRemoveCells,
    onResolveCandidates,
    onSetSymbolThreshold,
    onActivateFloss,
    onContinue,
    onOpenImages,
    onOpenGridding,
    selectionStorageKey,
  }: Props = $props();

  const CELL_PART_LABELS: Record<CellPart, string> = {
    topLeft: 'oben links',
    topRight: 'oben rechts',
    bottomLeft: 'unten links',
    bottomRight: 'unten rechts',
  };

  const CELL_PART_CLIP_PATHS: Record<CellPart, string> = {
    topLeft: 'polygon(0 0, 100% 0, 0 100%)',
    topRight: 'polygon(0 0, 100% 0, 100% 100%)',
    bottomLeft: 'polygon(0 0, 0 100%, 100% 100%)',
    bottomRight: 'polygon(100% 0, 0 100%, 100% 100%)',
  };

  function copyCellRef(cell: GridCellRef): GridCellRef {
    return cell.part
      ? { row: cell.row, column: cell.column, part: cell.part }
      : { row: cell.row, column: cell.column };
  }

  function findCellTarget(
    cells: readonly GridCellRef[],
    row: number,
    column: number,
    localPoint: { x: number; y: number },
  ): GridCellRef | undefined {
    let matchingPart: GridCellRef | undefined;
    for (const candidate of cells) {
      if (candidate.row !== row || candidate.column !== column) continue;
      if (!candidate.part) return candidate;
      if (
        !matchingPart &&
        isPointInCellPart(candidate.part, localPoint.x, localPoint.y)
      ) {
        matchingPart = candidate;
      }
    }
    return matchingPart;
  }

  function addAllCellKeys(excluded: Set<string>, cell: GridCellRef): void {
    const base = { row: cell.row, column: cell.column };
    excluded.add(gridCellKey(base));
    for (const part of CELL_PARTS) excluded.add(gridCellKey({ ...base, part }));
  }

  function addConflictingCellKeys(excluded: Set<string>, cell: GridCellRef): void {
    const base = { row: cell.row, column: cell.column };
    excluded.add(gridCellKey(base));
    for (const part of CELL_PARTS) {
      const candidate = { ...base, part };
      if (gridCellRefsConflict(candidate, cell)) excluded.add(gridCellKey(candidate));
    }
  }

  let cellFeatures = $state.raw<CellFeatureSet | null>(null);
  let analysisLoading = $state(false);
  let analysisError = $state<string | null>(null);
  let analysisCanvas: HTMLCanvasElement | null = null;
  let analysisRunId = 0;
  let analyzedAnalysisKey: string | null = null;
  let pendingAnalysisKey: string | null = null;
  onDestroy(() => {
    analysisRunId += 1;
  });
  let removeMode = $state(false);
  let splitMode = $state(false);
  let toolbarHeight = $state(0);
  let highlightUnassigned = $state(false);
  let thresholdPercent = $state(80);
  let candidateDialog = $state<HTMLDialogElement>();
  let candidateDialogOpen = $state(false);
  let candidateReturnFocus: HTMLElement | null = null;
  let acceptCandidatesButton = $state<HTMLButtonElement>();
  let markedCandidates = $state.raw<Set<string>>(new Set());

  const chartView = createChartImageView(
    () => images,
    () => grids,
    () => repository,
    {
      imageLogLabel: 'tracing image',
      rectificationLogLabel: 'tracing image',
      requireStraighteningEnabled: false,
      getSelectionStorageKey: () => selectionStorageKey,
    },
  );
  const chartImages = $derived(chartView.chartImages);
  const selectedImage = $derived(chartView.selectedImage);
  const grid = $derived(chartView.grid);
  const detailSource = $derived(
    chartView.sourceBlob && grid && isGridComplete(grid.corners)
      ? { blob: chartView.sourceBlob, grid, rotation: chartView.imageRotation }
      : null,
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
  const activeCells = $derived(activeAssignment?.cells ?? []);
  const otherAssignedCells = $derived(
    imageAssignments
      .filter((assignment) => assignment.flossId !== activeFloss?.id)
      .flatMap((assignment) => assignment.cells),
  );
  const totalCells = $derived(grid ? grid.rows * grid.columns : 0);
  const unassignedCount = $derived(
    grid && isGridComplete(grid.corners)
      ? countUnassignedCells(imageAssignments, grid.rows, grid.columns)
      : 0,
  );
  const unassignedCells = $derived(
    highlightUnassigned &&
      unassignedCount > 0 &&
      grid &&
      isGridComplete(grid.corners)
      ? getUnassignedCells(imageAssignments, grid.rows, grid.columns)
      : [],
  );
  const showUnassignedHighlight = $derived(highlightUnassigned && unassignedCount > 0);
  const recognitionReferences = $derived.by<GridCellRef[]>(() => {
    if (!activeAssignment) return [];
    if (activeAssignment.referenceCells.length > 0) return activeAssignment.referenceCells;
    const firstCell = activeAssignment.cells[0];
    return firstCell ? [copyCellRef(firstCell)] : [];
  });
  const candidateList = $derived.by<SymbolCandidate[]>(() => {
    if (!cellFeatures || recognitionReferences.length === 0 || !activeFloss) return [];
    const excluded = new Set<string>();
    for (const assignment of imageAssignments) {
      if (assignment.flossId === activeFloss.id) {
        for (const cell of assignment.cells) addAllCellKeys(excluded, cell);
        for (const cell of assignment.dismissedCandidates) {
          if (cell.part) excluded.add(gridCellKey(cell));
          else addAllCellKeys(excluded, cell);
        }
      } else {
        for (const cell of assignment.cells) addConflictingCellKeys(excluded, cell);
      }
    }
    return findSymbolCandidatesForReferences(
      cellFeatures,
      recognitionReferences,
      symbolThreshold,
      excluded,
      coloredCharts,
    );
  });
  const candidateCells = $derived(candidateList.map((candidate) => copyCellRef(candidate)));
  const markedCandidateCount = $derived(markedCandidates.size);
  const remainingCandidateCount = $derived(
    Math.max(0, candidateList.length - markedCandidateCount),
  );
  const candidateAcceptLabel = $derived(
    markedCandidateCount > 0
      ? t('Restliche übernehmen ({count})', { count: remainingCandidateCount })
      : t('Alle übernehmen ({count})', { count: candidateList.length }),
  );
  const candidateItems = $derived(
    candidateList.map((candidate) => {
      const cell = copyCellRef(candidate);
      const key = gridCellKey(cell);
      return { ...candidate, cell, key };
    }),
  );
  const candidateEvaluationReady = $derived(
    Boolean(activeFloss) &&
      recognitionReferences.length > 0 &&
      cellFeatures !== null &&
      !analysisLoading &&
      !analysisError,
  );
  let autoOpenCandidates = $state(false);

  $effect(() => {
    if (!autoOpenCandidates || !candidateEvaluationReady) return;
    autoOpenCandidates = false;
    const candidates = candidateList;
    if (candidates.length === 0) return;
    showCandidateDialog();
  });

  $effect(() => {
    thresholdPercent = Math.round(symbolThreshold * 100);
  });

  let removeModeFlossId: string | null = null;
  $effect(() => {
    if (activeFlossId !== removeModeFlossId) {
      removeModeFlossId = activeFlossId;
      removeMode = false;
    }
    if (activeCells.length === 0) removeMode = false;
  });

  $effect(() => {
    const url = chartView.displayedRectifiedUrl;
    const currentGrid = grid;
    const imageId = currentGrid?.imageId ?? '';
    const rows = currentGrid?.rows ?? 0;
    const columns = currentGrid?.columns ?? 0;
    const includeColor = coloredCharts;
    if (!url || !imageId || rows <= 0 || columns <= 0) {
      analysisRunId += 1;
      analyzedAnalysisKey = null;
      pendingAnalysisKey = null;
      cellFeatures = null;
      analysisCanvas = null;
      analysisError = null;
      analysisLoading = false;
      return;
    }
    const analysisKey = `${url}|${imageId}|${rows}|${columns}|${includeColor ? 1 : 0}`;
    if (analysisKey === analyzedAnalysisKey || analysisKey === pendingAnalysisKey) return;

    pendingAnalysisKey = analysisKey;
    const runId = ++analysisRunId;
    cellFeatures = null;
    analysisCanvas = null;
    analysisLoading = true;
    analysisError = null;
    analyzeRectifiedImage(url, rows, columns, includeColor)
      .then((analysis) => {
        if (runId !== analysisRunId) return;
        analysisCanvas = analysis.canvas;
        cellFeatures = analysis.features;
        analysisLoading = false;
        analyzedAnalysisKey = analysisKey;
        pendingAnalysisKey = null;
      })
      .catch((error) => {
        console.error('Failed to analyze symbols', imageId, error);
        if (runId !== analysisRunId) return;
        cellFeatures = null;
        analysisCanvas = null;
        analysisError = t('Symbole konnten nicht analysiert werden.');
        analysisLoading = false;
        analyzedAnalysisKey = null;
        pendingAnalysisKey = null;
      });
  });

  function handleImageSelect(event: Event): void {
    chartView.selectImage(event);
    removeMode = false;
    highlightUnassigned = false;
  }

  function toggleUnassignedHighlight(): void {
    if (unassignedCount === 0) return;
    highlightUnassigned = !highlightUnassigned;
  }

  function toggleRemoveMode(): void {
    removeMode = !removeMode;
    if (removeMode) splitMode = false;
  }

  function toggleSplitMode(): void {
    splitMode = !splitMode;
    if (splitMode) removeMode = false;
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

  function handleCellClick(
    cell: GridCellRef,
    _event?: MouseEvent | PointerEvent,
    localPoint: { x: number; y: number } = { x: 0.5, y: 0.5 },
  ): void {
    if (!selectedImage || !grid) return;
    if (removeMode) {
      if (!activeFloss) return;
      const target = findCellTarget(activeCells, cell.row, cell.column, localPoint);
      if (target) {
        onRemoveCells(selectedImage.id, activeFloss.id, [copyCellRef(target)]);
      }
      return;
    }

    const clickedCell: GridCellRef = splitMode
      ? {
          row: cell.row,
          column: cell.column,
          part: cellPartFromCornerPoint(localPoint.x, localPoint.y),
        }
      : { row: cell.row, column: cell.column };

    if (!activeFloss) {
      for (const assignment of imageAssignments) {
        if (!flosses.some((floss) => floss.id === assignment.flossId)) continue;
        const target = findCellTarget(
          assignment.cells,
          cell.row,
          cell.column,
          localPoint,
        );
        if (!target) continue;
        onActivateFloss(assignment.flossId);
        return;
      }
      const newFloss = createFloss();
      autoOpenCandidates = true;
      onAssignCells({
        imageId: selectedImage.id,
        flossId: newFloss.id,
        cells: [clickedCell],
        symbolIcon: createIcon(clickedCell),
        newFloss,
      });
      return;
    }

    const symbolIcon = activeFloss.symbolIcon ? undefined : createIcon(clickedCell);
    autoOpenCandidates = true;
    onAssignCells({
      imageId: selectedImage.id,
      flossId: activeFloss.id,
      cells: [clickedCell],
      symbolIcon,
    });
  }

  function handleCellRightClick(
    cell: GridCellRef,
    _event?: MouseEvent | PointerEvent,
    localPoint: { x: number; y: number } = { x: 0.5, y: 0.5 },
  ): void {
    if (!selectedImage || !grid) return;
    for (const assignment of imageAssignments) {
      const target = findCellTarget(assignment.cells, cell.row, cell.column, localPoint);
      if (!target) continue;
      onRemoveCells(selectedImage.id, assignment.flossId, [copyCellRef(target)]);
      return;
    }
  }

  function showCandidateDialog(): void {
    if (!candidateDialog || candidateDialog.open) return;
    markedCandidates = new Set();
    candidateReturnFocus = captureFocus();
    candidateDialog.showModal();
    candidateDialogOpen = true;
    const focusAcceptButton = (): void => {
      if (candidateDialog?.open) acceptCandidatesButton?.focus();
    };
    void tick().then(focusAcceptButton);
    requestAnimationFrame(focusAcceptButton);
  }

  $effect(() => {
    if (!candidateDialogOpen || candidateList.length === 0) return;
    const button = acceptCandidatesButton;
    if (!button || button.disabled) return;
    if (document.activeElement !== button) button.focus();
  });

  function openCandidateWindow(): void {
    showCandidateDialog();
  }

  function handleCandidateDialogKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.defaultPrevented || event.repeat || event.isComposing) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof Element) {
      const button = target.closest('button');
      if (
        button &&
        !button.classList.contains('candidate-tile') &&
        !button.classList.contains('candidate-accept-button')
      ) {
        return;
      }
    }
    if (candidateList.length === 0) return;
    event.preventDefault();
    handleAcceptReviewedCandidates();
  }

  function handleCandidateDialogClosed(): void {
    candidateDialogOpen = false;
    markedCandidates = new Set();
    restoreFocus(candidateReturnFocus);
    candidateReturnFocus = null;
  }

  function closeCandidateWindow(): void {
    markedCandidates = new Set();
    if (candidateDialog?.open) {
      candidateDialog.close();
    } else {
      handleCandidateDialogClosed();
    }
  }

  function toggleCandidateMark(candidate: GridCellRef): void {
    const next = new Set(markedCandidates);
    const key = gridCellKey(candidate);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    markedCandidates = next;
  }

  function handleAcceptReviewedCandidates(): void {
    if (!selectedImage || !activeFloss || candidateList.length === 0) return;
    const acceptedCells: GridCellRef[] = [];
    const dismissedCells: GridCellRef[] = [];
    for (const candidate of candidateList) {
      const cell = copyCellRef(candidate);
      if (markedCandidates.has(gridCellKey(cell))) {
        dismissedCells.push(cell);
      } else {
        acceptedCells.push(cell);
      }
    }
    onResolveCandidates(selectedImage.id, activeFloss.id, acceptedCells, dismissedCells);
    closeCandidateWindow();
  }

  function handleDismissAllCandidates(): void {
    if (!selectedImage || !activeFloss || candidateList.length === 0) return;
    onResolveCandidates(
      selectedImage.id,
      activeFloss.id,
      [],
      candidateList.map((candidate) => copyCellRef(candidate)),
    );
    closeCandidateWindow();
  }

  function candidateThumbStyle(candidate: GridCellRef): string {
    if (!grid || !chartView.displayedRectifiedUrl) return '';
    const positionX =
      grid.columns > 1 ? (candidate.column / (grid.columns - 1)) * 100 : 0;
    const positionY = grid.rows > 1 ? (candidate.row / (grid.rows - 1)) * 100 : 0;
    const clipPath = candidate.part
      ? ` clip-path: ${CELL_PART_CLIP_PATHS[candidate.part]};`
      : '';
    return `background-image: url("${chartView.displayedRectifiedUrl}"); background-size: ${grid.columns * 100}% ${grid.rows * 100}%; background-position: ${positionX}% ${positionY}%;${clipPath}`;
  }
</script>

{#snippet thresholdField()}
  <label class="field-label threshold-field">
    {t('Erkennungsschwelle')}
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
{/snippet}

<div
  class="chart-overlay-viewer assignment-viewer"
  style={`--sticky-toolbar-height: ${toolbarHeight}px`}
>
  <StepHeader
    headingId="assignment-heading"
    title={t('Zuordnung')}
    hint={t('Stickvorlage auswählen, Kästchen einem Garn zuordnen und Kandidaten prüfen.')}
  >
    {#snippet actions()}
      {#if grid && isGridComplete(grid.corners) && onContinue}
        <button
          class="button workflow-next-button assignment-next-step"
          type="button"
          onclick={onContinue}
        >
          <Icon name="arrow-right" />
          {t('Weiter zum Markieren')}
        </button>
      {/if}
    {/snippet}
  </StepHeader>

  {#if chartImages.length === 0}
    <div class="empty-actions">
      <p class="empty-hint">{t('Für die Zuordnung wird zuerst eine Stickvorlage benötigt.')}</p>
      {#if onOpenImages}
        <button class="button button-primary button-small" type="button" onclick={onOpenImages}>
          {t('Zu den Bildern')}
        </button>
      {/if}
    </div>
  {:else}
    <div class="assignment-toolbar" bind:offsetHeight={toolbarHeight}>
      <label class="field-label image-field">
        {t('Stickvorlage')}
        <select class="input" value={selectedImage?.id ?? ''} onchange={handleImageSelect}>
          {#each chartImages as image (image.id)}
            <option value={image.id}>{getImageDisplayName(image)}</option>
          {/each}
        </select>
      </label>

      <div class="assignment-controls">
        <div class="candidate-actions">
          {#if grid && isGridComplete(grid.corners)}
            <button
              class={showUnassignedHighlight
                ? 'button button-small active-toggle'
                : 'button button-small'}
              type="button"
              aria-pressed={showUnassignedHighlight}
              disabled={unassignedCount === 0}
              onclick={toggleUnassignedHighlight}
              title={t('Kästchen ohne Zuordnung im Bild hervorheben')}
            >
              <Icon name={showUnassignedHighlight ? 'eye-off' : 'eye'} />
              {showUnassignedHighlight
                ? t('Hervorhebung ausblenden')
                : t('Nicht zugeordnete hervorheben')}
            </button>
          {/if}
          <div class="assignment-mode" role="group" aria-label={t('Zuordnungsmodus')}>
            <button
              class={splitMode ? 'button button-small active-toggle' : 'button button-small'}
              type="button"
              aria-pressed={splitMode}
              onclick={toggleSplitMode}
              title={t('3/4-Stiche als geteilte Dreiecke an der angeklickten Kästchenecke zuordnen')}
            >
              <Icon name="split-cell" />
              {t('3/4-Stich')}
            </button>
          </div>
          <button
            class={activeFloss && activeCells.length > 0 && removeMode
              ? 'button button-small active-toggle'
              : 'button button-small'}
            type="button"
            aria-pressed={removeMode}
            disabled={!activeFloss || activeCells.length === 0}
            onclick={toggleRemoveMode}
            title={t('Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen')}
          >
            <Icon name="minus" />
            {t('Zuordnung entfernen')}
          </button>
        </div>
      </div>

      <div class="assignment-status-row">
        {#if grid && isGridComplete(grid.corners)}
          <span class="unassigned-count" role="status" aria-live="polite">
            {t('Noch nicht zugeordnet: {count} von {total} Kästchen', {
              count: unassignedCount,
              total: totalCells,
            })}
          </span>
        {/if}
        <div class="assignment-active">
          {#if activeFloss}
            <ActiveFlossBadge floss={activeFloss} />
          {:else}
            {#if splitMode}{t('Noch kein Garn ausgewählt – bereits zugeordnete Kästchen oder Dreiecke aktivieren ihr Garn, andere Klicks in eine Ecke legen ein neues Garn an.')}{:else}{t('Noch kein Garn ausgewählt – bereits zugeordnete Kästchen aktivieren ihr Garn, andere Klicks legen ein neues Garn an.')}{/if}
          {/if}
          <ActiveFlossPicker {flosses} {activeFlossId} onSelect={onActivateFloss} />
        </div>
      </div>

      <div class="assignment-candidates-row">
        {#if !activeFloss}
          <span class="candidate-status-message" role="status" aria-live="polite">
            {t('Kein Garn aktiv')}
          </span>
        {:else if activeCells.length === 0}
          <span class="candidate-status-message" role="status" aria-live="polite">
            {t('Noch keine Kästchen zugeordnet.')}
          </span>
        {:else if candidateList.length > 0}
          <span class="candidate-count">{t('{count} Kandidaten', { count: candidateList.length })}</span>
          <button class="button button-small" type="button" onclick={openCandidateWindow}>
            <Icon name="eye" />
            {t('Kandidaten ansehen')}
          </button>
        {:else if candidateEvaluationReady}
          <span class="candidate-empty-message" role="status" aria-live="polite">
            {t('Keine Kandidaten gefunden.')}
          </span>
        {:else if analysisError}
          <span class="candidate-status-message" role="status" aria-live="polite">
            {t('Kandidaten konnten nicht geprüft werden.')}
          </span>
        {:else}
          <span class="candidate-status-message" role="status" aria-live="polite">
            {t('Kandidaten werden geprüft …')}
          </span>
        {/if}
      </div>

      <div class="toolbar-meta">
        <details class="toolbar-options">
          <summary>{t('Optionen')}</summary>
          <div class="toolbar-options-body">
            {@render thresholdField()}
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
          </div>
        </details>
        <details class="toolbar-help">
          <summary>{t('Hinweis')}</summary>
          <p class="assignment-hint">
            {#if removeMode && activeFloss}
              {t('Zugeordnete Kästchen oder Dreiecke im Bild anklicken, um sie vom aktiven Garn zu entfernen. Rechtsklick entfernt eine Zuordnung.')}
            {:else if splitMode}
              {t('In die Ecke des Kästchens klicken (z. B. oben links), um das Dreieck an dieser Ecke dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.')}
            {:else}
              {t('Kästchen anklicken, um es dem aktiven Garn zuzuordnen. Rechtsklick entfernt eine Zuordnung.')}
            {/if}
          </p>
        </details>
      </div>

      <div class="assignment-legend" aria-label={t('Farblegende')}>
        <span class="legend-item">
          <span class="legend-swatch legend-active" aria-hidden="true"></span>
          {t('Aktives Garn')}
        </span>
        <span class="legend-item">
          <span class="legend-swatch legend-other" aria-hidden="true"></span>
          {t('Andere Garne')}
        </span>
        <span class="legend-item">
          <span class="legend-swatch legend-candidate" aria-hidden="true"></span>
          {t('Kandidaten')}
        </span>
        <span class="legend-item">
          <span class="legend-swatch legend-unassigned" aria-hidden="true"></span>
          {t('Nicht zugeordnet')}
        </span>
      </div>
    </div>

    {#if chartView.imageLoading}
      <p class="status-text">{t('Bild wird geladen …')}</p>
    {:else if chartView.imageError}
      <p class="error" role="alert" aria-live="assertive">{chartView.imageError}</p>
    {:else if chartView.imageUrl && selectedImage}
      {#if grid && isGridComplete(grid.corners)}
        {#if chartView.rectifyError}
          <p class="error" role="alert" aria-live="assertive">{chartView.rectifyError}</p>
        {:else if chartView.rectifying || !chartView.displayedRectifiedUrl}
          <p class="status-text">{t('Bild wird begradigt …')}</p>
        {:else if analysisError}
          <p class="error" role="alert" aria-live="assertive">{analysisError}</p>
        {:else if analysisLoading}
          <p class="status-text">{t('Symbole werden analysiert …')}</p>
        {:else}
          <GriddingCanvas
            src={chartView.displayedRectifiedUrl}
            fileName={getImageDisplayName(selectedImage)}
            grid={createStraightenedGrid(grid)}
            {detailSource}
            readOnly
            assignmentRows={grid.rows}
            assignmentColumns={grid.columns}
            {coloredCharts}
            assignedCells={activeAssignment?.cells ?? []}
            {otherAssignedCells}
            {candidateCells}
            unassignedCells={showUnassignedHighlight ? unassignedCells : []}
            onCellClick={handleCellClick}
            onCellRightClick={handleCellRightClick}
          />
        {/if}
      {:else}
        <div class="empty-actions">
          <p class="status-text">
            {t('Für die Zuordnung wird zuerst im Schritt „Raster“ ein vollständiges Raster benötigt.')}
          </p>
          {#if onOpenGridding}
            <button class="button button-primary button-small" type="button" onclick={onOpenGridding}>
              {t('Zum Raster')}
            </button>
          {/if}
        </div>
        <GriddingCanvas
          src={chartView.imageUrl}
          fileName={getImageDisplayName(selectedImage)}
          rotation={chartView.imageRotation}
          {grid}
          readOnly
        />
      {/if}
    {/if}
  {/if}

  <dialog
    bind:this={candidateDialog}
    class="candidate-dialog"
    aria-labelledby="candidate-dialog-heading"
    onkeydown={handleCandidateDialogKeydown}
    onclose={handleCandidateDialogClosed}
  >
    <div class="candidate-dialog-header">
      <div>
        <h2 id="candidate-dialog-heading">{t('Kandidaten ({count})', { count: candidateList.length })}</h2>
        {#if activeFloss}
          <p class="candidate-dialog-subtitle">
            {getStitchTypeLabel(activeFloss.stitchType)} · {getFlossBrandLabel(activeFloss.brand)}{activeFloss.number
              ? ` · ${activeFloss.number}`
              : ''}
          </p>
        {/if}
      </div>
      <button
        class="button button-ghost icon-button"
        type="button"
        onclick={closeCandidateWindow}
        aria-label={t('Kandidatenfenster schließen')}
        title={t('Schließen')}
      >
        <Icon name="close" />
      </button>
    </div>

    <p class="candidate-dialog-hint">
      {t('Kandidaten antippen, um sie zum Verwerfen zu markieren. Nicht markierte Kandidaten werden übernommen; Eingabetaste bestätigt.')}
    </p>

    {#if candidateList.length === 0}
      <p class="candidate-dialog-empty">{t('Keine Kandidaten mehr vorhanden.')}</p>
    {:else}
      <ul class="candidate-grid">
        {#each candidateItems as candidate (candidate.key)}
          <li>
            <button
              class={markedCandidates.has(candidate.key)
                ? 'candidate-tile marked'
                : 'candidate-tile'}
              type="button"
              aria-pressed={markedCandidates.has(candidate.key)}
              aria-label={t('Kandidat Zeile {row}, Spalte {column}{part}{marked}', {
                row: candidate.row + 1,
                column: candidate.column + 1,
                part: candidate.cell.part
                  ? `, ${t('Dreieck')} ${t(CELL_PART_LABELS[candidate.cell.part])}`
                  : '',
                marked: markedCandidates.has(candidate.key)
                  ? `, ${t('zum Verwerfen markiert')}`
                  : '',
              })}
              title={markedCandidates.has(candidate.key)
                ? t('Zum Verwerfen markiert – erneut anklicken zum Aufheben')
                : t('Zum Verwerfen markieren')}
              onclick={() => toggleCandidateMark(candidate.cell)}
            >
              <span
                class="candidate-thumb"
                style={candidateThumbStyle(candidate.cell)}
                aria-hidden="true"
              ></span>
              <span class="candidate-tile-info">
                <span>{t('Zeile {row}', { row: candidate.row + 1 })}</span>
                <span>{t('Spalte {column}', { column: candidate.column + 1 })}</span>
                {#if candidate.cell.part}
                  <span>{t('Dreieck {part}', { part: t(CELL_PART_LABELS[candidate.cell.part]) })}</span>
                {/if}
                <span>{Math.round(candidate.similarity * 100)} %</span>
              </span>
              {#if markedCandidates.has(candidate.key)}
                <span class="candidate-tile-badge">{t('Verwerfen')}</span>
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="candidate-dialog-footer">
      {#if markedCandidates.size > 0}
        <span class="candidate-selection-info">
          {t('{count} zum Verwerfen markiert', { count: markedCandidates.size })}
        </span>
      {/if}
      <button class="button button-small" type="button" onclick={closeCandidateWindow}>
        {t('Abbrechen')}
      </button>
      <button
        class="button button-small"
        type="button"
        onclick={handleDismissAllCandidates}
        disabled={candidateList.length === 0}
        title={t('Alle Kandidaten verwerfen')}
      >
        <Icon name="trash" />
        {t('Alle verwerfen')}
      </button>
      <button
        bind:this={acceptCandidatesButton}
        class="button button-primary button-small candidate-accept-button"
        type="button"
        title={markedCandidateCount > 0
          ? t('Restliche Kandidaten übernehmen (Eingabetaste)')
          : t('Alle Kandidaten übernehmen (Eingabetaste)')}
        onclick={handleAcceptReviewedCandidates}
        disabled={candidateList.length === 0}
      >
        <Icon name="check" />
        {candidateAcceptLabel}
      </button>
    </div>
  </dialog>
</div>

<style>
  .chart-overlay-viewer {
    display: grid;
    gap: var(--space-3);
  }

  .assignment-toolbar {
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

  .assignment-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }

  .toolbar-help {
    flex: 0 1 auto;
    min-width: 0;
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

  .toolbar-help .assignment-hint {
    margin: 0;
  }

  .image-field {
    flex: 1 1 14rem;
    max-width: 22rem;
    min-width: 0;
  }

  .threshold-field {
    flex: 0 1 16rem;
  }

  .threshold-input {
    display: flex;
    align-items: center;
    gap: var(--space-2);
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

  .assignment-mode {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .assignment-status-row,
  .assignment-candidates-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.9rem;
    min-width: 0;
  }

  .assignment-candidates-row {
    min-height: 2rem;
  }

  .assignment-active {
    display: flex;
    flex: 1 1 14rem;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.65rem;
    min-width: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .toolbar-meta {
    display: flex;
    flex: 1 1 auto;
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

  .empty-actions {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }

  .unassigned-count {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
  }

  .assignment-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .assignment-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.9rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .legend-swatch {
    display: inline-block;
    width: 0.95rem;
    height: 0.95rem;
    border-radius: 0.2rem;
  }

  /* Matches the Okabe-Ito based overlay colors in GriddingCanvas. */
  .legend-active {
    border: 1px solid #0072b2;
    background: rgb(0 114 178 / 38%);
  }

  .legend-other {
    border: 1px solid #9c4f86;
    background: rgb(204 121 167 / 40%);
  }

  .legend-candidate {
    border: 1px dashed #d55e00;
    background: rgb(213 94 0 / 20%);
  }

  .legend-unassigned {
    border: 1px solid #8a6d00;
    background:
      repeating-linear-gradient(
        135deg,
        rgb(240 228 66 / 45%) 0 2px,
        rgb(138 109 0 / 45%) 2px 3px
      );
  }

  .candidate-actions {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: 0.4rem;
  }

  .candidate-count {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .candidate-empty-message,
  .candidate-status-message {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .empty-hint,
  .status-text {
    margin: 0;
    color: var(--color-text-muted);
  }

  .candidate-dialog {
    width: min(92vw, 44rem);
    max-height: min(82vh, 48rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: 0 18px 50px rgb(0 0 0 / 35%);
    color: var(--color-text);
  }

  .candidate-dialog[open] {
    display: grid;
    grid-template-rows: auto auto 1fr auto;
  }

  .candidate-dialog::backdrop {
    background: rgb(20 20 20 / 48%);
  }

  .candidate-dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0.9rem var(--space-4) 0.65rem;
    border-bottom: 1px solid var(--color-border);
  }

  .candidate-dialog-header h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .candidate-dialog-subtitle {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .candidate-dialog-hint {
    margin: 0;
    padding: 0.6rem var(--space-4);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .candidate-dialog-empty {
    margin: 0;
    padding: var(--space-6) var(--space-4);
    color: var(--color-text-muted);
    text-align: center;
  }

  .candidate-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: 0.55rem;
    margin: 0;
    padding: var(--space-1) var(--space-4) 0.9rem;
    overflow: auto;
    list-style: none;
  }

  .candidate-grid > li {
    min-width: 0;
  }

  .candidate-tile {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 0.35rem;
    width: 100%;
    padding: var(--space-2) 0.4rem 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: inherit;
    cursor: pointer;
    font: inherit;
    text-align: center;
  }

  .candidate-tile:hover {
    border-color: var(--color-accent);
  }

  .candidate-tile:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .candidate-tile.marked {
    border-color: var(--color-danger, #b91c1c);
    background: rgb(185 28 28 / 10%);
    box-shadow: inset 0 0 0 1px var(--color-danger, #b91c1c);
  }

  .candidate-tile.marked .candidate-thumb {
    opacity: 0.45;
    filter: grayscale(1);
  }

  .candidate-thumb {
    width: 3.25rem;
    height: 3.25rem;
    border: 1px solid var(--color-border);
    border-radius: 0.35rem;
    background-color: #ffffff;
    background-repeat: no-repeat;
  }

  .candidate-tile-info {
    display: grid;
    gap: 0.05rem;
    font-size: var(--font-size-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
  }

  .candidate-tile-info span:last-child {
    color: var(--color-text-muted);
  }

  .candidate-tile-badge {
    padding: 0.1rem 0.4rem;
    border-radius: 999px;
    background: var(--color-danger, #b91c1c);
    color: #ffffff;
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .candidate-dialog-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: 0.65rem var(--space-4) 0.85rem;
    border-top: 1px solid var(--color-border);
  }

  .candidate-selection-info {
    margin-right: auto;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .assignment-status-row {
      display: grid;
      gap: 0.35rem;
    }

    .assignment-candidates-row {
      min-height: 2.75rem;
    }

    .assignment-active {
      width: 100%;
    }

    .toolbar-options summary,
    .toolbar-help summary {
      display: flex;
      align-items: center;
      min-height: 2.75rem;
    }
  }
</style>
