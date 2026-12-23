<script lang="ts">
  import type { ImageKind, ProjectImage } from '../../../domain/project/model';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';

  interface Props {
    image: ProjectImage;
    repository: ProjectRepository;
    canMoveUp: boolean;
    canMoveDown: boolean;
    onOpen: (image: ProjectImage, url: string) => void;
    onKindChange: (imageId: string, kind: ImageKind) => void;
    onMove: (imageId: string, direction: 'up' | 'down') => void;
    onRemove: (imageId: string) => void;
  }

  let {
    image,
    repository,
    canMoveUp,
    canMoveDown,
    onOpen,
    onKindChange,
    onMove,
    onRemove,
  }: Props = $props();

  let previewUrl = $state<string | null>(null);
  let previewFailed = $state(false);
  let selectedKind = $state<ImageKind>('chart');

  $effect(() => {
    selectedKind = image.kind;
  });

  $effect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const imageId = image.id;

    previewUrl = null;
    previewFailed = false;

    repository
      .getImageBlob(imageId)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          previewFailed = true;
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        previewUrl = objectUrl;
      })
      .catch((error) => {
        console.error('Failed to load image preview', imageId, error);
        if (!cancelled) previewFailed = true;
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });

  function handleKindChange(): void {
    onKindChange(image.id, selectedKind);
  }

  function handleOpen(): void {
    if (previewUrl) onOpen(image, previewUrl);
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
</script>

<article class="image-card">
  <button
    class="preview-button"
    type="button"
    onclick={handleOpen}
    disabled={!previewUrl}
    aria-label={`${image.fileName} im Vollbild ansehen`}
  >
    {#if previewUrl}
      <img src={previewUrl} alt="" />
    {:else if previewFailed}
      <span class="preview-state">Vorschau nicht verfügbar</span>
    {:else}
      <span class="preview-state">Vorschau lädt …</span>
    {/if}
  </button>

  <div class="image-details">
    <h3>{image.fileName}</h3>
    <p class="image-meta">{image.width} × {image.height} px · {formatFileSize(image.size)}</p>

    <label class="field-label compact-field">
      Bildtyp
      <select class="input compact-input" bind:value={selectedKind} onchange={handleKindChange}>
        <option value="chart">Stickvorlage</option>
        <option value="key">Legendenbild</option>
      </select>
    </label>

    <div class="image-actions">
      <button
        class="button button-small icon-button"
        type="button"
        onclick={handleOpen}
        disabled={!previewUrl}
        aria-label={`${image.fileName} im Vollbild ansehen`}
        title="Vollbild"
      >
        <Icon name="expand" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={() => onMove(image.id, 'up')}
        disabled={!canMoveUp}
        aria-label={`${image.fileName} nach oben verschieben`}
        title="Nach oben"
      >
        <Icon name="arrow-up" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={() => onMove(image.id, 'down')}
        disabled={!canMoveDown}
        aria-label={`${image.fileName} nach unten verschieben`}
        title="Nach unten"
      >
        <Icon name="arrow-down" />
      </button>
      <button
        class="button button-small icon-button danger-text"
        type="button"
        onclick={() => onRemove(image.id)}
        aria-label={`${image.fileName} entfernen`}
        title="Entfernen"
      >
        <Icon name="trash" />
      </button>
    </div>
  </div>
</article>

<style>
  .image-card {
    display: grid;
    grid-template-columns: 10rem minmax(0, 1fr);
    gap: 1rem;
    padding: 0.85rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .preview-button {
    display: grid;
    width: 100%;
    aspect-ratio: 4 / 3;
    place-content: center;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
  }

  .preview-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .preview-state {
    padding: 0.5rem;
    font-size: 0.8rem;
    text-align: center;
  }

  .image-details {
    display: grid;
    align-content: start;
    gap: 0.55rem;
    min-width: 0;
  }

  .image-details h3 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: 1rem;
  }

  .image-meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.85rem;
  }

  .compact-field {
    max-width: 12rem;
    font-size: 0.82rem;
  }

  .compact-input {
    min-height: 2rem;
    padding: 0.25rem 0.45rem;
    font-size: 0.9rem;
  }

  .image-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .danger-text {
    color: var(--color-danger);
  }

  @media (max-width: 560px) {
    .image-card {
      grid-template-columns: 1fr;
    }

    .preview-button {
      max-height: 12rem;
    }
  }
</style>
