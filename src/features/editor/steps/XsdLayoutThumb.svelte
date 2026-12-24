<script lang="ts">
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
</script>

{#if preview.url}
  <img class="xsd-layout-thumb" src={preview.url} alt="" />
{:else}
  <span class="xsd-layout-thumb-placeholder" aria-hidden="true">
    {getImageDisplayName(image).slice(0, 2)}
  </span>
{/if}

<style>
  .xsd-layout-thumb,
  .xsd-layout-thumb-placeholder {
    display: grid;
    width: 100%;
    height: 3.2rem;
    border-radius: calc(var(--radius-sm) - 1px);
    background: var(--color-surface-muted);
  }

  .xsd-layout-thumb {
    object-fit: contain;
  }

  .xsd-layout-thumb-placeholder {
    place-content: center;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }
</style>
