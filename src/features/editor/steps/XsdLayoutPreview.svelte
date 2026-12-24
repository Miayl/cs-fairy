<script lang="ts">
  import { getEffectiveXsdImagePositions } from '../../../domain/project/xsd-layout';
  import { getImageDisplayName, type ProjectImage, type XsdImagePosition } from '../../../domain/project/model';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import XsdLayoutThumb from './XsdLayoutThumb.svelte';

  interface Props {
    images: ProjectImage[];
    repository: ProjectRepository;
    positions: readonly XsdImagePosition[];
  }

  let { images, repository, positions }: Props = $props();

  const layout = $derived.by(() => {
    const effective = getEffectiveXsdImagePositions(images, positions);
    const imageById = new Map(images.map((image) => [image.id, image]));
    const maxRow = effective.reduce((max, position) => Math.max(max, position.row), -1);
    const maxColumn = effective.reduce((max, position) => Math.max(max, position.column), -1);
    const rows = Math.max(1, maxRow + 1);
    const columns = Math.max(1, maxColumn + 1);
    const byCell = new Map(effective.map((position) => [`${position.row}:${position.column}`, position.imageId]));
    const cells: Array<{ key: string; image: ProjectImage | null }> = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const key = `${row}:${column}`;
        const imageId = byCell.get(key);
        cells.push({ key, image: imageId ? (imageById.get(imageId) ?? null) : null });
      }
    }
    const summary = effective
      .flatMap((position) => {
        const image = imageById.get(position.imageId);
        return image
          ? [`${getImageDisplayName(image)} (${position.row + 1}/${position.column + 1})`]
          : [];
      })
      .join(', ');
    return { columns, cells, summary };
  });
</script>

<div
  class="xsd-layout-preview"
  style={`--preview-columns: ${layout.columns};`}
  role="img"
  aria-label={t('Aktuelle XSD-Anordnung: {summary}', { summary: layout.summary })}
>
  {#each layout.cells as cell (cell.key)}
    {#if cell.image}
      <span class="xsd-preview-cell occupied" title={getImageDisplayName(cell.image)}>
        <XsdLayoutThumb image={cell.image} {repository} />
      </span>
    {:else}
      <span class="xsd-preview-cell empty" aria-hidden="true"></span>
    {/if}
  {/each}
</div>

<style>
  .xsd-layout-preview {
    display: grid;
    grid-template-columns: repeat(var(--preview-columns, 1), minmax(2.3rem, 1fr));
    gap: 0.2rem;
    width: min(100%, 16rem);
    max-height: 6.2rem;
    overflow: auto;
    padding: 0.2rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }

  .xsd-preview-cell {
    display: grid;
    min-height: 2.1rem;
    place-items: center;
    overflow: hidden;
    border-radius: 0.3rem;
  }

  .xsd-preview-cell.occupied {
    border: 1px solid var(--color-border);
  }

  .xsd-preview-cell.empty {
    border: 1px dashed var(--color-border);
    opacity: 0.45;
  }

  .xsd-preview-cell :global(.xsd-layout-thumb),
  .xsd-preview-cell :global(.xsd-layout-thumb-placeholder) {
    height: 2.1rem;
    border-radius: 0;
  }

  @media (pointer: coarse) {
    .xsd-layout-preview {
      max-height: 8rem;
    }

    .xsd-preview-cell,
    .xsd-preview-cell :global(.xsd-layout-thumb),
    .xsd-preview-cell :global(.xsd-layout-thumb-placeholder) {
      min-height: 2.6rem;
      height: 2.6rem;
    }
  }
</style>
