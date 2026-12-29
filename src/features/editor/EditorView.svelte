<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { isProjectNameTaken, makeUniqueProjectName } from '../../domain/project/project-name';
  import type { ImageRotationDirection } from '../../domain/project/image-rotation';
  import type { FlossAssignment, Project, ProjectImage } from '../../domain/project/model';
  import type {
    GridAxis,
    GridBoundaryEdge,
    GridCoordinate,
    GridCornerId,
    NormalizedPoint,
  } from '../../domain/gridding/model';
  import type { FlossChanges, KeyFlossCandidateChanges } from '../../domain/project/actions';
  import {
    PROJECT_STEPS,
    type Floss,
    type FlossInput,
    type GridCellRef,
    type ImageKind,
    type KeyFlossCandidate,
    type KeyFlossDiscard,
    type ProjectStep,
    type XsdImagePosition,
    createFloss,
    flossIdentityKey,
    getImageDisplayName,
    getProjectStepLabel,
  } from '../../domain/project/model';
  import type { ProjectRepository } from '../../lib/storage/project-repository';
  import {
    readLocalStorage,
    writeLocalStorage,
  } from '../../lib/storage/local-storage';
  import { createProjectCopy } from '../../lib/project-transfer/project-import';
  import type { SupabaseSyncService } from '../../lib/sync/supabase-sync-service.svelte.ts';
  import { t } from '../../lib/i18n.svelte';
  import AppFooter from '../../ui/AppFooter.svelte';
  import Icon from '../../ui/Icon.svelte';
  import DisplayMenu from '../../ui/DisplayMenu.svelte';
  import UserGuideLink from '../../ui/UserGuideLink.svelte';
  import SyncControl from '../sync/SyncControl.svelte';
  import { ProjectEditorController } from './ProjectEditorController.svelte.ts';
  import { chartSelectionStorageKey } from './chart-selection-storage';
  import FlossSidebar from './FlossSidebar.svelte';
  import KeyFlossExtractionDialog from './KeyFlossExtractionDialog.svelte';
  import ShortcutHelpDialog from './ShortcutHelpDialog.svelte';
  import LegendImagesPanel from './LegendImagesPanel.svelte';
  import SaveStatus from './SaveStatus.svelte';
  import GriddingStep from './steps/GriddingStep.svelte';
  import ExportStep from './steps/ExportStep.svelte';
  import ImagesStep from './steps/ImagesStep.svelte';
  import MarkingStep from './steps/MarkingStep.svelte';
  import StatisticsStep from './steps/StatisticsStep.svelte';
  import TracingStep from './steps/TracingStep.svelte';

  interface Props {
    projectId: string;
    repository: ProjectRepository;
    syncService: SupabaseSyncService;
    onBack: () => void;
  }

  let { projectId, repository, syncService, onBack }: Props = $props();

  const ACTIVE_STEP_STORAGE_PREFIX = 'cs-fairy.active-step:';

  function readStoredStep(id: string): ProjectStep | null {
    const value = readLocalStorage(`${ACTIVE_STEP_STORAGE_PREFIX}${id}`);
    return PROJECT_STEPS.includes(value as ProjectStep) ? (value as ProjectStep) : null;
  }

  function storeActiveStep(id: string, step: ProjectStep): void {
    writeLocalStorage(`${ACTIVE_STEP_STORAGE_PREFIX}${id}`, step);
  }

  // The repository dependency is stable for the lifetime of this editor view.
  const editor = new ProjectEditorController(untrack(() => repository));
  const project = $derived(editor.project);
  let activeStep = $state<ProjectStep>('images');
  let activeStepProjectId: string | null = null;
  let remoteUpdate = $state<{ kind: 'updated' } | { kind: 'deleted' } | null>(null);
  let remoteAction = $state<'reload' | 'copy' | null>(null);
  let remoteError = $state<string | null>(null);
  let remoteMessage = $state<string | null>(null);
  let lastDataVersion = -1;
  let remoteCheckRunning = false;

  $effect(() => {
    const current = editor.project;
    if (!current || activeStepProjectId === current.id) return;
    activeStepProjectId = current.id;
    activeStep = readStoredStep(current.id) ?? current.activeStep;
  });

  const canShowFlossSidebar = $derived(
    activeStep === 'tracing' || activeStep === 'marking',
  );
  let activeFlossId = $state<string | null>(null);
  const selectedFlossId = $derived.by(() => {
    const flosses = project?.flosses ?? [];
    if (activeFlossId && flosses.some((floss) => floss.id === activeFlossId)) {
      return activeFlossId;
    }
    return null;
  });

  let renaming = $state(false);
  let renameValue = $state('');
  let renameError = $state<string | null>(null);
  let showKeyExtraction = $state(false);
  let showShortcutHelp = $state(false);
  const LEGEND_VISIBILITY_STORAGE_KEY = 'cs-fairy.show-legend-images';
  const FLOSS_SIDEBAR_VISIBILITY_STORAGE_KEY = 'cs-fairy.show-floss-sidebar';

  function readLegendVisibility(): boolean {
    return readLocalStorage(LEGEND_VISIBILITY_STORAGE_KEY) === 'true';
  }

  let showLegendImages = $state(readLegendVisibility());
  let flossSidebarOpen = $state(
    readLocalStorage(FLOSS_SIDEBAR_VISIBILITY_STORAGE_KEY) !== 'false',
  );
  let flossSidebarTab = $state<'flosses' | 'parked'>('flosses');
  let markingImageId = $state<string | null>(null);

  const EMPTY_IMAGES: ProjectImage[] = [];
  const EMPTY_ASSIGNMENTS: FlossAssignment[] = [];
  const EMPTY_KEY_CANDIDATES: KeyFlossCandidate[] = [];
  const projectImages = $derived(project?.images ?? EMPTY_IMAGES);
  const projectAssignments = $derived(project?.assignments ?? EMPTY_ASSIGNMENTS);
  const projectKeyFlossCandidates = $derived(project?.keyFlossCandidates ?? EMPTY_KEY_CANDIDATES);
  const markingParkedFlosses = $derived(
    markingImageId
      ? (project?.parkedFlosses ?? []).filter((parked) => parked.imageId === markingImageId)
      : [],
  );
  const keyImages = $derived(projectImages.filter((image) => image.kind === 'key'));
  const canShowLegendImages = $derived(
    activeStep === 'tracing' || activeStep === 'marking',
  );
  const legendImagesOpen = $derived(
    canShowLegendImages && showLegendImages && keyImages.length > 0,
  );
  const pendingKeyFlossCount = $derived(
    projectKeyFlossCandidates.filter((candidate) => !candidate.dismissed).length,
  );
  const assignedCellCounts = $derived.by<Record<string, number>>(() => {
    const counts: Record<string, number> = {};
    for (const assignment of projectAssignments) {
      counts[assignment.flossId] = (counts[assignment.flossId] ?? 0) + assignment.cells.length;
    }
    return counts;
  });

  $effect(() => {
    writeLocalStorage(LEGEND_VISIBILITY_STORAGE_KEY, String(showLegendImages));
  });

  $effect(() => {
    writeLocalStorage(FLOSS_SIDEBAR_VISIBILITY_STORAGE_KEY, String(flossSidebarOpen));
  });

  function toggleLegendImages(): void {
    if (keyImages.length === 0) return;
    showLegendImages = !showLegendImages;
  }

  onMount(() => {
    void editor.load(projectId);
  });

  function sameProjectVersion(left: Project, right: Project): boolean {
    return (
      left.id === right.id &&
      left.name === right.name &&
      left.revision === right.revision &&
      left.updatedAt === right.updatedAt
    );
  }

  async function inspectRemoteUpdate(reported: boolean): Promise<void> {
    if (remoteCheckRunning || remoteUpdate) return;
    remoteCheckRunning = true;
    try {
      await editor.waitForSaves();
      const current = editor.project;
      if (!current) return;
      const latest = await repository.getProject(projectId);
      if (!latest) {
        editor.lock();
        remoteUpdate = { kind: 'deleted' };
        return;
      }
      if (!reported && sameProjectVersion(current, latest)) return;
      editor.lock();
      remoteUpdate = { kind: 'updated' };
    } catch (error) {
      console.error('Failed to check for remote project updates', error);
    } finally {
      remoteCheckRunning = false;
    }
  }

  $effect(() => {
    const version = syncService.dataVersion;
    if (version === lastDataVersion) return;
    lastDataVersion = version;
    untrack(() => {
      if (!editor.project || editor.loadStatus !== 'ready' || remoteUpdate) return;
      const reported = syncService.remoteChangedProjectIds.includes(projectId);
      void inspectRemoteUpdate(reported);
    });
  });

  async function reloadRemoteUpdate(): Promise<void> {
    if (remoteAction) return;
    remoteAction = 'reload';
    remoteError = null;
    remoteMessage = null;
    try {
      remoteUpdate = null;
      await editor.load(projectId);
    } finally {
      remoteAction = null;
    }
  }

  async function saveRemoteUpdateAsCopy(): Promise<void> {
    if (!editor.project || remoteAction) return;
    remoteAction = 'copy';
    remoteError = null;
    remoteMessage = null;
    const current = editor.project;
    const wasDeleted = remoteUpdate?.kind === 'deleted';
    try {
      const images: Array<{ imageId: string; blob: Blob }> = [];
      for (const image of current.images) {
        const blob = await repository.getImageBlob(image.id);
        if (!blob) {
          throw new Error(
            t('Lokale Bilddatei für „{name}“ wurde nicht gefunden.', {
              name: getImageDisplayName(image),
            }),
          );
        }
        images.push({ imageId: image.id, blob });
      }
      const copy = createProjectCopy(current, images);
      const existing = await repository.listProjects();
      copy.project.name = makeUniqueProjectName(
        current.name,
        existing.map((project) => project.name),
      );
      await repository.importProject(copy);
      remoteUpdate = null;
      if (wasDeleted) {
        onBack();
        return;
      }
      await editor.load(projectId);
      remoteMessage = t('Als Kopie „{name}“ gespeichert.', { name: copy.project.name });
    } catch (cause) {
      console.error('Failed to save remote-update copy', cause);
      remoteError =
        cause instanceof Error && cause.message
          ? cause.message
          : t('Kopie konnte nicht gespeichert werden.');
    } finally {
      remoteAction = null;
    }
  }

  function startRename(): void {
    renameValue = editor.project?.name ?? '';
    renameError = null;
    renaming = true;
  }

  function cancelRename(): void {
    renaming = false;
    renameError = null;
  }

  async function submitRename(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const name = renameValue.trim();
    const current = editor.project;
    if (!name || !current) return;
    if (name === current.name) {
      cancelRename();
      return;
    }
    try {
      const projects = await repository.listProjects();
      if (isProjectNameTaken(projects, name, current.id)) {
        renameError = `Ein Projekt mit dem Namen „${name}“ existiert bereits.`;
        return;
      }
    } catch (error) {
      console.error('Failed to check project name', error);
      renameError = t('Der Projektname konnte nicht geprüft werden.');
      return;
    }
    editor.dispatch({ type: 'renameProject', name }, 'Rename project');
    cancelRename();
  }

  function selectStep(step: ProjectStep): void {
    if (activeStep === step) return;
    activeStep = step;
    if (editor.project) storeActiveStep(editor.project.id, step);
  }

  function addFloss(input: FlossInput): void {
    const floss = createFloss(input);
    if (editor.dispatch({ type: 'addFloss', floss }, 'Add floss')) {
      activeFlossId = floss.id;
    }
  }

  function updateFloss(flossId: string, changes: FlossChanges): void {
    editor.dispatch({ type: 'updateFloss', flossId, changes }, 'Update floss');
  }

  function removeFloss(flossId: string): void {
    editor.dispatch({ type: 'removeFloss', flossId }, 'Remove floss');
    if (activeFlossId === flossId) {
      activeFlossId = null;
    }
  }

  function activateFloss(flossId: string): void {
    if (!editor.project?.flosses.some((floss) => floss.id === flossId)) return;
    activeFlossId = flossId;
  }

  function selectFloss(flossId: string): void {
    activeFlossId = selectedFlossId === flossId ? null : flossId;
  }

  function assignGridCells(input: {
    imageId: string;
    flossId: string;
    cells: GridCellRef[];
    symbolIcon?: string;
    newFloss?: Floss;
  }): void {
    let payload = input;
    if (input.newFloss) {
      const key = flossIdentityKey(input.newFloss);
      const existing = project?.flosses.find((floss) => flossIdentityKey(floss) === key);
      if (existing) {
        payload = {
          imageId: input.imageId,
          flossId: existing.id,
          cells: input.cells,
          symbolIcon: input.symbolIcon,
        };
      }
    }
    const label = input.newFloss ? 'Create floss from cell' : 'Assign cells to floss';
    if (editor.dispatch({ type: 'assignGridCells', ...payload }, label) && input.newFloss) {
      activeFlossId = payload.flossId;
    }
  }

  function removeGridCells(
    imageId: string,
    flossId: string,
    cells: GridCellRef[],
  ): void {
    editor.dispatch(
      { type: 'unassignGridCells', imageId, flossId, cells },
      'Remove cells from floss',
    );
  }

  function resolveSymbolCandidates(
    imageId: string,
    flossId: string,
    acceptedCells: GridCellRef[],
    dismissedCells: GridCellRef[],
  ): void {
    editor.dispatch(
      { type: 'resolveSymbolCandidates', imageId, flossId, acceptedCells, dismissedCells },
      'Resolve symbol candidates',
    );
  }

  function setSymbolThreshold(threshold: number): void {
    editor.dispatch({ type: 'setSymbolThreshold', threshold }, 'Set symbol threshold');
  }

  function setColoredCharts(colored: boolean): void {
    editor.dispatch({ type: 'setColoredCharts', colored, manual: true }, 'Set chart colors');
  }

  async function resetColoredCharts(): Promise<void> {
    await editor.resetColoredChartsToAuto();
  }


  function setXsdImagePositions(positions: XsdImagePosition[]): void {
    editor.dispatch({ type: 'setXsdImagePositions', positions }, 'Set XSD layout');
  }

  function toggleMarkedCell(imageId: string, cell: GridCellRef): void {
    editor.dispatch({ type: 'toggleMarkedCell', imageId, cell }, 'Toggle marked cell');
  }

  function markGridCells(imageId: string, cells: GridCellRef[]): void {
    editor.dispatch({ type: 'markGridCells', imageId, cells }, 'Mark grid cells');
  }

  function unmarkGridCells(imageId: string, cells: GridCellRef[]): void {
    editor.dispatch({ type: 'unmarkGridCells', imageId, cells }, 'Remove marked cells');
  }

  function toggleParkedCell(imageId: string, flossId: string, cell: GridCellRef): void {
    const existing = project?.parkedFlosses?.find(
      (parked) => parked.imageId === imageId && parked.flossId === flossId,
    );
    const sameCell =
      existing &&
      existing.cell.row === cell.row &&
      existing.cell.column === cell.column;
    if (sameCell) {
      editor.dispatch({ type: 'unparkFloss', imageId, flossId }, 'Unpark floss');
      return;
    }
    editor.dispatch(
      {
        type: 'parkFloss',
        imageId,
        flossId,
        cell: { row: cell.row, column: cell.column },
      },
      'Park floss',
    );
  }

  function unparkFloss(imageId: string, flossId: string): void {
    editor.dispatch({ type: 'unparkFloss', imageId, flossId }, 'Unpark floss');
  }

  function setParkingAutoAdvance(enabled: boolean): void {
    editor.dispatch({ type: 'setParkingAutoAdvance', enabled }, 'Set parking auto-advance');
  }

  function setMarkingImageId(imageId: string | null): void {
    markingImageId = imageId;
  }

  function openParkedFlosses(): void {
    flossSidebarTab = 'parked';
    flossSidebarOpen = true;
  }

  function setKeyFlossCandidates(
    keyImageId: string,
    candidates: KeyFlossCandidate[],
    discards: KeyFlossDiscard[],
  ): void {
    editor.dispatch(
      { type: 'setKeyFlossCandidates', keyImageId, candidates, discards },
      'Store key legend candidates',
    );
  }

  function updateKeyFlossCandidate(
    candidateId: string,
    changes: KeyFlossCandidateChanges,
  ): void {
    editor.dispatch(
      { type: 'updateKeyFlossCandidate', candidateId, changes },
      'Update key legend candidate',
    );
  }

  function dismissKeyFlossCandidates(candidateIds: string[]): void {
    editor.dispatch(
      { type: 'dismissKeyFlossCandidates', candidateIds },
      'Dismiss key legend candidates',
    );
  }

  function removeDismissedKeyFlossCandidates(candidateIds: string[]): void {
    editor.dispatch(
      { type: 'removeDismissedKeyFlossCandidates', candidateIds },
      'Remove dismissed key legend candidates',
    );
  }

  function acceptKeyFlossCandidates(candidateIds: string[]): void {
    const existingIds = new Set(editor.project?.flosses.map((floss) => floss.id) ?? []);
    const changed = editor.dispatch(
      { type: 'acceptKeyFlossCandidates', candidateIds },
      'Accept key legend candidates',
    );
    if (!changed) return;
    const added = (editor.project?.flosses ?? []).filter((floss) => !existingIds.has(floss.id));
    const newest = added.at(-1);
    if (newest) activeFlossId = newest.id;
  }

  function mergeKeyFlossCandidate(
    candidateId: string,
    flossId: string,
    includeSymbolIcon: boolean,
  ): void {
    editor.dispatch(
      { type: 'mergeKeyFlossCandidate', candidateId, flossId, includeSymbolIcon },
      'Merge key legend candidate',
    );
  }

  function importImages(files: File[], kind: ImageKind) {
    return editor.importImages(files, kind);
  }

  function removeImage(imageId: string): void {
    editor.dispatch({ type: 'removeImage', imageId }, 'Remove image');
  }

  function changeImageKind(imageId: string, kind: ImageKind): void {
    editor.dispatch({ type: 'setImageKind', imageId, kind }, 'Change image kind');
  }

  function updateImageDetails(
    imageId: string,
    changes: { displayName?: string; description?: string },
  ): void {
    editor.dispatch(
      { type: 'updateImageDetails', imageId, ...changes },
      'Update image details',
    );
  }

  function moveImage(imageId: string, toIndex: number): void {
    editor.dispatch({ type: 'moveImage', imageId, toIndex }, 'Move image');
  }

  function rotateImage(imageId: string, direction: ImageRotationDirection): void {
    editor.dispatch({ type: 'rotateImage', imageId, direction }, 'Rotate image');
  }

  function setGridCorner(imageId: string, corner: GridCornerId, point: NormalizedPoint): void {
    editor.dispatch({ type: 'setGridCorner', imageId, corner, point }, 'Set grid corner');
  }

  function resetGridCorners(imageId: string): void {
    editor.dispatch({ type: 'resetGridCorners', imageId }, 'Reset grid corners');
  }

  function setGridSize(imageId: string, size: { rows?: number; columns?: number }): void {
    editor.dispatch(
      { type: 'setGridSize', imageId, rows: size.rows, columns: size.columns },
      'Set grid size',
    );
  }

  function moveGridMajorLine(
    imageId: string,
    axis: GridAxis,
    lineIndex: number,
    position: number,
  ): void {
    editor.dispatch(
      { type: 'moveGridMajorLine', imageId, axis, lineIndex, position },
      'Move major grid line',
    );
  }

  function addGridMajorLine(imageId: string, axis: GridAxis, position: number): void {
    editor.dispatch(
      { type: 'addGridMajorLine', imageId, axis, position },
      'Add major grid line',
    );
  }

  function removeGridMajorLine(imageId: string, axis: GridAxis, lineIndex: number): void {
    editor.dispatch(
      { type: 'removeGridMajorLine', imageId, axis, lineIndex },
      'Remove major grid line',
    );
  }

  function setGridMajorLineIntersection(
    imageId: string,
    verticalLineIndex: number,
    horizontalLineIndex: number,
    offset: GridCoordinate,
  ): void {
    editor.dispatch(
      {
        type: 'setGridMajorLineIntersection',
        imageId,
        verticalLineIndex,
        horizontalLineIndex,
        offset,
      },
      'Set major line intersection',
    );
  }

  function setGridMajorLineBoundaryPoint(
    imageId: string,
    edge: GridBoundaryEdge,
    lineIndex: number,
    offset: GridCoordinate,
  ): void {
    editor.dispatch(
      {
        type: 'setGridMajorLineBoundaryPoint',
        imageId,
        edge,
        lineIndex,
        offset,
      },
      'Set major line boundary point',
    );
  }

  function addGridBoundaryWavePoint(
    imageId: string,
    edge: GridBoundaryEdge,
    position: number,
  ): void {
    editor.dispatch(
      { type: 'addGridBoundaryWavePoint', imageId, edge, position },
      'Add grid boundary wave point',
    );
  }

  function setGridBoundaryWavePoint(
    imageId: string,
    edge: GridBoundaryEdge,
    waveIndex: number,
    offset: number,
  ): void {
    editor.dispatch(
      { type: 'setGridBoundaryWavePoint', imageId, edge, waveIndex, offset },
      'Set grid boundary wave point',
    );
  }

  function removeGridBoundaryWavePoint(
    imageId: string,
    edge: GridBoundaryEdge,
    waveIndex: number,
  ): void {
    editor.dispatch(
      { type: 'removeGridBoundaryWavePoint', imageId, edge, waveIndex },
      'Remove grid boundary wave point',
    );
  }

  function addGridMajorLineWavePoint(
    imageId: string,
    axis: GridAxis,
    lineIndex: number,
    segmentIndex: number,
    position: number,
  ): void {
    editor.dispatch(
      {
        type: 'addGridMajorLineWavePoint',
        imageId,
        axis,
        lineIndex,
        segmentIndex,
        position,
      },
      'Add major line wave point',
    );
  }

  function setGridMajorLineWavePoint(
    imageId: string,
    axis: GridAxis,
    lineIndex: number,
    waveIndex: number,
    offset: number,
  ): void {
    editor.dispatch(
      {
        type: 'setGridMajorLineWavePoint',
        imageId,
        axis,
        lineIndex,
        waveIndex,
        offset,
      },
      'Set major line wave point',
    );
  }

  function removeGridMajorLineWavePoint(
    imageId: string,
    axis: GridAxis,
    lineIndex: number,
    waveIndex: number,
  ): void {
    editor.dispatch(
      {
        type: 'removeGridMajorLineWavePoint',
        imageId,
        axis,
        lineIndex,
        waveIndex,
      },
      'Remove major line wave point',
    );
  }

  function resetGridWarp(imageId: string): void {
    editor.dispatch({ type: 'resetGridWarp', imageId }, 'Reset grid warp');
  }

  function setGridStraightening(imageId: string, enabled: boolean): void {
    editor.dispatch(
      { type: 'setGridStraightening', imageId, enabled },
      enabled ? 'Straighten grid image' : 'Disable grid straightening',
    );
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
      target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    );
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (
      (event.key === '?' || (event.key === '/' && event.shiftKey)) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !isEditableTarget(event.target) &&
      !document.querySelector('dialog[open]')
    ) {
      event.preventDefault();
      showShortcutHelp = true;
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || isEditableTarget(event.target)) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        editor.redo();
      } else {
        editor.undo();
      }
    } else if (key === 'y') {
      event.preventDefault();
      editor.redo();
    }
  }
