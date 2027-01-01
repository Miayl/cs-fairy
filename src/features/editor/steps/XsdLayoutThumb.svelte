<script lang="ts">
  import { getImageRotation, isQuarterTurnRotation } from '../../../domain/project/image-rotation';
  import { getImageDisplayName, type ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import { createImageBlobResource } from '../image-blob-resource.svelte.ts';

  interface Props {
    image: ProjectImage;
    repository: ProjectRepository;
  }

  let { image, repository }: Props = $props();

  const preview = createImageBlobResource(() => repository, () => image.id, {
    notFoundError: '',
    loadError: '',
    logLabel: 'xsd layout preview',
  });
  const rotation = $derived(getImageRotation(image));
  const isQuarterTurn = $derived(isQuarterTurnRotation(rotation));
</script>

<span class="xsd-layout-thumb-frame">
  {#if preview.url}
    <img
      class={isQuarterTurn ? 'xsd-layout-thumb rotated-quarter' : 'xsd-layout-thumb'}
      style={`--image-rotation: ${rotation}deg;`}
      src={preview.url}
      alt=""
      loading="lazy"
      decoding="async"
    />
  {:else}
    <span class="xsd-layout-thumb-placeholder" aria-hidden="true">
      {getImageDisplayName(image).slice(0, 2)}
    </span>
  {/if}
</span>

<style>
  .xsd-layout-thumb-frame {
    display: grid;
    width: 100%;
    height: 3.2rem;
    place-content: center;
    overflow: hidden;
    border-radius: calc(var(--radius-sm) - 1px);
    background: var(--color-surface-muted);
    container-type: size;
  }

  .xsd-layout-thumb {
    display: block;
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    transform: rotate(var(--image-rotation, 0deg));
  }

  .xsd-layout-thumb.rotated-quarter {
    max-width: 100cqh;
    max-height: 100cqw;
  }

  .xsd-layout-thumb-placeholder {
    display: grid;
    width: 100%;
    height: 100%;
    place-content: center;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }
</style>
