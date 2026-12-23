<script lang="ts">
  import type { FlossChanges } from '../../domain/project/actions';
  import {
    filterAndSortFlosses,
    FLOSS_SORT_MODES,
    type FlossSortMode,
    getFlossCountOptions,
  } from '../../domain/project/floss-list';
  import {
    DEFAULT_FLOSS_BRAND,
    DEFAULT_FLOSS_COUNT,
    DEFAULT_STITCH_TYPE,
    FLOSS_BRANDS,
    STITCH_TYPES,
    formatFlossStrandCount,
    getFlossBrandLabel,
    getFlossIconText,
    getFlossNumberLabel,
    getStitchTypeLabel,
    resolveFlossBrand,
    type Floss,
    type FlossBrandId,
    type FlossInput,
    type StitchTypeId,
  } from '../../domain/project/model';
  import { downloadExtractedIconsExport } from '../../lib/images/extracted-icons-export';
  import Icon from '../../ui/Icon.svelte';
  import StitchSymbolSvg from '../../ui/StitchSymbolSvg.svelte';
  import FlossIconEditorDialog from './FlossIconEditorDialog.svelte';

  interface Props {
    flosses: Floss[];
    assignedCellCounts?: Record<string, number>;
    activeFlossId?: string | null;
    onSelect?: (flossId: string) => void;
    onAdd: (input: FlossInput) => void;
    onUpdate: (flossId: string, changes: FlossChanges) => void;
    onRemove: (flossId: string) => void;
    keyExtractionCount?: number;
    onOpenKeyExtraction?: () => void;
  }

  let {
    flosses,
    assignedCellCounts = {},
    activeFlossId = null,
    onSelect,
    onAdd,
    onUpdate,
    onRemove,
    keyExtractionCount = 0,
    onOpenKeyExtraction,
  }: Props = $props();

  let newStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let newCount = $state(String(DEFAULT_FLOSS_COUNT));
  let newBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let newNumber = $state('');
  let newNumber2 = $state('');
  let editingId = $state<string | null>(null);
  let stitchFilter = $state<StitchTypeId | ''>('');
  let countFilter = $state<number | ''>('');
  let searchQuery = $state('');
  let unassignedOnly = $state(false);
  let sortMode = $state<FlossSortMode>('default');
  const flossCountOptions = $derived(getFlossCountOptions(flosses));
  const countFilterOptions = $derived(
    countFilter !== '' && !flossCountOptions.includes(countFilter)
      ? [...flossCountOptions, countFilter].sort((left, right) => left - right)
      : flossCountOptions,
  );
  const visibleFlosses = $derived(
    filterAndSortFlosses(flosses, {
      stitchType: stitchFilter,
      count: countFilter,
      search: searchQuery,
      unassignedOnly,
      assignedCellCounts,
      sort: sortMode,
    }),
  );
  const hasListOptions = $derived(
    stitchFilter !== '' ||
      countFilter !== '' ||
      searchQuery.trim() !== '' ||
      unassignedOnly ||
      sortMode !== 'default',
  );
  let editingIconId = $state<string | null>(null);
  const editingIconFloss = $derived(
    flosses.find((floss) => floss.id === editingIconId) ?? null,
  );
  const extractedIconCount = $derived(flosses.filter((floss) => floss.symbolIcon).length);
  let editStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let editCount = $state(String(DEFAULT_FLOSS_COUNT));
  let editBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let editNumber = $state('');
  let editNumber2 = $state('');

  function handleAdd(event: SubmitEvent): void {
    event.preventDefault();
    const count = Number(newCount);
    if (!Number.isInteger(count) || count < 1) return;
    onAdd({
      stitchType: newStitchType,
      count,
      brand: newBrand,
      number: newNumber,
      number2: newNumber2,
    });
    newCount = String(DEFAULT_FLOSS_COUNT);
    newNumber = '';
    newNumber2 = '';
  }

  function startEdit(floss: Floss): void {
    editingId = floss.id;
    editStitchType = floss.stitchType;
    editCount = String(floss.count);
    editBrand = resolveFlossBrand(floss.brand);
    editNumber = floss.number ?? '';
    editNumber2 = floss.number2 ?? '';
  }

  function cancelEdit(): void {
    editingId = null;
  }

  function handleSave(event: SubmitEvent, flossId: string): void {
    event.preventDefault();
    const count = Number(editCount);
    if (!Number.isInteger(count) || count < 1) return;
    onUpdate(flossId, {
      stitchType: editStitchType,
      count,
      brand: editBrand,
      number: editNumber,
      number2: editNumber2,
    });
    editingId = null;
  }

  function getAssignedCellCount(flossId: string): number {
    return assignedCellCounts[flossId] ?? 0;
  }

  function resetListOptions(): void {
    stitchFilter = '';
    countFilter = '';
    searchQuery = '';
    unassignedOnly = false;
    sortMode = 'default';
  }

  function openIconEditor(floss: Floss): void {
    editingIconId = floss.id;
  }

  function closeIconEditor(): void {
    editingIconId = null;
  }

  function selectStitchSymbol(flossId: string, symbolId: string): void {
    onUpdate(flossId, { symbolId });
    editingIconId = null;
  }

  function useExtractedIcon(flossId: string): void {
    onUpdate(flossId, { symbolId: null });
    editingIconId = null;
  }

  function exportExtractedIcons(): void {
    downloadExtractedIconsExport(flosses);
  }

  function readNumberInput(event: Event): string {
    const input = event.currentTarget as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '');
    if (input.value !== digits) input.value = digits;
    return digits;
  }

  function handleNewNumberInput(event: Event): void {
    newNumber = readNumberInput(event);
  }

  function handleNewCountInput(event: Event): void {
    newCount = (event.currentTarget as HTMLInputElement).value;
  }

  function handleEditCountInput(event: Event): void {
    editCount = (event.currentTarget as HTMLInputElement).value;
  }

  function handleNewNumber2Input(event: Event): void {
    newNumber2 = readNumberInput(event);
  }

  function handleEditNumberInput(event: Event): void {
    editNumber = readNumberInput(event);
  }

  function handleEditNumber2Input(event: Event): void {
    editNumber2 = readNumberInput(event);
  }
