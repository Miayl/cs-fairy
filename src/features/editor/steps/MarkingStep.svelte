<script lang="ts">
  import type { ImageGrid } from '../../../domain/gridding/model';
  import type { ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import ChartOverlayViewer from './ChartOverlayViewer.svelte';
  import StepPlaceholder from './StepPlaceholder.svelte';

  interface Props {
    images: ProjectImage[];
    grids: ImageGrid[];
    repository: ProjectRepository;
  }

  let { images, grids, repository }: Props = $props();
</script>

<div class="step-stack">
  <StepPlaceholder
    title="Marking"
    description="Das Markieren fertiger Kästchen und der Flächenmodus folgen in einem späteren Schritt."
  />
  <ChartOverlayViewer {images} {grids} {repository} />
</div>

<style>
  .step-stack {
    display: grid;
    gap: 1rem;
  }
</style>
