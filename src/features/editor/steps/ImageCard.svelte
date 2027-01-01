<script lang="ts">
  import {
    getImageRotation,
    getOrientedImageSize,
    isQuarterTurnRotation,
    type ImageRotationDirection,
  } from '../../../domain/project/image-rotation';
  import {
    getImageDisplayName,
    type ImageKind,
    type ProjectImage,
  } from '../../../domain/project/model';
  import { formatBytes } from '../../../lib/format-bytes';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import ModalDialog from '../../../ui/ModalDialog.svelte';
  import { createCoarsePointer } from '../../../ui/coarse-pointer.svelte.ts';
  import { createImageBlobResource } from '../image-blob-resource.svelte.ts';

  interface Props {
    image: ProjectImage;
    repository: ProjectRepository;
    selected?: boolean;
    canMoveUp: boolean;
    canMoveDown: boolean;
    onOpen: (image: ProjectImage, url: string) => void;
    onKindChange: (imageId: string, kind: ImageKind) => void;
    onUpdateDetails: (
      imageId: string,
      changes: { displayName?: string; description?: string },
    ) => void;
    onMove: (imageId: string, direction: 'up' | 'down') => void;
    onRotate: (imageId: string, direction: ImageRotationDirection) => void;
    onRemove: (imageId: string) => void;
  }

  let {
    image,
    repository,
    selected = false,
    canMoveUp,
    canMoveDown,
    onOpen,
    onKindChange,
    onUpdateDetails,
    onMove,
    onRotate,
    onRemove,
  }: Props = $props();

  let selectedKind = $state<ImageKind>('chart');
  let editDialogOpen = $state(false);
  let editDisplayName = $state('');
  let editDescription = $state('');
  const coarsePointer = createCoarsePointer();
  const displayName = $derived(getImageDisplayName(image));
  const rotation = $derived(getImageRotation(image));
  const isQuarterTurn = $derived(isQuarterTurnRotation(rotation));
  const displaySize = $derived(getOrientedImageSize(image.width, image.height, rotation));
  const preview = createImageBlobResource(() => repository, () => image.id, {
    notFoundError: t('Vorschau nicht verfügbar'),
    loadError: t('Vorschau nicht verfügbar'),
    logLabel: 'image preview',
  });

  $effect(() => {
    selectedKind = image.kind;
  });

  function handleKindChange(): void {
    onKindChange(image.id, selectedKind);
  }

  function handleOpen(): void {
    if (preview.url) onOpen(image, preview.url);
  }

  function openEditDialog(): void {
    editDisplayName = image.displayName ?? '';
    editDescription = image.description ?? '';
    editDialogOpen = true;
  }

  function closeEditDialog(): void {
    editDialogOpen = false;
  }

  function handleEditSubmit(event: SubmitEvent): void {
    event.preventDefault();
    onUpdateDetails(image.id, {
      displayName: editDisplayName,
      description: editDescription,
    });
    editDialogOpen = false;
  }
</script>

