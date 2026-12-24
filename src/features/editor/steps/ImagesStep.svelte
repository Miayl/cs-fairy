<script lang="ts">
  import { untrack } from 'svelte';
  import {
    getImageDisplayName,
    type ImageKind,
    MAX_XSD_GRID_COLUMNS,
    type ProjectImage,
    type XsdLayout,
  } from '../../../domain/project/model';
  import type { ImageImportResult } from '../../../lib/images/image-import';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import { readChartSelection, writeChartSelection } from '../chart-selection-storage';
  import ImageCard from './ImageCard.svelte';
  import ImageLightbox from './ImageLightbox.svelte';

  interface Props {
    images: ProjectImage[];
    repository: ProjectRepository;
    selectionStorageKey: string;
    xsdLayout: XsdLayout;
    xsdGridColumns: number;
    onSetXsdLayout: (layout: XsdLayout) => void;
    onSetXsdGridColumns: (columns: number) => void;
    onImport: (files: File[], kind: ImageKind) => Promise<ImageImportResult>;
    onRemoveImage: (imageId: string) => void;
    onChangeImageKind: (imageId: string, kind: ImageKind) => void;
    onUpdateImageDetails: (
      imageId: string,
      changes: { displayName?: string; description?: string },
    ) => void;
    onMoveImage: (imageId: string, toIndex: number) => void;
  }

  let {
    images,
    repository,
    selectionStorageKey,
    xsdLayout,
    xsdGridColumns,
    onSetXsdLayout,
    onSetXsdGridColumns,
    onImport,
    onRemoveImage,
    onChangeImageKind,
    onUpdateImageDetails,
    onMoveImage,
  }: Props = $props();

  let importKind = $state<ImageKind>('chart');
  let importing = $state(false);
  let statusMessage = $state<string | null>(null);
  let importErrors = $state<string[]>([]);
  let dragActive = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let viewing = $state<{ image: ProjectImage; url: string } | null>(null);

  const chartImages = $derived(images.filter((image) => image.kind === 'chart'));
  const keyImages = $derived(images.filter((image) => image.kind === 'key'));
  let rememberedChartImageId = $state<string | null>(
    untrack(() => readChartSelection(selectionStorageKey)),
  );

  $effect(() => {
    rememberedChartImageId = readChartSelection(selectionStorageKey);
  });

  const selectedChartImageId = $derived(
    chartImages.some((image) => image.id === rememberedChartImageId)
      ? rememberedChartImageId
      : (chartImages[0]?.id ?? null),
  );

  async function importFiles(files: File[]): Promise<void> {
    if (files.length === 0 || importing) return;

    importing = true;
    statusMessage = null;
    importErrors = [];

    try {
      const result = await onImport(files, importKind);
      if (result.importedCount > 0) {
        statusMessage =
          result.importedCount === 1
            ? t('1 Bild importiert.')
            : t('{count} Bilder importiert.', { count: result.importedCount });
      }
      importErrors = result.errors.map(
        (error) => t('{name} konnte nicht importiert werden.', { name: error.fileName }),
      );
    } catch (error) {
      console.error('Failed to import images', error);
      importErrors = [t('Bilder konnten nicht importiert werden.')];
    } finally {
      importing = false;
      if (fileInput) fileInput.value = '';
    }
  }

  function handleFileChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    void importFiles(files);
  }

  function handleDragOver(event: DragEvent): void {
    event.preventDefault();
    dragActive = true;
  }

  function handleDragLeave(event: DragEvent): void {
    const zone = event.currentTarget as HTMLElement;
    if (!zone.contains(event.relatedTarget as Node | null)) {
      dragActive = false;
    }
  }

  function handleDrop(event: DragEvent): void {
    event.preventDefault();
    dragActive = false;
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    void importFiles(files);
  }

  function moveImage(imageId: string, direction: 'up' | 'down'): void {
    const image = images.find((candidate) => candidate.id === imageId);
    if (!image) return;

    const sameKind = images.filter((candidate) => candidate.kind === image.kind);
    const position = sameKind.findIndex((candidate) => candidate.id === imageId);
    const neighbor = sameKind[position + (direction === 'up' ? -1 : 1)];
    if (!neighbor) return;

    const toIndex = images.findIndex((candidate) => candidate.id === neighbor.id);
    if (toIndex >= 0) onMoveImage(imageId, toIndex);
  }

  const XSD_LAYOUT_OPTIONS: ReadonlyArray<{ id: XsdLayout; label: string; title: string }> = [
    { id: 'vertical', label: 'Vertikal', title: 'Stickvorlagen untereinander anordnen' },
    { id: 'horizontal', label: 'Horizontal', title: 'Stickvorlagen nebeneinander anordnen' },
    {
      id: 'grid',
      label: 'Rasteranordnung',
      title: 'Stickvorlagen in einem Raster anordnen',
    },
  ];

  function changeXsdGridColumns(columns: number): void {
    onSetXsdGridColumns(Math.min(MAX_XSD_GRID_COLUMNS, Math.max(1, columns)));
  }

  function handleXsdGridColumnsChange(event: Event): void {
    const value = Number((event.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(value)) changeXsdGridColumns(Math.trunc(value));
  }

  function openLightbox(image: ProjectImage, url: string): void {
    if (image.kind === 'chart') {
      rememberedChartImageId = image.id;
      writeChartSelection(selectionStorageKey, image.id);
    }
    viewing = { image, url };
  }

  function closeLightbox(): void {
    viewing = null;
  }
</script>

<section class="import-panel" aria-labelledby="import-heading">
  <div class="section-title">
    <h2 id="import-heading">{t('Bilder importieren')}</h2>
    <p class="hint">
      {t('Stickvorlagen dienen als Grundlage für Raster, Zuordnung und Markieren. Legenden dienen als Referenz und zur Extraktion der Garne.')}
    </p>
  </div>

  <div
    class={dragActive ? 'drop-zone drag-active' : 'drop-zone'}
    role="group"
    aria-label={t('Bilder per Drag and Drop importieren')}
    ondragover={handleDragOver}
    ondragleave={handleDragLeave}
    ondrop={handleDrop}
  >
    <p class="drop-hint">{t('Bilder hierher ziehen oder auswählen')}</p>
    <div class="import-controls">
      <label class="field-label inline-field">
        <span>{t('Bildtyp')}</span>
        <select class="input" bind:value={importKind} disabled={importing}>
          <option value="chart">{t('Stickvorlage')}</option>
          <option value="key">{t('Legende')}</option>
        </select>
      </label>
      <button
        class="button button-primary"
        type="button"
        onclick={() => fileInput?.click()}
        disabled={importing}
      >
        <Icon name="upload" />
        {importing ? t('Wird importiert …') : t('Dateien auswählen')}
      </button>
      <input
        bind:this={fileInput}
        class="sr-only"
        type="file"
        accept="image/*,.heic,.heif,image/heic,image/heif"
        multiple
        onchange={handleFileChange}
        disabled={importing}
        aria-label={t('Bilddateien auswählen')}
      />
    </div>
  </div>

  {#if statusMessage}
    <p class="status-message" role="status">{statusMessage}</p>
  {/if}
  {#if importErrors.length > 0}
    <ul class="import-errors" role="alert">
      {#each importErrors as message, index (index)}
        <li>{message}</li>
      {/each}
    </ul>
  {/if}
</section>

{#if images.length === 0}
  <p class="empty-state">{t('Noch keine Bilder importiert.')}</p>
{:else}
  <section class="image-section" aria-labelledby="chart-images-heading">
    <div class="section-title row">
      <div>
        <h2 id="chart-images-heading">{t('Stickvorlagen')}</h2>
        <p class="hint">{t('Werden für Raster, Zuordnung und Markieren verwendet.')}</p>
      </div>
      <span class="count-badge">{chartImages.length}</span>
    </div>

    {#if chartImages.length > 0}
      <div class="xsd-layout-controls">
        <div class="xsd-layout-heading">
          <span class="xsd-layout-title">{t('XSD-Anordnung')}</span>
          <span class="xsd-layout-hint">
            {t('Reihenfolge der Stickvorlagen in der exportierten XSD.')}
          </span>
        </div>
        <div class="xsd-layout-options" role="group" aria-label={t('XSD-Anordnung')}>
          {#each XSD_LAYOUT_OPTIONS as option (option.id)}
            <button
              class={xsdLayout === option.id ? 'button active-toggle xsd-layout-option' : 'button xsd-layout-option'}
              type="button"
              aria-pressed={xsdLayout === option.id}
              title={t(option.title)}
              onclick={() => onSetXsdLayout(option.id)}
            >
              <span class="layout-preview layout-{option.id}" aria-hidden="true">
                <i></i><i></i><i></i><i></i>
              </span>
              {t(option.label)}
            </button>
          {/each}
        </div>
        {#if xsdLayout === 'grid'}
          <div class="xsd-columns-control">
            <label class="xsd-columns-label" for="xsd-grid-columns">{t('Spalten')}</label>
            <div class="xsd-columns-stepper">
              <button
                class="button button-small icon-button"
                type="button"
                aria-label={t('Eine Spalte weniger')}
                title={t('Eine Spalte weniger')}
                disabled={xsdGridColumns <= 1}
                onclick={() => changeXsdGridColumns(xsdGridColumns - 1)}
              >
                −
              </button>
              <input
                id="xsd-grid-columns"
                class="input xsd-columns-input"
                type="number"
                min="1"
                max={MAX_XSD_GRID_COLUMNS}
                step="1"
                value={xsdGridColumns}
                onchange={handleXsdGridColumnsChange}
              />
              <button
                class="button button-small icon-button"
                type="button"
                aria-label={t('Eine Spalte mehr')}
                title={t('Eine Spalte mehr')}
                disabled={xsdGridColumns >= MAX_XSD_GRID_COLUMNS}
                onclick={() => changeXsdGridColumns(xsdGridColumns + 1)}
              >
                +
              </button>
            </div>
          </div>
        {/if}
      </div>
    {/if}

    {#if chartImages.length === 0}
      <p class="empty-section">{t('Keine Stickvorlagen vorhanden.')}</p>
    {:else}
      <ul class="image-list">
        {#each chartImages as image, index (image.id)}
          <li>
            <ImageCard
              {image}
              {repository}
              selected={image.id === selectedChartImageId}
              canMoveUp={index > 0}
              canMoveDown={index < chartImages.length - 1}
              onOpen={openLightbox}
              onKindChange={onChangeImageKind}
              onUpdateDetails={onUpdateImageDetails}
              onMove={moveImage}
              onRemove={onRemoveImage}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="image-section" aria-labelledby="key-images-heading">
    <div class="section-title row">
      <div>
        <h2 id="key-images-heading">{t('Legenden')}</h2>
        <p class="hint">
          {t('Als Referenz und für die Legenden-Extraktion – werden weder markiert noch bearbeitet.')}
        </p>
      </div>
      <span class="count-badge">{keyImages.length}</span>
    </div>

    {#if keyImages.length === 0}
      <p class="empty-section">{t('Keine Legenden vorhanden.')}</p>
    {:else}
      <ul class="image-list">
        {#each keyImages as image, index (image.id)}
          <li>
            <ImageCard
              {image}
              {repository}
              canMoveUp={index > 0}
              canMoveDown={index < keyImages.length - 1}
              onOpen={openLightbox}
              onKindChange={onChangeImageKind}
              onUpdateDetails={onUpdateImageDetails}
              onMove={moveImage}
              onRemove={onRemoveImage}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if viewing}
  <ImageLightbox
    src={viewing.url}
    title={getImageDisplayName(viewing.image)}
    description={viewing.image.description}
    onClose={closeLightbox}
  />
{/if}

<style>
  .import-panel {
    display: grid;
    gap: 0.85rem;
    padding: 1.1rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .section-title h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  .section-title.row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hint {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.88rem;
  }

  .drop-zone {
    display: grid;
    justify-items: center;
    gap: 0.7rem;
    padding: 1.25rem;
    border: 2px dashed var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    text-align: center;
    transition:
      border-color 120ms ease,
      background-color 120ms ease;
  }

  .drop-zone.drag-active {
    border-color: var(--color-accent);
    background: var(--color-surface-muted);
  }

  .drop-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.92rem;
  }

  .import-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.65rem;
  }

  .xsd-layout-controls {
    display: grid;
    gap: 0.6rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .xsd-layout-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.6rem;
  }

  .xsd-layout-title {
    font-weight: 600;
  }

  .xsd-layout-hint {
    color: var(--color-text-muted);
    font-size: 0.82rem;
  }

  .xsd-layout-options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .xsd-layout-option {
    flex: 1 1 7.5rem;
    min-height: 2.5rem;
    justify-content: flex-start;
  }

  .layout-preview {
    display: grid;
    flex: 0 0 auto;
    grid-template-columns: repeat(2, 1fr);
    grid-template-rows: repeat(2, 1fr);
    gap: 2px;
    width: 1.35rem;
    height: 1.35rem;
  }

  .layout-preview i {
    display: block;
    border-radius: 1px;
    background: currentColor;
    opacity: 0.85;
  }

  .layout-vertical {
    grid-template-columns: 1fr;
    grid-template-rows: repeat(3, 1fr);
  }

  .layout-vertical i:nth-child(4),
  .layout-horizontal i:nth-child(4) {
    display: none;
  }

  .layout-horizontal {
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: 1fr;
  }

  .xsd-columns-control {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }

  .xsd-columns-label {
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .xsd-columns-stepper {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .xsd-columns-input {
    width: 5.5rem;
    text-align: center;
  }

  .inline-field {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    white-space: nowrap;
  }

  .inline-field .input {
    width: auto;
    min-width: 9rem;
  }

  .status-message {
    margin: 0;
    color: var(--color-success);
    font-size: 0.9rem;
  }

  .import-errors {
    margin: 0;
    padding-left: 1.2rem;
    color: var(--color-danger);
    font-size: 0.9rem;
  }

  .empty-state,
  .empty-section {
    margin: 0;
    padding: 1rem;
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }

  .empty-state {
    margin-top: 1.1rem;
  }

  .image-section {
    display: grid;
    gap: 0.75rem;
    margin-top: 1.1rem;
  }

  .count-badge {
    display: inline-grid;
    flex: 0 0 auto;
    min-width: 1.8rem;
    height: 1.8rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: 0.85rem;
  }

  .image-list {
    display: grid;
    gap: 0.65rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
