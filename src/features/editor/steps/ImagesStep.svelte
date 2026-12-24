<script lang="ts">
  import { untrack } from 'svelte';
  import {
    getImageDisplayName,
    type ImageKind,
    type ProjectImage,
    type XsdImagePosition,
  } from '../../../domain/project/model';
  import {
    getEffectiveXsdImagePositions,
    MAX_XSD_LAYOUT_AXIS,
  } from '../../../domain/project/xsd-layout';
  import type { ImageImportResult } from '../../../lib/images/image-import';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import { readChartSelection, writeChartSelection } from '../chart-selection-storage';
  import ImageCard from './ImageCard.svelte';
  import ImageLightbox from './ImageLightbox.svelte';
  import XsdLayoutThumb from './XsdLayoutThumb.svelte';

  interface Props {
    images: ProjectImage[];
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
  }

  let {
    images,
    repository,
    selectionStorageKey,
    xsdImagePositions,
    onSetXsdImagePositions,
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
  let layoutDialog = $state<HTMLDialogElement>();
  let layoutDraft = $state<XsdImagePosition[]>([]);
  let layoutBoardColumns = $state(2);
  let layoutBoardRows = $state(2);
  let selectedLayoutImageId = $state<string | null>(null);

  const chartImages = $derived(images.filter((image) => image.kind === 'chart'));
  const keyImages = $derived(images.filter((image) => image.kind === 'key'));
  const layoutImageById = $derived(new Map(chartImages.map((image) => [image.id, image])));
  const selectedLayoutImage = $derived(
    selectedLayoutImageId ? (layoutImageById.get(selectedLayoutImageId) ?? null) : null,
  );
  const layoutCells = $derived.by(() => {
    const imageByCell = new Map<string, string>();
    for (const position of layoutDraft) {
      imageByCell.set(`${position.row}:${position.column}`, position.imageId);
    }
    const cells: Array<{
      row: number;
      column: number;
      image: ProjectImage | null;
    }> = [];
    for (let row = 0; row < layoutBoardRows; row += 1) {
      for (let column = 0; column < layoutBoardColumns; column += 1) {
        const imageId = imageByCell.get(`${row}:${column}`);
        cells.push({
          row,
          column,
          image: imageId ? (layoutImageById.get(imageId) ?? null) : null,
        });
      }
    }
    return cells;
  });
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

  function openLayoutDialog(): void {
    const positions = getEffectiveXsdImagePositions(images, xsdImagePositions);
    layoutDraft = positions;
    const maxColumn = positions.reduce((max, position) => Math.max(max, position.column), -1) + 1;
    const maxRow = positions.reduce((max, position) => Math.max(max, position.row), -1) + 1;
    layoutBoardColumns = Math.min(
      MAX_XSD_LAYOUT_AXIS,
      Math.max(2, Math.min(chartImages.length, 4), maxColumn),
    );
    layoutBoardRows = Math.min(MAX_XSD_LAYOUT_AXIS, Math.max(2, maxRow));
    selectedLayoutImageId = null;
    layoutDialog?.showModal();
  }

  function closeLayoutDialog(): void {
    layoutDialog?.close();
    selectedLayoutImageId = null;
  }

  function handleLayoutDialogCancel(event: Event): void {
    event.preventDefault();
    closeLayoutDialog();
  }

  function handleLayoutDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) closeLayoutDialog();
  }

  function applyLayout(): void {
    onSetXsdImagePositions(layoutDraft.map((position) => ({ ...position })));
    closeLayoutDialog();
  }

  function selectLayoutCell(row: number, column: number): void {
    const target = layoutDraft.find(
      (position) => position.row === row && position.column === column,
    );
    if (!selectedLayoutImageId) {
      if (target) selectedLayoutImageId = target.imageId;
      return;
    }
    if (target?.imageId === selectedLayoutImageId) {
      selectedLayoutImageId = null;
      return;
    }
    const selected = layoutDraft.find(
      (position) => position.imageId === selectedLayoutImageId,
    );
    if (!selected) {
      selectedLayoutImageId = target?.imageId ?? null;
      return;
    }
    layoutDraft = layoutDraft.map((position) => {
      if (position.imageId === selectedLayoutImageId) {
        return { ...position, row, column };
      }
      if (target && position.imageId === target.imageId) {
        return { ...position, row: selected.row, column: selected.column };
      }
      return position;
    });
    selectedLayoutImageId = null;
  }

  function addLayoutColumn(): void {
    if (layoutBoardColumns >= Math.min(MAX_XSD_LAYOUT_AXIS, chartImages.length)) return;
    layoutBoardColumns += 1;
  }

  function addLayoutRow(): void {
    if (layoutBoardRows >= Math.min(MAX_XSD_LAYOUT_AXIS, chartImages.length)) return;
    layoutBoardRows += 1;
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

    {#if chartImages.length > 1}
      <div class="xsd-layout-summary">
        <span class="xsd-layout-summary-text">
          <strong>{t('XSD-Anordnung')}</strong>
          {t('Bestimmt die Anordnung der Stickvorlagen in der exportierten XSD.')}
        </span>
        <button class="button button-small" type="button" onclick={openLayoutDialog}>
          <Icon name="columns" />
          {t('Layout ändern')}
        </button>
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

{#if chartImages.length > 1}
  <dialog
    bind:this={layoutDialog}
    class="xsd-layout-dialog"
    aria-labelledby="xsd-layout-heading"
    oncancel={handleLayoutDialogCancel}
    onclick={handleLayoutDialogClick}
  >
    <div class="xsd-layout-dialog-content">
      <header class="xsd-layout-dialog-header">
        <div>
          <h2 id="xsd-layout-heading">{t('XSD-Layout')}</h2>
          <p class="xsd-layout-dialog-hint">
            {t('Tippe ein Bild an und danach auf ein Kästchen, um es zu verschieben. Tippst du auf ein belegtes Kästchen, werden die Plätze getauscht.')}
          </p>
        </div>
        <button
          class="button button-ghost icon-button"
          type="button"
          onclick={closeLayoutDialog}
          aria-label={t('Schließen')}
          title={t('Schließen')}
        >
          <Icon name="close" />
        </button>
      </header>

      <div
        class="xsd-layout-board"
        style={`--layout-columns: ${layoutBoardColumns};`}
        aria-label={t('XSD-Anordnung')}
      >
        {#each layoutCells as cell (`${cell.row}:${cell.column}`)}
          {#if cell.image}
            <button
              class={selectedLayoutImageId === cell.image.id
                ? 'xsd-layout-cell occupied selected'
                : 'xsd-layout-cell occupied'}
              type="button"
              aria-pressed={selectedLayoutImageId === cell.image.id}
              aria-label={t('{name}, Zeile {row}, Spalte {column}', {
                name: getImageDisplayName(cell.image),
                row: cell.row + 1,
                column: cell.column + 1,
              })}
              onclick={() => selectLayoutCell(cell.row, cell.column)}
            >
              <XsdLayoutThumb image={cell.image} {repository} />
              <span class="xsd-layout-cell-name">{getImageDisplayName(cell.image)}</span>
              {#if selectedLayoutImageId === cell.image.id}
                <span class="xsd-layout-cell-check" aria-hidden="true">
                  <Icon name="check" />
                </span>
              {/if}
            </button>
          {:else}
            <button
              class="xsd-layout-cell empty"
              type="button"
              aria-label={t('Leeres Kästchen, Zeile {row}, Spalte {column}', {
                row: cell.row + 1,
                column: cell.column + 1,
              })}
              onclick={() => selectLayoutCell(cell.row, cell.column)}
            >
              <Icon name="plus" />
            </button>
          {/if}
        {/each}
      </div>

      {#if selectedLayoutImage}
        <p class="xsd-layout-selection-status" role="status">
          {t('Ausgewählt: {name}. Jetzt ein Zielkästchen antippen.', {
            name: getImageDisplayName(selectedLayoutImage),
          })}
        </p>
      {/if}

      <div class="xsd-layout-board-actions">
        <button
          class="button button-small"
          type="button"
          disabled={layoutBoardColumns >= Math.min(MAX_XSD_LAYOUT_AXIS, chartImages.length)}
          onclick={addLayoutColumn}
        >
          <Icon name="columns" />
          {t('Spalte hinzufügen')}
        </button>
        <button
          class="button button-small"
          type="button"
          disabled={layoutBoardRows >= Math.min(MAX_XSD_LAYOUT_AXIS, chartImages.length)}
          onclick={addLayoutRow}
        >
          <Icon name="rows" />
          {t('Zeile hinzufügen')}
        </button>
      </div>

      <footer class="xsd-layout-dialog-footer">
        <button class="button" type="button" onclick={closeLayoutDialog}>
          {t('Abbrechen')}
        </button>
        <button class="button button-primary" type="button" onclick={applyLayout}>
          {t('Übernehmen')}
        </button>
      </footer>
    </div>
  </dialog>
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

  .xsd-layout-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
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
    gap: 0.25rem 0.5rem;
    color: var(--color-text-muted);
    font-size: 0.88rem;
    line-height: 1.4;
  }

  .xsd-layout-summary-text strong {
    color: var(--color-text);
  }

  .xsd-layout-dialog {
    width: min(calc(100vw - 1rem), 56rem);
    max-height: calc(100dvh - 1rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: 0 18px 50px rgb(0 0 0 / 35%);
  }

  .xsd-layout-dialog::backdrop {
    background: rgb(0 0 0 / 60%);
  }

  .xsd-layout-dialog-content {
    display: grid;
    gap: 0.85rem;
    max-height: calc(100dvh - 1rem);
    padding: 1rem;
    overflow: auto;
  }

  .xsd-layout-dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .xsd-layout-dialog-header h2 {
    margin: 0;
    font-size: 1.15rem;
  }

  .xsd-layout-dialog-hint {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: 0.88rem;
    line-height: 1.4;
  }

  .xsd-layout-board {
    display: grid;
    grid-template-columns: repeat(var(--layout-columns), minmax(0, 1fr));
    gap: 0.5rem;
    max-height: min(55dvh, 32rem);
    padding: 0.15rem;
    overflow: auto;
  }

  .xsd-layout-cell {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: 0.35rem;
    min-height: 5.6rem;
    padding: 0.4rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .xsd-layout-cell.occupied:hover {
    border-color: var(--color-accent);
  }

  .xsd-layout-cell.selected {
    border-color: var(--color-accent);
    background: var(--color-surface-muted);
    box-shadow: 0 0 0 2px var(--color-accent);
  }

  .xsd-layout-cell.empty {
    align-items: center;
    justify-content: center;
    border-style: dashed;
    background: transparent;
    color: var(--color-text-muted);
  }

  .xsd-layout-cell.empty:hover {
    border-color: var(--color-accent);
    color: var(--color-text);
  }

  .xsd-layout-cell-name {
    display: -webkit-box;
    overflow: hidden;
    font-size: 0.78rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .xsd-layout-cell-check {
    position: absolute;
    top: 0.3rem;
    right: 0.3rem;
    display: inline-grid;
    width: 1.35rem;
    height: 1.35rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .xsd-layout-selection-status {
    margin: 0;
    padding: 0.4rem 0.55rem;
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-size: 0.88rem;
    font-weight: 600;
  }

  .xsd-layout-board-actions,
  .xsd-layout-dialog-footer {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .xsd-layout-dialog-footer {
    justify-content: flex-end;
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
