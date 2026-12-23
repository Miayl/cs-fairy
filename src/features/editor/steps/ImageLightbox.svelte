<script lang="ts">
  import { t } from '../../../lib/i18n.svelte';
  import Icon from '../../../ui/Icon.svelte';
  import ImageViewport from '../../../ui/ImageViewport.svelte';
  import ZoomControls from '../../../ui/ZoomControls.svelte';

  interface Props {
    src: string;
    title: string;
    onClose: () => void;
  }

  interface ImageViewportHandle {
    zoomIn: () => void;
    zoomOut: () => void;
    resetZoom: () => void;
  }

  let { src, title, onClose }: Props = $props();

  let dialogElement: HTMLDialogElement | undefined = $state();
  let viewport = $state<ImageViewportHandle | undefined>();
  let zoom = $state(1);

  $effect(() => {
    const dialog = dialogElement;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  });

  $effect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  });

  function handleCancel(event: Event): void {
    event.preventDefault();
    onClose();
  }

  function handleBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }
</script>

<dialog
  bind:this={dialogElement}
  class="lightbox"
  oncancel={handleCancel}
  onclick={handleBackdropClick}
  aria-label={t('Vollbildansicht: {title}', { title })}
>
  <div class="lightbox-content">
    <header class="lightbox-header">
      <h2>{title}</h2>
      <div class="lightbox-controls">
        <ZoomControls
          {zoom}
          onZoomIn={() => viewport?.zoomIn()}
          onZoomOut={() => viewport?.zoomOut()}
          onReset={() => viewport?.resetZoom()}
        />
        <button
          class="button button-small icon-button"
          type="button"
          onclick={onClose}
          aria-label={t('Schließen')}
          title={t('Schließen')}
        >
          <Icon name="close" />
        </button>
      </div>
    </header>
    <ImageViewport
      bind:this={viewport}
      bind:zoom
      {src}
      alt={title}
      title={t('Doppelklick zum Zoomen · Rechtsklick-Ziehen oder zwei Finger zum Verschieben')}
    />
  </div>
</dialog>

<style>
  .lightbox {
    width: 100vw;
    max-width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    margin: 0;
    padding: 1rem;
    overflow: hidden;
    border: 0;
    background: transparent;
    color: var(--color-text);
  }

  .lightbox[open] {
    display: block;
  }

  .lightbox::backdrop {
    background: rgb(0 0 0 / 78%);
  }

  .lightbox-content {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0.75rem;
    width: min(100%, 90rem);
    height: 100%;
    max-height: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: 1rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: 0 18px 50px rgb(0 0 0 / 35%);
  }

  .lightbox-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .lightbox-header h2 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: 1.1rem;
  }

  .lightbox-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
</style>
