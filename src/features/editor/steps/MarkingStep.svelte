<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
  import type {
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
    assignments: FlossAssignment[];
    markings: ImageMarking[];
    activeFlossId: string | null;
    repository: ProjectRepository;
    onToggleMarkedCell: (imageId: string, cell: GridCellRef) => void;
    onMarkCells: (imageId: string, cells: GridCellRef[]) => void;
    onUnmarkCells: (imageId: string, cells: GridCellRef[]) => void;
    selectionStorageKey: string;
  }

  let {
    images,
    grids,
    assignments,
    markings,
    activeFlossId,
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
    {assignments}
    {markings}
    {activeFlossId}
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
    gap: 1rem;
  }
</style>
