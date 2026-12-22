<script lang="ts">
  interface Props {
    src: string;
    title: string;
    onClose: () => void;
  }

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 8;
  const ZOOM_STEP = 0.5;
  const VIEWPORT_GAP = 16;

  let { src, title, onClose }: Props = $props();

  let dialogElement: HTMLDialogElement | undefined = $state();
  let bodyElement: HTMLDivElement | undefined = $state();
  let naturalWidth = $state(0);
  let naturalHeight = $state(0);
  let viewportWidth = $state(0);
  let viewportHeight = $state(0);
  let zoom = $state(1);

  const fitScale = $derived.by(() => {
    if (
      naturalWidth <= 0 ||
      naturalHeight <= 0 ||
      viewportWidth <= VIEWPORT_GAP ||
      viewportHeight <= VIEWPORT_GAP
    ) {
      return 1;
    }

    return Math.min(
      (viewportWidth - VIEWPORT_GAP) / naturalWidth,
      (viewportHeight - VIEWPORT_GAP) / naturalHeight,
    );
  });

  const displayWidth = $derived(Math.max(1, Math.round(naturalWidth * fitScale * zoom)));
  const displayHeight = $derived(Math.max(1, Math.round(naturalHeight * fitScale * zoom)));
  const zoomPercent = $derived(Math.round(zoom * 100));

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

  $effect(() => {
    const body = bodyElement;
    if (!body) return;

    const updateSize = () => {
      viewportWidth = body.clientWidth;
      viewportHeight = body.clientHeight;
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(body);
    return () => observer.disconnect();
  });

  function handleImageLoad(event: Event): void {
    const image = event.currentTarget as HTMLImageElement;
    naturalWidth = image.naturalWidth;
    naturalHeight = image.naturalHeight;
    zoom = 1;
  }

  function zoomIn(): void {
    zoom = Math.min(MAX_ZOOM, zoom + ZOOM_STEP);
  }

  function zoomOut(): void {
    zoom = Math.max(MIN_ZOOM, zoom - ZOOM_STEP);
  }

  function resetZoom(): void {
    zoom = 1;
  }

  function toggleZoom(): void {
    zoom = zoom > 1 ? 1 : 2;
  }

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
  aria-label={`Vollbildansicht: ${title}`}
>
  <div class="lightbox-content">
    <header class="lightbox-header">
      <h2>{title}</h2>
      <div class="lightbox-controls">
        <button
          class="button button-small"
          type="button"
          onclick={zoomOut}
          disabled={zoom <= MIN_ZOOM}
          aria-label="Verkleinern"
          title="Verkleinern"
        >
          −
        </button>
        <span class="zoom-value" aria-live="polite">{zoomPercent} %</span>
        <button
          class="button button-small"
          type="button"
          onclick={zoomIn}
          disabled={zoom >= MAX_ZOOM}
          aria-label="Vergrößern"
          title="Vergrößern"
        >
          +
        </button>
        <button
          class="button button-small"
          type="button"
          onclick={resetZoom}
          disabled={zoom === 1}
          title="Bild in den Rahmen einpassen"
        >
          Einpassen
        </button>
        <button class="button button-small" type="button" onclick={onClose}>Schließen</button>
      </div>
    </header>
    <div class="lightbox-body" bind:this={bodyElement}>
      <div class="lightbox-stage">
        <img
          class={zoom > 1 ? 'zoomed' : ''}
          {src}
          alt={title}
          style={`width: ${displayWidth}px; height: ${displayHeight}px;`}
          onload={handleImageLoad}
          ondblclick={toggleZoom}
          title="Doppelklick zum Zoomen"
        />
      </div>
    </div>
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
    border: 0;
    background: transparent;
    color: var(--color-text);
  }

  .lightbox[open] {
    display: grid;
    place-items: center;
  }

  .lightbox::backdrop {
    background: rgb(0 0 0 / 78%);
  }

  .lightbox-content {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0.75rem;
    width: min(100%, 90rem);
    height: min(100%, 90rem);
    max-height: 100%;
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

  .zoom-value {
    min-width: 3.5rem;
    color: var(--color-text-muted);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .lightbox-body {
    display: flex;
    min-height: 0;
    overflow: auto;
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
    overscroll-behavior: contain;
  }

  .lightbox-stage {
    display: grid;
    flex: 0 0 auto;
    margin: auto;
    place-items: center;
  }

  .lightbox-stage img {
    display: block;
    max-width: none;
    max-height: none;
    border-radius: 2px;
    cursor: zoom-in;
    user-select: none;
  }

  .lightbox-stage img.zoomed {
    cursor: zoom-out;
  }
</style>
