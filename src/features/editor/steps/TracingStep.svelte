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
    repository: ProjectRepository;
    onAssignCells: (input: AssignCellsInput) => void;
    onRemoveCells: (imageId: string, flossId: string, cells: GridCellRef[]) => void;
    onDismissCandidates: (imageId: string, flossId: string, cells: GridCellRef[]) => void;
    onResolveCandidates: (
      imageId: string,
      flossId: string,
      acceptedCells: GridCellRef[],
      dismissedCells: GridCellRef[],
    ) => void;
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
    onRemoveCells,
    onDismissCandidates,
    onResolveCandidates,
    onSetSymbolThreshold,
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
    {repository}
    {onAssignCells}
    {onRemoveCells}
    {onDismissCandidates}
    {onResolveCandidates}
    {onSetSymbolThreshold}
  />
</div>

<style>
  .step-stack {
    display: grid;
    gap: 1rem;
  }
</style>
