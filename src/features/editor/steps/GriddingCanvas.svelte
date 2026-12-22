<script lang="ts">
  import {
    GRID_CORNERS,
    GRID_CORNER_LABELS,
    type GridAxis,
    type GridCoordinate,
    type GridCornerId,
    type ImageGrid,
    type MajorLineWavePoint,
    type NormalizedPoint,
    clampMajorLinePosition,
    clampPoint,
    evaluateMajorLineWaves,
    getGridLines,
    getInsertableMajorLinePosition,
    getMajorLineGridPoint,
    getMajorLineSegments,
    getMajorLineSideBasePoint,
    getNextGridCorner,
    getPlacedCornerCount,
    DEFAULT_GRID_WARP_POINTS,
    isDefaultMajorLineIntersections,
    isDefaultWarpPoints,
    isGridComplete,
    MAJOR_LINE_CURVE_HANDLE_FRACTIONS,
    MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT,
    MIN_MAJOR_LINE_GAP,
    mapGridPoint,
    sampleGridLine,
    unmapGridPoint,
  } from '../../../domain/gridding/model';
  import Icon from '../../../ui/Icon.svelte';
  import ImageViewport from '../../../ui/ImageViewport.svelte';
  import ZoomControls from '../../../ui/ZoomControls.svelte';

  interface Props {
    src: string;
    fileName: string;
    grid: ImageGrid | undefined;
    onSetCorner?: (corner: GridCornerId, point: NormalizedPoint) => void;
    onMoveMajorLine?: (axis: GridAxis, lineIndex: number, position: number) => void;
    onAddMajorLine?: (axis: GridAxis, position: number) => void;
    onRemoveMajorLine?: (axis: GridAxis, lineIndex: number) => void;
    onSetMajorLineCurvePoint?: (
      axis: GridAxis,
      lineIndex: number,
      segmentIndex: number,
      handleIndex: number,
      offset: number,
    ) => void;
    onSetMajorLineIntersection?: (
      verticalLineIndex: number,
      horizontalLineIndex: number,
      offset: GridCoordinate,
    ) => void;
    onAddMajorLineWavePoint?: (
      axis: GridAxis,
      lineIndex: number,
      segmentIndex: number,
      position: number,
    ) => void;
    onSetMajorLineWavePoint?: (
      axis: GridAxis,
      lineIndex: number,
      waveIndex: number,
      offset: number,
    ) => void;
    onRemoveMajorLineWavePoint?: (axis: GridAxis, lineIndex: number, waveIndex: number) => void;
    onResetWarp?: () => void;
    readOnly?: boolean;
  }

  let {
    src,
    fileName,
    grid,
    onSetCorner,
    onMoveMajorLine,
    onAddMajorLine,
    onRemoveMajorLine,
    onSetMajorLineCurvePoint,
    onSetMajorLineIntersection,
    onAddMajorLineWavePoint,
    onSetMajorLineWavePoint,
    onRemoveMajorLineWavePoint,
    onResetWarp,
    readOnly = false,
  }: Props = $props();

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

  type WarpLayer = 'warp' | 'intersections' | 'curves';
  interface CurveSideSelection {
    axis: GridAxis;
    lineIndex: number;
    segmentIndex: number;
  }
  interface MajorLineSideLocation extends CurveSideSelection {
    localT: number;
  }
  const WARP_LAYER_STORAGE_KEY = 'cs-fairy.warp-layer';
  const WARP_LAYER_BUTTONS: ReadonlyArray<{
    id: WarpLayer;
    label: string;
    dotClass: string;
  }> = [
    { id: 'warp', label: 'Wellen (pro Linie)', dotClass: 'layer-warp' },
    { id: 'intersections', label: 'Kreuzungen (lokal)', dotClass: 'layer-intersection' },
    { id: 'curves', label: 'Kurven (pro Seite)', dotClass: 'layer-curve' },
  ];

  function loadLastWarpLayer(): WarpLayer {
    try {
      if (typeof localStorage === 'undefined') return 'warp';
      const stored = localStorage.getItem(WARP_LAYER_STORAGE_KEY);
      if (stored === 'warp' || stored === 'intersections' || stored === 'curves') {
        return stored;
      }
    } catch {
      return 'warp';
    }
    return 'warp';
  }

  function saveLastWarpLayer(layer: WarpLayer): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(WARP_LAYER_STORAGE_KEY, layer);
    } catch {
      return;
    }
  }

  const LOUPE_SIZE = 144;
  const LOUPE_MAGNIFICATION = 6;
  const CORNER_BRACKET_ARM_PX = 28;
  const CURVE_SIDE_INTERSECTION_DEAD_ZONE_PX = 14;
  const WAVE_POINT_INTERSECTION_DEAD_ZONE_PX = 14;
  const CORNER_ADJACENTS: Record<GridCornerId, { u: GridCornerId; v: GridCornerId }> = {
    topLeft: { u: 'topRight', v: 'bottomLeft' },
    topRight: { u: 'topLeft', v: 'bottomRight' },
    bottomRight: { u: 'bottomLeft', v: 'topRight' },
    bottomLeft: { u: 'bottomRight', v: 'topLeft' },
  };
  const CORNER_FALLBACK_DIRECTIONS: Record<
    GridCornerId,
    { u: NormalizedPoint; v: NormalizedPoint }
  > = {
    topLeft: { u: { x: 1, y: 0 }, v: { x: 0, y: 1 } },
    topRight: { u: { x: -1, y: 0 }, v: { x: 0, y: 1 } },
    bottomRight: { u: { x: -1, y: 0 }, v: { x: 0, y: -1 } },
    bottomLeft: { u: { x: 1, y: 0 }, v: { x: 0, y: -1 } },
  };

  let viewport = $state<ImageViewportHandle | undefined>();
  let overlayElement = $state<HTMLDivElement | undefined>();
  let zoom = $state(1);
  let showOverlay = $state(true);
  let loupe = $state<LoupeState | null>(null);
  let draggingCorner = $state<{
    cornerId: GridCornerId;
    pointerId: number;
    point: NormalizedPoint;
  } | null>(null);
  let draggingMajorLine = $state<{
    axis: GridAxis;
    lineIndex: number;
    pointerId: number;
    position: number;
    original: number;
    startCoordinate: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  let hoveredMajorLine = $state<{ axis: GridAxis; lineIndex: number } | null>(null);
  let addLineMode = $state<GridAxis | null>(null);
  let deleteLineMode = $state(false);
  let warpMode = $state(false);
  let activeWarpLayer = $state<WarpLayer>(loadLastWarpLayer());
  let activeCurveSide = $state<CurveSideSelection | null>(null);
  let draggingWavePoint = $state<{
    axis: GridAxis;
    lineIndex: number;
    waveIndex: number;
    pointerId: number;
    offset: number;
    originalOffset: number;
    startCoordinate: number;
    anchorCoordinate: number;
    otherCoordinate: number;
  } | null>(null);
  let draggingCurvePoint = $state<{
    axis: GridAxis;
    lineIndex: number;
    segmentIndex: number;
    handleIndex: number;
    pointerId: number;
    offset: number;
    originalOffset: number;
    startCoordinate: number;
  } | null>(null);
  let draggingIntersection = $state<{
    verticalLineIndex: number;
    horizontalLineIndex: number;
    pointerId: number;
    offset: GridCoordinate;
    originalOffset: GridCoordinate;
    startU: number;
    startV: number;
  } | null>(null);
  let addLinePreview = $state<{ axis: GridAxis; points: NormalizedPoint[] } | null>(null);
  let stageWidth = $state(0);
  let stageHeight = $state(0);

  const corners = $derived(grid?.corners ?? {});
  const nextCorner = $derived(getNextGridCorner(corners));
  const placedCount = $derived(getPlacedCornerCount(corners));
  const verticalMajorPositions = $derived(grid?.verticalMajorPositions ?? []);
  const horizontalMajorPositions = $derived(grid?.horizontalMajorPositions ?? []);
  const warpPoints = $derived(grid?.warpPoints ?? DEFAULT_GRID_WARP_POINTS);
  const displayedWarpPoints = $derived(warpPoints);
  const verticalMajorCurves = $derived(grid?.verticalMajorCurves ?? []);
  const horizontalMajorCurves = $derived(grid?.horizontalMajorCurves ?? []);
  const verticalMajorWaves = $derived(grid?.verticalMajorWaves ?? []);
  const horizontalMajorWaves = $derived(grid?.horizontalMajorWaves ?? []);
  const intersectionOffsets = $derived(grid?.majorLineIntersectionOffsets ?? []);
  const displayedIntersectionOffsets = $derived(
    intersectionOffsets.map((row, verticalLineIndex) =>
      row.map((offset, horizontalLineIndex) =>
        draggingIntersection?.verticalLineIndex === verticalLineIndex &&
        draggingIntersection.horizontalLineIndex === horizontalLineIndex
          ? draggingIntersection.offset
          : offset,
      ),
    ),
  );
  const displayedVerticalMajorCurves = $derived(
    verticalMajorCurves.map((curve, lineIndex) =>
      curve.map((offset, curveIndex) => {
        if (
          draggingCurvePoint?.axis !== 'vertical' ||
          draggingCurvePoint.lineIndex !== lineIndex
        ) {
          return offset;
        }
        const draggedIndex =
          draggingCurvePoint.segmentIndex * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT +
          draggingCurvePoint.handleIndex;
        return curveIndex === draggedIndex ? draggingCurvePoint.offset : offset;
      }),
    ),
  );
  const displayedHorizontalMajorCurves = $derived(
    horizontalMajorCurves.map((curve, lineIndex) =>
      curve.map((offset, curveIndex) => {
        if (
          draggingCurvePoint?.axis !== 'horizontal' ||
          draggingCurvePoint.lineIndex !== lineIndex
        ) {
          return offset;
        }
        const draggedIndex =
          draggingCurvePoint.segmentIndex * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT +
          draggingCurvePoint.handleIndex;
        return curveIndex === draggedIndex ? draggingCurvePoint.offset : offset;
      }),
    ),
  );
  const displayedVerticalMajorWaves = $derived(
    verticalMajorWaves.map((lineWaves, lineIndex) =>
      lineWaves.map((wave, waveIndex) =>
        draggingWavePoint?.axis === 'vertical' &&
        draggingWavePoint.lineIndex === lineIndex &&
        draggingWavePoint.waveIndex === waveIndex
          ? { ...wave, offset: draggingWavePoint.offset }
          : wave,
      ),
    ),
  );
  const displayedHorizontalMajorWaves = $derived(
    horizontalMajorWaves.map((lineWaves, lineIndex) =>
      lineWaves.map((wave, waveIndex) =>
        draggingWavePoint?.axis === 'horizontal' &&
        draggingWavePoint.lineIndex === lineIndex &&
        draggingWavePoint.waveIndex === waveIndex
          ? { ...wave, offset: draggingWavePoint.offset }
          : wave,
      ),
    ),
  );
  const displayedVerticalMajorLines = $derived(
    verticalMajorPositions.map((position, index) =>
      draggingMajorLine?.axis === 'vertical' && draggingMajorLine.lineIndex === index
        ? draggingMajorLine.position
        : position,
    ),
  );
  const displayedHorizontalMajorLines = $derived(
    horizontalMajorPositions.map((position, index) =>
      draggingMajorLine?.axis === 'horizontal' && draggingMajorLine.lineIndex === index
        ? draggingMajorLine.position
        : position,
    ),
  );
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
  const cornerBrackets = $derived.by(() => {
    if (!showOverlay || stageWidth <= 0 || stageHeight <= 0) return [];
    const points = new Map(cornerMarkers.map((marker) => [marker.cornerId, marker.point]));
    const brackets: Array<{ cornerId: GridCornerId; points: string }> = [];

    const armVector = (
      point: NormalizedPoint,
      neighbor: NormalizedPoint | undefined,
      fallback: NormalizedPoint,
    ): NormalizedPoint => {
      const pixelVector = neighbor
        ? {
            x: (neighbor.x - point.x) * stageWidth,
            y: (neighbor.y - point.y) * stageHeight,
          }
        : { x: fallback.x * stageWidth, y: fallback.y * stageHeight };
      const length = Math.hypot(pixelVector.x, pixelVector.y);
      if (length === 0) return { x: 0, y: 0 };
      return {
        x: (pixelVector.x / length) * (CORNER_BRACKET_ARM_PX / stageWidth),
        y: (pixelVector.y / length) * (CORNER_BRACKET_ARM_PX / stageHeight),
      };
    };

    for (const { cornerId } of cornerMarkers) {
      const point = points.get(cornerId);
      if (!point) continue;

      const adjacent = CORNER_ADJACENTS[cornerId];
      const fallback = CORNER_FALLBACK_DIRECTIONS[cornerId];
      const uVector = armVector(point, points.get(adjacent.u), fallback.u);
      const vVector = armVector(point, points.get(adjacent.v), fallback.v);
      const uArm = { x: point.x + uVector.x, y: point.y + uVector.y };
      const vArm = { x: point.x + vVector.x, y: point.y + vVector.y };
      brackets.push({
        cornerId,
        points: `${uArm.x},${uArm.y} ${point.x},${point.y} ${vArm.x},${vArm.y}`,
      });
    }

    return brackets;
  });
  const lines = $derived(
    grid && isGridComplete(grid.corners)
      ? getGridLines(grid.corners, grid.rows, grid.columns, displayedWarpPoints)
      : [],
  );
  const majorLineSegments = $derived(
    grid && isGridComplete(grid.corners) && showOverlay
      ? getMajorLineSegments(
          grid.corners,
          displayedVerticalMajorLines,
          displayedHorizontalMajorLines,
          displayedWarpPoints,
          displayedVerticalMajorCurves,
          displayedHorizontalMajorCurves,
          displayedIntersectionOffsets,
          displayedVerticalMajorWaves,
          displayedHorizontalMajorWaves,
        )
      : [],
  );
  const waveHandles = $derived.by(() => {
    if (
      !warpMode ||
      activeWarpLayer !== 'warp' ||
      readOnly ||
      !showOverlay ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !onSetMajorLineWavePoint
    ) {
      return [];
    }

    const handles: Array<{
      axis: GridAxis;
      lineIndex: number;
      waveIndex: number;
      label: string;
      x: number;
      y: number;
    }> = [];
    const addHandles = (
      axis: GridAxis,
      waves: readonly (readonly MajorLineWavePoint[])[],
      axisLabel: string,
    ) => {
      waves.forEach((lineWaves, lineIndex) => {
        lineWaves.forEach((wave, waveIndex) => {
          const gridPoint = getMajorLineGridPoint(
            axis,
            lineIndex,
            wave.segmentIndex,
            wave.position,
            verticalMajorPositions,
            horizontalMajorPositions,
            displayedVerticalMajorCurves,
            displayedHorizontalMajorCurves,
            displayedVerticalMajorWaves,
            displayedHorizontalMajorWaves,
            displayedIntersectionOffsets,
          );
          if (!gridPoint) return;
          const imagePoint = mapGridPoint(
            grid.corners,
            gridPoint.u,
            gridPoint.v,
            displayedWarpPoints,
          );
          handles.push({
            axis,
            lineIndex,
            waveIndex,
            label: `Wellenpunkt ${axisLabel} ${lineIndex + 1} Nr. ${waveIndex + 1}`,
            x: imagePoint.x,
            y: imagePoint.y,
          });
        });
      });
    };
    addHandles('vertical', displayedVerticalMajorWaves, 'vertikal');
    addHandles('horizontal', displayedHorizontalMajorWaves, 'horizontal');
    return handles;
  });
  const canEditLines = $derived(
    !readOnly && showOverlay && !!grid && isGridComplete(grid.corners),
  );
  const canAddLine = $derived(canEditLines && !!onAddMajorLine);
  const canDeleteLine = $derived(
    canEditLines &&
      !!onRemoveMajorLine &&
      (verticalMajorPositions.length > 0 || horizontalMajorPositions.length > 0),
  );
  const curveHandles = $derived.by(() => {
    if (
      !warpMode ||
      activeWarpLayer !== 'curves' ||
      readOnly ||
      !showOverlay ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !onSetMajorLineCurvePoint ||
      !activeCurveSide
    ) {
      return [];
    }

    const { axis, lineIndex, segmentIndex } = activeCurveSide;
    const positions =
      axis === 'vertical' ? verticalMajorPositions : horizontalMajorPositions;
    const segmentCount =
      axis === 'vertical'
        ? horizontalMajorPositions.length + 1
        : verticalMajorPositions.length + 1;
    if (
      !Number.isInteger(lineIndex) ||
      lineIndex < 0 ||
      lineIndex >= positions.length ||
      !Number.isInteger(segmentIndex) ||
      segmentIndex < 0 ||
      segmentIndex >= segmentCount
    ) {
      return [];
    }

    const axisLabel = axis === 'vertical' ? 'vertikal' : 'horizontal';
    const curves = axis === 'vertical' ? displayedVerticalMajorCurves : displayedHorizontalMajorCurves;
    const handles: Array<{
      axis: GridAxis;
      lineIndex: number;
      segmentIndex: number;
      handleIndex: number;
      label: string;
      x: number;
      y: number;
    }> = [];

    for (
      let handleIndex = 0;
      handleIndex < MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT;
      handleIndex += 1
    ) {
      const fraction = MAJOR_LINE_CURVE_HANDLE_FRACTIONS[handleIndex] ?? 0.5;
      const basePoint = getMajorLineSideBasePoint(
        axis,
        lineIndex,
        segmentIndex,
        fraction,
        verticalMajorPositions,
        horizontalMajorPositions,
        displayedIntersectionOffsets,
      );
      if (!basePoint) continue;
      const curveIndex =
        segmentIndex * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT + handleIndex;
      const offset = curves[lineIndex]?.[curveIndex] ?? 0;
      const waveOffset = evaluateMajorLineWaves(
        axis === 'vertical'
          ? (displayedVerticalMajorWaves[lineIndex] ?? [])
          : (displayedHorizontalMajorWaves[lineIndex] ?? []),
        segmentIndex,
        fraction,
      );
      const totalOffset = offset + waveOffset;
      const gridU = axis === 'vertical' ? basePoint.u + totalOffset : basePoint.u;
      const gridV = axis === 'vertical' ? basePoint.v : basePoint.v + totalOffset;
      const imagePoint = mapGridPoint(grid.corners, gridU, gridV, displayedWarpPoints);
      handles.push({
        axis,
        lineIndex,
        segmentIndex,
        handleIndex,
        label: `Kurvenpunkt ${axisLabel} ${lineIndex + 1} Abschnitt ${segmentIndex + 1} Griff ${handleIndex + 1}`,
        x: imagePoint.x,
        y: imagePoint.y,
      });
    }
    return handles;
  });
  const intersectionHandles = $derived.by(() => {
    if (
      !warpMode ||
      activeWarpLayer !== 'intersections' ||
      readOnly ||
      !showOverlay ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !onSetMajorLineIntersection
    ) {
      return [];
    }

    const handles: Array<{
      verticalLineIndex: number;
      horizontalLineIndex: number;
      label: string;
      x: number;
      y: number;
    }> = [];
    verticalMajorPositions.forEach((verticalPosition, verticalLineIndex) => {
      horizontalMajorPositions.forEach((horizontalPosition, horizontalLineIndex) => {
        const offset = displayedIntersectionOffsets[verticalLineIndex]?.[horizontalLineIndex] ?? {
          u: 0,
          v: 0,
        };
        const imagePoint = mapGridPoint(
          grid.corners,
          verticalPosition + offset.u,
          horizontalPosition + offset.v,
          displayedWarpPoints,
        );
        handles.push({
          verticalLineIndex,
          horizontalLineIndex,
          label: `Kreuzung vertikal ${verticalLineIndex + 1} horizontal ${horizontalLineIndex + 1}`,
          x: imagePoint.x,
          y: imagePoint.y,
        });
      });
    });
    return handles;
  });
  const canWarpMode = $derived(
    canEditLines &&
      (!!onAddMajorLineWavePoint ||
        !!onSetMajorLineCurvePoint ||
        !!onSetMajorLineIntersection),
  );
  const hasWarpChanges = $derived(
    !!grid &&
      (!isDefaultWarpPoints(grid.warpPoints) ||
        !isDefaultMajorLineIntersections(intersectionOffsets) ||
        [...verticalMajorCurves, ...horizontalMajorCurves].some((curve) =>
          curve.some((offset) => Math.abs(offset) > 1e-9),
        ) ||
        [...verticalMajorWaves, ...horizontalMajorWaves].some(
          (lineWaves) => lineWaves.length > 0,
        )),
  );
  const canResetWarp = $derived(canWarpMode && !!onResetWarp && hasWarpChanges);
  const hintText = $derived.by(() => {
    if (!showOverlay) return 'Overlay ist ausgeblendet.';
    if (warpMode) {
      if (activeWarpLayer === 'curves') {
        return activeCurveSide
          ? 'Linien wellen · Kurven: orange Griffe der gewählten Seite ziehen (Esc beendet).'
          : 'Linien wellen · Kurven: dicke Seite anklicken oder darüberfahren, dann Griffe ziehen (Esc beendet).';
      }
      if (activeWarpLayer === 'intersections') {
        return 'Linien wellen · Kreuzungen: grüne Knoten ziehen (Esc beendet).';
      }
      return 'Linien wellen · Wellen: dicke Linie anklicken, um einen blauen Punkt zu setzen; Punkte ziehen (Doppelklick löscht, Esc beendet).';
    }
    if (deleteLineMode) {
      return 'Dicke Linie zum Löschen anklicken (Esc bricht ab).';
    }
    if (addLineMode) {
      return `${addLineMode === 'vertical' ? 'Vertikale' : 'Horizontale'} dicke Linie: Position im Bild anklicken (Esc bricht ab).`;
    }
    if (readOnly) {
      return grid && isGridComplete(grid.corners)
        ? `Raster: ${grid.rows} × ${grid.columns} Kästchen.`
        : 'Für dieses Bild ist noch kein vollständiges Grid vorhanden.';
    }
    if (nextCorner) {
      return `Ecke ${placedCount + 1} von 4: ${GRID_CORNER_LABELS[nextCorner]} im Bild anklicken.`;
    }
    const hasMajorLines = verticalMajorPositions.length > 0 || horizontalMajorPositions.length > 0;
    return hasMajorLines
      ? 'Alle 4 Ecken gesetzt – Ecken und dicke Linien können verschoben werden.'
      : 'Alle 4 Ecken gesetzt – Marker können verschoben werden.';
  });
  const majorLineBadge = $derived.by(() => {
    if (!draggingMajorLine || !grid) return null;
    const left = Math.min(
      Math.max(8, draggingMajorLine.clientX + 18),
      Math.max(8, window.innerWidth - 180),
    );
    const top = Math.min(
      Math.max(8, draggingMajorLine.clientY + 18),
      Math.max(8, window.innerHeight - 44),
    );
    const total = draggingMajorLine.axis === 'vertical' ? grid.columns : grid.rows;
    const coordinate = Math.round(draggingMajorLine.position * total * 100) / 100;
    const formatted = Number.isInteger(coordinate)
      ? String(coordinate)
      : coordinate.toFixed(2).replace('.', ',');
    const label =
      draggingMajorLine.axis === 'vertical'
        ? `Spalte ${formatted} von ${grid.columns}`
        : `Zeile ${formatted} von ${grid.rows}`;
    return { left, top, label };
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

  function updateLoupeAt(
    point: NormalizedPoint,
    clientX: number,
    clientY: number,
    rect: DOMRect,
  ): void {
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
  }

  function updateLoupe(clientX: number, clientY: number, rect: DOMRect): NormalizedPoint {
    const point = toNormalizedPoint(clientX, clientY, rect);
    updateLoupeAt(point, clientX, clientY, rect);
    return point;
  }

  function getStageRect(): DOMRect | null {
    const rect = overlayElement?.parentElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return rect;
  }

  function formatPoints(points: NormalizedPoint[]): string {
    return points.map((point) => `${point.x},${point.y}`).join(' ');
  }

  function distanceToPolyline(
    pointX: number,
    pointY: number,
    points: NormalizedPoint[],
    rect: DOMRect,
  ): number {
    let best = Number.POSITIVE_INFINITY;
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      if (!start || !end) continue;
      const distance = distanceToSegment(
        pointX,
        pointY,
        start.x * rect.width,
        start.y * rect.height,
        end.x * rect.width,
        end.y * rect.height,
      );
      if (distance < best) best = distance;
    }
    return best;
  }

  function handleStageClick(event: MouseEvent | PointerEvent, rect: DOMRect): void {
    if (readOnly || !onSetCorner || !nextCorner || !showOverlay) return;
    onSetCorner(nextCorner, toNormalizedPoint(event.clientX, event.clientY, rect));
  }

  function handleStagePointerMove(event: PointerEvent, rect: DOMRect): void {
    if (readOnly || !onSetCorner || !nextCorner || draggingCorner || !showOverlay) return;
    if (event.pointerType === 'mouse' && event.buttons !== 0) return;
    updateLoupe(event.clientX, event.clientY, rect);
  }

  function handleStagePointerLeave(): void {
    if (!draggingCorner) loupe = null;
  }

  function handleMarkerPointerDown(event: PointerEvent, cornerId: GridCornerId): void {
    if (readOnly || !onSetCorner) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    const rect = getStageRect();
    if (!rect) return;

    const point = corners[cornerId] ?? toNormalizedPoint(event.clientX, event.clientY, rect);
    draggingCorner = { cornerId, pointerId: event.pointerId, point };
    updateLoupe(event.clientX, event.clientY, rect);
  }

  function distanceToSegment(
    pointX: number,
    pointY: number,
    startX: number,
    startY: number,
    endX: number,
    endY: number,
  ): number {
    const dx = endX - startX;
    const dy = endY - startY;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(pointX - startX, pointY - startY);

    const t = Math.max(
      0,
      Math.min(1, ((pointX - startX) * dx + (pointY - startY) * dy) / lengthSquared),
    );
    return Math.hypot(pointX - (startX + t * dx), pointY - (startY + t * dy));
  }

  function findMajorLineAt(event: PointerEvent, rect: DOMRect): {
    axis: GridAxis;
    lineIndex: number;
    original: number;
    startCoordinate: number;
    linePoint: NormalizedPoint;
    coordinate: GridCoordinate;
  } | null {
    if (!grid || !isGridComplete(grid.corners)) return null;

    const point = toNormalizedPoint(event.clientX, event.clientY, rect);
    const pointX = point.x * rect.width;
    const pointY = point.y * rect.height;
    const segments = getMajorLineSegments(
      grid.corners,
      verticalMajorPositions,
      horizontalMajorPositions,
      grid.warpPoints,
      grid.verticalMajorCurves,
      grid.horizontalMajorCurves,
      grid.majorLineIntersectionOffsets,
      grid.verticalMajorWaves,
      grid.horizontalMajorWaves,
    );

    let bestSegment: (typeof segments)[number] | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const segment of segments) {
      const distance = distanceToPolyline(pointX, pointY, segment.points, rect);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestSegment = segment;
      }
    }
    if (!bestSegment || bestDistance > 12) return null;

    const lines =
      bestSegment.axis === 'vertical' ? verticalMajorPositions : horizontalMajorPositions;
    const original = lines[bestSegment.lineIndex];
    if (original === undefined) return null;

    const coordinate = unmapGridPoint(grid.corners, point, grid.warpPoints);
    const linePoint =
      bestSegment.axis === 'vertical'
        ? mapGridPoint(grid.corners, original, coordinate.v, grid.warpPoints)
        : mapGridPoint(grid.corners, coordinate.u, original, grid.warpPoints);
    return {
      axis: bestSegment.axis,
      lineIndex: bestSegment.lineIndex,
      original,
      startCoordinate: bestSegment.axis === 'vertical' ? coordinate.u : coordinate.v,
      linePoint,
      coordinate,
    };
  }

  function findMajorLineSideAt(
    event: PointerEvent,
    rect: DOMRect,
    deadZonePx: number,
  ): MajorLineSideLocation | 'dead-zone' | null {
    const hit = findMajorLineAt(event, rect);
    if (!hit || !grid) return null;

    const segmentCount =
      hit.axis === 'vertical'
        ? horizontalMajorPositions.length + 1
        : verticalMajorPositions.length + 1;
    if (segmentCount <= 0) return null;

    const along = hit.axis === 'vertical' ? hit.coordinate.v : hit.coordinate.u;
    const stageExtent = hit.axis === 'vertical' ? rect.height : rect.width;
    let segmentIndex = 0;
    let localT = 0.5;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let candidate = 0; candidate < segmentCount; candidate += 1) {
      const start = getMajorLineSideBasePoint(
        hit.axis,
        hit.lineIndex,
        candidate,
        0,
        verticalMajorPositions,
        horizontalMajorPositions,
        displayedIntersectionOffsets,
      );
      const end = getMajorLineSideBasePoint(
        hit.axis,
        hit.lineIndex,
        candidate,
        1,
        verticalMajorPositions,
        horizontalMajorPositions,
        displayedIntersectionOffsets,
      );
      if (!start || !end) continue;
      const startAlong = hit.axis === 'vertical' ? start.v : start.u;
      const endAlong = hit.axis === 'vertical' ? end.v : end.u;
      if (
        deadZonePx > 0 &&
        candidate > 0 &&
        Math.abs(along - startAlong) * stageExtent < deadZonePx
      ) {
        return 'dead-zone';
      }
      const low = Math.min(startAlong, endAlong);
      const high = Math.max(startAlong, endAlong);
      const distance = along < low ? low - along : along > high ? along - high : 0;
      if (distance < bestDistance) {
        bestDistance = distance;
        segmentIndex = candidate;
        const span = endAlong - startAlong;
        const rawLocalT = Math.abs(span) < 1e-12 ? 0.5 : (along - startAlong) / span;
        localT = Math.min(1, Math.max(0, rawLocalT));
      }
    }
    return { axis: hit.axis, lineIndex: hit.lineIndex, segmentIndex, localT };
  }

  function findCurveSideAt(event: PointerEvent, rect: DOMRect): CurveSideSelection | 'dead-zone' | null {
    const side = findMajorLineSideAt(event, rect, CURVE_SIDE_INTERSECTION_DEAD_ZONE_PX);
    if (!side || side === 'dead-zone') return side;
    return {
      axis: side.axis,
      lineIndex: side.lineIndex,
      segmentIndex: side.segmentIndex,
    };
  }

  function selectCurveSideAt(event: PointerEvent, rect: DOMRect): void {
    if (activeWarpLayer !== 'curves' || !warpMode) return;
    const side = findCurveSideAt(event, rect);
    if (side === 'dead-zone') {
      activeCurveSide = null;
      return;
    }
    if (side) activeCurveSide = side;
  }

  function setStageCursor(cursor: string): void {
    const image = overlayElement?.parentElement?.querySelector('img');
    if (image) image.style.cursor = cursor;
  }

  function toggleAddLineMode(axis: GridAxis): void {
    if (!canAddLine) return;
    addLineMode = addLineMode === axis ? null : axis;
    deleteLineMode = false;
    warpMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    loupe = null;
    draggingCorner = null;
    draggingMajorLine = null;
    draggingWavePoint = null;
    draggingCurvePoint = null;
    draggingIntersection = null;
    setStageCursor(addLineMode ? 'crosshair' : '');
  }

  function toggleDeleteLineMode(): void {
    if (!canDeleteLine) return;
    deleteLineMode = !deleteLineMode;
    addLineMode = null;
    warpMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    loupe = null;
    draggingCorner = null;
    draggingMajorLine = null;
    draggingWavePoint = null;
    draggingCurvePoint = null;
    draggingIntersection = null;
    setStageCursor(deleteLineMode ? 'pointer' : '');
  }

  function toggleWarpMode(): void {
    if (!canWarpMode && !warpMode) return;
    warpMode = !warpMode;
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    loupe = null;
    draggingCorner = null;
    draggingMajorLine = null;
    draggingWavePoint = null;
    draggingCurvePoint = null;
    draggingIntersection = null;
    setStageCursor('');
  }

  function resetWarp(): void {
    if (!canResetWarp) return;
    onResetWarp?.();
    hoveredMajorLine = null;
    loupe = null;
  }

  function selectWarpLayer(layer: WarpLayer): void {
    if (activeWarpLayer === layer) return;
    activeWarpLayer = layer;
    saveLastWarpLayer(layer);
    draggingWavePoint = null;
    draggingCurvePoint = null;
    draggingIntersection = null;
    loupe = null;
    setStageCursor('');
  }

  function handleWavePointerDown(
    event: PointerEvent,
    axis: GridAxis,
    lineIndex: number,
    waveIndex: number,
  ): void {
    if (readOnly || !grid || !onSetMajorLineWavePoint || !isGridComplete(grid.corners)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const waves = axis === 'vertical' ? verticalMajorWaves : horizontalMajorWaves;
    const wave = waves[lineIndex]?.[waveIndex];
    const rect = getStageRect();
    if (!wave || !rect) return;

    const gridPoint = getMajorLineGridPoint(
      axis,
      lineIndex,
      wave.segmentIndex,
      wave.position,
      verticalMajorPositions,
      horizontalMajorPositions,
      verticalMajorCurves,
      horizontalMajorCurves,
      verticalMajorWaves,
      horizontalMajorWaves,
      grid.majorLineIntersectionOffsets,
    );
    if (!gridPoint) return;

    event.preventDefault();
    event.stopPropagation();
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const pointerGrid = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
    const actualAxis = axis === 'vertical' ? gridPoint.u : gridPoint.v;
    const otherCoordinate = axis === 'vertical' ? gridPoint.v : gridPoint.u;
    draggingCorner = null;
    draggingMajorLine = null;
    draggingCurvePoint = null;
    draggingIntersection = null;
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    draggingWavePoint = {
      axis,
      lineIndex,
      waveIndex,
      pointerId: event.pointerId,
      offset: wave.offset,
      originalOffset: wave.offset,
      startCoordinate: axis === 'vertical' ? pointerGrid.u : pointerGrid.v,
      anchorCoordinate: actualAxis - wave.offset,
      otherCoordinate,
    };
    updateLoupeAt(gridPoint, event.clientX, event.clientY, rect);
  }

  function handleWaveKeyDown(
    event: KeyboardEvent,
    axis: GridAxis,
    lineIndex: number,
    waveIndex: number,
  ): void {
    if ((event.key !== 'Delete' && event.key !== 'Backspace') || !onRemoveMajorLineWavePoint) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onRemoveMajorLineWavePoint(axis, lineIndex, waveIndex);
  }

  function removeWavePoint(axis: GridAxis, lineIndex: number, waveIndex: number): void {
    if (!onRemoveMajorLineWavePoint) return;
    onRemoveMajorLineWavePoint(axis, lineIndex, waveIndex);
  }

  function handleCurvePointerDown(
    event: PointerEvent,
    axis: GridAxis,
    lineIndex: number,
    segmentIndex: number,
    handleIndex: number,
  ): void {
    if (readOnly || !grid || !onSetMajorLineCurvePoint || !isGridComplete(grid.corners)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const curves = axis === 'vertical' ? verticalMajorCurves : horizontalMajorCurves;
    const curveIndex = segmentIndex * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT + handleIndex;
    const originalOffset = curves[lineIndex]?.[curveIndex] ?? 0;
    const rect = getStageRect();
    if (!rect) return;

    event.preventDefault();
    event.stopPropagation();
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const base = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
    draggingCorner = null;
    draggingMajorLine = null;
    draggingWavePoint = null;
    draggingIntersection = null;
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    draggingCurvePoint = {
      axis,
      lineIndex,
      segmentIndex,
      handleIndex,
      pointerId: event.pointerId,
      offset: originalOffset,
      originalOffset,
      startCoordinate: axis === 'vertical' ? base.u : base.v,
    };
  }

  function handleIntersectionPointerDown(
    event: PointerEvent,
    verticalLineIndex: number,
    horizontalLineIndex: number,
  ): void {
    if (readOnly || !grid || !onSetMajorLineIntersection || !isGridComplete(grid.corners)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const rect = getStageRect();
    if (!rect) return;
    const original = intersectionOffsets[verticalLineIndex]?.[horizontalLineIndex] ?? {
      u: 0,
      v: 0,
    };
    const verticalPosition = verticalMajorPositions[verticalLineIndex];
    const horizontalPosition = horizontalMajorPositions[horizontalLineIndex];
    if (verticalPosition === undefined || horizontalPosition === undefined) return;

    event.preventDefault();
    event.stopPropagation();
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const base = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
    draggingCorner = null;
    draggingMajorLine = null;
    draggingWavePoint = null;
    draggingCurvePoint = null;
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    draggingIntersection = {
      verticalLineIndex,
      horizontalLineIndex,
      pointerId: event.pointerId,
      offset: { u: original.u, v: original.v },
      originalOffset: { u: original.u, v: original.v },
      startU: base.u,
      startV: base.v,
    };
    const nodePoint = mapGridPoint(
      grid.corners,
      verticalPosition + original.u,
      horizontalPosition + original.v,
      grid.warpPoints,
    );
    updateLoupeAt(nodePoint, event.clientX, event.clientY, rect);
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && (addLineMode || deleteLineMode || warpMode)) {
      addLineMode = null;
      deleteLineMode = false;
      warpMode = false;
      addLinePreview = null;
      hoveredMajorLine = null;
      draggingCurvePoint = null;
      draggingWavePoint = null;
      draggingIntersection = null;
      loupe = null;
      setStageCursor('');
    }
  }

  function handleStagePointerDown(event: PointerEvent): void {
    if (readOnly || !showOverlay) return;
    if (nextCorner) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    if (warpMode) {
      const rect = getStageRect();
      if (!rect) return;
      if (activeWarpLayer === 'curves') {
        selectCurveSideAt(event, rect);
      } else if (activeWarpLayer === 'warp' && onAddMajorLineWavePoint) {
        const side = findMajorLineSideAt(event, rect, WAVE_POINT_INTERSECTION_DEAD_ZONE_PX);
        if (side && side !== 'dead-zone' && side.localT > 0 && side.localT < 1) {
          event.preventDefault();
          event.stopPropagation();
          onAddMajorLineWavePoint(side.axis, side.lineIndex, side.segmentIndex, side.localT);
        }
      }
      return;
    }

    const rect = getStageRect();
    if (!rect) return;

    if (addLineMode) {
      if (!grid || !isGridComplete(grid.corners) || !onAddMajorLine) return;
      const point = toNormalizedPoint(event.clientX, event.clientY, rect);
      const coordinate = unmapGridPoint(grid.corners, point, grid.warpPoints);
      const rawPosition = addLineMode === 'vertical' ? coordinate.u : coordinate.v;
      const positions =
        addLineMode === 'vertical' ? verticalMajorPositions : horizontalMajorPositions;
      const position = getInsertableMajorLinePosition(positions, rawPosition);
      if (position === null) return;

      event.preventDefault();
      event.stopPropagation();
      onAddMajorLine(addLineMode, position);
      addLineMode = null;
      addLinePreview = null;
      hoveredMajorLine = null;
      loupe = null;
      setStageCursor('');
      return;
    }

    const hit = findMajorLineAt(event, rect);

    if (deleteLineMode) {
      if (!hit || !onRemoveMajorLine) return;
      event.preventDefault();
      event.stopPropagation();
      onRemoveMajorLine(hit.axis, hit.lineIndex);
      deleteLineMode = false;
      hoveredMajorLine = null;
      loupe = null;
      setStageCursor('');
      return;
    }

    if (!onMoveMajorLine || !hit) return;

    event.preventDefault();
    event.stopPropagation();
    draggingCorner = null;
    draggingMajorLine = {
      axis: hit.axis,
      lineIndex: hit.lineIndex,
      pointerId: event.pointerId,
      position: hit.original,
      original: hit.original,
      startCoordinate: hit.startCoordinate,
      clientX: event.clientX,
      clientY: event.clientY,
    };
    hoveredMajorLine = { axis: hit.axis, lineIndex: hit.lineIndex };
    updateLoupeAt(hit.linePoint, event.clientX, event.clientY, rect);
    setStageCursor('grabbing');
  }

  function handleStagePointerHover(event: PointerEvent): void {
    if (
      readOnly ||
      draggingMajorLine ||
      draggingCorner ||
      draggingWavePoint ||
      draggingCurvePoint ||
      draggingIntersection
    ) {
      return;
    }

    if (warpMode) {
      if (
        activeWarpLayer === 'curves' &&
        !(event.target instanceof Element && event.target.closest('button'))
      ) {
        const rect = getStageRect();
        if (rect) selectCurveSideAt(event, rect);
      }
      hoveredMajorLine = null;
      addLinePreview = null;
      loupe = null;
      setStageCursor('');
      return;
    }

    if (deleteLineMode) {
      const rect = getStageRect();
      const hit = rect ? findMajorLineAt(event, rect) : null;
      hoveredMajorLine = hit ? { axis: hit.axis, lineIndex: hit.lineIndex } : null;
      addLinePreview = null;
      loupe = null;
      setStageCursor(hit ? 'pointer' : 'default');
      return;
    }

    if (addLineMode) {
      if (!grid || !isGridComplete(grid.corners)) return;
      if (event.pointerType === 'mouse' && event.buttons !== 0) return;
      const rect = getStageRect();
      if (!rect) return;

      const point = toNormalizedPoint(event.clientX, event.clientY, rect);
      const coordinate = unmapGridPoint(grid.corners, point, grid.warpPoints);
      const rawPosition = addLineMode === 'vertical' ? coordinate.u : coordinate.v;
      const position = Math.min(
        1 - MIN_MAJOR_LINE_GAP,
        Math.max(MIN_MAJOR_LINE_GAP, rawPosition),
      );
      const linePoint =
        addLineMode === 'vertical'
          ? mapGridPoint(grid.corners, position, coordinate.v, grid.warpPoints)
          : mapGridPoint(grid.corners, coordinate.u, position, grid.warpPoints);

      addLinePreview = {
        axis: addLineMode,
        points: sampleGridLine(grid.corners, addLineMode, position, grid.warpPoints),
      };
      hoveredMajorLine = null;
      updateLoupeAt(linePoint, event.clientX, event.clientY, rect);
      setStageCursor('crosshair');
      return;
    }

    if (nextCorner) {
      hoveredMajorLine = null;
      setStageCursor('');
      return;
    }

    const rect = getStageRect();
    const hit = rect ? findMajorLineAt(event, rect) : null;
    hoveredMajorLine = hit ? { axis: hit.axis, lineIndex: hit.lineIndex } : null;
    setStageCursor(hit ? (hit.axis === 'vertical' ? 'ew-resize' : 'ns-resize') : '');
    if (hit && rect) {
      updateLoupeAt(hit.linePoint, event.clientX, event.clientY, rect);
    } else {
      loupe = null;
    }
  }

  $effect(() => {
    const stage = overlayElement?.parentElement;
    if (!stage) return;

    const updateStageSize = () => {
      stageWidth = stage.offsetWidth;
      stageHeight = stage.offsetHeight;
    };
    updateStageSize();
    const resizeObserver = new ResizeObserver(updateStageSize);
    resizeObserver.observe(stage);
    return () => resizeObserver.disconnect();
  });

  $effect(() => {
    const stage = overlayElement?.parentElement;
    if (!stage || readOnly) return;

    const pointerDownListener = (event: PointerEvent) => handleStagePointerDown(event);
    const pointerMoveListener = (event: PointerEvent) => handleStagePointerHover(event);
    const pointerLeaveListener = () => {
      if (
        draggingMajorLine ||
        draggingWavePoint ||
        draggingCurvePoint ||
        draggingIntersection
      ) {
        return;
      }
      hoveredMajorLine = null;
      addLinePreview = null;
      setStageCursor(addLineMode ? 'crosshair' : deleteLineMode ? 'pointer' : '');
      if (!draggingCorner) loupe = null;
    };

    stage.addEventListener('pointerdown', pointerDownListener);
    stage.addEventListener('pointermove', pointerMoveListener);
    stage.addEventListener('pointerleave', pointerLeaveListener);
    return () => {
      stage.removeEventListener('pointerdown', pointerDownListener);
      stage.removeEventListener('pointermove', pointerMoveListener);
      stage.removeEventListener('pointerleave', pointerLeaveListener);
      setStageCursor('');
    };
  });

  function handleMajorLineKeyDown(
    event: KeyboardEvent,
    axis: GridAxis,
    lineIndex: number,
    position: number,
  ): void {
    if (readOnly || !grid) return;

    if ((event.key === 'Delete' || event.key === 'Backspace') && onRemoveMajorLine) {
      event.preventDefault();
      onRemoveMajorLine(axis, lineIndex);
      return;
    }

    if (!onMoveMajorLine) return;

    let delta = 0;
    if (axis === 'vertical') {
      if (event.key === 'ArrowLeft') delta = -1;
      if (event.key === 'ArrowRight') delta = 1;
    } else {
      if (event.key === 'ArrowUp') delta = -1;
      if (event.key === 'ArrowDown') delta = 1;
    }
    if (delta === 0) return;

    event.preventDefault();
    const positions =
      axis === 'vertical' ? verticalMajorPositions : horizontalMajorPositions;
    const total = axis === 'vertical' ? grid.columns : grid.rows;
    const step = (event.shiftKey ? 1 : 0.1) / total;
    const next = clampMajorLinePosition(positions, lineIndex, position + delta * step);
    if (next !== position) onMoveMajorLine(axis, lineIndex, next);
  }

  function handleWindowPointerMove(event: PointerEvent): void {
    if (draggingWavePoint && event.pointerId === draggingWavePoint.pointerId) {
      if (!grid || !isGridComplete(grid.corners)) return;
      const rect = getStageRect();
      if (!rect) return;

      const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
      const base = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
      const currentCoordinate = draggingWavePoint.axis === 'vertical' ? base.u : base.v;
      const rawOffset =
        draggingWavePoint.originalOffset +
        (currentCoordinate - draggingWavePoint.startCoordinate);
      const offset = Math.min(
        1 - draggingWavePoint.anchorCoordinate,
        Math.max(-draggingWavePoint.anchorCoordinate, rawOffset),
      );
      draggingWavePoint = { ...draggingWavePoint, offset };
      const gridU =
        draggingWavePoint.axis === 'vertical'
          ? draggingWavePoint.anchorCoordinate + offset
          : draggingWavePoint.otherCoordinate;
      const gridV =
        draggingWavePoint.axis === 'vertical'
          ? draggingWavePoint.otherCoordinate
          : draggingWavePoint.anchorCoordinate + offset;
      const handlePosition = mapGridPoint(grid.corners, gridU, gridV, grid.warpPoints);
      updateLoupeAt(handlePosition, event.clientX, event.clientY, rect);
      return;
    }

    if (draggingCurvePoint && event.pointerId === draggingCurvePoint.pointerId) {
      if (!grid || !isGridComplete(grid.corners)) return;
      const rect = getStageRect();
      if (!rect) return;

      const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
      const base = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
      const currentCoordinate = draggingCurvePoint.axis === 'vertical' ? base.u : base.v;
      const rawOffset =
        draggingCurvePoint.originalOffset +
        (currentCoordinate - draggingCurvePoint.startCoordinate);
      const fraction =
        MAJOR_LINE_CURVE_HANDLE_FRACTIONS[draggingCurvePoint.handleIndex] ?? 0.5;
      const basePoint = getMajorLineSideBasePoint(
        draggingCurvePoint.axis,
        draggingCurvePoint.lineIndex,
        draggingCurvePoint.segmentIndex,
        fraction,
        verticalMajorPositions,
        horizontalMajorPositions,
        grid.majorLineIntersectionOffsets,
      );
      if (!basePoint) return;
      const waveOffset = evaluateMajorLineWaves(
        draggingCurvePoint.axis === 'vertical'
          ? (grid.verticalMajorWaves[draggingCurvePoint.lineIndex] ?? [])
          : (grid.horizontalMajorWaves[draggingCurvePoint.lineIndex] ?? []),
        draggingCurvePoint.segmentIndex,
        fraction,
      );
      const anchor =
        (draggingCurvePoint.axis === 'vertical' ? basePoint.u : basePoint.v) + waveOffset;
      const offset = Math.min(1 - anchor, Math.max(-anchor, rawOffset));
      draggingCurvePoint = { ...draggingCurvePoint, offset };

      const gridU =
        draggingCurvePoint.axis === 'vertical'
          ? basePoint.u + waveOffset + offset
          : basePoint.u;
      const gridV =
        draggingCurvePoint.axis === 'vertical'
          ? basePoint.v
          : basePoint.v + waveOffset + offset;
      const handlePosition = mapGridPoint(grid.corners, gridU, gridV, grid.warpPoints);
      updateLoupeAt(handlePosition, event.clientX, event.clientY, rect);
      return;
    }

    if (draggingIntersection && event.pointerId === draggingIntersection.pointerId) {
      if (!grid || !isGridComplete(grid.corners)) return;
      const rect = getStageRect();
      if (!rect) return;

      const verticalPosition = verticalMajorPositions[draggingIntersection.verticalLineIndex];
      const horizontalPosition = horizontalMajorPositions[draggingIntersection.horizontalLineIndex];
      if (verticalPosition === undefined || horizontalPosition === undefined) return;

      const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
      const current = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
      const rawU =
        draggingIntersection.originalOffset.u + (current.u - draggingIntersection.startU);
      const rawV =
        draggingIntersection.originalOffset.v + (current.v - draggingIntersection.startV);
      const offset = {
        u: Math.min(1 - verticalPosition, Math.max(-verticalPosition, rawU)),
        v: Math.min(1 - horizontalPosition, Math.max(-horizontalPosition, rawV)),
      };
      draggingIntersection = { ...draggingIntersection, offset };
      const handlePosition = mapGridPoint(
        grid.corners,
        verticalPosition + offset.u,
        horizontalPosition + offset.v,
        grid.warpPoints,
      );
      updateLoupeAt(handlePosition, event.clientX, event.clientY, rect);
      return;
    }

    if (draggingMajorLine && event.pointerId === draggingMajorLine.pointerId) {
      if (!grid || !isGridComplete(grid.corners)) return;
      const rect = getStageRect();
      if (!rect) return;

      const point = toNormalizedPoint(event.clientX, event.clientY, rect);
      const coordinate = unmapGridPoint(grid.corners, point, grid.warpPoints);
      const positions =
        draggingMajorLine.axis === 'vertical' ? verticalMajorPositions : horizontalMajorPositions;
      const currentCoordinate =
        draggingMajorLine.axis === 'vertical' ? coordinate.u : coordinate.v;
      const rawPosition =
        draggingMajorLine.original + (currentCoordinate - draggingMajorLine.startCoordinate);
      const position = clampMajorLinePosition(
        positions,
        draggingMajorLine.lineIndex,
        rawPosition,
      );
      const linePoint =
        draggingMajorLine.axis === 'vertical'
          ? mapGridPoint(grid.corners, position, coordinate.v, grid.warpPoints)
          : mapGridPoint(grid.corners, coordinate.u, position, grid.warpPoints);
      draggingMajorLine = {
        ...draggingMajorLine,
        position,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      updateLoupeAt(linePoint, event.clientX, event.clientY, rect);
      return;
    }

    if (!draggingCorner || event.pointerId !== draggingCorner.pointerId) return;
    const rect = getStageRect();
    if (!rect) return;

    const point = updateLoupe(event.clientX, event.clientY, rect);
    draggingCorner = { ...draggingCorner, point };
  }

  function handleWindowPointerEnd(event: PointerEvent): void {
    if (draggingWavePoint && event.pointerId === draggingWavePoint.pointerId) {
      const { axis, lineIndex, waveIndex, offset, originalOffset } = draggingWavePoint;
      draggingWavePoint = null;
      loupe = null;
      setStageCursor('');
      if (event.type === 'pointerup' && offset !== originalOffset) {
        onSetMajorLineWavePoint?.(axis, lineIndex, waveIndex, offset);
      }
      return;
    }

    if (draggingCurvePoint && event.pointerId === draggingCurvePoint.pointerId) {
      const { axis, lineIndex, segmentIndex, handleIndex, offset, originalOffset } =
        draggingCurvePoint;
      draggingCurvePoint = null;
      loupe = null;
      setStageCursor('');
      if (event.type === 'pointerup' && offset !== originalOffset) {
        onSetMajorLineCurvePoint?.(axis, lineIndex, segmentIndex, handleIndex, offset);
      }
      return;
    }

    if (draggingIntersection && event.pointerId === draggingIntersection.pointerId) {
      const { verticalLineIndex, horizontalLineIndex, offset, originalOffset } =
        draggingIntersection;
      draggingIntersection = null;
      loupe = null;
      setStageCursor('');
      if (
        event.type === 'pointerup' &&
        (offset.u !== originalOffset.u || offset.v !== originalOffset.v)
      ) {
        onSetMajorLineIntersection?.(verticalLineIndex, horizontalLineIndex, {
          u: offset.u,
          v: offset.v,
        });
      }
      return;
    }

    if (draggingMajorLine && event.pointerId === draggingMajorLine.pointerId) {
      const { axis, lineIndex, position, original } = draggingMajorLine;
      draggingMajorLine = null;
      hoveredMajorLine = null;
      setStageCursor('');
      loupe = null;
      if (event.type === 'pointerup' && position !== original) {
        onMoveMajorLine?.(axis, lineIndex, position);
      }
      return;
    }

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
      draggingMajorLine = null;
      draggingWavePoint = null;
      draggingCurvePoint = null;
      draggingIntersection = null;
      hoveredMajorLine = null;
      addLineMode = null;
      deleteLineMode = false;
      warpMode = false;
      addLinePreview = null;
      setStageCursor('');
    }
  }
</script>

<svelte:window
  onpointermove={handleWindowPointerMove}
  onpointerup={handleWindowPointerEnd}
  onpointercancel={handleWindowPointerEnd}
  onkeydown={handleWindowKeyDown}
/>

{#snippet gridArtwork()}
  {#if lines.length > 0}
    <svg class="grid-svg" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {#each lines as line, index (index)}
        <polyline
          class={line.major ? 'grid-line major' : 'grid-line'}
          points={formatPoints(line.points)}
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
    <div bind:this={overlayElement} class="grid-overlay" aria-hidden="true">
      {@render gridArtwork()}
    </div>
    {#if cornerBrackets.length > 0}
      <svg class="corner-brackets" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {#each cornerBrackets as bracket (bracket.cornerId)}
          <polyline
            class="corner-bracket-halo"
            points={bracket.points}
            vector-effect="non-scaling-stroke"
          />
          <polyline
            class="corner-bracket"
            points={bracket.points}
            vector-effect="non-scaling-stroke"
          />
        {/each}
      </svg>
    {/if}
    {#if majorLineSegments.length > 0 || (addLineMode && addLinePreview)}
      <svg
        class="major-line-handles"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden={readOnly ? 'true' : undefined}
      >
        {#each majorLineSegments as segment (`${segment.axis}-${segment.lineIndex}`)}
          {#if readOnly}
            <polyline
              class="major-line-visual"
              points={formatPoints(segment.points)}
              vector-effect="non-scaling-stroke"
            />
          {:else}
            <polyline
              class={`major-line-handle ${segment.axis === 'vertical' ? 'vertical' : 'horizontal'}${
                draggingMajorLine?.axis === segment.axis &&
                draggingMajorLine.lineIndex === segment.lineIndex
                  ? ' dragging'
                  : hoveredMajorLine?.axis === segment.axis &&
                      hoveredMajorLine.lineIndex === segment.lineIndex
                    ? ' hovered'
                    : ''
              }`}
              points={formatPoints(segment.points)}
              vector-effect="non-scaling-stroke"
              role="slider"
              aria-label={segment.axis === 'vertical'
                ? 'Vertikale dicke Linie verschieben'
                : 'Horizontale dicke Linie verschieben'}
              aria-valuemin={0}
              aria-valuemax={1}
              aria-valuenow={Number(segment.position.toFixed(6))}
              tabindex="0"
              onkeydown={(event) =>
                handleMajorLineKeyDown(event, segment.axis, segment.lineIndex, segment.position)}
            />
          {/if}
        {/each}
        {#if !readOnly && addLineMode && addLinePreview}
          <polyline
            class="major-line-preview"
            points={formatPoints(addLinePreview.points)}
            vector-effect="non-scaling-stroke"
          />
        {/if}
      </svg>
    {/if}
    {#each cornerMarkers as { cornerId, index, point } (cornerId)}
      {#if readOnly || warpMode}
        <span
          class="corner-marker"
          style={`left: ${point.x * 100}%; top: ${point.y * 100}%;`}
          aria-hidden="true"
        >
          {index + 1}
        </span>
      {:else}
        <button
          class={draggingCorner?.cornerId === cornerId
            ? 'corner-marker interactive dragging'
            : 'corner-marker interactive'}
          type="button"
          style={`left: ${point.x * 100}%; top: ${point.y * 100}%;`}
          onpointerdown={(event) => handleMarkerPointerDown(event, cornerId)}
          onclick={(event) => event.stopPropagation()}
          aria-label={`Ecke ${index + 1} (${GRID_CORNER_LABELS[cornerId]}) verschieben`}
          title={`Ecke ${index + 1} verschieben`}
        >
          {index + 1}
        </button>
      {/if}
    {/each}
    {#if warpMode}
      {#each waveHandles as handle (`${handle.axis}-${handle.lineIndex}-${handle.waveIndex}`)}
        <button
          class={draggingWavePoint?.axis === handle.axis &&
          draggingWavePoint.lineIndex === handle.lineIndex &&
          draggingWavePoint.waveIndex === handle.waveIndex
            ? 'wave-handle dragging'
            : 'wave-handle'}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          onpointerdown={(event) =>
            handleWavePointerDown(event, handle.axis, handle.lineIndex, handle.waveIndex)}
          onkeydown={(event) =>
            handleWaveKeyDown(event, handle.axis, handle.lineIndex, handle.waveIndex)}
          ondblclick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            removeWavePoint(handle.axis, handle.lineIndex, handle.waveIndex);
          }}
          onclick={(event) => event.stopPropagation()}
          aria-label={`${handle.label} verschieben`}
          title={`${handle.label} verschieben (Doppelklick löscht)`}
        >
          <span class="wave-handle-dot"></span>
        </button>
      {/each}
      {#each intersectionHandles as handle (`${handle.verticalLineIndex}-${handle.horizontalLineIndex}`)}
        <button
          class={draggingIntersection?.verticalLineIndex === handle.verticalLineIndex &&
          draggingIntersection.horizontalLineIndex === handle.horizontalLineIndex
            ? 'intersection-handle dragging'
            : 'intersection-handle'}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          onpointerdown={(event) =>
            handleIntersectionPointerDown(
              event,
              handle.verticalLineIndex,
              handle.horizontalLineIndex,
            )}
          onclick={(event) => event.stopPropagation()}
          aria-label={`${handle.label} verschieben`}
          title={`${handle.label} verschieben`}
        >
          <span class="intersection-handle-dot"></span>
        </button>
      {/each}
      {#each curveHandles as handle (`${handle.axis}-${handle.lineIndex}-${handle.segmentIndex}-${handle.handleIndex}`)}
        <button
          class={draggingCurvePoint?.axis === handle.axis &&
          draggingCurvePoint.lineIndex === handle.lineIndex &&
          draggingCurvePoint.segmentIndex === handle.segmentIndex &&
          draggingCurvePoint.handleIndex === handle.handleIndex
            ? 'curve-handle dragging'
            : 'curve-handle'}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          onpointerdown={(event) =>
            handleCurvePointerDown(
              event,
              handle.axis,
              handle.lineIndex,
              handle.segmentIndex,
              handle.handleIndex,
            )}
          onclick={(event) => event.stopPropagation()}
          aria-label={`${handle.label} verschieben`}
          title={`${handle.label} verschieben`}
        >
          <span class="curve-handle-dot"></span>
        </button>
      {/each}
    {/if}
  {/if}
{/snippet}

<div class="gridding-canvas">
  <div class="canvas-toolbar">
    <p class="canvas-hint">{hintText}</p>
    <div class="canvas-actions">
      {#if !readOnly}
        <button
          class={addLineMode === 'vertical'
            ? 'button button-small active-toggle'
            : 'button button-small'}
          type="button"
          onclick={() => toggleAddLineMode('vertical')}
          disabled={!canAddLine}
          aria-pressed={addLineMode === 'vertical'}
          title="Vertikale dicke Linie hinzufügen"
        >
          <Icon name="plus" />
          Vertikale Linie
        </button>
        <button
          class={addLineMode === 'horizontal'
            ? 'button button-small active-toggle'
            : 'button button-small'}
          type="button"
          onclick={() => toggleAddLineMode('horizontal')}
          disabled={!canAddLine}
          aria-pressed={addLineMode === 'horizontal'}
          title="Horizontale dicke Linie hinzufügen"
        >
          <Icon name="plus" />
          Horizontale Linie
        </button>
        <button
          class={deleteLineMode
            ? 'button button-small active-toggle'
            : 'button button-small'}
          type="button"
          onclick={toggleDeleteLineMode}
          disabled={!canDeleteLine}
          aria-pressed={deleteLineMode}
          title="Dicke Linie löschen"
        >
          <Icon name="trash" />
          Linie löschen
        </button>
        <button
          class={warpMode ? 'button button-small active-toggle' : 'button button-small'}
          type="button"
          onclick={toggleWarpMode}
          disabled={!canWarpMode && !warpMode}
          aria-pressed={warpMode}
          title="Linien wellen"
        >
          <Icon name="waves" />
          Linien wellen
        </button>
        {#if warpMode}
          <button
            class="button button-small"
            type="button"
            onclick={resetWarp}
            disabled={!canResetWarp}
            title="Wellen zurücksetzen"
          >
            <Icon name="rotate-ccw" />
            Wellen zurücksetzen
          </button>
        {/if}
      {/if}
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

  {#if warpMode && !readOnly}
    <div class="layer-legend" role="group" aria-label="Ebenen der Linienbearbeitung">
      <span class="layer-legend-title">Ebenen:</span>
      {#each WARP_LAYER_BUTTONS as layer (layer.id)}
        <button
          class="layer-button"
          type="button"
          aria-pressed={activeWarpLayer === layer.id}
          onclick={() => selectWarpLayer(layer.id)}
          title={`Nur ${layer.label} anzeigen`}
        >
          <span class={`layer-dot ${layer.dotClass}`}></span>
          {layer.label}
        </button>
      {/each}
    </div>
  {/if}

  <div class="canvas-viewport">
    <ImageViewport
      bind:this={viewport}
      bind:zoom
      {src}
      alt={fileName}
      title="Doppelklick zum Zoomen · Rechtsklick-Ziehen oder zwei Finger zum Verschieben"
      {overlay}
      onstageclick={handleStageClick}
      onstagepointermove={handleStagePointerMove}
      onstagepointerleave={handleStagePointerLeave}
    />
  </div>
</div>

{#if !readOnly && showOverlay && loupe}
  <div class="corner-loupe" style={loupeStyle} aria-hidden="true"></div>
{/if}

{#if !readOnly && majorLineBadge}
  <div
    class="major-line-badge"
    style={`left: ${majorLineBadge.left}px; top: ${majorLineBadge.top}px;`}
    aria-hidden="true"
  >
    {majorLineBadge.label}
  </div>
{/if}

<style>
  .gridding-canvas {
    display: grid;
    gap: 0.5rem;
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

  .layer-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.45rem;
    color: var(--color-text-muted);
    font-size: 0.8rem;
  }

  .layer-legend-title {
    font-weight: 600;
  }

  .layer-button {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.2rem 0.55rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }

  .layer-button:hover {
    background: var(--color-surface-muted);
  }

  .layer-button[aria-pressed='true'] {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
    font-weight: 600;
  }

  .layer-button:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }

  .layer-dot {
    width: 0.65rem;
    height: 0.65rem;
    border: 1px solid #ffffff;
    border-radius: 999px;
    box-shadow: 0 1px 2px rgb(0 0 0 / 35%);
  }

  .layer-warp {
    background: #0e7490;
  }

  .layer-intersection {
    background: #15803d;
  }

  .layer-curve {
    background: #c2410c;
  }

  .active-toggle {
    border-color: var(--color-accent);
    background: var(--color-accent);
    color: var(--color-accent-contrast);
  }

  .canvas-hint {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.9rem;
  }

  .canvas-viewport {
    display: flex;
    height: min(64dvh, 39rem);
    min-height: 20rem;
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
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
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
    fill: none;
    stroke: rgb(214 40 40 / 55%);
    stroke-width: 1;
  }

  .grid-line.major {
    stroke: #9d0208;
    stroke-width: 2.5;
  }

  .major-line-handles {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .corner-brackets {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .corner-bracket-halo {
    fill: none;
    stroke: rgb(255 255 255 / 95%);
    stroke-width: 6;
    stroke-linecap: square;
    stroke-linejoin: miter;
  }

  .corner-bracket {
    fill: none;
    stroke: var(--color-accent);
    stroke-width: 3;
    stroke-linecap: square;
    stroke-linejoin: miter;
  }

  .major-line-visual,
  .major-line-handle {
    fill: none;
    stroke: #9d0208;
    stroke-width: 2.5;
    pointer-events: none;
  }

  .major-line-handle.hovered,
  .major-line-handle.dragging,
  .major-line-handle:focus-visible {
    stroke: #d62828;
    stroke-width: 4;
    outline: none;
  }

  .major-line-preview {
    fill: none;
    stroke: #d62828;
    stroke-width: 2.5;
    stroke-dasharray: 8 5;
    pointer-events: none;
  }

  .wave-handle {
    position: absolute;
    z-index: 31;
    display: grid;
    width: 1.45rem;
    height: 1.45rem;
    transform: translate(-50%, -50%);
    place-content: center;
    padding: 0;
    border: 2px solid #ffffff;
    border-radius: 999px;
    background: #0e7490;
    box-shadow: 0 1px 4px rgb(0 0 0 / 40%);
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .wave-handle.dragging {
    background: #155e75;
    cursor: grabbing;
  }

  .wave-handle-dot {
    width: 0.35rem;
    height: 0.35rem;
    border-radius: 999px;
    background: #ffffff;
  }

  .intersection-handle {
    position: absolute;
    z-index: 32;
    display: grid;
    width: 1.45rem;
    height: 1.45rem;
    transform: translate(-50%, -50%);
    place-content: center;
    padding: 0;
    border: 2px solid #ffffff;
    border-radius: 999px;
    background: #15803d;
    box-shadow: 0 1px 4px rgb(0 0 0 / 40%);
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .intersection-handle.dragging {
    background: #166534;
    cursor: grabbing;
  }

  .intersection-handle-dot {
    width: 0.35rem;
    height: 0.35rem;
    border-radius: 999px;
    background: #ffffff;
  }

  .curve-handle {
    position: absolute;
    z-index: 33;
    display: grid;
    width: 1.3rem;
    height: 1.3rem;
    transform: translate(-50%, -50%);
    place-content: center;
    padding: 0;
    border: 2px solid #ffffff;
    border-radius: 999px;
    background: #c2410c;
    box-shadow: 0 1px 3px rgb(0 0 0 / 40%);
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .curve-handle.dragging {
    background: #9a3412;
    cursor: grabbing;
  }

  .curve-handle-dot {
    width: 0.35rem;
    height: 0.35rem;
    border-radius: 999px;
    background: #ffffff;
  }

  .major-line-badge {
    position: fixed;
    z-index: 60;
    padding: 0.2rem 0.5rem;
    border-radius: 999px;
    background: rgb(24 24 24 / 90%);
    color: #ffffff;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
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
