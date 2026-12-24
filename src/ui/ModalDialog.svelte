<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    subtitle?: string;
    class?: string;
    size?: 'sm' | 'md' | 'lg';
    closeLabel?: string;
    onClose: () => void;
    children: Snippet;
    footer?: Snippet;
  }

  let {
    title,
    subtitle,
    class: className = '',
    size = 'md',
    closeLabel,
    onClose,
    children,
    footer,
  }: Props = $props();

  const headingId = `modal-heading-${Math.random().toString(36).slice(2, 10)}`;
  let dialog = $state<HTMLDialogElement>();
  let returnFocus: HTMLElement | null = null;
  let closing = false;

  function restoreFocus(): void {
    if (returnFocus?.isConnected) {
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
  }

  function closeDialog(): void {
    if (closing) return;
    closing = true;
    if (dialog?.open) {
      dialog.close();
    } else {
      restoreFocus();
      onClose();
    }
  }

  function handleClose(): void {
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

  onMount(() => {
    returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    if (dialog) {
      const target =
        dialog.querySelector<HTMLElement>('[data-autofocus]') ??
        dialog.querySelector<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
        );
      if (target) target.focus({ preventScroll: true });
      else dialog.focus({ preventScroll: true });
    }
    return () => restoreFocus();
  });
</script>

<dialog
  bind:this={dialog}
  class={`modal-dialog modal-${size} ${className}`.trim()}
  aria-labelledby={headingId}
  tabindex="-1"
  oncancel={handleCancel}
  onclose={handleClose}
  onclick={handleBackdropClick}
>
  <div class="modal-shell">
    <header class="modal-header">
      <div class="modal-heading">
        <h2 id={headingId}>{title}</h2>
        {#if subtitle}
          <p class="modal-subtitle">{subtitle}</p>
        {/if}
      </div>
      <button
        class="button button-ghost icon-button modal-close"
        type="button"
        onclick={closeDialog}
        aria-label={closeLabel ?? t('Schließen')}
        title={t('Schließen')}
      >
        <Icon name="close" />
      </button>
    </header>
    <div class="modal-body">
      {@render children()}
    </div>
    {#if footer}
      <footer class="modal-footer">
        {@render footer()}
      </footer>
    {/if}
  </div>
</dialog>

<style>
  .modal-dialog {
    width: min(94vw, 32rem);
    max-width: calc(100vw - 1rem);
    max-height: calc(100dvh - 1rem);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg, 0 22px 60px rgb(0 0 0 / 40%));
  }

  .modal-dialog.modal-sm {
    width: min(94vw, 27rem);
  }

  .modal-dialog.modal-lg {
    width: min(96vw, 56rem);
  }

  .modal-dialog::backdrop {
    background: rgb(20 20 20 / 52%);
  }

  .modal-dialog[open] {
    display: block;
  }

  .modal-shell {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    max-height: calc(100dvh - 1rem);
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0.95rem 1.1rem 0.8rem;
    border-bottom: 1px solid var(--color-border);
  }

  .modal-heading {
    min-width: 0;
  }

  .modal-header h2 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: var(--font-size-lg);
  }

  .modal-subtitle {
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .modal-body {
    display: grid;
    align-content: start;
    gap: var(--space-3);
    min-height: 0;
    padding: var(--space-4) 1.1rem;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .modal-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: 0.7rem 1.1rem 0.85rem;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .modal-footer :global(.modal-footer-start) {
    margin-right: auto;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  @media (max-width: 600px), (pointer: coarse) {
    .modal-footer {
      flex-direction: column-reverse;
      align-items: stretch;
    }

    .modal-footer :global(.button) {
      width: 100%;
      min-height: 2.75rem;
    }

    .modal-footer :global(.modal-footer-start) {
      margin-right: 0;
      order: 1;
      text-align: center;
    }

    .modal-close {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  }
</style>
