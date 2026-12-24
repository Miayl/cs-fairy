<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import type { SaveStatus } from './ProjectEditorController.svelte.ts';

  interface Props {
    status: SaveStatus;
  }

  let { status }: Props = $props();

  function labelFor(status: SaveStatus): string {
    switch (status) {
      case 'saving':
        return t('Speichert …');
      case 'saved':
        return t('Gespeichert');
      case 'error':
        return t('Speichern fehlgeschlagen');
      default:
        return '';
    }
  }

  const label = $derived(labelFor(status));
  const widestLabel = $derived(
    [t('Speichert …'), t('Gespeichert'), t('Speichern fehlgeschlagen')].reduce(
      (longest, candidate) => (candidate.length > longest.length ? candidate : longest),
    ),
  );
</script>

{#if label}
  <span class="save-status" data-status={status} role="status" aria-live="polite">
    <span class="dot" aria-hidden="true"></span>
    <span class="save-status-text" data-sizer={widestLabel}>
      <span>{label}</span>
    </span>
  </span>
{/if}

<style>
  .save-status {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    white-space: nowrap;
  }

  .save-status-text {
    display: grid;
  }

  .save-status-text::before {
    grid-area: 1 / 1;
    content: attr(data-sizer);
    visibility: hidden;
  }

  .save-status-text > span {
    grid-area: 1 / 1;
  }

  .dot {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 999px;
    background: var(--color-success);
  }

  .save-status[data-status='saving'] .dot {
    background: var(--color-accent);
  }

  .save-status[data-status='error'] {
    color: var(--color-danger);
  }

  .save-status[data-status='error'] .dot {
    background: var(--color-danger);
  }
</style>
