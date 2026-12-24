<script lang="ts">
  import { getLocale, t } from '../../lib/i18n.svelte';
  import type {
    SupabaseSyncService,
    SyncConflictResolution,
  } from '../../lib/sync/supabase-sync-service.svelte.ts';
  import Icon from '../../ui/Icon.svelte';
  import { captureFocus, restoreFocus } from '../../ui/focus-return';

  interface Props {
    syncService: SupabaseSyncService;
    onResolved?: (projectId: string) => void;
  }

  let { syncService, onResolved }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  let dialogOpen = $state(false);
  let dismissedSignature = $state('');
  let busyProjectId = $state<string | null>(null);
  let error = $state<string | null>(null);
  let returnFocus: HTMLElement | null = null;

  const conflicts = $derived(syncService.conflicts);
  const conflict = $derived(conflicts[0] ?? null);
  const signature = $derived(
    conflicts
      .map((candidate) => candidate.projectId)
      .sort()
      .join('|'),
  );
  const dateFormatter = $derived(
    new Intl.DateTimeFormat(getLocale() === 'de' ? 'de-DE' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  );

  $effect(() => {
    const currentSignature = signature;
    if (!currentSignature) {
      if (dialog?.open) dialog.close();
      dismissedSignature = '';
      return;
    }
    if (!dialog || dialog.open || currentSignature === dismissedSignature) return;
    error = null;
    returnFocus = captureFocus();
    dialog.showModal();
    dialog.focus({ preventScroll: true });
  });

  function formatTimestamp(timestamp: string | null): string {
    if (!timestamp) return t('unbekannt');
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? timestamp : dateFormatter.format(date);
  }

  function openDialog(): void {
    if (!dialog || !conflict) return;
    error = null;
    if (!dialog.open) {
      returnFocus = captureFocus();
      dialog.showModal();
      dialog.focus({ preventScroll: true });
    }
  }

  function postpone(): void {
    dismissedSignature = signature;
    if (dialog?.open) dialog.close();
  }

  function handleDialogClose(): void {
    dialogOpen = false;
    dismissedSignature = signature;
    restoreFocus(returnFocus);
    returnFocus = null;
  }

  async function resolve(resolution: SyncConflictResolution): Promise<void> {
    if (!conflict || busyProjectId) return;
    const projectId = conflict.projectId;
    busyProjectId = projectId;
    error = null;
    try {
      await syncService.resolveConflict(projectId, resolution);
      onResolved?.(projectId);
    } catch (cause) {
      error =
        cause instanceof Error && cause.message
          ? cause.message
          : t('Konflikt konnte nicht aufgelöst werden.');
    } finally {
      busyProjectId = null;
    }
  }
</script>

{#if conflicts.length > 0 && !dialogOpen}
  <div class="sync-conflict-banner" role="alert" aria-live="assertive">
    <span>{t('Sync-Konflikte: {count}', { count: conflicts.length })}</span>
    <button class="button button-small" type="button" onclick={openDialog}>
      {t('Konflikt auflösen')}
    </button>
  </div>
{/if}

<dialog
  bind:this={dialog}
  class="conflict-dialog"
  aria-labelledby="sync-conflict-heading"
  tabindex="-1"
  onopen={() => {
    dialogOpen = true;
    error = null;
  }}
  onclose={handleDialogClose}
>
  {#if conflict}
    <div class="conflict-dialog-body">
      <div class="conflict-dialog-header">
        <h2 id="sync-conflict-heading">
          {t('Lokale und Cloud-Änderungen weichen voneinander ab')}
        </h2>
        <button
          class="button button-ghost icon-button"
          type="button"
          onclick={postpone}
          disabled={busyProjectId !== null}
          aria-label={t('Schließen')}
          title={t('Schließen')}
        >
          <Icon name="close" />
        </button>
      </div>

      {#if error}
        <p class="error" role="alert" aria-live="assertive">{error}</p>
      {/if}

      {#if conflict.remoteDeleted}
        <p>
          {t('Das Projekt „{name}“ wurde auf einem anderen Gerät gelöscht. Hier gibt es noch nicht hochgeladene Änderungen.', {
            name: conflict.projectName,
          })}
        </p>
      {:else}
        <p>
          {t('Das Projekt „{name}“ wurde auf einem anderen Gerät geändert. Hier gibt es noch nicht hochgeladene Änderungen.', {
            name: conflict.projectName,
          })}
        </p>
      {/if}

      <dl class="conflict-meta">
        <div>
          <dt>{t('Lokal geändert')}</dt>
          <dd>{formatTimestamp(conflict.localUpdatedAt)}</dd>
        </div>
        <div>
          <dt>{conflict.remoteDeleted ? t('Cloud gelöscht') : t('Cloud geändert')}</dt>
          <dd>{formatTimestamp(conflict.remoteUpdatedAt)}</dd>
        </div>
      </dl>

      <p class="conflict-hint">
        {t('„Beide behalten“ übernimmt den Cloud-Stand und speichert deine lokale Fassung als Kopie.')}
      </p>

      <div class="conflict-actions">
        <button
          class="button button-small"
          type="button"
          onclick={() => resolve('remote')}
          disabled={busyProjectId !== null}
        >
          {conflict.remoteDeleted
            ? t('Cloud-Löschung übernehmen')
            : t('Cloud-Stand übernehmen')}
        </button>
        <button
          class="button button-small"
          type="button"
          onclick={() => resolve('local')}
          disabled={busyProjectId !== null}
        >
          {t('Lokalen Stand hochladen')}
        </button>
        <button
          class="button button-primary button-small"
          type="button"
          onclick={() => resolve('copy')}
          disabled={busyProjectId !== null}
        >
          {t('Beide behalten')}
        </button>
        <button
          class="button button-small"
          type="button"
          onclick={postpone}
          disabled={busyProjectId !== null}
        >
          {t('Später')}
        </button>
      </div>
      {#if busyProjectId}
        <p class="conflict-hint" role="status" aria-live="polite">{t('Auflösung läuft …')}</p>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  .sync-conflict-banner {
    position: fixed;
    bottom: 1rem;
    left: 50%;
    z-index: 60;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.65rem;
    width: max-content;
    max-width: calc(100vw - 2rem);
    padding: 0.65rem 0.85rem;
    border: 1px solid var(--color-warning-border);
    border-radius: var(--radius-md);
    background: var(--color-warning-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg, 0 18px 48px rgb(0 0 0 / 35%));
    transform: translateX(-50%);
  }

  .conflict-dialog {
    width: min(94vw, 34rem);
    max-height: 92vh;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg, 0 22px 60px rgb(0 0 0 / 40%));
  }

  .conflict-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .conflict-dialog-body {
    display: grid;
    gap: 0.85rem;
    max-height: 92vh;
    padding: var(--space-4) 1.15rem 1.15rem;
    overflow-y: auto;
  }

  .conflict-dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .conflict-dialog h2 {
    margin: 0;
    font-size: var(--font-size-lg);
    line-height: 1.3;
  }

  .conflict-dialog p {
    margin: 0;
    line-height: 1.4;
  }

  .conflict-meta {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .conflict-meta dt {
    color: var(--color-text-muted);
    font-size: var(--font-size-xs);
  }

  .conflict-meta dd {
    margin: 0.15rem 0 0;
    font-size: var(--font-size-sm);
  }

  .conflict-hint {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .conflict-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
