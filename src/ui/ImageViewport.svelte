<script lang="ts">
  import { onDestroy, type Snippet, tick } from 'svelte';
  import {
    getOrientedImageSize,
    type ImageRotation,
    isQuarterTurnRotation,
  } from '../domain/project/image-rotation';
  import { t } from '../lib/i18n.svelte';
  import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from './zoom';

  interface Props {
    src: string;
    alt: string;
    title?: string;
    rotation?: ImageRotation;
    zoom?: number;
    overlay?: Snippet;
    onstageclick?: (event: MouseEvent | PointerEvent, imageRect: DOMRect) => void;
    onstagerightclick?: (event: MouseEvent | PointerEvent, imageRect: DOMRect) => void;
    onstagepointerdown?: (event: PointerEvent, imageRect: DOMRect) => void;
    onstagepointermove?: (event: PointerEvent, imageRect: DOMRect) => void;
    onstagepointerleave?: () => void;
    disableTouchPan?: boolean;
    rerasterizeZoom?: boolean;
  }

  let {
    src,
    alt,
    title,
    rotation = 0,
    zoom = $bindable(1),
    overlay,
    onstageclick,
    onstagerightclick,
    onstagepointerdown,
    onstagepointermove,
    onstagepointerleave,
    disableTouchPan = false,
    rerasterizeZoom = false,
  }: Props = $props();

  const VIEWPORT_GAP = 16;
  const WHEEL_ZOOM_FACTOR = 1.2;
  const CLICK_MOVE_TOLERANCE = 6;
  // Re-rasterizing small previews keeps text sharp while capping layer memory.
  const MAX_RASTERIZE_ZOOM = 3;

  let bodyElement: HTMLDivElement | undefined = $state();
  let imageElement: HTMLImageElement | undefined = $state();
  let naturalWidth = $state(0);
  let naturalHeight = $state(0);
  let viewportWidth = $state(0);
  let viewportHeight = $state(0);

  const touchPointers = new Map<number, { x: number; y: number }>();
  let mousePanPointerId: number | null = null;
  let rightPointerId: number | null = null;
  let rightStartX = 0;
  let rightStartY = 0;
  let rightMoved = false;
  let pinchStartDistance = 0;
  let pinchStartZoom = 1;
  let panLastX = 0;
  let panLastY = 0;
  let panMoved = false;
  let suppressClick = false;
  let panning = $state(false);
  let primaryPointer: { id: number; x: number; y: number; moved: boolean } | null = null;
  let touchFrame: number | null = null;
  let zoomFrame: number | null = null;
  let pendingZoom: { zoom: number; pointer?: { clientX: number; clientY: number } } | null = null;
  let lastPointerType: string | null = null;
  let lastTouchInteractionAt = -Infinity;

  const orientedNatural = $derived(getOrientedImageSize(naturalWidth, naturalHeight, rotation));
  const fitScale = $derived.by(() => {
    if (
      orientedNatural.width <= 0 ||
      orientedNatural.height <= 0 ||
      viewportWidth <= VIEWPORT_GAP ||
      viewportHeight <= VIEWPORT_GAP
    ) {
      return 1;
    }

    return Math.min(
      (viewportWidth - VIEWPORT_GAP) / orientedNatural.width,
      (viewportHeight - VIEWPORT_GAP) / orientedNatural.height,
    );
  });

  const baseDisplayWidth = $derived(orientedNatural.width * fitScale);
  const baseDisplayHeight = $derived(orientedNatural.height * fitScale);
  const displayWidth = $derived(Math.max(1, Math.round(baseDisplayWidth * zoom)));
  const displayHeight = $derived(Math.max(1, Math.round(baseDisplayHeight * zoom)));
  const quarterTurn = $derived(isQuarterTurnRotation(rotation));
  // Keep the image at its fit-size layout box and zoom with a compositor
  // transform; resizing the element would re-rasterize large bitmaps per frame.
  const rawBaseWidth = $derived(Math.max(1, quarterTurn ? baseDisplayHeight : baseDisplayWidth));
  const rawBaseHeight = $derived(Math.max(1, quarterTurn ? baseDisplayWidth : baseDisplayHeight));
  const rasterizeScale = $derived(
    rerasterizeZoom ? Math.min(zoom, MAX_RASTERIZE_ZOOM) : 1,
  );
  const imageLayoutWidth = $derived(rawBaseWidth * rasterizeScale);
  const imageLayoutHeight = $derived(rawBaseHeight * rasterizeScale);
  const imageZoomScale = $derived(zoom / rasterizeScale);

  $effect(() => {
    const body = bodyElement;
    if (!body) return;
    if (!onstagepointermove && !onstagepointerleave) return;

    const handlePointerMove = (event: PointerEvent) => {
      const callback = onstagepointermove;
      if (!callback) return;
      const image = imageElement;
      if (!image) return;
      const rect = image.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      callback(event, rect);
    };
    const handlePointerLeave = () => onstagepointerleave?.();

    if (onstagepointermove) body.addEventListener('pointermove', handlePointerMove);
    if (onstagepointerleave) body.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      body.removeEventListener('pointermove', handlePointerMove);
      body.removeEventListener('pointerleave', handlePointerLeave);
    };
  });

  $effect(() => {
    const body = bodyElement;
    if (!body) return;

    // offsetWidth/offsetHeight include scrollbars, so the fit scale stays
    // stable when zooming makes scrollbars appear.
    const updateSize = () => {
      viewportWidth = body.offsetWidth;
      viewportHeight = body.offsetHeight;
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(body);
    return () => observer.disconnect();
  });

  export function zoomIn(): void {
    cancelPendingZoom();
    void setZoom(zoom + ZOOM_STEP);
  }

  export function zoomOut(): void {
    cancelPendingZoom();
    void setZoom(zoom - ZOOM_STEP);
  }

  export function resetZoom(): void {
    cancelPendingZoom();
    void setZoom(MIN_ZOOM);
  }

  function clampZoom(value: number): number {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
  }

  function measureImage(): {
    bodyRect: DOMRect;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null {
    const body = bodyElement;
    const image = imageElement;
    if (!body || !image) return null;

    const bodyRect = body.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    return {
      bodyRect,
      left: imageRect.left - bodyRect.left + body.scrollLeft,
      top: imageRect.top - bodyRect.top + body.scrollTop,
      width: imageRect.width,
      height: imageRect.height,
    };
  }

  // Keep the image point under the anchor (viewport center or pointer) fixed
  // while changing zoom, so the visible section does not jump.
  async function setZoom(
    nextZoom: number,
    pointer?: { clientX: number; clientY: number },
  ): Promise<void> {
    const targetZoom = clampZoom(nextZoom);
    if (targetZoom === zoom) return;

    const body = bodyElement;
    const before = measureImage();
    if (!body || !before || before.width <= 0 || before.height <= 0) {
      zoom = targetZoom;
      return;
    }

    const bodyRect = before.bodyRect;
    const anchorX = pointer ? pointer.clientX : bodyRect.left + body.clientWidth / 2;
    const anchorY = pointer ? pointer.clientY : bodyRect.top + body.clientHeight / 2;
    const relativeX = (anchorX - bodyRect.left + body.scrollLeft - before.left) / before.width;
    const relativeY = (anchorY - bodyRect.top + body.scrollTop - before.top) / before.height;

    zoom = targetZoom;
    await tick();

    const after = measureImage();
    if (!after) return;

    const offsetX = pointer ? pointer.clientX - after.bodyRect.left : body.clientWidth / 2;
    const offsetY = pointer ? pointer.clientY - after.bodyRect.top : body.clientHeight / 2;
    body.scrollLeft = after.left + relativeX * after.width - offsetX;
    body.scrollTop = after.top + relativeY * after.height - offsetY;
  }

  function cancelPendingZoom(): void {
    if (zoomFrame !== null) cancelAnimationFrame(zoomFrame);
    zoomFrame = null;
    pendingZoom = null;
  }

  function requestZoom(
    nextZoom: number,
    pointer?: { clientX: number; clientY: number },
  ): void {
    const clamped = clampZoom(nextZoom);
    pendingZoom = pointer ? { zoom: clamped, pointer } : { zoom: clamped };
    if (zoomFrame !== null) return;
    zoomFrame = requestAnimationFrame(() => {
      zoomFrame = null;
      const pending = pendingZoom;
      pendingZoom = null;
      if (pending) void setZoom(pending.zoom, pending.pointer);
    });
  }

  function applyTouchGesture(): void {
    const centroid = getTouchCentroid();
    if (!centroid) return;
    panTo(centroid.x, centroid.y);
    if (touchPointers.size < 2 || pinchStartDistance <= 0) return;
    const points = [...touchPointers.values()];
    const first = points[0];
    const second = points[1];
    if (!first || !second) return;
    const distance = Math.hypot(first.x - second.x, first.y - second.y);
    cancelPendingZoom();
    void setZoom(pinchStartZoom * (distance / pinchStartDistance), {
      clientX: centroid.x,
      clientY: centroid.y,
    });
  }

  function scheduleTouchGesture(): void {
    if (touchFrame !== null) return;
    touchFrame = requestAnimationFrame(() => {
      touchFrame = null;
      applyTouchGesture();
    });
  }

  function flushTouchGesture(): void {
    if (touchFrame === null) return;
    cancelAnimationFrame(touchFrame);
    touchFrame = null;
    applyTouchGesture();
  }

  onDestroy(() => {
    cancelPendingZoom();
    if (touchFrame !== null) cancelAnimationFrame(touchFrame);
  });

  function handleImageLoad(event: Event): void {
    const image = event.currentTarget as HTMLImageElement;
    naturalWidth = image.naturalWidth;
    naturalHeight = image.naturalHeight;
    cancelPendingZoom();
    zoom = MIN_ZOOM;
  }

  function handleDoubleClick(event: MouseEvent): void {
    // Touch double taps may synthesize dblclick events; keep pinch zoom and
    // tap interactions on touch devices from resetting the zoom level.
    if (
      lastPointerType === 'touch' ||
      (lastPointerType !== 'mouse' && performance.now() - lastTouchInteractionAt < 800)
    ) {
      return;
    }
    cancelPendingZoom();
    void setZoom(zoom > MIN_ZOOM ? MIN_ZOOM : 2, { clientX: event.clientX, clientY: event.clientY });
  }

  function handleWheel(event: WheelEvent): void {
    if (event.deltaY === 0) return;
    event.preventDefault();
    const baseZoom = pendingZoom?.zoom ?? zoom;
    const nextZoom =
      event.deltaY < 0 ? baseZoom * WHEEL_ZOOM_FACTOR : baseZoom / WHEEL_ZOOM_FACTOR;
    requestZoom(nextZoom, { clientX: event.clientX, clientY: event.clientY });
  }

  function getTouchCentroid(): { x: number; y: number } | null {
    if (touchPointers.size === 0) return null;
    let x = 0;
    let y = 0;
    for (const pointer of touchPointers.values()) {
      x += pointer.x;
      y += pointer.y;
    }
    return { x: x / touchPointers.size, y: y / touchPointers.size };
  }

  function panTo(x: number, y: number): void {
    const body = bodyElement;
    if (!body) return;
    body.scrollLeft -= x - panLastX;
    body.scrollTop -= y - panLastY;
    panLastX = x;
    panLastY = y;
  }

  function isInteractiveTarget(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('button, a, input, select, textarea') !== null;
  }

  function activateStage(event: MouseEvent | PointerEvent): void {
    const rect = imageElement?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      onstageclick?.(event, rect);
    }
  }

  function handlePointerDown(event: PointerEvent): void {
    suppressClick = false;
    panMoved = false;
    lastPointerType = event.pointerType;
    if (event.pointerType === 'touch') lastTouchInteractionAt = performance.now();

    if (event.pointerType === 'touch' && disableTouchPan) {
      if (!event.isPrimary) return;
      event.preventDefault();
      const rect = imageElement?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        onstagepointerdown?.(event, rect);
      }
      return;
    }

    if (
      primaryPointer === null &&
      event.pointerType !== 'mouse' &&
      !isInteractiveTarget(event.target)
    ) {
      primaryPointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
      };
    }

    if (event.pointerType === 'mouse') {
      if (event.button === 0 && !isInteractiveTarget(event.target)) {
        activateStage(event);
      }
      if (event.button !== 2) return;
      event.preventDefault();
      rightPointerId = event.pointerId;
      rightStartX = event.clientX;
      rightStartY = event.clientY;
      rightMoved = false;
      mousePanPointerId = event.pointerId;
      panLastX = event.clientX;
      panLastY = event.clientY;
      panning = true;
      return;
    }

    if (event.pointerType === 'touch') {
      touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointers.size === 2) {
        const points = [...touchPointers.values()];
        const first = points[0];
        const second = points[1];
        if (first && second) {
          pinchStartDistance = Math.hypot(first.x - second.x, first.y - second.y);
          pinchStartZoom = zoom;
        }
        primaryPointer = null;
      }
      const centroid = getTouchCentroid();
      if (centroid) {
        panLastX = centroid.x;
        panLastY = centroid.y;
      }
      panning = true;
    }
  }

  function handlePointerMove(event: PointerEvent): void {
    if (rightPointerId === event.pointerId && !rightMoved) {
      const dx = event.clientX - rightStartX;
      const dy = event.clientY - rightStartY;
      if (dx * dx + dy * dy > CLICK_MOVE_TOLERANCE * CLICK_MOVE_TOLERANCE) {
        rightMoved = true;
      }
    }
    if (primaryPointer && event.pointerId === primaryPointer.id && !primaryPointer.moved) {
      const dx = event.clientX - primaryPointer.x;
      const dy = event.clientY - primaryPointer.y;
      if (dx * dx + dy * dy > CLICK_MOVE_TOLERANCE * CLICK_MOVE_TOLERANCE) {
        primaryPointer.moved = true;
      }
    }

    if (event.pointerType === 'mouse') {
      if (mousePanPointerId !== event.pointerId) return;
      if ((event.buttons & 2) === 0) {
        mousePanPointerId = null;
        panning = touchPointers.size > 0;
        return;
      }
      panTo(event.clientX, event.clientY);
      panMoved = true;
      return;
    }

    if (event.pointerType === 'touch' && touchPointers.has(event.pointerId)) {
      touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      scheduleTouchGesture();
      panMoved = true;
    }
  }

  function handlePointerEnd(event: PointerEvent): void {
    const shouldActivate =
      event.type === 'pointerup' &&
      primaryPointer?.id === event.pointerId &&
      !primaryPointer.moved &&
      !panMoved &&
      !isInteractiveTarget(event.target);
    const shouldRightActivate =
      event.type === 'pointerup' &&
      event.pointerType === 'mouse' &&
      rightPointerId === event.pointerId &&
      !rightMoved &&
      !panMoved &&
      !isInteractiveTarget(event.target);
    if (primaryPointer?.id === event.pointerId) {
      primaryPointer = null;
    }
    if (rightPointerId === event.pointerId) {
      rightPointerId = null;
      rightMoved = false;
    }

    if (event.pointerType === 'mouse') {
      if (mousePanPointerId === event.pointerId) {
        mousePanPointerId = null;
      }
    } else if (event.pointerType === 'touch') {
      flushTouchGesture();
      touchPointers.delete(event.pointerId);
      if (touchPointers.size < 2) pinchStartDistance = 0;
      const centroid = getTouchCentroid();
      if (centroid) {
        panLastX = centroid.x;
        panLastY = centroid.y;
      }
    }

    panning = mousePanPointerId !== null || touchPointers.size > 0;
    if (!panning && panMoved) {
      suppressClick = true;
      panMoved = false;
    }

    if (shouldActivate) {
      activateStage(event);
    }
    if (shouldRightActivate) {
      const rect = imageElement?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        onstagerightclick?.(event, rect);
      }
    }
  }

  function resetPan(): void {
    flushTouchGesture();
    mousePanPointerId = null;
    rightPointerId = null;
    rightMoved = false;
    touchPointers.clear();
    pinchStartDistance = 0;
    panMoved = false;
    panning = false;
    primaryPointer = null;
  }

  function handleContextMenu(event: MouseEvent): void {
    event.preventDefault();
  }

  function handleMouseUp(event: MouseEvent): void {
    if (event.button === 2 && mousePanPointerId !== null) {
      mousePanPointerId = null;
      panning = touchPointers.size > 0;
    }
  }

  function handleClickCapture(event: MouseEvent): void {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<svelte:window
  onpointermove={handlePointerMove}
  onpointerup={handlePointerEnd}
  onpointercancel={handlePointerEnd}
  onmouseup={handleMouseUp}
  onblur={resetPan}
/>

<div
  class={panning ? 'image-viewport panning' : 'image-viewport'}
  role="application"
  aria-label={t('Bildansicht mit Zoom und Verschieben')}
  bind:this={bodyElement}
  onpointerdown={handlePointerDown}
  oncontextmenu={handleContextMenu}
  onclickcapture={handleClickCapture}
  onwheel={handleWheel}
>
  <div class="image-stage" style={`width: ${displayWidth}px; height: ${displayHeight}px;`}>
    <img
      bind:this={imageElement}
      class={`${zoom > MIN_ZOOM ? 'zoomed' : ''}${rerasterizeZoom ? ' rerasterize' : ''}`.trim()}
      style={`width: ${imageLayoutWidth}px; height: ${imageLayoutHeight}px; transform: rotate(${rotation}deg) scale(${imageZoomScale});`}
      {src}
      {alt}
      {title}
      draggable="false"
      onload={handleImageLoad}
      ondblclick={handleDoubleClick}
    />
    {#if overlay}
      {@render overlay()}
    {/if}
  </div>
</div>

<style>
  .image-viewport {
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    scrollbar-gutter: stable;
    border-radius: var(--radius-sm);
    background: var(--color-surface-muted);
    overscroll-behavior: contain;
    touch-action: none;
    user-select: none;
    contain: layout paint;
  }

  .image-stage {
    position: relative;
    display: grid;
    flex: 0 0 auto;
    margin: auto;
    place-items: center;
  }

  .image-stage img {
    position: absolute;
    inset: 0;
    display: block;
    max-width: none;
    max-height: none;
    margin: auto;
    transform-origin: center;
    will-change: transform;
    cursor: zoom-in;
    user-select: none;
  }

  .image-stage img.zoomed {
    cursor: zoom-out;
  }

  .image-stage img.rerasterize {
    will-change: auto;
  }

  .image-viewport.panning,
  .image-viewport.panning img {
    cursor: grabbing;
  }
</style>
