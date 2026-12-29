<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
  import type {
    Floss,
    FlossAssignment,
    GridCellRef,
    ImageMarking,
    ParkedFloss,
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
    onOpenParkedList?: () => void;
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
    onOpenParkedList,
    onActivateFloss,
    onSelectedImageChange,
    onOpenImages,
    onOpenGridding,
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
    {parkedFlosses}
    {parkingAutoAdvance}
    {activeFlossId}
    {coloredCharts}
    {coloredChartsManual}
    {onSetColoredCharts}
    {onResetColoredCharts}
    {repository}
    {onToggleMarkedCell}
    {onMarkCells}
    {onUnmarkCells}
    {onToggleParkedCell}
    {onSetParkingAutoAdvance}
    {onOpenParkedList}
    {onActivateFloss}
    {onSelectedImageChange}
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
