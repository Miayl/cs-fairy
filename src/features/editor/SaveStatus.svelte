<script lang="ts">
  import type { SaveStatus } from './ProjectEditorController.svelte.ts';

  interface Props {
    status: SaveStatus;
  }

  let { status }: Props = $props();

  const labels: Record<SaveStatus, string> = {
    idle: '',
    saving: 'Speichert …',
    saved: 'Gespeichert',
    error: 'Speichern fehlgeschlagen',
  };
</script>

{#if labels[status]}
  <span class="save-status" data-status={status} role="status" aria-live="polite">
    <span class="dot" aria-hidden="true"></span>
    {labels[status]}
  </span>
{/if}

<style>
  .save-status {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--color-text-muted);
    font-size: 0.88rem;
    white-space: nowrap;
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
