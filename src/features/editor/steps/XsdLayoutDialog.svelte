<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { getImageDisplayName, type ProjectImage, type XsdImagePosition } from '../../../domain/project/model';
  import {
    getEffectiveXsdImagePositions,
    MAX_XSD_LAYOUT_AXIS,
  } from '../../../domain/project/xsd-layout';
  import { t } from '../../../lib/i18n.svelte';
  import type { ProjectRepository } from '../../../lib/storage/project-repository';
  import Icon from '../../../ui/Icon.svelte';
  import XsdLayoutThumb from './XsdLayoutThumb.svelte';

  interface Props {
    images: ProjectImage[];
    repository: ProjectRepository;
    positions: readonly XsdImagePosition[];
    onApply: (positions: XsdImagePosition[]) => void;
    onClose: () => void;
  }

  let { images, repository, positions, onApply, onClose }: Props = $props();

  const initialBoard = untrack(() => {
    const initialPositions = getEffectiveXsdImagePositions(images, positions);
    const maxColumn = initialPositions.reduce(
      (max, position) => Math.max(max, position.column),
      -1,
    );
    const maxRow = initialPositions.reduce((max, position) => Math.max(max, position.row), -1);
    const maxInitialColumns =
      typeof window !== 'undefined' && window.innerWidth <= 900 ? 3 : 4;
    return {
      positions: initialPositions,
      columns: Math.min(
        MAX_XSD_LAYOUT_AXIS,
        Math.max(2, Math.min(images.length, maxInitialColumns), maxColumn + 1),
      ),
      rows: Math.min(MAX_XSD_LAYOUT_AXIS, Math.max(2, maxRow + 1)),
    };
  });
  const maxBoardColumns = $derived(Math.min(MAX_XSD_LAYOUT_AXIS, images.length));
  const maxBoardRows = $derived(maxBoardColumns);

  let layoutDialog = $state<HTMLDialogElement>();
  let layoutDraft = $state<XsdImagePosition[]>(initialBoard.positions);
  let boardColumns = $state(initialBoard.columns);
  let boardRows = $state(initialBoard.rows);
  let selectedLayoutImageId = $state<string | null>(null);
  let returnFocus: HTMLElement | null = null;

  function restoreFocus(): void {
    if (returnFocus?.isConnected) {
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
  }

  const imageById = $derived(new Map(images.map((image) => [image.id, image])));
  const selectedLayoutImage = $derived(
    selectedLayoutImageId ? (imageById.get(selectedLayoutImageId) ?? null) : null,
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
    for (let row = 0; row < boardRows; row += 1) {
      for (let column = 0; column < boardColumns; column += 1) {
        const imageId = imageByCell.get(`${row}:${column}`);
        cells.push({
          row,
          column,
          image: imageId ? (imageById.get(imageId) ?? null) : null,
        });
      }
    }
    return cells;
  });

  onMount(() => {
    returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    layoutDialog?.showModal();
    requestAnimationFrame(() => {
      const firstCell = layoutDialog?.querySelector<HTMLButtonElement>(
        '.xsd-layout-cell.occupied',
      );
      if (firstCell) firstCell.focus({ preventScroll: true });
      else layoutDialog?.focus({ preventScroll: true });
    });
    return () => restoreFocus();
  });

  function closeDialog(): void {
    layoutDialog?.close();
    restoreFocus();
    onClose();
  }

  function handleCancel(event: Event): void {
    event.preventDefault();
    closeDialog();
  }

  function handleBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) closeDialog();
  }

  function applyLayout(): void {
    layoutDialog?.close();
    restoreFocus();
    onApply(layoutDraft.map((position) => ({ ...position })));
    onClose();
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

  function addColumn(): void {
    if (boardColumns < maxBoardColumns) boardColumns += 1;
  }

  function addRow(): void {
    if (boardRows < maxBoardRows) boardRows += 1;
  }
</script>

<dialog
  bind:this={layoutDialog}
  class="xsd-layout-dialog"
  aria-labelledby="xsd-layout-heading"
  oncancel={handleCancel}
  onclick={handleBackdropClick}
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
        onclick={closeDialog}
        aria-label={t('Schließen')}
        title={t('Schließen')}
      >
        <Icon name="close" />
      </button>
    </header>

    <div
      class="xsd-layout-board"
      style={`--layout-columns: ${boardColumns};`}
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
      <p class="xsd-layout-selection-status" role="status" aria-live="polite">
        {t('Ausgewählt: {name}. Jetzt ein Zielkästchen antippen.', {
          name: getImageDisplayName(selectedLayoutImage),
        })}
      </p>
    {/if}

    <div class="xsd-layout-board-actions">
      <button
        class="button button-small"
        type="button"
        disabled={boardColumns >= maxBoardColumns}
        onclick={addColumn}
      >
        <Icon name="columns" />
        {t('Spalte hinzufügen')}
      </button>
      <button
        class="button button-small"
        type="button"
        disabled={boardRows >= maxBoardRows}
        onclick={addRow}
      >
        <Icon name="rows" />
        {t('Zeile hinzufügen')}
      </button>
    </div>

    <footer class="xsd-layout-dialog-footer">
      <button class="button" type="button" onclick={closeDialog}>{t('Abbrechen')}</button>
      <button class="button button-primary" type="button" onclick={applyLayout}>
        {t('Übernehmen')}
      </button>
    </footer>
  </div>
</dialog>

<style>
  .xsd-layout-dialog {
    width: min(calc(100vw - 1rem), 56rem);
    max-width: calc(100vw - 1rem);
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
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    max-height: calc(100dvh - 1rem);
    padding: var(--space-4);
    padding-bottom: max(1rem, env(safe-area-inset-bottom));
    overflow: hidden;
  }

  .xsd-layout-dialog-header {
    display: flex;
    flex: 0 0 auto;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .xsd-layout-dialog-header h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .xsd-layout-dialog-hint {
    margin: 0.3rem 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .xsd-layout-board {
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: repeat(var(--layout-columns), minmax(5rem, 1fr));
    gap: var(--space-2);
    min-height: 0;
    padding: 0.15rem;
    overflow: auto;
    overscroll-behavior: contain;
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
    font-size: var(--font-size-xs);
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
    flex: 0 0 auto;
    margin: 0;
    padding: 0.4rem 0.55rem;
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
    color: var(--color-text);
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .xsd-layout-board-actions,
  .xsd-layout-dialog-footer {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .xsd-layout-dialog-footer {
    justify-content: flex-end;
  }

  @media (max-width: 600px), (pointer: coarse) {
    .xsd-layout-dialog-footer {
      flex-direction: column-reverse;
    }

    .xsd-layout-dialog-footer .button {
      width: 100%;
    }
  }
</style>
