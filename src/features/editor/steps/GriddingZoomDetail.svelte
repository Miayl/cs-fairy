<script lang="ts">
  import { onDestroy } from 'svelte';
  import { isGridComplete, type ImageGrid } from '../../../domain/gridding/model';
  import type { ImageRotation } from '../../../domain/project/image-rotation';
  import {
    renderRectifiedDetail,
    supportsRectifiedDetailRendering,
  } from '../../../lib/image/rectify-detail';
  import type { RectifiedRegion } from '../../../lib/image/rectify-mapping';

  interface ViewportMetrics {
    stageLeft: number;
    stageTop: number;
    stageWidth: number;
    stageHeight: number;
    viewportWidth: number;
    viewportHeight: number;
  }

  interface Props {
    sourceBlob?: Blob | null;
    grid?: ImageGrid | null;
    rotation?: ImageRotation;
    zoom: number;
    metrics: ViewportMetrics | null;
  }

  interface DetailRenderRequest {
    blob: Blob;
    grid: ImageGrid;
    rotation: ImageRotation;
    region: RectifiedRegion;
    width: number;
    height: number;
  }

  let { sourceBlob = null, grid = null, rotation = 0, zoom, metrics }: Props = $props();

  const MIN_DETAIL_ZOOM = 2 + 1e-6;
  const MAX_DETAIL_PIXELS = 2_500_000;
  const DETAIL_PADDING_RATIO = 0.18;
  const DETAIL_RENDER_DELAY_MS = 90;

  let canvas = $state<HTMLCanvasElement | undefined>();
  let renderedRegion = $state<RectifiedRegion | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let pending: DetailRenderRequest | null = null;
  let invalidateToken = 0;
  let lastBlob: Blob | null = null;
  let lastGrid: ImageGrid | null = null;
  let lastRotation: ImageRotation | null = null;

  const detailRequest = $derived.by((): DetailRenderRequest | null => {
    if (
      !sourceBlob ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !metrics ||
      zoom <= MIN_DETAIL_ZOOM ||
      metrics.stageWidth <= 0 ||
      metrics.stageHeight <= 0 ||
      !supportsRectifiedDetailRendering()
    ) {
      return null;
    }
    const visibleLeft = Math.max(0, -metrics.stageLeft);
    const visibleTop = Math.max(0, -metrics.stageTop);
    const visibleRight = Math.min(
      metrics.stageWidth,
      metrics.viewportWidth - metrics.stageLeft,
    );
    const visibleBottom = Math.min(
      metrics.stageHeight,
      metrics.viewportHeight - metrics.stageTop,
    );
    if (visibleRight <= visibleLeft || visibleBottom <= visibleTop) return null;
    const visibleX = visibleLeft / metrics.stageWidth;
    const visibleY = visibleTop / metrics.stageHeight;
    const visibleWidth = (visibleRight - visibleLeft) / metrics.stageWidth;
    const visibleHeight = (visibleBottom - visibleTop) / metrics.stageHeight;
    const padX = Math.min(0.08, visibleWidth * DETAIL_PADDING_RATIO);
    const padY = Math.min(0.08, visibleHeight * DETAIL_PADDING_RATIO);
    const left = Math.max(0, visibleX - padX);
    const top = Math.max(0, visibleY - padY);
    const right = Math.min(1, visibleX + visibleWidth + padX);
    const bottom = Math.min(1, visibleY + visibleHeight + padY);
    const region: RectifiedRegion = {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    };
    const cssWidth = Math.max(1, region.width * metrics.stageWidth);
    const cssHeight = Math.max(1, region.height * metrics.stageHeight);
    const devicePixelRatio = Math.min(2, window.devicePixelRatio || 1);
    let width = Math.max(1, Math.round(cssWidth * devicePixelRatio));
    let height = Math.max(1, Math.round(cssHeight * devicePixelRatio));
    const pixelScale = Math.min(1, Math.sqrt(MAX_DETAIL_PIXELS / (width * height)));
    if (pixelScale < 1) {
      width = Math.max(1, Math.floor(width * pixelScale));
      height = Math.max(1, Math.floor(height * pixelScale));
    }
    return { blob: sourceBlob, grid, rotation, region, width, height };
  });

  function drawBitmap(bitmap: ImageBitmap, region: RectifiedRegion): void {
    if (!canvas) {
      bitmap.close();
      return;
    }
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return;
    }
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    renderedRegion = region;
  }

  function flushPending(): void {
    timer = undefined;
    if (inFlight || !pending) return;
    const request = pending;
    pending = null;
    inFlight = true;
    const token = invalidateToken;
    void renderRectifiedDetail(request).then(
      (bitmap) => {
        inFlight = false;
        if (token === invalidateToken) {
          drawBitmap(bitmap, request.region);
        } else {
          bitmap.close();
        }
        if (pending) schedulePending();
      },
      () => {
        inFlight = false;
        if (pending) schedulePending();
      },
    );
  }

  function schedulePending(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flushPending, DETAIL_RENDER_DELAY_MS);
  }

  $effect(() => {
    const request = detailRequest;
    const currentBlob = sourceBlob;
    const currentGrid = grid;
    const currentRotation: ImageRotation = rotation;
    if (!request) {
      invalidateToken += 1;
      pending = null;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      renderedRegion = null;
      return;
    }
    if (
      lastBlob !== currentBlob ||
      lastGrid !== currentGrid ||
      lastRotation !== currentRotation
    ) {
      invalidateToken += 1;
      pending = null;
      renderedRegion = null;
      lastBlob = currentBlob;
      lastGrid = currentGrid;
      lastRotation = currentRotation;
    }
    pending = request;
    if (!inFlight) schedulePending();
  });

  onDestroy(() => {
    invalidateToken += 1;
    pending = null;
    if (timer !== undefined) clearTimeout(timer);
  });
</script>

<canvas
  bind:this={canvas}
  class={renderedRegion ? 'grid-detail-layer visible' : 'grid-detail-layer'}
  style={renderedRegion
    ? `left: ${renderedRegion.x * 100}%; top: ${renderedRegion.y * 100}%; width: ${renderedRegion.width * 100}%; height: ${renderedRegion.height * 100}%;`
    : undefined}
  aria-hidden="true"
></canvas>

<style>
  .grid-detail-layer {
    position: absolute;
    display: none;
    pointer-events: none;
  }

  .grid-detail-layer.visible {
    display: block;
  }
</style>