</script>

{#snippet historyButtons()}
  <button
    class="button icon-button history-button"
    type="button"
    onclick={() => editor.undo()}
    disabled={!editor.canUndo}
    title={t('Rückgängig (Strg+Z)')}
    aria-label={t('Rückgängig')}
    aria-keyshortcuts="Control+Z Meta+Z"
  >
    <Icon name="undo" />
  </button>
  <button
    class="button icon-button history-button"
    type="button"
    onclick={() => editor.redo()}
    disabled={!editor.canRedo}
    title={t('Wiederholen (Strg+Shift+Z)')}
    aria-label={t('Wiederholen')}
    aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y Meta+Y"
  >
    <Icon name="redo" />
  </button>
{/snippet}

<svelte:window onkeydown={handleKeydown} />

{#if editor.loadStatus === 'loading'}
  <div class="editor-state">
    <p>{t('Projekt wird geladen …')}</p>
  </div>
{:else if editor.loadStatus === 'not-found'}
  <div class="editor-state">
    <p>{t('Projekt nicht gefunden.')}</p>
    <button class="button" type="button" onclick={onBack}>{t('Zurück zu den Projekten')}</button>
  </div>
{:else if editor.loadStatus === 'error'}
  <div class="editor-state">
    <p>
      {t('Projekt konnte nicht geladen werden')}{editor.loadError ? `: ${editor.loadError}` : ''}.
    </p>
    <button class="button" type="button" onclick={onBack}>{t('Zurück zu den Projekten')}</button>
  </div>
{:else if project}
  <div class="editor-page">
    <header class="editor-header">
      <div class="header-row">
        <button class="button button-ghost" type="button" onclick={onBack}>
          <Icon name="arrow-left" />
          {t('Projekte')}
        </button>

        <div class="project-title">
          {#if renaming}
            <form class="rename-form" onsubmit={submitRename}>
              <label class="sr-only" for="rename-project">{t('Projektname')}</label>
              <input
                id="rename-project"
                class="input"
                type="text"
                maxlength="120"
                autocomplete="off"
                bind:value={renameValue}
              />
              <button
                class="button button-primary"
                type="submit"
                disabled={renameValue.trim().length === 0}
              >
                {t('Speichern')}
              </button>
              <button class="button" type="button" onclick={cancelRename}>
                {t('Abbrechen')}
              </button>
              {#if renameError}
                <p class="error rename-error" role="alert" aria-live="assertive">{renameError}</p>
              {/if}
            </form>
          {:else}
            <h1>{project.name}</h1>
            <button
              class="button button-ghost icon-button"
              type="button"
              onclick={startRename}
              title={t('Umbenennen')}
              aria-label={t('Projekt umbenennen')}
            >
              <Icon name="pencil" />
            </button>
          {/if}
        </div>

        <UserGuideLink section={activeStep} />
        <DisplayMenu />
        <SyncControl {syncService} />

        <div class="header-save-status">
          <SaveStatus status={editor.saveStatus} />
        </div>
      </div>

      <div class="step-nav-row">
        <nav class="step-nav" aria-label={t('Prozessschritte')}>
          {#each PROJECT_STEPS as step (step)}
            <button
              class={activeStep === step ? 'step-button active' : 'step-button'}
              type="button"
              aria-current={activeStep === step ? 'step' : undefined}
              onclick={() => selectStep(step)}
            >
              {getProjectStepLabel(step)}
            </button>
          {/each}
        </nav>

        <div class="history-controls">
          <button
            class="button shortcut-help-button"
            type="button"
            onclick={() => (showShortcutHelp = true)}
            aria-label={t('Tastaturkürzel anzeigen')}
            aria-keyshortcuts="?"
            title={t('Tastaturkürzel (?)')}
          >
            <Icon name="keyboard" />
            <span class="shortcut-help-label">{t('Kürzel')}</span>
          </button>
          {#if canShowLegendImages && keyImages.length > 0}
            <button
              class="button legend-toggle"
              type="button"
              aria-pressed={legendImagesOpen}
              onclick={toggleLegendImages}
              title={legendImagesOpen
                ? t('Legenden ausblenden')
                : t('Legenden einblenden')}
            >
              <Icon name={legendImagesOpen ? 'eye-off' : 'eye'} />
              {t('Legende')}
            </button>
          {/if}
          {@render historyButtons()}
        </div>
      </div>
    </header>

    {#if remoteUpdate}
      <div class="remote-update-banner" role="alert" aria-live="assertive">
        <div class="remote-update-text">
          <strong>
            {remoteUpdate.kind === 'deleted'
              ? t('Dieses Projekt wurde auf einem anderen Gerät gelöscht.')
              : t('Neuere Version von einem anderen Gerät verfügbar')}
          </strong>
          <p>
            {remoteUpdate.kind === 'deleted'
              ? t('Der Editor ist gesperrt, damit keine Änderungen überschrieben werden.')
              : t('Der Editor ist gesperrt, bis du die neuere Version lädst oder deinen Stand als Kopie speicherst.')}
          </p>
          {#if remoteError}
            <p class="error" role="alert" aria-live="assertive">{remoteError}</p>
          {/if}
        </div>
        <div class="remote-update-actions">
          {#if remoteUpdate.kind === 'updated'}
            <button
              class="button button-primary button-small"
              type="button"
              onclick={reloadRemoteUpdate}
              disabled={remoteAction !== null}
            >
              {remoteAction === 'reload' ? t('Wird geladen …') : t('Neu laden')}
            </button>
          {/if}
          <button
            class="button button-small"
            type="button"
            onclick={saveRemoteUpdateAsCopy}
            disabled={remoteAction !== null}
          >
            {remoteAction === 'copy' ? t('Wird gespeichert …') : t('Als Kopie speichern')}
          </button>
          {#if remoteUpdate.kind === 'deleted'}
            <button
              class="button button-small"
              type="button"
              onclick={onBack}
              disabled={remoteAction !== null}
            >
              {t('Zurück zu den Projekten')}
            </button>
          {/if}
        </div>
      </div>
    {:else if remoteMessage}
      <p class="remote-update-message" role="status" aria-live="polite">{remoteMessage}</p>
    {/if}

    <div class={canShowFlossSidebar && flossSidebarOpen ? 'editor-body' : 'editor-body single-column'}>
      <main class="step-content">
        <div class={legendImagesOpen ? 'step-workspace legend-open' : 'step-workspace'}>
          <div class="step-workspace-main">
            {#if activeStep === 'images'}
          <ImagesStep
            images={project.images}
            coloredCharts={project.coloredCharts}
            coloredChartsManual={project.coloredChartsManual}
            onSetColoredCharts={setColoredCharts}
            onResetColoredCharts={resetColoredCharts}
            onContinue={() => selectStep('gridding')}
            {repository}
            selectionStorageKey={chartSelectionStorageKey(project.id, 'images')}
            xsdImagePositions={project.xsdImagePositions}
            onSetXsdImagePositions={setXsdImagePositions}
            onImport={importImages}
            onRemoveImage={removeImage}
            onChangeImageKind={changeImageKind}
            onUpdateImageDetails={updateImageDetails}
            onMoveImage={moveImage}
            onRotateImage={rotateImage}
          />
        {:else if activeStep === 'gridding'}
          <GriddingStep
            images={project.images}
            grids={project.grids ?? []}
            {repository}
            selectionStorageKey={chartSelectionStorageKey(project.id, 'gridding')}
            onSetGridCorner={setGridCorner}
            onResetGridCorners={resetGridCorners}
            onSetGridSize={setGridSize}
            onMoveGridMajorLine={moveGridMajorLine}
            onAddGridMajorLine={addGridMajorLine}
            onRemoveGridMajorLine={removeGridMajorLine}
            onSetGridMajorLineIntersection={setGridMajorLineIntersection}
            onSetGridMajorLineBoundaryPoint={setGridMajorLineBoundaryPoint}
            onAddGridBoundaryWavePoint={addGridBoundaryWavePoint}
            onSetGridBoundaryWavePoint={setGridBoundaryWavePoint}
            onRemoveGridBoundaryWavePoint={removeGridBoundaryWavePoint}
            onAddGridMajorLineWavePoint={addGridMajorLineWavePoint}
            onSetGridMajorLineWavePoint={setGridMajorLineWavePoint}
            onRemoveGridMajorLineWavePoint={removeGridMajorLineWavePoint}
            onResetGridWarp={resetGridWarp}
            onSetGridStraightening={setGridStraightening}
            onOpenImages={() => selectStep('images')}
            onContinue={() => selectStep('tracing')}
          />
        {:else if activeStep === 'tracing'}
          <TracingStep
            images={project.images}
            grids={project.grids ?? []}
            flosses={project.flosses}
            assignments={project.assignments}
            activeFlossId={selectedFlossId}
            symbolThreshold={project.symbolThreshold}
            coloredCharts={project.coloredCharts}
            coloredChartsManual={project.coloredChartsManual}
            onSetColoredCharts={setColoredCharts}
            onResetColoredCharts={resetColoredCharts}
            {repository}
            selectionStorageKey={chartSelectionStorageKey(project.id, 'tracing')}
            onAssignCells={assignGridCells}
            onRemoveCells={removeGridCells}
            onResolveCandidates={resolveSymbolCandidates}
            onSetSymbolThreshold={setSymbolThreshold}
            onActivateFloss={activateFloss}
            onContinue={() => selectStep('marking')}
            onOpenImages={() => selectStep('images')}
            onOpenGridding={() => selectStep('gridding')}
          />
            {:else if activeStep === 'marking'}
              <MarkingStep
                images={project.images}
                grids={project.grids ?? []}
                flosses={project.flosses}
                assignments={project.assignments}
                markings={project.markings ?? []}
                parkedFlosses={project.parkedFlosses ?? []}
                parkingAutoAdvance={project.parkingAutoAdvance ?? false}
                activeFlossId={selectedFlossId}
                coloredCharts={project.coloredCharts}
                coloredChartsManual={project.coloredChartsManual}
                onSetColoredCharts={setColoredCharts}
                onResetColoredCharts={resetColoredCharts}
                {repository}
                selectionStorageKey={chartSelectionStorageKey(project.id, 'marking')}
                onToggleMarkedCell={toggleMarkedCell}
                onMarkCells={markGridCells}
                onUnmarkCells={unmarkGridCells}
                onToggleParkedCell={toggleParkedCell}
                onSetParkingAutoAdvance={setParkingAutoAdvance}
                onOpenParkedList={openParkedFlosses}
                onActivateFloss={activateFloss}
                onSelectedImageChange={setMarkingImageId}
                onOpenImages={() => selectStep('images')}
                onOpenGridding={() => selectStep('gridding')}
              />
            {:else if activeStep === 'statistics'}
              <StatisticsStep
                images={project.images}
                grids={project.grids ?? []}
                markings={project.markings ?? []}
                markingActivity={project.markingActivity ?? []}
                onOpenGridding={() => selectStep('gridding')}
              />
            {:else}
              <ExportStep {project} {repository} onOpenImages={() => selectStep('images')} />
            {/if}
          </div>
          {#if legendImagesOpen}
            <LegendImagesPanel
              images={keyImages}
              {repository}
              onClose={() => (showLegendImages = false)}
            />
          {/if}
        </div>
      </main>

      {#if canShowFlossSidebar && flossSidebarOpen}
        <FlossSidebar
          flosses={project.flosses}
          assignedCellCounts={assignedCellCounts}
          activeFlossId={selectedFlossId}
          onSelect={selectFloss}
          onAdd={addFloss}
          onUpdate={updateFloss}
          onRemove={removeFloss}
          allowDeselect={activeStep === 'tracing' || activeStep === 'marking'}
          keyExtractionCount={pendingKeyFlossCount}
          onOpenKeyExtraction={() => (showKeyExtraction = true)}
          onCollapse={() => (flossSidebarOpen = false)}
          parkedFlosses={markingParkedFlosses}
          parkingEnabled={activeStep === 'marking'}
          activeTab={flossSidebarTab}
          onTabChange={(tab) => (flossSidebarTab = tab)}
          onUnparkFloss={unparkFloss}
        />
      {/if}
      {#if canShowFlossSidebar && !flossSidebarOpen}
        <button
          class="floss-sidebar-reopen"
          type="button"
          onclick={() => (flossSidebarOpen = true)}
          aria-label={t('Garn-Seitenleiste einblenden')}
          title={t('Garn-Seitenleiste einblenden')}
        >
          <Icon name="arrow-left" />
          <span>{t('Garne')}</span>
        </button>
      {/if}
    </div>

    <div
      class="touch-history-controls"
      role="group"
      aria-label={t('Rückgängig und Wiederholen')}
    >
      {@render historyButtons()}
    </div>

    {#if showKeyExtraction}
      <KeyFlossExtractionDialog
        keyImages={keyImages}
        flosses={project.flosses}
        candidates={project.keyFlossCandidates ?? []}
        discards={project.keyFlossDiscards ?? []}
        {repository}
        onSetCandidates={setKeyFlossCandidates}
        onUpdateCandidate={updateKeyFlossCandidate}
        onDismissCandidates={dismissKeyFlossCandidates}
        onRemoveDismissedCandidates={removeDismissedKeyFlossCandidates}
        onAcceptCandidates={acceptKeyFlossCandidates}
        onMergeCandidate={mergeKeyFlossCandidate}
        onClose={() => (showKeyExtraction = false)}
      />
    {/if}

    {#if showShortcutHelp}
      <ShortcutHelpDialog onClose={() => (showShortcutHelp = false)} />
    {/if}

    {#if editor.saveStatus === 'saving' || editor.saveStatus === 'error'}
      <div
        class={`touch-save-toast ${editor.saveStatus}`}
        role="status"
        aria-live="polite"
        data-status={editor.saveStatus}
      >
        <span class="touch-save-dot" aria-hidden="true"></span>
        {editor.saveStatus === 'saving' ? t('Speichert …') : t('Speichern fehlgeschlagen')}
      </div>
    {/if}

    <footer class="editor-footer">
      <AppFooter />
    </footer>
  </div>
{:else}
  <div class="editor-state">
    <p>Projekt konnte nicht geladen werden.</p>
    <button class="button" type="button" onclick={onBack}>{t('Zurück zu den Projekten')}</button>
  </div>
{/if}

<style>
  .editor-state {
    display: grid;
    min-height: 60dvh;
    place-content: center;
    justify-items: center;
    gap: var(--space-4);
    padding: var(--space-8);
    text-align: center;
  }

  .editor-page {
    width: min(100% - 2rem, 80rem);
    margin: 0 auto;
    padding: var(--space-5) 0 3rem;
  }

  .editor-footer {
    display: flex;
    justify-content: center;
    margin-top: var(--space-6);
    padding-top: var(--space-4);
    border-top: 1px solid var(--color-border);
  }

  .touch-save-toast {
    display: none;
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .touch-save-toast {
      position: fixed;
      right: 1rem;
      bottom: calc(1rem + env(safe-area-inset-bottom));
      left: 1rem;
      z-index: 70;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      width: fit-content;
      max-width: calc(100vw - 2rem);
      margin: 0 auto;
      padding: 0.55rem 0.85rem;
      border: 1px solid var(--color-border);
      border-radius: 999px;
      background: var(--color-surface);
      color: var(--color-text);
      box-shadow: 0 8px 24px rgb(0 0 0 / 28%);
      font-size: var(--font-size-sm);
      font-weight: 600;
      pointer-events: none;
    }

    .touch-save-dot {
      width: 0.6rem;
      height: 0.6rem;
      flex: 0 0 auto;
      border-radius: 999px;
      background: var(--color-accent);
    }

    .touch-save-toast.error {
      border-color: var(--color-danger);
      color: var(--color-danger);
    }

    .touch-save-toast.error .touch-save-dot {
      background: var(--color-danger);
    }
  }

  .editor-header {
    display: grid;
    gap: var(--space-4);
    padding-bottom: var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }

  .header-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .project-title {
    display: flex;
    flex: 1 1 18rem;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .project-title h1 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: clamp(var(--font-size-xl), 3vw, var(--font-size-2xl));
  }

  .rename-form {
    display: flex;
    flex: 1 1 20rem;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .rename-form .input {
    flex: 1 1 12rem;
  }

  .rename-error {
    flex-basis: 100%;
    margin: 0;
    font-size: var(--font-size-sm);
  }

  .history-controls {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 0.35rem;
    margin-left: auto;
  }

  .history-button {
    width: 2.75rem;
    min-width: 2.75rem;
    height: 2.75rem;
    min-height: 2.75rem;
    padding: 0;
    background: var(--color-surface);
  }

  .shortcut-help-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    width: auto;
    min-width: 2.75rem;
    min-height: 2.75rem;
    padding: 0 var(--space-3);
    background: var(--color-surface);
  }

  .shortcut-help-label {
    font-size: var(--font-size-sm);
    font-weight: 600;
    white-space: nowrap;
  }

  .legend-toggle {
    flex: 0 0 auto;
    gap: 0.3rem;
    height: 2.75rem;
    min-height: 2.75rem;
    padding: 0 0.6rem;
    white-space: nowrap;
  }

  .floss-sidebar-reopen {
    position: fixed;
    top: 50%;
    right: 0;
    z-index: 20;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3rem;
    min-width: 2.75rem;
    min-height: 5rem;
    padding: 0.65rem 0.4rem;
    border: 1px solid var(--color-accent);
    border-right: 0;
    border-radius: var(--radius-sm) 0 0 var(--radius-sm);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    box-shadow: 0 4px 14px rgb(0 0 0 / 25%);
    transform: translateY(-50%);
  }

  .floss-sidebar-reopen span {
    font-size: var(--font-size-sm);
    font-weight: 600;
    letter-spacing: 0.02em;
    writing-mode: vertical-rl;
  }

  .history-button :global(svg) {
    width: 20px;
    height: 20px;
  }

  .history-button:not(:disabled) {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }

  .touch-history-controls {
    display: none;
    position: fixed;
    right: calc(0.9rem + env(safe-area-inset-right));
    bottom: calc(0.9rem + env(safe-area-inset-bottom));
    z-index: 65;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    box-shadow: 0 6px 20px rgb(0 0 0 / 28%);
  }

  .touch-history-controls .history-button {
    border-radius: 999px;
  }

  .header-save-status {
    display: flex;
    align-items: center;
    margin-left: auto;
  }

  .step-nav-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }

  .step-nav {
    display: flex;
    flex: 1 1 auto;
    gap: 0.35rem;
    min-width: 0;
    overflow-x: auto;
    padding-bottom: 0.15rem;
  }

  .step-button {
    flex: 0 0 auto;
    min-height: 2.5rem;
    padding: 0.45rem 0.9rem;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--color-text-muted);
    font-weight: 600;
  }

  .step-button:hover {
    background: var(--color-surface-muted);
    color: var(--color-text);
  }

  .step-button.active {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .editor-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(16rem, 21rem);
    align-items: start;
    gap: var(--space-5);
    margin-top: var(--space-5);
  }

  .remote-update-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-top: var(--space-4);
    padding: 0.85rem var(--space-4);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted, var(--color-bg));
  }

  .remote-update-text {
    display: grid;
    flex: 1 1 18rem;
    gap: var(--space-1);
    min-width: 0;
  }

  .remote-update-text p {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .remote-update-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .remote-update-message {
    margin: var(--space-4) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .editor-body.single-column {
    grid-template-columns: minmax(0, 1fr);
  }

  .step-content {
    min-width: 0;
  }

  .step-workspace {
    display: grid;
    gap: var(--space-4);
    align-items: start;
  }

  .step-workspace-main {
    min-width: 0;
  }

  .step-content :global(.image-viewport),
  .step-content :global(.image-stage),
  .step-content :global(.image-stage img) {
    scroll-margin-top: 12rem;
  }

  .step-workspace.legend-open {
    grid-template-columns: minmax(0, 1fr) minmax(15rem, 19rem);
  }

  .legend-toggle[aria-pressed='true'] {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .editor-header {
      gap: 0.65rem;
      padding-bottom: 0.7rem;
    }

    .header-row {
      gap: var(--space-2);
    }

    .project-title {
      flex: 1 1 8rem;
      gap: 0.35rem;
    }

    .project-title h1 {
      min-width: 0;
      overflow: hidden;
      font-size: clamp(var(--font-size-lg), 3vw, var(--font-size-xl));
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .step-nav-row {
      gap: var(--space-2);
    }

    .step-nav {
      gap: 0.2rem;
    }

    .step-button {
      padding: 0.35rem 0.55rem;
      font-size: var(--font-size-sm);
    }

    .history-controls {
      gap: var(--space-1);
    }

    .shortcut-help-button {
      width: 2.75rem;
      padding: 0;
    }

    .shortcut-help-label {
      display: none;
    }

    .legend-toggle {
      gap: 0.3rem;
      padding: 0 var(--space-2);
      font-size: var(--font-size-sm);
    }
  }

  @media (max-width: 780px) {
    .step-nav {
      gap: 0.15rem;
    }

    .step-button {
      padding: 0.3rem 0.45rem;
      font-size: var(--font-size-sm);
    }

    .legend-toggle {
      padding: 0 0.4rem;
      font-size: var(--font-size-sm);
    }
  }

  @media (max-width: 1100px) {
    .editor-page {
      width: min(100% - 1.5rem, 80rem);
    }

    .editor-body {
      grid-template-columns: minmax(0, 1fr) minmax(13.5rem, 17rem);
      gap: 0.9rem;
    }

    .step-workspace.legend-open {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 700px) {
    .editor-body {
      grid-template-columns: 1fr;
    }

    .step-nav-row {
      gap: 0.45rem;
    }
  }

  @media (pointer: coarse) {
    .step-button {
      min-height: 2.75rem;
    }

    .history-controls .history-button {
      display: none;
    }

    .touch-history-controls {
      display: inline-flex;
    }
  }
</style>
