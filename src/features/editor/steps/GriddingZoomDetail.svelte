<script lang="ts">
  import { onDestroy } from 'svelte';
  import { isGridComplete, type ImageGrid } from '../../../domain/gridding/model';
  import type { ImageRotation } from '../../../domain/project/image-rotation';
  import {
    prewarmRectifiedDetail,
    type RectifiedDetailRequest,
    renderRectifiedDetail,
    retainRectifiedDetailWorker,
    supportsRectifiedDetailRendering,
  } from '../../../lib/image/rectify-detail';
  import type { RectifiedRegion } from '../../../lib/image/rectify-mapping';

  interface ViewportMetrics {
    stageLeft: number;
    stageTop: number;
    stageWidth: number;
    stageHeight: number;
    baseWidth: number;
    baseHeight: number;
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

  interface DetailLayout {
    blob: Blob;
    grid: ImageGrid;
    rotation: ImageRotation;
    qualityZoom: number;
    virtualWidth: number;
    virtualHeight: number;
    visible: RectifiedRegion;
    tileColumns: number;
    tileRows: number;
  }

  interface TileCoord {
    col: number;
    row: number;
  }

  interface TileEntry extends TileCoord {
    key: string;
    width: number;
    height: number;
    bitmap: ImageBitmap;
    lastUsed: number;
  }

  interface CanvasRegion {
    originX: number;
    originY: number;
    width: number;
    height: number;
    minCol: number;
    maxCol: number;
    minRow: number;
    maxRow: number;
  }

  let { sourceBlob = null, grid = null, rotation = 0, zoom, metrics }: Props = $props();

  const MIN_DETAIL_ZOOM = 2;
  const PREWARM_ZOOM = 1.5;
  const PREFETCH_TARGET_ZOOM = 2.5;
  const MAX_VISIBLE_PIXELS = 2_500_000;
  const QUALITY_ZOOM_STEP = 0.25;
  const TILE_SIZE = 384;
  const MAX_CACHED_TILES = 36;
  const MAX_PREFETCH_TILES = 14;

  let canvas = $state<HTMLCanvasElement | undefined>();
  let renderedRegion = $state<RectifiedRegion | null>(null);
  let hasPaintedTile = $state(false);
  let prewarmedBlob: Blob | null = null;

  let latestLayout: DetailLayout | null = null;
  let activeSession: {
    blob: Blob;
    grid: ImageGrid;
    rotation: ImageRotation;
    virtualWidth: number;
    virtualHeight: number;
  } | null = null;
  let sessionToken = 0;
  let sessionReady = false;
  let inFlight: { token: number; key: string } | null = null;
  let canvasRegion: CanvasRegion | null = null;
  let touchCounter = 0;
  const tiles = new Map<string, TileEntry>();
  const failedTiles = new Set<string>();
  const drawnTileKeys = new Set<string>();

  const detailLayout = $derived.by((): DetailLayout | null => {
    if (
      !sourceBlob ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !metrics ||
      zoom < MIN_DETAIL_ZOOM ||
      metrics.stageWidth <= 0 ||
      metrics.stageHeight <= 0 ||
      metrics.viewportWidth <= 0 ||
      metrics.viewportHeight <= 0 ||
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
    let visible: RectifiedRegion = {
      x: visibleLeft / metrics.stageWidth,
      y: visibleTop / metrics.stageHeight,
      width: (visibleRight - visibleLeft) / metrics.stageWidth,
      height: (visibleBottom - visibleTop) / metrics.stageHeight,
    };
    const qualityZoom = Math.max(
      PREFETCH_TARGET_ZOOM,
      Math.ceil(zoom / QUALITY_ZOOM_STEP - 1e-6) * QUALITY_ZOOM_STEP,
    );
    if (zoom <= MIN_DETAIL_ZOOM) {
      const prefetchScale = Math.max(0.25, zoom / qualityZoom);
      const width = visible.width * prefetchScale;
      const height = visible.height * prefetchScale;
      visible = {
        x: visible.x + (visible.width - width) / 2,
        y: visible.y + (visible.height - height) / 2,
        width,
        height,
      };
    }
    const maxDevicePixelRatio = Math.min(2, window.devicePixelRatio || 1);
    const viewportArea = metrics.viewportWidth * metrics.viewportHeight;
    const pixelRatio = Math.min(
      maxDevicePixelRatio,
      Math.sqrt(MAX_VISIBLE_PIXELS / viewportArea),
    );
    const virtualWidth = Math.max(
      1,
      Math.round(metrics.baseWidth * qualityZoom * pixelRatio),
    );
    const virtualHeight = Math.max(
      1,
      Math.round(metrics.baseHeight * qualityZoom * pixelRatio),
    );
    return {
      blob: sourceBlob,
      grid,
      rotation,
      qualityZoom,
      virtualWidth,
      virtualHeight,
      visible,
      tileColumns: Math.ceil(virtualWidth / TILE_SIZE),
      tileRows: Math.ceil(virtualHeight / TILE_SIZE),
    };
  });

  const releaseWorker = retainRectifiedDetailWorker();

  function tileKey(col: number, row: number): string {
    return `${col}:${row}`;
  }

  function clampTile(value: number, maxExclusive: number): number {
    return Math.min(maxExclusive - 1, Math.max(0, value));
  }

  function visibleTileBounds(layout: DetailLayout): {
    minCol: number;
    maxCol: number;
    minRow: number;
    maxRow: number;
  } {
    const left = (layout.visible.x * layout.virtualWidth) / TILE_SIZE;
    const top = (layout.visible.y * layout.virtualHeight) / TILE_SIZE;
    const right = ((layout.visible.x + layout.visible.width) * layout.virtualWidth) / TILE_SIZE;
    const bottom =
      ((layout.visible.y + layout.visible.height) * layout.virtualHeight) / TILE_SIZE;
    return {
      minCol: clampTile(Math.floor(left), layout.tileColumns),
      maxCol: clampTile(Math.ceil(right) - 1, layout.tileColumns),
      minRow: clampTile(Math.floor(top), layout.tileRows),
      maxRow: clampTile(Math.ceil(bottom) - 1, layout.tileRows),
    };
  }

  function collectMissingTiles(layout: DetailLayout): TileCoord | null {
    const bounds = visibleTileBounds(layout);
    const centerX = (layout.visible.x + layout.visible.width / 2) * layout.virtualWidth;
    const centerY = (layout.visible.y + layout.visible.height / 2) * layout.virtualHeight;
    const distance = (tile: TileCoord): number => {
      const dx = (tile.col + 0.5) * TILE_SIZE - centerX;
      const dy = (tile.row + 0.5) * TILE_SIZE - centerY;
      return dx * dx + dy * dy;
    };
    const visibleTiles: TileCoord[] = [];
    for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
      for (let col = bounds.minCol; col <= bounds.maxCol; col += 1) {
        visibleTiles.push({ col, row });
      }
    }
    visibleTiles.sort((a, b) => distance(a) - distance(b));
    const nextVisible = visibleTiles.find((tile) => {
      const key = tileKey(tile.col, tile.row);
      return !tiles.has(key) && !failedTiles.has(key);
    });
    if (nextVisible) return nextVisible;

    const prefetchTiles: TileCoord[] = [];
    const minCol = Math.max(0, bounds.minCol - 1);
    const maxCol = Math.min(layout.tileColumns - 1, bounds.maxCol + 1);
    const minRow = Math.max(0, bounds.minRow - 1);
    const maxRow = Math.min(layout.tileRows - 1, bounds.maxRow + 1);
    for (let row = minRow; row <= maxRow; row += 1) {
      for (let col = minCol; col <= maxCol; col += 1) {
        if (
          col >= bounds.minCol &&
          col <= bounds.maxCol &&
          row >= bounds.minRow &&
          row <= bounds.maxRow
        ) {
          continue;
        }
        prefetchTiles.push({ col, row });
      }
    }
    prefetchTiles.sort((a, b) => distance(a) - distance(b));
    return (
      prefetchTiles.slice(0, MAX_PREFETCH_TILES).find((tile) => {
        const key = tileKey(tile.col, tile.row);
        return !tiles.has(key) && !failedTiles.has(key);
      }) ?? null
    );
  }

  function clearTiles(): void {
    for (const entry of tiles.values()) entry.bitmap.close();
    tiles.clear();
    failedTiles.clear();
    drawnTileKeys.clear();
  }

  function hasAllVisibleTiles(layout: DetailLayout): boolean {
    const bounds = visibleTileBounds(layout);
    for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
      for (let col = bounds.minCol; col <= bounds.maxCol; col += 1) {
        const key = tileKey(col, row);
        if (!tiles.has(key) && !failedTiles.has(key)) return false;
      }
    }
    return true;
  }

  function startSession(layout: DetailLayout): void {
    const previous = activeSession;
    const sameContent =
      previous !== null &&
      previous.blob === layout.blob &&
      previous.grid === layout.grid &&
      previous.rotation === layout.rotation;
    sessionToken += 1;
    sessionReady = false;
    activeSession = {
      blob: layout.blob,
      grid: layout.grid,
      rotation: layout.rotation,
      virtualWidth: layout.virtualWidth,
      virtualHeight: layout.virtualHeight,
    };
    clearTiles();
    canvasRegion = null;
    if (!sameContent) {
      drawnTileKeys.clear();
      renderedRegion = null;
      hasPaintedTile = false;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }

  function activateSession(layout: DetailLayout): void {
    sessionReady = true;
    ensureCanvas(layout);
  }

  function hideCanvas(): void {
    canvasRegion = null;
    drawnTileKeys.clear();
    renderedRegion = null;
    hasPaintedTile = false;
  }

  function drawTile(entry: TileEntry): void {
    if (!canvas || !canvasRegion) return;
    if (drawnTileKeys.has(entry.key)) return;
    const dx = entry.col * TILE_SIZE - canvasRegion.originX;
    const dy = entry.row * TILE_SIZE - canvasRegion.originY;
    if (
      dx >= canvas.width ||
      dy >= canvas.height ||
      dx + entry.width <= 0 ||
      dy + entry.height <= 0
    ) {
      return;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(entry.bitmap, dx, dy);
    drawnTileKeys.add(entry.key);
    entry.lastUsed = ++touchCounter;
    if (!hasPaintedTile) hasPaintedTile = true;
  }

  function ensureCanvas(layout: DetailLayout): void {
    if (!canvas) return;
    const bounds = visibleTileBounds(layout);
    const originX = bounds.minCol * TILE_SIZE;
    const originY = bounds.minRow * TILE_SIZE;
    const width = Math.min(layout.virtualWidth, (bounds.maxCol + 1) * TILE_SIZE) - originX;
    const height = Math.min(layout.virtualHeight, (bounds.maxRow + 1) * TILE_SIZE) - originY;
    if (
      canvasRegion &&
      canvasRegion.minCol === bounds.minCol &&
      canvasRegion.maxCol === bounds.maxCol &&
      canvasRegion.minRow === bounds.minRow &&
      canvasRegion.maxRow === bounds.maxRow &&
      canvasRegion.width === width &&
      canvasRegion.height === height
    ) {
      return;
    }
    canvasRegion = {
      originX,
      originY,
      width,
      height,
      ...bounds,
    };
    drawnTileKeys.clear();
    canvas.width = width;
    canvas.height = height;
    renderedRegion = {
      x: originX / layout.virtualWidth,
      y: originY / layout.virtualHeight,
      width: width / layout.virtualWidth,
      height: height / layout.virtualHeight,
    };
    hasPaintedTile = false;
    for (const entry of tiles.values()) {
      if (
        entry.col >= bounds.minCol &&
        entry.col <= bounds.maxCol &&
        entry.row >= bounds.minRow &&
        entry.row <= bounds.maxRow
      ) {
        drawTile(entry);
      }
    }
  }

  function evictTiles(layout: DetailLayout): void {
    if (tiles.size <= MAX_CACHED_TILES) return;
    const bounds = visibleTileBounds(layout);
    const visibleKeys = new Set<string>();
    for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
      for (let col = bounds.minCol; col <= bounds.maxCol; col += 1) {
        visibleKeys.add(tileKey(col, row));
      }
    }
    const candidates = [...tiles.values()]
      .filter((entry) => !visibleKeys.has(entry.key))
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const candidate of candidates) {
      if (tiles.size <= MAX_CACHED_TILES) break;
      if (!tiles.has(candidate.key)) continue;
      tiles.delete(candidate.key);
      candidate.bitmap.close();
    }
  }

  function requestNextTile(): void {
    if (inFlight) return;
    const layout = latestLayout;
    if (!layout || !canvas) return;
    const coord = collectMissingTiles(layout);
    if (!coord) return;
    const key = tileKey(coord.col, coord.row);
    const x = coord.col * TILE_SIZE;
    const y = coord.row * TILE_SIZE;
    const width = Math.min(TILE_SIZE, layout.virtualWidth - x);
    const height = Math.min(TILE_SIZE, layout.virtualHeight - y);
    if (width <= 0 || height <= 0) {
      failedTiles.add(key);
      requestNextTile();
      return;
    }
    const token = sessionToken;
    inFlight = { token, key };
    const request: RectifiedDetailRequest = {
      blob: layout.blob,
      grid: layout.grid,
      rotation: layout.rotation,
      region: {
        x: x / layout.virtualWidth,
        y: y / layout.virtualHeight,
        width: width / layout.virtualWidth,
        height: height / layout.virtualHeight,
      },
      width,
      height,
    };
    void renderRectifiedDetail(request).then(
      (bitmap) => {
        inFlight = null;
        if (token !== sessionToken) {
          bitmap.close();
          requestNextTile();
          return;
        }
        const existing = tiles.get(key);
        if (existing) existing.bitmap.close();
        const entry: TileEntry = {
          key,
          col: coord.col,
          row: coord.row,
          width: bitmap.width,
          height: bitmap.height,
          bitmap,
          lastUsed: ++touchCounter,
        };
        tiles.set(key, entry);
        if (sessionReady) {
          drawTile(entry);
        } else if (latestLayout) {
          if (hasAllVisibleTiles(latestLayout)) activateSession(latestLayout);
        }
        if (latestLayout) evictTiles(latestLayout);
        requestNextTile();
      },
      () => {
        inFlight = null;
        if (token === sessionToken) failedTiles.add(key);
        requestNextTile();
      },
    );
  }

  $effect(() => {
    const blob = sourceBlob;
    if (
      !blob ||
      !grid ||
      !isGridComplete(grid.corners) ||
      zoom < PREWARM_ZOOM ||
      prewarmedBlob === blob
    ) {
      return;
    }
    prewarmedBlob = blob;
    prewarmRectifiedDetail(blob);
  });

  $effect(() => {
    const targetCanvas = canvas;
    const layout = detailLayout;
    latestLayout = layout;
    if (!layout) {
      hideCanvas();
      return;
    }
    if (!targetCanvas) return;
    if (
      !activeSession ||
      activeSession.blob !== layout.blob ||
      activeSession.grid !== layout.grid ||
      activeSession.rotation !== layout.rotation ||
      activeSession.virtualWidth !== layout.virtualWidth ||
      activeSession.virtualHeight !== layout.virtualHeight
    ) {
      startSession(layout);
    }
    if (sessionReady) {
      ensureCanvas(layout);
    } else if (hasAllVisibleTiles(layout)) {
      activateSession(layout);
    }
    requestNextTile();
  });

  onDestroy(() => {
    sessionToken += 1;
    latestLayout = null;
    clearTiles();
    releaseWorker();
  });
</script>

<canvas
  bind:this={canvas}
  class={renderedRegion && hasPaintedTile && zoom > MIN_DETAIL_ZOOM
    ? 'grid-detail-layer visible'
    : 'grid-detail-layer'}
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
