<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
  import type {
    Floss,
    FlossAssignment,
    GridCellRef,
    ImageMarking,
    ProjectImage,
  } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import ChartOverlayViewer from './ChartOverlayViewer.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    flosses: Floss[];
    assignments: FlossAssignment[];
    markings: ImageMarking[];
    activeFlossId: string | null;
    coloredCharts: boolean;
    repository: ProjectRepository;
    onToggleMarkedCell: (imageId: string, cell: GridCellRef) => void;
    onMarkCells: (imageId: string, cells: GridCellRef[]) => void;
    onUnmarkCells: (imageId: string, cells: GridCellRef[]) => void;
    selectionStorageKey: string;
  }

  let {
    images,
    grids,
    flosses,
    assignments,
    markings,
    activeFlossId,
    coloredCharts,
    repository,
    onToggleMarkedCell,
    onMarkCells,
    onUnmarkCells,
    selectionStorageKey,
  }: Props = $props();
</script>

<div class="step-stack">
  <ChartOverlayViewer
    {images}
    {grids}
    {flosses}
    {assignments}
    {markings}
    {activeFlossId}
    {coloredCharts}
    {repository}
    {onToggleMarkedCell}
    {onMarkCells}
    {onUnmarkCells}
    {selectionStorageKey}
  />
</div>

<style>
  .step-stack {
    display: grid;
    gap: var(--space-4);
  }
</style>
