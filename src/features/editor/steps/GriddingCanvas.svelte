<script lang="ts">
  import {
    GRID_CORNERS,
    GRID_CORNER_LABELS,
    type GridCornerId,
    type ImageGrid,
    type NormalizedPoint,
    clampPoint,
    getGridLines,
    getNextGridCorner,
    getPlacedCornerCount,
    isGridComplete,
  } from '../../../domain/gridding/model';
  import Icon from '../../../ui/Icon.svelte';
  import ImageViewport from '../../../ui/ImageViewport.svelte';
  import ZoomControls from '../../../ui/ZoomControls.svelte';

  interface Props {
    src: string;
    fileName: string;
    grid: ImageGrid | undefined;
    onSetCorner?: (corner: GridCornerId, point: NormalizedPoint) => void;
    readOnly?: boolean;
  }

  let { src, fileName, grid, onSetCorner, readOnly = false }: Props = $props();

  interface ImageViewportHandle {
    zoomIn: () => void;
    zoomOut: () => void;
    resetZoom: () => void;
  }

  interface LoupeState {
    x: number;
    y: number;
    left: number;
    top: number;
    width: number;
    height: number;
  }

  const LOUPE_SIZE = 144;
  const LOUPE_MAGNIFICATION = 6;

  let viewport = $state<ImageViewportHandle | undefined>();
  let overlayElement = $state<HTMLButtonElement | undefined>();
  let zoom = $state(1);
  let showOverlay = $state(true);
  let loupe = $state<LoupeState | null>(null);
  let draggingCorner = $state<{
    cornerId: GridCornerId;
    pointerId: number;
    point: NormalizedPoint;
  } | null>(null);

  const corners = $derived(grid?.corners ?? {});
  const nextCorner = $derived(getNextGridCorner(corners));
  const placedCount = $derived(getPlacedCornerCount(corners));
  const placedPoints = $derived(
    GRID_CORNERS.flatMap((cornerId) => {
      const point = corners[cornerId];
      return point ? [point] : [];
    }),
  );
  const cornerMarkers = $derived(
    GRID_CORNERS.flatMap((cornerId, index) => {
      const point =
        draggingCorner?.cornerId === cornerId ? draggingCorner.point : corners[cornerId];
      return point ? [{ cornerId, index, point }] : [];
    }),
  );
  const lines = $derived(
    grid && isGridComplete(grid.corners)
      ? getGridLines(grid.corners, grid.rows, grid.columns)
      : [],
  );
  const hintText = $derived.by(() => {
    if (!showOverlay) return 'Overlay ist ausgeblendet.';
    if (readOnly) {
      return grid && isGridComplete(grid.corners)
        ? `Raster: ${grid.rows} × ${grid.columns} Kästchen.`
        : 'Für dieses Bild ist noch kein vollständiges Grid vorhanden.';
    }
    if (nextCorner) {
      return `Ecke ${placedCount + 1} von 4: ${GRID_CORNER_LABELS[nextCorner]} im Bild anklicken.`;
    }
    return 'Alle 4 Ecken gesetzt – Marker können verschoben werden.';
  });
  const loupeStyle = $derived.by(() => {
    if (!loupe) return '';
    const backgroundWidth = Math.max(1, Math.round(loupe.width * LOUPE_MAGNIFICATION));
    const backgroundHeight = Math.max(1, Math.round(loupe.height * LOUPE_MAGNIFICATION));
    const positionX = LOUPE_SIZE / 2 - loupe.x * backgroundWidth;
    const positionY = LOUPE_SIZE / 2 - loupe.y * backgroundHeight;
    return `left: ${loupe.left}px; top: ${loupe.top}px; background-image: url("${src}"); background-size: ${backgroundWidth}px ${backgroundHeight}px; background-position: ${positionX}px ${positionY}px;`;
  });

  function toNormalizedPoint(clientX: number, clientY: number, rect: DOMRect): NormalizedPoint {
    return clampPoint({
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
    });
  }

  function updateLoupe(clientX: number, clientY: number, rect: DOMRect): NormalizedPoint {
    const point = toNormalizedPoint(clientX, clientY, rect);
    const gap = 20;

    let left = clientX + gap;
    if (left + LOUPE_SIZE > window.innerWidth - 8) {
      left = clientX - LOUPE_SIZE - gap;
    }
    left = Math.max(8, left);

    let top = clientY + gap;
    if (top + LOUPE_SIZE > window.innerHeight - 8) {
      top = clientY - LOUPE_SIZE - gap;
    }
    top = Math.max(8, top);

    loupe = { x: point.x, y: point.y, left, top, width: rect.width, height: rect.height };
    return point;
  }

  function handleOverlayClick(event: MouseEvent): void {
    if (readOnly || !onSetCorner || !nextCorner) return;
    if (event.detail === 0 && event.clientX === 0 && event.clientY === 0) return;

    const overlay = event.currentTarget as HTMLElement;
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    onSetCorner(nextCorner, toNormalizedPoint(event.clientX, event.clientY, rect));
  }

  function handleOverlayPointerMove(event: PointerEvent): void {
    if (readOnly || !onSetCorner || !nextCorner || draggingCorner) return;
    const rect = overlayElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    updateLoupe(event.clientX, event.clientY, rect);
  }

  function handleOverlayPointerLeave(): void {
    if (!draggingCorner) loupe = null;
  }

  function handleMarkerPointerDown(event: PointerEvent, cornerId: GridCornerId): void {
    if (readOnly || !onSetCorner) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    const rect = overlayElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const point = corners[cornerId] ?? toNormalizedPoint(event.clientX, event.clientY, rect);
    draggingCorner = { cornerId, pointerId: event.pointerId, point };
    updateLoupe(event.clientX, event.clientY, rect);
  }

  function handleWindowPointerMove(event: PointerEvent): void {
    if (!draggingCorner || event.pointerId !== draggingCorner.pointerId) return;
    const rect = overlayElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const point = updateLoupe(event.clientX, event.clientY, rect);
    draggingCorner = { ...draggingCorner, point };
  }

  function handleWindowPointerEnd(event: PointerEvent): void {
    if (!draggingCorner || event.pointerId !== draggingCorner.pointerId) return;

    const { cornerId, point } = draggingCorner;
    draggingCorner = null;
    loupe = null;

    const original = corners[cornerId];
    if (original && original.x === point.x && original.y === point.y) return;
    onSetCorner?.(cornerId, point);
  }

  function toggleOverlay(): void {
    showOverlay = !showOverlay;
    if (!showOverlay) {
      loupe = null;
      draggingCorner = null;
    }
  }
