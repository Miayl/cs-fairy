<script lang="ts">
  import {
    getImageDisplayName,
    type ImageKind,
    type ProjectImage,
  } from '../../../domain/project/model';
  import { formatBytes } from '../../../lib/format-bytes';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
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
    onRemove,
  }: Props = $props();

  let selectedKind = $state<ImageKind>('chart');
  let editDialog = $state<HTMLDialogElement>();
  let editDisplayName = $state('');
  let editDescription = $state('');
  const displayName = $derived(getImageDisplayName(image));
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
    editDialog?.showModal();
  }

  function closeEditDialog(): void {
    editDialog?.close();
  }

  function handleEditSubmit(event: SubmitEvent): void {
    event.preventDefault();
    onUpdateDetails(image.id, {
      displayName: editDisplayName,
      description: editDescription,
    });
    editDialog?.close();
  }
</script>

<article class={selected ? 'image-card selected' : 'image-card'}>
  <button
    class="preview-button"
    type="button"
    onclick={handleOpen}
    disabled={!preview.url}
    aria-label={t('{name} im Vollbild ansehen', { name: displayName })}
  >
    {#if preview.url}
      <img src={preview.url} alt="" />
    {:else if preview.error !== null}
      <span class="preview-state">{t('Vorschau nicht verfügbar')}</span>
    {:else}
      <span class="preview-state">{t('Vorschau lädt …')}</span>
    {/if}
  </button>

  <div class="image-details">
    <h3>{displayName}</h3>
    <p class="image-meta">{image.width} × {image.height} px · {formatBytes(image.size)}</p>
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
        onclick={openEditDialog}
        aria-label={t('Bild bearbeiten')}
        title={t('Bild bearbeiten')}
      >
        <Icon name="pencil" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={() => onMove(image.id, 'up')}
        disabled={!canMoveUp}
        aria-label={t('{name} nach oben verschieben', { name: displayName })}
        title={t('Nach oben')}
      >
        <Icon name="arrow-up" />
      </button>
      <button
        class="button button-small icon-button"
        type="button"
        onclick={() => onMove(image.id, 'down')}
        disabled={!canMoveDown}
        aria-label={t('{name} nach unten verschieben', { name: displayName })}
        title={t('Nach unten')}
      >
        <Icon name="arrow-down" />
      </button>
      <button
        class="button button-small icon-button danger-text"
        type="button"
        onclick={() => onRemove(image.id)}
        aria-label={t('{name} entfernen', { name: displayName })}
        title={t('Entfernen')}
      >
        <Icon name="trash" />
      </button>
    </div>
  </div>
</article>

<dialog
  bind:this={editDialog}
  class="image-edit-dialog"
  aria-labelledby={`image-edit-heading-${image.id}`}
>
  <form class="image-edit-form" onsubmit={handleEditSubmit}>
    <div class="dialog-header">
      <div>
        <h2 id={`image-edit-heading-${image.id}`}>{t('Bild bearbeiten')}</h2>
        <p class="dialog-subtitle">
          {t('Originaldatei: {name}', { name: image.fileName })}
        </p>
      </div>
      <button
        class="button button-ghost icon-button"
        type="button"
        onclick={closeEditDialog}
        aria-label={t('Schließen')}
        title={t('Schließen')}
      >
        <Icon name="close" />
      </button>
    </div>
    <div class="dialog-body">
      <label class="field-label">
        {t('Anzeigename (optional)')}
        <input
          class="input"
          type="text"
          bind:value={editDisplayName}
          placeholder={image.fileName}
        />
      </label>
      <label class="field-label">
        {t('Beschreibung / Kommentar (optional)')}
        <textarea class="input" rows="4" bind:value={editDescription}></textarea>
      </label>
    </div>
    <div class="dialog-footer">
      <button class="button" type="button" onclick={closeEditDialog}>{t('Abbrechen')}</button>
      <button class="button button-primary" type="submit">{t('Speichern')}</button>
    </div>
  </form>
</dialog>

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

  .image-card.selected {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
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

  .image-description {
    margin: 0;
    color: var(--color-text);
    font-size: 0.88rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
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

  .image-edit-dialog {
    width: min(92vw, 32rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: 0 22px 60px rgb(0 0 0 / 40%);
  }

  .image-edit-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .image-edit-form {
    display: grid;
  }

  .dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.95rem 1.1rem 0.8rem;
    border-bottom: 1px solid var(--color-border);
  }

  .dialog-header h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  .dialog-subtitle {
    margin: 0.25rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }

  .dialog-body {
    display: grid;
    gap: 0.75rem;
    padding: 1rem 1.1rem;
  }

  .dialog-body textarea.input {
    min-height: 6rem;
    resize: vertical;
  }

  .dialog-footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.8rem 1.1rem;
    border-top: 1px solid var(--color-border);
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
