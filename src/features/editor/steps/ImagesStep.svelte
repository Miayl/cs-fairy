<script lang="ts">
  import { untrack } from 'svelte';
  import {
    getImageRotation,
    type ImageRotationDirection,
  } from '../../../domain/project/image-rotation';
  import {
    getImageDisplayName,
    type ImageKind,
    type ProjectImage,
    type XsdImagePosition,
  } from '../../../domain/project/model';
  import type { ImageImportResult } from '../../../lib/images/image-import';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import { readChartSelection, writeChartSelection } from '../chart-selection-storage';
  import ImageCard from './ImageCard.svelte';
  import ChartColorSetting from '../ChartColorSetting.svelte';
  import ImageLightbox from './ImageLightbox.svelte';
  import XsdLayoutDialog from './XsdLayoutDialog.svelte';
  import XsdLayoutPreview from './XsdLayoutPreview.svelte';

  interface Props {
    images: ProjectImage[];
    coloredCharts: boolean;
    coloredChartsManual?: boolean;
    onSetColoredCharts: (colored: boolean) => void;
    onResetColoredCharts?: () => Promise<void> | void;
    onContinue?: () => void;
    repository: ProjectRepository;
    selectionStorageKey: string;
    xsdImagePositions: XsdImagePosition[];
    onSetXsdImagePositions: (positions: XsdImagePosition[]) => void;
    onImport: (files: File[], kind: ImageKind) => Promise<ImageImportResult>;
    onRemoveImage: (imageId: string) => void;
    onChangeImageKind: (imageId: string, kind: ImageKind) => void;
    onUpdateImageDetails: (
      imageId: string,
      changes: { displayName?: string; description?: string },
    ) => void;
    onMoveImage: (imageId: string, toIndex: number) => void;
    onRotateImage: (imageId: string, direction: ImageRotationDirection) => void;
  }

  let {
    images,
    coloredCharts,
    coloredChartsManual = false,
    onSetColoredCharts,
    onResetColoredCharts,
    onContinue,
    repository,
    selectionStorageKey,
    xsdImagePositions,
    onSetXsdImagePositions,
    onImport,
    onRemoveImage,
    onChangeImageKind,
    onUpdateImageDetails,
    onMoveImage,
    onRotateImage,
  }: Props = $props();

  let importKind = $state<ImageKind>('chart');
  let importing = $state(false);
  let statusMessage = $state<string | null>(null);
  let importErrors = $state<string[]>([]);
  let dragActive = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let viewingId = $state<string | null>(null);
  let viewingUrl = $state<string | null>(null);
  let layoutDialogOpen = $state(false);

  const chartImages = $derived(images.filter((image) => image.kind === 'chart'));
  const keyImages = $derived(images.filter((image) => image.kind === 'key'));
  const viewingImage = $derived(
    viewingId ? (images.find((image) => image.id === viewingId) ?? null) : null,
  );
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

  function openLightbox(image: ProjectImage, url: string): void {
    if (image.kind === 'chart') {
      rememberedChartImageId = image.id;
      writeChartSelection(selectionStorageKey, image.id);
    }
    viewingId = image.id;
    viewingUrl = url;
  }

  function closeLightbox(): void {
    viewingId = null;
    viewingUrl = null;
  }
</script>

<section class="import-panel" aria-labelledby="import-heading">
  <div class="import-panel-header">
    <div class="section-title">
      <h2 id="import-heading">{t('Bilder importieren')}</h2>
      <p class="hint">
        {t('Stickvorlagen dienen als Grundlage für Raster, Zuordnung und Markieren. Legenden dienen als Referenz und zur Extraktion der Garne.')}
      </p>
    </div>
    {#if chartImages.length > 0 && onContinue}
      <button
        class="button workflow-next-button images-next-button"
        type="button"
        onclick={onContinue}
      >
        <Icon name="arrow-right" />
        {t('Weiter zum Raster')}
      </button>
    {/if}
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
        class={chartImages.length > 0 ? 'button' : 'button button-primary'}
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
    <ChartColorSetting
      coloredCharts={coloredCharts}
      manual={coloredChartsManual}
      hasImages={chartImages.length > 0}
      {onSetColoredCharts}
      {onResetColoredCharts}
    />
  </div>

  {#if statusMessage}
    <p class="status-message" role="status" aria-live="polite">{statusMessage}</p>
  {/if}
  {#if importErrors.length > 0}
    <ul class="import-errors" role="alert" aria-live="assertive">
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

    {#if chartImages.length > 1}
      <div class="xsd-layout-summary">
        <span class="xsd-layout-summary-text">
          <strong>{t('XSD-Anordnung')}</strong>
          {t('Bestimmt die Anordnung der Stickvorlagen in der exportierten XSD.')}
        </span>
        <div class="xsd-layout-summary-controls">
          <div class="xsd-layout-summary-preview">
            <XsdLayoutPreview images={chartImages} {repository} positions={xsdImagePositions} />
          </div>
          <button class="button button-small" type="button" onclick={() => (layoutDialogOpen = true)}>
            <Icon name="columns" />
            {t('Layout ändern')}
          </button>
        </div>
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
              onRotate={onRotateImage}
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
              onRotate={onRotateImage}
              onRemove={onRemoveImage}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if viewingImage && viewingUrl}
  <ImageLightbox
    src={viewingUrl}
    title={getImageDisplayName(viewingImage)}
    description={viewingImage.description}
    rotation={getImageRotation(viewingImage)}
    onRotate={(direction) => onRotateImage(viewingImage.id, direction)}
    onClose={closeLightbox}
  />
{/if}

{#if layoutDialogOpen}
  <XsdLayoutDialog
    images={chartImages}
    {repository}
    positions={xsdImagePositions}
    onApply={onSetXsdImagePositions}
    onClose={() => (layoutDialogOpen = false)}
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
    font-size: var(--font-size-lg);
  }

  .section-title.row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .hint {
    margin: 0.2rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .drop-zone {
    display: grid;
    justify-items: center;
    gap: 0.7rem;
    padding: var(--space-5);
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
    font-size: var(--font-size-sm);
  }

  .import-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.65rem;
  }

  .xsd-layout-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .xsd-layout-summary-text {
    display: flex;
    flex: 1 1 16rem;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .xsd-layout-summary-controls {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .xsd-layout-summary-preview {
    display: flex;
    justify-content: flex-end;
  }

  .xsd-layout-summary-text strong {
    color: var(--color-text);
  }

  .inline-field {
    display: flex;
    align-items: center;
    gap: var(--space-2);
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
    font-size: var(--font-size-sm);
  }

  .import-errors {
    margin: 0;
    padding-left: 1.2rem;
    color: var(--color-danger);
    font-size: var(--font-size-sm);
  }

  .empty-state,
  .empty-section {
    margin: 0;
    padding: var(--space-4);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }

  .empty-state {
    margin-top: 1.1rem;
  }

  .image-section {
    display: grid;
    gap: var(--space-3);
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
    font-size: var(--font-size-sm);
  }

  .image-list {
    display: grid;
    gap: 0.65rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .import-panel-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  .import-panel-header .section-title {
    flex: 1 1 18rem;
    min-width: 0;
  }

  .images-next-button {
    flex: 0 0 auto;
    min-width: 12rem;
  }

  @media (max-width: 1100px), (pointer: coarse) {
    .images-next-button {
      width: 100%;
      min-height: 2.75rem;
    }
  }
</style>
