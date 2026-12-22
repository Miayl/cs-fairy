<script lang="ts">
  import type { ThreadChanges } from '../../domain/project/actions';
  import {
    DEFAULT_STITCH_TYPE,
    STITCH_TYPES,
    getStitchTypeLabel,
    type StitchTypeId,
    type Thread,
    type ThreadInput,
  } from '../../domain/project/model';

  interface Props {
    threads: Thread[];
    onAdd: (input: ThreadInput) => void;
    onUpdate: (threadId: string, changes: ThreadChanges) => void;
    onRemove: (threadId: string) => void;
  }

  let { threads, onAdd, onUpdate, onRemove }: Props = $props();

  let newStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let newNumber = $state('');
  let editingId = $state<string | null>(null);
  let editStitchType = $state<StitchTypeId>(DEFAULT_STITCH_TYPE);
  let editNumber = $state('');

  function handleAdd(event: SubmitEvent): void {
    event.preventDefault();
    onAdd({ stitchType: newStitchType, number: newNumber });
    newNumber = '';
  }

  function startEdit(thread: Thread): void {
    editingId = thread.id;
    editStitchType = thread.stitchType;
    editNumber = thread.number ?? '';
  }

  function cancelEdit(): void {
    editingId = null;
  }

  function handleSave(event: SubmitEvent, threadId: string): void {
    event.preventDefault();
    onUpdate(threadId, { stitchType: editStitchType, number: editNumber });
    editingId = null;
  }

  function getThreadIconText(thread: Thread): string {
    if (thread.number) return thread.number.slice(0, 4);
    return getStitchTypeLabel(thread.stitchType).slice(0, 2);
  }
</script>

<aside class="thread-sidebar" aria-labelledby="threads-heading">
  <div class="sidebar-header">
    <h2 id="threads-heading">Threads</h2>
    <span class="thread-count">{threads.length}</span>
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
      Thread-Nummer (optional)
      <input
        class="input"
        type="text"
        placeholder="z. B. DMC 310"
        maxlength="40"
        autocomplete="off"
        bind:value={newNumber}
      />
    </label>

    <button class="button button-primary" type="submit">Thread hinzufügen</button>
  </form>

  {#if threads.length === 0}
    <p class="empty-state">Noch keine Threads.</p>
  {:else}
    <ul class="thread-list">
      {#each threads as thread (thread.id)}
        <li class="thread-item">
          {#if editingId === thread.id}
            <form class="edit-form" onsubmit={(event) => handleSave(event, thread.id)}>
              <label class="field-label">
                Stichart
                <select class="input" bind:value={editStitchType}>
                  {#each STITCH_TYPES as stitchType (stitchType.id)}
                    <option value={stitchType.id}>{stitchType.label}</option>
                  {/each}
                </select>
              </label>

              <label class="field-label">
                Thread-Nummer (optional)
                <input
                  class="input"
                  type="text"
                  maxlength="40"
                  autocomplete="off"
                  bind:value={editNumber}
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
            <div class="thread-summary">
              <span class="thread-icon" aria-hidden="true">{getThreadIconText(thread)}</span>
              <div class="thread-info">
                <span class="thread-stitch">{getStitchTypeLabel(thread.stitchType)}</span>
                <span class="thread-number">{thread.number ?? 'Keine Nummer'}</span>
              </div>
            </div>

            <div class="thread-actions">
              <button
                class="button button-ghost button-small"
                type="button"
                onclick={() => startEdit(thread)}
              >
                Bearbeiten
              </button>
              <button
                class="button button-ghost button-small danger-text"
                type="button"
                onclick={() => onRemove(thread.id)}
                aria-label={`Thread ${getStitchTypeLabel(thread.stitchType)} entfernen`}
              >
                Entfernen
              </button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</aside>

<style>
  .thread-sidebar {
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

  .thread-count {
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

  .thread-list {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .thread-item {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .thread-summary {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .thread-icon {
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

  .thread-info {
    display: grid;
    min-width: 0;
  }

  .thread-stitch {
    font-weight: 600;
  }

  .thread-number {
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: 0.88rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .thread-actions {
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
