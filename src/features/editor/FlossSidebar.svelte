<script lang="ts">
  import { tick, untrack } from 'svelte';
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
    STITCH_TYPES,
    formatFlossStrandCount,
    formatFlossStrandCounts,
    getFlossBrandLabel,
    getFlossIconText,
    getFlossNumberLabel,
    getStitchTypeLabel,
    flossIdentityKey,
    resolveFlossBrand,
    type Floss,
    type FlossBrandId,
    type FlossInput,
    type ParkedFloss,
    type StitchTypeId,
  } from '../../domain/project/model';
  import { t } from '../../lib/i18n.svelte';
  import { downloadExtractedIconsExport } from '../../lib/images/extracted-icons-export';
  import FlossColorSwatch from '../../ui/FlossColorSwatch.svelte';
  import Icon from '../../ui/Icon.svelte';
  import ModalDialog from '../../ui/ModalDialog.svelte';
  import StitchSymbolSvg from '../../ui/StitchSymbolSvg.svelte';
  import { createCoarsePointer } from '../../ui/coarse-pointer.svelte.ts';
  import FlossFormFields from './FlossFormFields.svelte';
  import FlossIconEditorDialog from './FlossIconEditorDialog.svelte';
  import StrandCount from './StrandCount.svelte';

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
    onCollapse?: () => void;
    allowDeselect?: boolean;
    parkedFlosses?: ParkedFloss[];
    parkingEnabled?: boolean;
    activeTab?: 'flosses' | 'parked';
    onTabChange?: (tab: 'flosses' | 'parked') => void;
    onUnparkFloss?: (imageId: string, flossId: string) => void;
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
    onCollapse,
    allowDeselect = false,
    parkedFlosses = [],
    parkingEnabled = false,
    activeTab = 'flosses',
    onTabChange,
    onUnparkFloss,
  }: Props = $props();

  let newStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let newCount = $state(String(DEFAULT_FLOSS_COUNT));
  let newCount2 = $state('');
  let newCount2Touched = $state(false);
  let newBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let newNumber = $state('');
  let newNumber2 = $state('');
  let listElement = $state<HTMLUListElement>();
  const flossItemElements = new Map<string, HTMLLIElement>();
  let lastScrolledActiveFlossId: string | null = null;
  let editingId = $state<string | null>(null);
  let pendingDelete = $state<Floss | null>(null);
  let actionMessage = $state<string | null>(null);
  const coarsePointer = createCoarsePointer();
  let stitchFilter = $state<StitchTypeId | ''>('');
  let countFilter = $state<number | ''>('');
  let searchQuery = $state('');
  let filtersOpen = $state(false);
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
  const activeFilterCount = $derived(
    Number(stitchFilter !== '') +
      Number(countFilter !== '') +
      Number(unassignedOnly) +
      Number(sortMode !== 'default'),
  );
  let editingIconId = $state<string | null>(null);
  const editingIconFloss = $derived(
    flosses.find((floss) => floss.id === editingIconId) ?? null,
  );
  const extractedIconCount = $derived(flosses.filter((floss) => floss.symbolIcon).length);
  const parkedEntries = $derived(
    parkedFlosses.flatMap((parked) => {
      const floss = flosses.find((candidate) => candidate.id === parked.flossId);
      return floss ? [{ parked, floss }] : [];
    }),
  );
  const effectiveTab = $derived(parkingEnabled && activeTab === 'parked' ? 'parked' : 'flosses');
  let editStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let editCount = $state(String(DEFAULT_FLOSS_COUNT));
  let editCount2 = $state(String(DEFAULT_FLOSS_COUNT));
  let editBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let editNumber = $state('');
  let editNumber2 = $state('');
  let addError = $state<string | null>(null);
  let addFormOpen = $state(untrack(() => flosses.length === 0));

  $effect(() => {
    const activeId = activeFlossId;
    if (!activeId) {
      lastScrolledActiveFlossId = null;
      return;
    }
    if (!visibleFlosses.some((floss) => floss.id === activeId)) {
      lastScrolledActiveFlossId = null;
      return;
    }
    if (lastScrolledActiveFlossId === activeId) return;
    lastScrolledActiveFlossId = activeId;
    const targetId = activeId;
    void tick().then(() => {
      if (activeFlossId !== targetId) return;
      const list = listElement;
      const item = flossItemElements.get(targetId);
      if (!list || !item || !list.contains(item)) return;
      const listRect = list.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      let nextScrollTop = list.scrollTop;
      if (itemRect.top < listRect.top) {
        nextScrollTop -= listRect.top - itemRect.top;
      } else if (itemRect.bottom > listRect.bottom) {
        nextScrollTop += itemRect.bottom - listRect.bottom;
      }
      if (nextScrollTop !== list.scrollTop) list.scrollTop = nextScrollTop;
    });
  });

  function registerFlossItem(flossId: string) {
    return (node: HTMLLIElement) => {
      flossItemElements.set(flossId, node);
      return () => {
        if (flossItemElements.get(flossId) === node) flossItemElements.delete(flossId);
      };
    };
  }

  function parseCountInput(value: string): number | null {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
  }

  function syncNewBlendCount(): void {
    if (newCount2Touched) return;
    const hasBlendNumber = newNumber2.trim() !== '';
    const hasCount = parseCountInput(newCount) !== null;
    newCount2 = hasBlendNumber && hasCount ? newCount : '';
  }

  function handleNewCountInput(value: string): void {
    newCount = value;
    syncNewBlendCount();
  }

  function handleNewNumber2Input(value: string): void {
    newNumber2 = value;
    syncNewBlendCount();
  }

  function handleNewCount2Input(): void {
    newCount2Touched = true;
  }

  function handleAdd(event: SubmitEvent): void {
    event.preventDefault();
    const count = parseCountInput(newCount);
    if (count === null) return;
    const hasCount2Value = newCount2.trim() !== '';
    const count2 = hasCount2Value ? parseCountInput(newCount2) : null;
    if (hasCount2Value && count2 === null) return;
    const identity = {
      stitchType: newStitchType,
      count,
      count2,
      brand: newBrand,
      number: newNumber,
      number2: newNumber2,
    };
    const key = flossIdentityKey(identity);
    if (flosses.some((floss) => flossIdentityKey(floss) === key)) {
      addError = t('Ein Garn mit diesen Angaben existiert bereits.');
      return;
    }
    addError = null;
    onAdd(identity);
    newCount = String(DEFAULT_FLOSS_COUNT);
    newCount2 = '';
    newCount2Touched = false;
    newNumber = '';
    newNumber2 = '';
  }

  function startEdit(floss: Floss): void {
    editingId = floss.id;
    editStitchType = floss.stitchType;
    editCount = String(floss.count);
    editCount2 = floss.count2 !== undefined ? String(floss.count2) : '';
    editBrand = resolveFlossBrand(floss.brand);
    editNumber = floss.number ?? '';
    editNumber2 = floss.number2 ?? '';
  }

  function cancelEdit(): void {
    editingId = null;
  }

  function handleSave(event: SubmitEvent, flossId: string): void {
    event.preventDefault();
    const count = parseCountInput(editCount);
    if (count === null) return;
    const hasCount2Value = editCount2.trim() !== '';
    const count2 = hasCount2Value ? parseCountInput(editCount2) : null;
    if (hasCount2Value && count2 === null) return;
    onUpdate(flossId, {
      stitchType: editStitchType,
      count,
      count2,
      brand: editBrand,
      number: editNumber,
      number2: editNumber2,
    });
    editingId = null;
  }

  function getAssignedCellCount(flossId: string): number {
    return assignedCellCounts[flossId] ?? 0;
  }

  function getFlossSummary(floss: Floss): string {
    return [
      getStitchTypeLabel(floss.stitchType),
      formatFlossStrandCounts(floss),
      getFlossNumberLabel(floss),
    ]
      .filter((part) => part.length > 0)
      .join(' · ');
  }

  function getFlossActionName(floss: Floss): string {
    return `${getStitchTypeLabel(floss.stitchType)}${floss.number ? ` ${floss.number}` : ''}`;
  }

  function requestRemoveFloss(floss: Floss): void {
    actionMessage = null;
    pendingDelete = floss;
  }

  function closeRemoveDialog(): void {
    pendingDelete = null;
  }

  function confirmRemoveFloss(): void {
    const floss = pendingDelete;
    if (!floss) return;
    const summary = getFlossSummary(floss);
    pendingDelete = null;
    actionMessage = t('Garn „{summary}“ wurde gelöscht.', { summary });
    onRemove(floss.id);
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

  function selectFlossColor(flossId: string, symbolColor: string): void {
    onUpdate(flossId, { symbolColor });
    editingIconId = null;
  }

  function useExtractedIcon(flossId: string): void {
    onUpdate(flossId, { symbolId: null, symbolColor: null });
    editingIconId = null;
  }

  function exportExtractedIcons(): void {
    downloadExtractedIconsExport(flosses);
  }
</script>

{#snippet flossIcon(floss: Floss)}
  <span class="floss-icon" aria-hidden="true">
    {#if floss.symbolId}
      <StitchSymbolSvg symbolId={floss.symbolId} class="floss-vector-icon" />
    {:else if floss.symbolColor}
      <FlossColorSwatch color={floss.symbolColor} />
    {:else if floss.symbolIcon}
      <img class="floss-symbol-icon" src={floss.symbolIcon} alt="" />
    {:else}
      {getFlossIconText(floss)}
    {/if}
  </span>
{/snippet}

{#snippet flossActionButtons(floss: Floss, labelled: boolean)}
  <button
    class={labelled ? 'button button-small' : 'button button-ghost button-small icon-button'}
    type="button"
    onclick={() => openIconEditor(floss)}
    aria-label={t('Icon von {floss} bearbeiten', {
      floss: getFlossActionName(floss),
    })}
    title={t('Icon bearbeiten')}
  >
    <Icon name="shapes" />
    {#if labelled}{t('Icon bearbeiten')}{/if}
  </button>
  <button
    class={labelled ? 'button button-small' : 'button button-ghost button-small icon-button'}
    type="button"
    onclick={() => startEdit(floss)}
    aria-label={t('Garn {floss} bearbeiten', {
      floss: getFlossActionName(floss),
    })}
    title={t('Bearbeiten')}
  >
    <Icon name="pencil" />
    {#if labelled}{t('Bearbeiten')}{/if}
  </button>
  <button
    class={labelled
      ? 'button button-small danger-text'
      : 'button button-ghost button-small icon-button danger-text'}
    type="button"
    onclick={() => requestRemoveFloss(floss)}
    aria-label={t('Garn {floss} entfernen', {
      floss: getFlossActionName(floss),
    })}
    title={t('Garn entfernen')}
  >
    <Icon name="trash" />
    {#if labelled}{t('Garn entfernen')}{/if}
  </button>
{/snippet}

<aside class="floss-sidebar" aria-labelledby="floss-heading">
  <div class="sidebar-header">
    <h2 id="floss-heading">
      {effectiveTab === 'parked' ? t('Geparkte Garne') : t('Garne')}
    </h2>
    <div class="sidebar-header-actions">
      {#if effectiveTab === 'flosses'}
        <button
          class="button button-ghost button-small icon-button"
          type="button"
          onclick={exportExtractedIcons}
          disabled={extractedIconCount === 0}
          aria-label={t('Extrahierte Icons exportieren')}
          title={extractedIconCount === 0
            ? t('Keine extrahierten Icons vorhanden')
            : t('Extrahierte Icons als JSON für den Vektor-Workflow exportieren')}
        >
          <Icon name="download" />
        </button>
        <span
          class="floss-count"
          title={visibleFlosses.length === flosses.length
            ? t('{count} Garne', { count: flosses.length })
            : t('{visible} von {total} Garnen sichtbar', {
                visible: visibleFlosses.length,
                total: flosses.length,
              })}
        >
          {visibleFlosses.length === flosses.length
            ? flosses.length
            : `${visibleFlosses.length} / ${flosses.length}`}
        </span>
      {/if}
      {#if onCollapse}
        <button
          class="button button-small sidebar-collapse-button"
          type="button"
          onclick={onCollapse}
          aria-label={t('Garn-Seitenleiste einklappen')}
          title={t('Garn-Seitenleiste einklappen')}
        >
          {t('Einklappen')}
          <Icon name="arrow-right" />
        </button>
      {/if}
    </div>
  </div>

  {#if parkingEnabled}
    <div class="sidebar-tabs" role="group" aria-label={t('Garne und geparkte Garne')}>
      <button
        class={effectiveTab === 'flosses' ? 'sidebar-tab active' : 'sidebar-tab'}
        type="button"
        aria-pressed={effectiveTab === 'flosses'}
        onclick={() => onTabChange?.('flosses')}
      >
        {t('Garne')}
      </button>
      <button
        class={effectiveTab === 'parked' ? 'sidebar-tab active' : 'sidebar-tab'}
        type="button"
        aria-pressed={effectiveTab === 'parked'}
        onclick={() => onTabChange?.('parked')}
      >
        {t('Geparkt')}
        <span class="tab-count">{parkedEntries.length}</span>
      </button>
    </div>
  {/if}

  {#if effectiveTab === 'parked'}
    {#if parkedEntries.length === 0}
      <p class="empty-state">{t('Keine Garne geparkt.')}</p>
      <p class="parking-empty-hint">
        {t('Im Markieren-Schritt den Parkmodus aktivieren und ein unmarkiertes Kästchen des aktiven Garns oder ein unzugeordnetes Kästchen antippen.')}
      </p>
    {:else}
      <ul class="parked-list">
        {#each parkedEntries as { parked, floss } (`${parked.imageId}:${parked.flossId}`)}
          <li class={activeFlossId === floss.id ? 'parked-item active' : 'parked-item'}>
            <button
              class="parked-select"
              type="button"
              aria-pressed={activeFlossId === floss.id}
              onclick={() => onSelect?.(floss.id)}
              title={allowDeselect && activeFlossId === floss.id
                ? t('Garn abwählen')
                : t('Garn auswählen')}
            >
              {@render flossIcon(floss)}
              <span class="floss-info">
                <span class="floss-stitch">
                  {getStitchTypeLabel(floss.stitchType)} · <StrandCount count={floss.count} />
                </span>
                <span class="floss-number">
                  {getFlossBrandLabel(floss.brand)}{getFlossNumberLabel(floss)
                    ? ` · ${getFlossNumberLabel(floss)}`
                    : ''}
                </span>
                <span class="floss-assigned">
                  {t('Zeile {row} · Spalte {column}', {
                    row: parked.cell.row + 1,
                    column: parked.cell.column + 1,
                  })}
                </span>
              </span>
            </button>
            {#if onUnparkFloss}
              <button
                class="button button-ghost button-small icon-button parked-remove"
                type="button"
                onclick={() => onUnparkFloss(parked.imageId, parked.flossId)}
                aria-label={t('Parken für {floss} aufheben', {
                  floss: getFlossActionName(floss),
                })}
                title={t('Parken aufheben')}
              >
                <Icon name="close" />
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    {#if actionMessage}
      <p class="floss-status" role="status" aria-live="polite">{actionMessage}</p>
    {/if}

    <section class="add-section">
    <button
      class={addFormOpen
        ? 'button button-small add-toggle'
        : 'button button-primary button-small add-toggle'}
      type="button"
      aria-expanded={addFormOpen}
      aria-controls="add-floss-form"
      onclick={() => (addFormOpen = !addFormOpen)}
    >
      <Icon name={addFormOpen ? 'arrow-up' : 'arrow-down'} />
      {t('Garn anlegen')}
    </button>
    {#if addFormOpen}
      <form
        id="add-floss-form"
        class="add-form"
        onsubmit={handleAdd}
        oninput={() => (addError = null)}
      >
        <FlossFormFields
          bind:stitchType={newStitchType}
          bind:count={newCount}
          bind:count2={newCount2}
          bind:brand={newBrand}
          bind:number={newNumber}
          bind:number2={newNumber2}
          showNumberPlaceholders
          onCountInput={handleNewCountInput}
          onCount2Input={handleNewCount2Input}
          onNumber2Input={handleNewNumber2Input}
        />
        {#if addError}
          <p class="error" role="alert" aria-live="assertive">{addError}</p>
        {/if}
        <button class="button button-primary" type="submit">
          <Icon name="plus" />
          {t('Garn hinzufügen')}
        </button>
      </form>
    {/if}
  </section>

  {#if onOpenKeyExtraction}
    <button
      class="button button-small key-extract-button"
      type="button"
      onclick={onOpenKeyExtraction}
      title={t('Garne aus einer Legende extrahieren')}
    >
      <Icon name="scan" />
      {t('Garne aus Legende extrahieren')}
      {#if keyExtractionCount > 0}
        <span class="key-candidate-badge">{keyExtractionCount}</span>
      {/if}
    </button>
  {/if}

  {#if flosses.length > 0}
    <section class="list-tools" aria-label={t('Garne filtern und sortieren')}>
      <div class="list-toolbar">
        <label class="list-tool-field search-field">
          <span class="sr-only">{t('Suche')}</span>
          <input
            class="input"
            type="search"
            placeholder={t('Stichart, Nummer, Blend-Nr., Icon-Name')}
            autocomplete="off"
            bind:value={searchQuery}
          />
        </label>
        <button
          class="button button-small filter-toggle"
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="floss-filter-panel"
          onclick={() => (filtersOpen = !filtersOpen)}
        >
          <Icon name="filter" />
          {t('Filter')}
          {#if activeFilterCount > 0}
            <span class="filter-badge" aria-hidden="true">{activeFilterCount}</span>
          {/if}
        </button>
      </div>
      <div id="floss-filter-panel" class="filter-panel" hidden={!filtersOpen}>
        <div class="list-tool-row">
          <label class="field-label list-tool-field">
            {t('Stichart filtern')}
            <select class="input" bind:value={stitchFilter}>
              <option value="">{t('Alle')}</option>
              {#each STITCH_TYPES as stitchType (stitchType.id)}
                <option value={stitchType.id}>{t(stitchType.label)}</option>
              {/each}
            </select>
          </label>
          <label class="field-label list-tool-field">
            {t('Anzahl Fäden filtern')}
            <select class="input" bind:value={countFilter}>
              <option value="">{t('Alle')}</option>
              {#each countFilterOptions as count (count)}
                <option value={count}>{formatFlossStrandCount(count)}</option>
              {/each}
            </select>
          </label>
        </div>
        <label
          class="list-toggle"
          title={t('Nur Garne anzeigen, denen noch keine Kästchen zugeordnet sind')}
        >
          <input type="checkbox" bind:checked={unassignedOnly} />
          {t('Nur ohne Kästchen')}
        </label>
        <div class="list-tool-row sort-row">
          <label class="field-label list-tool-field">
            {t('Sortierung')}
            <select class="input" bind:value={sortMode}>
              {#each FLOSS_SORT_MODES as mode (mode.id)}
                <option value={mode.id}>{t(mode.label)}</option>
              {/each}
            </select>
          </label>
          {#if hasListOptions}
            <button class="button button-small" type="button" onclick={resetListOptions}>
              {t('Zurücksetzen')}
            </button>
          {/if}
        </div>
      </div>
    </section>
  {/if}

  {#if flosses.length === 0}
    <p class="empty-state">{t('Noch kein Garn.')}</p>
  {:else if visibleFlosses.length === 0}
    <p class="empty-state">{t('Keine Garne für die aktuellen Filter.')}</p>
  {:else}
    <ul class="floss-list" bind:this={listElement}>
      {#each visibleFlosses as floss (floss.id)}
        <li
          class={activeFlossId === floss.id ? 'floss-item active' : 'floss-item'}
          {@attach registerFlossItem(floss.id)}
        >
          {#if editingId === floss.id}
            <form class="edit-form" onsubmit={(event) => handleSave(event, floss.id)}>
              <FlossFormFields
                layout="single-column"
                bind:stitchType={editStitchType}
                bind:count={editCount}
                bind:count2={editCount2}
                bind:brand={editBrand}
                bind:number={editNumber}
                bind:number2={editNumber2}
              />
              <div class="edit-actions">
                <button class="button button-primary button-small" type="submit">{t('Speichern')}</button>
                <button class="button button-small" type="button" onclick={cancelEdit}>
                  {t('Abbrechen')}
                </button>
              </div>
            </form>
          {:else}
            <button
              class="floss-summary floss-select"
              type="button"
              aria-pressed={activeFlossId === floss.id}
              onclick={() => onSelect?.(floss.id)}
              title={allowDeselect && activeFlossId === floss.id
                ? t('Garn abwählen')
                : t('Garn auswählen')}
            >
              {@render flossIcon(floss)}
              <span class="floss-info">
                <span class="floss-stitch">
                  {getStitchTypeLabel(floss.stitchType)} · <StrandCount count={floss.count} />
                  {#if floss.number2 && floss.count2 !== undefined}
                    + <StrandCount count={floss.count2} />
                  {/if}
                </span>
                <span class="floss-number">
                  {getFlossBrandLabel(floss.brand)}{getFlossNumberLabel(floss)
                    ? ` · ${getFlossNumberLabel(floss)}`
                    : ''}
                </span>
                {#if getAssignedCellCount(floss.id) > 0}
                  <span class="floss-assigned">
                    {t('{count} Kästchen', { count: getAssignedCellCount(floss.id) })}
                  </span>
                {/if}
              </span>
            </button>

            {#if coarsePointer.current}
              <details class="floss-menu">
                <summary
                  class="button button-small icon-button floss-menu-toggle"
                  aria-label={t('Weitere Aktionen für {name}', {
                    name: getFlossActionName(floss),
                  })}
                  title={t('Weitere Aktionen')}
                >
                  <span aria-hidden="true">⋯</span>
                </summary>
                <div class="floss-menu-panel">
                  {@render flossActionButtons(floss, true)}
                </div>
              </details>
            {:else}
              <div class="floss-actions">
                {@render flossActionButtons(floss, false)}
              </div>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {/if}

  {#if pendingDelete}
    <ModalDialog
      title={t('Garn löschen?')}
      class="floss-delete-dialog"
      size="sm"
      onClose={closeRemoveDialog}
    >
      <p class="floss-delete-question">
        {t('Garn „{summary}“ wirklich löschen?', { summary: getFlossSummary(pendingDelete) })}
      </p>
      {#if getAssignedCellCount(pendingDelete.id) === 1}
        <p class="floss-delete-note">{t('Dabei wird auch 1 zugeordnetes Kästchen entfernt.')}</p>
      {:else if getAssignedCellCount(pendingDelete.id) > 1}
        <p class="floss-delete-note">
          {t('Dabei werden auch {count} zugeordnete Kästchen entfernt.', {
            count: getAssignedCellCount(pendingDelete.id),
          })}
        </p>
      {/if}
      {#snippet footer()}
        <button class="button" type="button" onclick={closeRemoveDialog} data-autofocus>
          {t('Abbrechen')}
        </button>
        <button class="button button-danger" type="button" onclick={confirmRemoveFloss}>
          {t('Löschen')}
        </button>
      {/snippet}
    </ModalDialog>
  {/if}

  {#if editingIconFloss}
    {#key editingIconFloss.id}
      <FlossIconEditorDialog
        floss={editingIconFloss}
        onSelectSymbol={(symbolId) => selectStitchSymbol(editingIconFloss.id, symbolId)}
        onSelectColor={(color) => selectFlossColor(editingIconFloss.id, color)}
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
    gap: var(--space-4);
    min-width: 0;
    max-height: calc(100vh - 2rem);
    padding: 1.1rem;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
  }

  .floss-sidebar > :not(.floss-list) {
    flex: 0 0 auto;
  }

  .floss-status {
    margin: 0;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--color-success-border);
    border-radius: var(--radius-sm);
    background: var(--color-success-surface);
    color: var(--color-success);
    font-size: var(--font-size-sm);
    line-height: 1.35;
  }

  .floss-delete-question {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .floss-delete-note {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }

  .sidebar-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .sidebar-header h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .sidebar-header-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.35rem;
    margin-left: auto;
  }

  .sidebar-collapse-button {
    border-color: var(--color-accent);
    color: var(--color-text);
  }

  .sidebar-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem;
    padding: 0.25rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
  }

  .sidebar-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: 2.2rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid transparent;
    border-radius: calc(var(--radius-sm) - 1px);
    background: transparent;
    color: var(--color-text-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    cursor: pointer;
  }

  .sidebar-tab.active {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .sidebar-tab:focus-visible,
  .parked-select:focus-visible,
  .parked-remove:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .tab-count {
    display: inline-grid;
    min-width: 1.35rem;
    height: 1.35rem;
    place-content: center;
    padding: 0 var(--space-1);
    border-radius: 999px;
    background: rgb(255 255 255 / 22%);
    font-size: var(--font-size-xs);
  }

  .sidebar-tab:not(.active) .tab-count {
    background: var(--color-surface);
    color: var(--color-text-muted);
  }

  .parking-empty-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
    line-height: 1.4;
  }

  .parked-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0.15rem 0.3rem 0.15rem 0.2rem;
    list-style: none;
  }

  .parked-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.15rem;
    padding: 0.4rem var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .parked-item.active {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }

  .parked-select {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .parked-remove {
    color: var(--color-text-muted);
  }

  .floss-count {
    display: inline-grid;
    min-width: 1.75rem;
    height: 1.75rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .key-extract-button {
    justify-content: center;
    width: 100%;
    gap: 0.4rem;
  }

  .add-section {
    display: grid;
    gap: var(--space-2);
  }

  .add-toggle {
    width: 100%;
    gap: 0.4rem;
    font-weight: 600;
  }

  .add-section .add-form {
    padding: 0.6rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
  }

  .key-candidate-badge {
    display: inline-grid;
    min-width: 1.25rem;
    height: 1.25rem;
    place-content: center;
    padding: 0 var(--space-1);
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .add-form,
  .edit-form {
    display: grid;
    gap: 0.65rem;
  }

  .list-tools {
    display: grid;
    gap: 0.45rem;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
  }

  .list-toolbar {
    display: flex;
    align-items: stretch;
    gap: 0.4rem;
    min-width: 0;
  }

  .search-field {
    flex: 1 1 auto;
    min-width: 0;
  }

  .filter-toggle {
    flex: 0 0 auto;
    min-height: 2.15rem;
    gap: 0.3rem;
    white-space: nowrap;
  }

  .filter-badge {
    display: inline-grid;
    min-width: 1.1rem;
    height: 1.1rem;
    place-content: center;
    padding: 0 var(--space-1);
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .filter-panel {
    display: grid;
    gap: 0.45rem;
    padding-top: var(--space-2);
    border-top: 1px solid var(--color-border);
  }

  .filter-panel[hidden] {
    display: none;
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
    font-size: var(--font-size-xs);
  }

  .list-tools .input {
    min-width: 0;
    min-height: 2.15rem;
    padding: 0.3rem 0.45rem;
    font-size: var(--font-size-sm);
  }

  .list-toggle {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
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
    font-size: var(--font-size-sm);
  }

  .floss-list {
    display: grid;
    flex: 0 1 auto;
    gap: 0.4rem;
    min-height: 0;
    margin: 0;
    padding: 0.15rem 0.3rem 0.15rem 0.2rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    list-style: none;
  }

  .floss-item {
    display: grid;
    gap: 0.3rem;
    padding: 0.45rem var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .floss-item > .edit-form {
    grid-column: 1 / -1;
  }

  .floss-item.active {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }

  .floss-summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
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
    width: 2.1rem;
    height: 2.1rem;
    place-content: center;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: 0.4rem;
    background: var(--color-surface);
    color: var(--color-accent);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }

  .floss-symbol-icon {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .floss-icon :global(.floss-vector-icon) {
    width: 1.7rem;
    height: 1.7rem;
    color: var(--color-text);
  }

  .floss-info {
    display: grid;
    min-width: 0;
    line-height: 1.25;
  }

  .floss-stitch {
    font-size: var(--font-size-sm);
    font-weight: 600;
  }

  .floss-number {
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .floss-assigned {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
  }

  .floss-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.15rem;
  }

  .edit-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .danger-text {
    color: var(--color-danger);
  }

  .floss-menu {
    list-style: none;
  }

  .floss-menu > summary {
    display: grid;
    min-width: 2rem;
    min-height: 2rem;
    place-content: center;
    padding: 0;
    font-size: var(--font-size-lg);
    font-weight: 700;
    line-height: 1;
    list-style: none;
    cursor: pointer;
  }

  .floss-menu > summary::-webkit-details-marker {
    display: none;
  }

  .floss-menu[open] {
    grid-column: 1 / -1;
    display: grid;
    gap: 0.4rem;
  }

  .floss-menu[open] > summary {
    justify-self: end;
  }

  .floss-menu-panel {
    display: grid;
    gap: 0.35rem;
    padding-top: 0.4rem;
    border-top: 1px dashed var(--color-border);
  }

  .floss-menu-panel .button {
    justify-content: flex-start;
    width: 100%;
    gap: 0.4rem;
  }

  /* Keep each floss on one compact row where the sidebar is wide enough. */
  @media (min-width: 1101px) and (pointer: fine) {
    .floss-item {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
    }

    .floss-actions {
      align-self: center;
    }
  }

  @media (pointer: coarse) {
    .sidebar-tab,
    .parked-select,
    .parked-remove {
      min-height: 2.75rem;
    }

    .list-tools .input {
      min-height: 2.75rem;
      font-size: var(--font-size-md);
    }

    .filter-toggle {
      min-height: 2.75rem;
    }

    .floss-item:has(.floss-menu) {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
    }

    .floss-menu {
      grid-column: 2;
      grid-row: 1;
      justify-self: end;
    }

    .floss-menu[open] {
      grid-column: 1 / -1;
      grid-row: 2;
      justify-self: stretch;
    }

    .floss-menu > summary,
    .floss-menu-panel .button {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  }

  @media (max-width: 700px) {
    .floss-sidebar {
      position: static;
      max-height: none;
      overflow: visible;
    }

    .floss-list {
      max-height: min(55vh, 30rem);
    }
  }
</style>
