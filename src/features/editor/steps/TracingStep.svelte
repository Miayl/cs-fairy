<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
  import type {
    Floss,
    FlossAssignment,
    GridCellRef,
    ProjectImage,
  } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import AssignmentViewer from './AssignmentViewer.svelte';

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
    onRemoveCells: (imageId: string, flossId: string, cells: GridCellRef[]) => void;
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
</script>

<div class="step-stack">
  <AssignmentViewer
    {images}
    {grids}
    {flosses}
    {assignments}
    {activeFlossId}
    {symbolThreshold}
    {coloredCharts}
    {coloredChartsManual}
    {onSetColoredCharts}
    {onResetColoredCharts}
    {repository}
    {onAssignCells}
    {onRemoveCells}
    {onResolveCandidates}
    {onSetSymbolThreshold}
    {onActivateFloss}
    {onContinue}
    {onOpenImages}
    {onOpenGridding}
    {selectionStorageKey}
  />
</div>

<style>
  .step-stack {
    display: grid;
    gap: var(--space-4);
  }
</style>