{#snippet imageSecondaryActions(labelled: boolean)}
  <button
    class={labelled ? 'button button-small' : 'button button-small icon-button'}
    type="button"
    onclick={() => onMove(image.id, 'up')}
    disabled={!canMoveUp}
    aria-label={t('{name} nach oben verschieben', { name: displayName })}
    title={t('Nach oben')}
  >
    <Icon name="arrow-up" />
    {#if labelled}{t('Nach oben')}{/if}
  </button>
  <button
    class={labelled ? 'button button-small' : 'button button-small icon-button'}
    type="button"
    onclick={() => onMove(image.id, 'down')}
    disabled={!canMoveDown}
    aria-label={t('{name} nach unten verschieben', { name: displayName })}
    title={t('Nach unten')}
  >
    <Icon name="arrow-down" />
    {#if labelled}{t('Nach unten')}{/if}
  </button>
  <button
    class={labelled ? 'button button-small danger-text' : 'button button-small icon-button danger-text'}
    type="button"
    onclick={() => onRemove(image.id)}
    aria-label={t('{name} entfernen', { name: displayName })}
    title={t('Bild entfernen')}
  >
    <Icon name="trash" />
    {#if labelled}{t('Bild entfernen')}{/if}
  </button>
{/snippet}

<article class={selected ? 'image-card selected' : 'image-card'}>
  <button
    class="preview-button"
    type="button"
    onclick={handleOpen}
    disabled={!preview.url}
    aria-label={t('{name} im Vollbild ansehen', { name: displayName })}
  >
    {#if preview.url}
      <img
        class={isQuarterTurn ? 'preview-image rotated-quarter' : 'preview-image'}
        style={`--image-rotation: ${rotation}deg;`}
        src={preview.url}
        alt=""
        loading="lazy"
        decoding="async"
      />
    {:else if preview.error !== null}
      <span class="preview-state">{t('Vorschau nicht verfügbar')}</span>
    {:else}
      <span class="preview-state">{t('Vorschau lädt …')}</span>
    {/if}
  </button>

  <div class="image-details">
    <h3>{displayName}</h3>
    <p class="image-meta">
      {displaySize.width} × {displaySize.height} px · {formatBytes(image.size)}
    </p>
    {#if image.description?.trim()}
      <p class="image-description">{image.description}</p>
    {/if}

    <label class="field-label compact-field">
      {t('Bildtyp')}
      <select class="input compact-input" bind:value={selectedKind} onchange={handleKindChange}>
        <option value="chart">{t('Stickvorlage')}</option>
        <option value="key">{t('Legende')}</option>
      </select>
    </label>

    <div class="image-actions">
      <button
        class="button button-small icon-button"
        type="button"
        onclick={handleOpen}
        disabled={!preview.url}
        aria-label={t('{name} im Vollbild ansehen', { name: displayName })}
        title={t('Vollbild')}
      >
        <Icon name="expand" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={() => onRotate(image.id, 'left')}
        aria-label={t('{name} nach links drehen', { name: displayName })}
        title={t('Nach links drehen')}
      >
        <Icon name="rotate-ccw" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={() => onRotate(image.id, 'right')}
        aria-label={t('{name} nach rechts drehen', { name: displayName })}
        title={t('Nach rechts drehen')}
      >
        <Icon name="rotate-cw" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={openEditDialog}
        aria-label={t('Bild bearbeiten')}
        title={t('Bild bearbeiten')}
      >
        <Icon name="pencil" />
      </button>
      {#if coarsePointer.current}
        <details class="image-more-menu">
          <summary
            class="button button-small icon-button image-more-toggle"
            aria-label={t('Weitere Aktionen für {name}', { name: displayName })}
            title={t('Weitere Aktionen')}
          >
            <span aria-hidden="true">⋯</span>
          </summary>
          <div class="image-more-panel">
            {@render imageSecondaryActions(true)}
          </div>
        </details>
      {:else}
        {@render imageSecondaryActions(false)}
      {/if}
    </div>
  </div>
</article>

{#if editDialogOpen}
  <ModalDialog
    title={t('Bild bearbeiten')}
    subtitle={t('Originaldatei: {name}', { name: image.fileName })}
    class="image-edit-dialog"
    size="sm"
    onClose={closeEditDialog}
  >
    <form
      id={`image-edit-form-${image.id}`}
      class="image-edit-form"
      onsubmit={handleEditSubmit}
    >
      <label class="field-label">
        {t('Anzeigename (optional)')}
        <input
          class="input"
          type="text"
          bind:value={editDisplayName}
          placeholder={image.fileName}
          data-autofocus
        />
      </label>
      <label class="field-label">
        {t('Beschreibung / Kommentar (optional)')}
        <textarea class="input" rows="4" bind:value={editDescription}></textarea>
      </label>
    </form>
    {#snippet footer()}
      <button class="button" type="button" onclick={closeEditDialog}>{t('Abbrechen')}</button>
      <button
        class="button button-primary"
        type="submit"
        form={`image-edit-form-${image.id}`}
      >
        {t('Speichern')}
      </button>
    {/snippet}
  </ModalDialog>
{/if}

<style>
  .image-card {
    display: grid;
    grid-template-columns: 10rem minmax(0, 1fr);
    gap: var(--space-4);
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
    container-type: size;
  }

  .preview-image {
    display: block;
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    transform: rotate(var(--image-rotation, 0deg));
  }

  .preview-image.rotated-quarter {
    max-width: 100cqh;
    max-height: 100cqw;
  }

  .preview-state {
    padding: var(--space-2);
    font-size: var(--font-size-xs);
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
    font-size: var(--font-size-md);
  }

  .image-meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .image-description {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-sm);
    line-height: 1.4;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .compact-field {
    max-width: 12rem;
    font-size: var(--font-size-sm);
  }

  .compact-input {
    min-height: 2rem;
    padding: var(--space-1) 0.45rem;
    font-size: var(--font-size-sm);
  }

  .image-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .danger-text {
    color: var(--color-danger);
  }

  .image-more-menu {
    list-style: none;
  }

  .image-more-menu > summary {
    display: grid;
    place-content: center;
    min-width: 2.75rem;
    min-height: 2.75rem;
    font-size: var(--font-size-lg);
    font-weight: 700;
    line-height: 1;
    list-style: none;
    cursor: pointer;
  }

  .image-more-menu > summary::-webkit-details-marker {
    display: none;
  }

  .image-more-menu[open] {
    display: grid;
    flex-basis: 100%;
    gap: 0.35rem;
  }

  .image-more-menu[open] > summary {
    justify-self: end;
  }

  .image-more-panel {
    display: grid;
    gap: 0.35rem;
    padding-top: 0.35rem;
    border-top: 1px dashed var(--color-border);
  }

  .image-more-panel .button {
    justify-content: flex-start;
    width: 100%;
    gap: 0.4rem;
    min-height: 2.75rem;
  }

  .image-edit-form {
    display: grid;
    gap: var(--space-3);
  }

  .image-edit-form textarea.input {
    min-height: 6rem;
    resize: vertical;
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
