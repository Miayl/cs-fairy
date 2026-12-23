<script lang="ts">
  import type { FlossChanges } from '../../domain/project/actions';
  import {
    DEFAULT_FLOSS_BRAND,
    DEFAULT_STITCH_TYPE,
    FLOSS_BRANDS,
    STITCH_TYPES,
    getFlossBrandLabel,
    getStitchTypeLabel,
    resolveFlossBrand,
    type Floss,
    type FlossBrandId,
    type FlossInput,
    type StitchTypeId,
  } from '../../domain/project/model';
  import Icon from '../../ui/Icon.svelte';

  interface Props {
    flosses: Floss[];
    activeFlossId?: string | null;
    onSelect?: (flossId: string) => void;
    onAdd: (input: FlossInput) => void;
    onUpdate: (flossId: string, changes: FlossChanges) => void;
    onRemove: (flossId: string) => void;
  }

  let {
    flosses,
    activeFlossId = null,
    onSelect,
    onAdd,
    onUpdate,
    onRemove,
  }: Props = $props();

  let newStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let newBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let newNumber = $state('');
  let editingId = $state<string | null>(null);
  let editStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let editBrand = $state<FlossBrandId>(DEFAULT_FLOSS_BRAND);
  let editNumber = $state('');

  function handleAdd(event: SubmitEvent): void {
    event.preventDefault();
    onAdd({ stitchType: newStitchType, brand: newBrand, number: newNumber });
    newNumber = '';
  }

  function startEdit(floss: Floss): void {
    editingId = floss.id;
    editStitchType = floss.stitchType;
    editBrand = resolveFlossBrand(floss.brand);
    editNumber = floss.number ?? '';
  }

  function cancelEdit(): void {
    editingId = null;
  }

  function handleSave(event: SubmitEvent, flossId: string): void {
    event.preventDefault();
    onUpdate(flossId, {
      stitchType: editStitchType,
      brand: editBrand,
      number: editNumber,
    });
    editingId = null;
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

  function handleEditNumberInput(event: Event): void {
    editNumber = readNumberInput(event);
  }

  function getFlossIconText(floss: Floss): string {
    if (floss.number) return floss.number.slice(0, 4);
    return getStitchTypeLabel(floss.stitchType).slice(0, 2);
  }
</script>

<aside class="floss-sidebar" aria-labelledby="floss-heading">
  <div class="sidebar-header">
    <h2 id="floss-heading">Fäden</h2>
    <span class="floss-count">{flosses.length}</span>
  </div>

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

    <button class="button button-primary" type="submit">
      <Icon name="plus" />
      Faden hinzufügen
    </button>
  </form>

  {#if flosses.length === 0}
    <p class="empty-state">Noch kein Faden.</p>
  {:else}
    <ul class="floss-list">
      {#each flosses as floss (floss.id)}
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
              title="Faden auswählen"
            >
              <span class="floss-icon" aria-hidden="true">
                {#if floss.symbolIcon}
                  <img class="floss-symbol-icon" src={floss.symbolIcon} alt="" />
                {:else}
                  {getFlossIconText(floss)}
                {/if}
              </span>
              <span class="floss-info">
                <span class="floss-stitch">{getStitchTypeLabel(floss.stitchType)}</span>
                <span class="floss-number">
                  {getFlossBrandLabel(floss.brand)}{floss.number ? ` · ${floss.number}` : ''}
                </span>
              </span>
            </button>

            <div class="floss-actions">
              <button
                class="button button-ghost button-small icon-button"
                type="button"
                onclick={() => startEdit(floss)}
                aria-label={`Faden ${getStitchTypeLabel(floss.stitchType)} bearbeiten`}
                title="Bearbeiten"
              >
                <Icon name="pencil" />
              </button>
              <button
                class="button button-ghost button-small icon-button danger-text"
                type="button"
                onclick={() => onRemove(floss.id)}
                aria-label={`Faden ${getStitchTypeLabel(floss.stitchType)} entfernen`}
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
</aside>

<style>
  .floss-sidebar {
    display: grid;
    align-content: start;
    gap: 1rem;
    min-width: 0;
    padding: 1.1rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-sm);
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

  .add-form,
  .edit-form {
    display: grid;
    gap: 0.65rem;
  }

  .empty-state {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.92rem;
  }

  .floss-list {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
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
</style>