</script>

<svelte:window
  onpointermove={handleWindowPointerMove}
  onpointerup={handleWindowPointerEnd}
  onpointercancel={handleWindowPointerEnd}
/>

{#snippet gridArtwork()}
  {#if lines.length > 0}
    <svg class="grid-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {#each lines as line, index (index)}
        <line
          class={line.major ? 'grid-line major' : 'grid-line'}
          x1={line.x1}
          y1={line.y1}
          x2={line.x2}
          y2={line.y2}
          vector-effect="non-scaling-stroke"
        />
      {/each}
    </svg>
  {:else if placedPoints.length > 1}
    <svg class="grid-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        class="grid-outline"
        points={placedPoints.map((point) => `${point.x},${point.y}`).join(' ')}
        vector-effect="non-scaling-stroke"
      />
    </svg>
  {/if}
{/snippet}

{#snippet overlay()}
  {#if showOverlay}
    {#if readOnly}
      <div class="grid-overlay passive" aria-hidden="true">
        {@render gridArtwork()}
      </div>
      {#each cornerMarkers as { cornerId, index, point } (cornerId)}
        <span
          class="corner-marker"
          style={`left: ${point.x * 100}%; top: ${point.y * 100}%;`}
          aria-hidden="true"
        >
          {index + 1}
        </span>
      {/each}
    {:else}
      <button
        bind:this={overlayElement}
        class="grid-overlay"
        type="button"
        onclick={handleOverlayClick}
        onpointermove={handleOverlayPointerMove}
        onpointerleave={handleOverlayPointerLeave}
        aria-label={nextCorner
          ? `Grid-Ecke ${placedCount + 1} (${GRID_CORNER_LABELS[nextCorner]}) setzen`
          : 'Grid-Overlay'}
      >
        {@render gridArtwork()}
      </button>
      {#each cornerMarkers as { cornerId, index, point } (cornerId)}
        <button
          class={draggingCorner?.cornerId === cornerId
            ? 'corner-marker interactive dragging'
            : 'corner-marker interactive'}
          type="button"
          style={`left: ${point.x * 100}%; top: ${point.y * 100}%;`}
          onpointerdown={(event) => handleMarkerPointerDown(event, cornerId)}
          aria-label={`Ecke ${index + 1} (${GRID_CORNER_LABELS[cornerId]}) verschieben`}
          title={`Ecke ${index + 1} verschieben`}
        >
          {index + 1}
        </button>
      {/each}
    {/if}
  {/if}
{/snippet}

<div class="gridding-canvas">
  <div class="canvas-toolbar">
    <p class="canvas-hint">{hintText}</p>
    <div class="canvas-actions">
      <button
        class="button button-small"
        type="button"
        onclick={toggleOverlay}
        aria-pressed={showOverlay}
        title={showOverlay ? 'Overlay ausblenden' : 'Overlay einblenden'}
      >
        <Icon name={showOverlay ? 'eye-off' : 'eye'} />
        {showOverlay ? 'Overlay ausblenden' : 'Overlay einblenden'}
      </button>
      <ZoomControls
        {zoom}
        onZoomIn={() => viewport?.zoomIn()}
        onZoomOut={() => viewport?.zoomOut()}
        onReset={() => viewport?.resetZoom()}
      />
    </div>
  </div>

  <div class="canvas-viewport">
    <ImageViewport
      bind:this={viewport}
      bind:zoom
      {src}
      alt={fileName}
      title="Doppelklick zum Zoomen · Rechtsklick-Ziehen oder zwei Finger zum Verschieben"
      {overlay}
    />
  </div>
</div>

{#if !readOnly && showOverlay && loupe}
  <div class="corner-loupe" style={loupeStyle} aria-hidden="true"></div>
{/if}

<style>
  .gridding-canvas {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0.5rem;
    height: min(68dvh, 42rem);
    min-height: 22rem;
  }

  .canvas-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .canvas-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .canvas-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .canvas-viewport {
    display: flex;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }

  .canvas-viewport :global(.image-viewport) {
    border-radius: 0;
  }

  .grid-overlay {
    position: absolute;
    inset: 0;
    display: block;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: crosshair;
  }

  .grid-overlay.passive {
    pointer-events: none;
    cursor: default;
  }

  .grid-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .grid-line {
    stroke: rgb(214 40 40 / 55%);
    stroke-width: 1;
  }

  .grid-line.major {
    stroke: #9d0208;
    stroke-width: 2.5;
  }

  .grid-outline {
    fill: none;
    stroke: #d62828;
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }

  .corner-marker {
    position: absolute;
    display: grid;
    width: 1.75rem;
    height: 1.75rem;
    transform: translate(-50%, -50%);
    place-content: center;
    padding: 0;
    border: 2px solid #ffffff;
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    box-shadow: 0 1px 4px rgb(0 0 0 / 40%);
    font-size: 0.8rem;
    font-weight: 700;
    pointer-events: none;
  }

  .corner-marker.interactive {
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .corner-marker.dragging {
    cursor: grabbing;
  }

  .corner-loupe {
    position: fixed;
    z-index: 50;
    width: 144px;
    height: 144px;
    overflow: hidden;
    border: 2px solid #ffffff;
    border-radius: 50%;
    background-color: var(--color-surface-muted);
    background-repeat: no-repeat;
    box-shadow: 0 6px 20px rgb(0 0 0 / 45%);
    pointer-events: none;
  }

  .corner-loupe::before,
  .corner-loupe::after {
    position: absolute;
    background: rgb(214 40 40 / 90%);
    box-shadow: 0 0 0 1px rgb(255 255 255 / 75%);
    content: '';
  }

  .corner-loupe::before {
    top: 0;
    left: 50%;
    width: 1px;
    height: 100%;
    transform: translateX(-0.5px);
  }

  .corner-loupe::after {
    top: 50%;
    left: 0;
    width: 100%;
    height: 1px;
    transform: translateY(-0.5px);
  }
</style>