</script>

<aside class="floss-sidebar" aria-labelledby="floss-heading">
  <div class="sidebar-header">
    <h2 id="floss-heading">Garne</h2>
    <div class="sidebar-header-actions">
      <button
        class="button button-ghost button-small icon-button"
        type="button"
        onclick={exportExtractedIcons}
        disabled={extractedIconCount === 0}
        aria-label="Extrahierte Icons exportieren"
        title={extractedIconCount === 0
          ? 'Keine extrahierten Icons vorhanden'
          : 'Extrahierte Icons als JSON für den Vektor-Workflow exportieren'}
      >
        <Icon name="download" />
      </button>
      <span
        class="floss-count"
        title={visibleFlosses.length === flosses.length
          ? `${flosses.length} Garne`
          : `${visibleFlosses.length} von ${flosses.length} Garnen sichtbar`}
      >
        {visibleFlosses.length === flosses.length
          ? flosses.length
          : `${visibleFlosses.length} / ${flosses.length}`}
      </span>
    </div>
  </div>

  {#if onOpenKeyExtraction}
    <button
      class="button button-small key-extract-button"
      type="button"
      onclick={onOpenKeyExtraction}
      title="Garne aus einem Legendenbild extrahieren"
    >
      <Icon name="scan" />
      Garne aus Legendenbild extrahieren
      {#if keyExtractionCount > 0}
        <span class="key-candidate-badge">{keyExtractionCount}</span>
      {/if}
    </button>
  {/if}

  <form class="add-form" onsubmit={handleAdd}>
    <label class="field-label">
      Stichart
      <select class="input" bind:value={newStitchType}>
        {#each STITCH_TYPES as stitchType (stitchType.id)}
          <option value={stitchType.id}>{stitchType.label}</option>
        {/each}
      </select>
    </label>

    <label class="field-label">
      Anzahl Fäden
      <input
        class="input"
        type="number"
        min="1"
        step="1"
        inputmode="numeric"
        required
        value={newCount}
        oninput={handleNewCountInput}
      />
    </label>

    <label class="field-label">
      Marke
      <select class="input" bind:value={newBrand}>
        {#each FLOSS_BRANDS as brand (brand.id)}
          <option value={brand.id}>{brand.label}</option>
        {/each}
      </select>
    </label>

    <label class="field-label">
      Nummer (optional)
      <input
        class="input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        placeholder="z. B. 310"
        maxlength="10"
        autocomplete="off"
        value={newNumber}
        oninput={handleNewNumberInput}
      />
    </label>

    <label class="field-label field-wide">
      Blend-Nummer (optional)
      <input
        class="input"
        type="text"
        inputmode="numeric"
        pattern="[0-9]*"
        placeholder="z. B. 379"
        maxlength="10"
        autocomplete="off"
        value={newNumber2}
        oninput={handleNewNumber2Input}
      />
    </label>

    <button class="button button-primary add-submit" type="submit">
      <Icon name="plus" />
      Garn hinzufügen
    </button>
  </form>

  {#if flosses.length > 0}
    <section class="list-tools" aria-label="Garne filtern und sortieren">
      <label class="field-label list-tool-field">
        Suche
        <input
          class="input"
          type="search"
          placeholder="Stichart, Nummer, Blend-Nr."
          autocomplete="off"
          bind:value={searchQuery}
        />
      </label>
      <div class="list-tool-row">
        <label class="field-label list-tool-field">
          Stichart filtern
          <select class="input" bind:value={stitchFilter}>
            <option value="">Alle</option>
            {#each STITCH_TYPES as stitchType (stitchType.id)}
              <option value={stitchType.id}>{stitchType.label}</option>
            {/each}
          </select>
        </label>
        <label class="field-label list-tool-field">
          Anzahl Fäden filtern
          <select class="input" bind:value={countFilter}>
            <option value="">Alle</option>
            {#each countFilterOptions as count (count)}
              <option value={count}>{formatFlossStrandCount(count)}</option>
            {/each}
          </select>
        </label>
      </div>
      <label
        class="list-toggle"
        title="Nur Garne anzeigen, denen noch keine Kästchen zugeordnet sind"
      >
        <input type="checkbox" bind:checked={unassignedOnly} />
        Nur ohne Kästchen
      </label>
      <div class="list-tool-row sort-row">
        <label class="field-label list-tool-field">
          Sortierung
          <select class="input" bind:value={sortMode}>
            {#each FLOSS_SORT_MODES as mode (mode.id)}
              <option value={mode.id}>{mode.label}</option>
            {/each}
          </select>
        </label>
        {#if hasListOptions}
          <button class="button button-small" type="button" onclick={resetListOptions}>
            Zurücksetzen
          </button>
        {/if}
      </div>
    </section>
  {/if}

  {#if flosses.length === 0}
    <p class="empty-state">Noch kein Garn.</p>
  {:else if visibleFlosses.length === 0}
    <p class="empty-state">Keine Garne für die aktuellen Filter.</p>
  {:else}
    <ul class="floss-list">
      {#each visibleFlosses as floss (floss.id)}
        <li class={activeFlossId === floss.id ? 'floss-item active' : 'floss-item'}>
          {#if editingId === floss.id}
            <form class="edit-form" onsubmit={(event) => handleSave(event, floss.id)}>
              <label class="field-label">
                Stichart
                <select class="input" bind:value={editStitchType}>
                  {#each STITCH_TYPES as stitchType (stitchType.id)}
                    <option value={stitchType.id}>{stitchType.label}</option>
                  {/each}
                </select>
              </label>

              <label class="field-label">
                Anzahl Fäden
                <input
                  class="input"
                  type="number"
                  min="1"
                  step="1"
                  inputmode="numeric"
                  required
                  value={editCount}
                  oninput={handleEditCountInput}
                />
              </label>

              <label class="field-label">
                Marke
                <select class="input" bind:value={editBrand}>
                  {#each FLOSS_BRANDS as brand (brand.id)}
                    <option value={brand.id}>{brand.label}</option>
                  {/each}
                </select>
              </label>

              <label class="field-label">
                Nummer (optional)
                <input
                  class="input"
                  type="text"
                  inputmode="numeric"
                  pattern="[0-9]*"
                  maxlength="10"
                  autocomplete="off"
                  value={editNumber}
                  oninput={handleEditNumberInput}
                />
              </label>

              <label class="field-label">
                Blend-Nummer (optional)
                <input
                  class="input"
                  type="text"
                  inputmode="numeric"
                  pattern="[0-9]*"
                  maxlength="10"
                  autocomplete="off"
                  value={editNumber2}
                  oninput={handleEditNumber2Input}
                />
              </label>

              <div class="edit-actions">
                <button class="button button-primary button-small" type="submit">Speichern</button>
                <button class="button button-small" type="button" onclick={cancelEdit}>
                  Abbrechen
                </button>
              </div>
            </form>
          {:else}
            <button
              class="floss-summary floss-select"
              type="button"
              aria-pressed={activeFlossId === floss.id}
              onclick={() => onSelect?.(floss.id)}
              title="Garn auswählen"
            >
              <span class="floss-icon" aria-hidden="true">
                {#if floss.symbolId}
                  <StitchSymbolSvg symbolId={floss.symbolId} class="floss-vector-icon" />
                {:else if floss.symbolIcon}
                  <img class="floss-symbol-icon" src={floss.symbolIcon} alt="" />
                {:else}
                  {getFlossIconText(floss)}
                {/if}
              </span>
              <span class="floss-info">
                <span class="floss-stitch">
                  {getStitchTypeLabel(floss.stitchType)} · {formatFlossStrandCount(floss.count)}
                </span>
                <span class="floss-number">
                  {getFlossBrandLabel(floss.brand)}{getFlossNumberLabel(floss)
                    ? ` · ${getFlossNumberLabel(floss)}`
                    : ''}
                </span>
                {#if getAssignedCellCount(floss.id) > 0}
                  <span class="floss-assigned">
                    {getAssignedCellCount(floss.id)} Kästchen zugeordnet
                  </span>
                {/if}
              </span>
            </button>

            <div class="floss-actions">
              <button
                class="button button-ghost button-small icon-button"
                type="button"
                onclick={() => openIconEditor(floss)}
                aria-label={`Icon von ${getStitchTypeLabel(floss.stitchType)}${
                  floss.number ? ` ${floss.number}` : ''
                } bearbeiten`}
                title="Icon bearbeiten"
              >
                <Icon name="shapes" />
              </button>
              <button
                class="button button-ghost button-small icon-button"
                type="button"
                onclick={() => startEdit(floss)}
                aria-label={`Garn ${getStitchTypeLabel(floss.stitchType)} bearbeiten`}
                title="Bearbeiten"
              >
                <Icon name="pencil" />
              </button>
              <button
                class="button button-ghost button-small icon-button danger-text"
                type="button"
                onclick={() => onRemove(floss.id)}
                aria-label={`Garn ${getStitchTypeLabel(floss.stitchType)} entfernen`}
                title="Entfernen"
              >
                <Icon name="trash" />
              </button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if editingIconFloss}
    {#key editingIconFloss.id}
      <FlossIconEditorDialog
        floss={editingIconFloss}
        onSelectSymbol={(symbolId) => selectStitchSymbol(editingIconFloss.id, symbolId)}
        onUseExtracted={() => useExtractedIcon(editingIconFloss.id)}
        onClose={closeIconEditor}
      />
    {/key}
  {/if}
</aside>

<style>
  .floss-sidebar {
    position: sticky;
    top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    max-height: calc(100vh - 2rem);
    padding: 1.1rem;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .floss-sidebar > :not(.floss-list) {
    flex: 0 0 auto;
  }

  .sidebar-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .sidebar-header h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  .sidebar-header-actions {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .floss-count {
    display: inline-grid;
    min-width: 1.75rem;
    height: 1.75rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: 0.85rem;
  }

  .key-extract-button {
    justify-content: center;
    width: 100%;
    gap: 0.4rem;
  }

  .key-candidate-badge {
    display: inline-grid;
    min-width: 1.25rem;
    height: 1.25rem;
    place-content: center;
    padding: 0 0.25rem;
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-size: 0.75rem;
    font-weight: 700;
  }

  .add-form,
  .edit-form {
    display: grid;
    gap: 0.65rem;
  }

  .add-form {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem 0.6rem;
    align-items: end;
  }

  .add-form .field-wide,
  .add-form .add-submit {
    grid-column: 1 / -1;
  }

  .list-tools {
    display: grid;
    gap: 0.45rem;
    padding: 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
  }

  .list-tool-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
    align-items: end;
  }

  .list-tool-row.sort-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .list-tool-row.sort-row .button {
    min-height: 2.15rem;
  }

  .list-tools .field-label {
    gap: 0.2rem;
    min-width: 0;
    font-size: 0.78rem;
  }

  .list-tools .input {
    min-width: 0;
    min-height: 2.15rem;
    padding: 0.3rem 0.45rem;
    font-size: 0.82rem;
  }

  .list-toggle {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--color-text-muted);
    font-size: 0.8rem;
    cursor: pointer;
  }

  .list-toggle input {
    width: 1rem;
    height: 1rem;
    margin: 0;
    accent-color: var(--color-accent);
    cursor: pointer;
  }

  .empty-state {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.92rem;
  }

  .floss-list {
    display: grid;
    flex: 0 1 auto;
    gap: 0.55rem;
    min-height: 0;
    margin: 0;
    padding: 0.2rem 0.3rem 0.2rem 0.2rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    list-style: none;
  }

  .floss-item {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .floss-item.active {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }

  .floss-summary {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .floss-select {
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font: inherit;
    text-align: left;
  }

  .floss-select:focus-visible {
    border-radius: var(--radius-sm);
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .floss-icon {
    display: inline-grid;
    flex: 0 0 auto;
    width: 2.25rem;
    height: 2.25rem;
    place-content: center;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: 0.4rem;
    background: var(--color-surface);
    color: var(--color-accent);
    font-size: 0.75rem;
    font-weight: 700;
  }

  .floss-symbol-icon {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .floss-icon :global(.floss-vector-icon) {
    width: 1.8rem;
    height: 1.8rem;
    color: var(--color-text);
  }

  .floss-info {
    display: grid;
    min-width: 0;
  }

  .floss-stitch {
    font-weight: 600;
  }

  .floss-number {
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: 0.88rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .floss-assigned {
    color: var(--color-text-muted);
    font-size: 0.8rem;
  }

  .floss-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.25rem;
  }

  .edit-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .danger-text {
    color: var(--color-danger);
  }

  @media (max-width: 900px) {
    .floss-sidebar {
      position: static;
      max-height: min(70vh, 36rem);
    }
  }
</style>
