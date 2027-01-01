<script lang="ts">
  import { untrack } from 'svelte';
  import {
    type CompleteGridCorners,
    GRID_CORNERS,
    GRID_CORNER_LABELS,
    type GridAxis,
    type GridBoundaryEdge,
    type GridCoordinate,
    type GridCornerId,
    type GridLine,
    type ImageGrid,
    type MajorLineBoundaryOffsets,
    type MajorLineSegment,
    type MajorLineBoundaryWaves,
    type MajorLineWavePoint,
    type NormalizedPoint,
    clampBoundaryWavePosition,
    clampMajorLinePosition,
    clampPoint,
    getBoundaryWaveStations,
    getGridBoundaryGridPoint,
    getGridLines,
    getInsertableMajorLinePosition,
    getMajorLineGridPoint,
    getMajorLineSegments,
    getMajorLineSideBasePoint,
    getNextGridCorner,
    getPlacedCornerCount,
    DEFAULT_GRID_WARP_POINTS,
    isDefaultMajorLineBoundaryOffsets,
    isDefaultMajorLineBoundaryWaves,
    isDefaultMajorLineIntersections,
    isDefaultWarpPoints,
    isGridComplete,
    MIN_MAJOR_LINE_GAP,
    mapGridPoint,
    normalizeMajorLineIndexes,
    sampleGridLine,
    unmapGridPoint,
  } from '../../../domain/gridding/model';
  import { type ImageRotation, isQuarterTurnRotation } from '../../../domain/project/image-rotation';
  import {
    CELL_PART_CORNERS,
    type GridCellRef,
    gridCellKey,
  } from '../../../domain/project/model';
  import { t } from '../../../lib/i18n.svelte';
  import type { GridPhase } from './grid-phase';
  import Icon from '../../../ui/Icon.svelte';
  import ImageViewport from '../../../ui/ImageViewport.svelte';
  import ZoomControls from '../../../ui/ZoomControls.svelte';
  import { MIN_ZOOM } from '../../../ui/zoom';
  import GriddingZoomDetail from './GriddingZoomDetail.svelte';

  interface Props {
    src: string;
    fileName: string;
    rotation?: ImageRotation;
    grid: ImageGrid | undefined;
    detailSource?: { blob: Blob; grid: ImageGrid; rotation: ImageRotation } | null;
    onSetCorner?: (corner: GridCornerId, point: NormalizedPoint) => void;
    onMoveMajorLine?: (axis: GridAxis, lineIndex: number, position: number) => void;
    onAddMajorLine?: (axis: GridAxis, position: number) => void;
    onRemoveMajorLine?: (axis: GridAxis, lineIndex: number) => void;
    onSetMajorLineIntersection?: (
      verticalLineIndex: number,
      horizontalLineIndex: number,
      offset: GridCoordinate,
    ) => void;
    onSetMajorLineBoundaryPoint?: (
      edge: 'top' | 'bottom' | 'left' | 'right',
      lineIndex: number,
      offset: GridCoordinate,
    ) => void;
    onAddGridBoundaryWavePoint?: (edge: GridBoundaryEdge, position: number) => void;
    onSetGridBoundaryWavePoint?: (edge: GridBoundaryEdge, waveIndex: number, offset: number) => void;
    onRemoveGridBoundaryWavePoint?: (edge: GridBoundaryEdge, waveIndex: number) => void;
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
    phase?: GridPhase;
    showPhases?: boolean;
    straighteningEnabled?: boolean;
    straightenedView?: boolean;
    onToggleStraightening?: () => void;
    onToggleStraightenedView?: () => void;
    onRequestEditPhase?: (phase: GridPhase) => void;
    assignmentRows?: number;
    assignmentColumns?: number;
    coloredCharts?: boolean;
    assignedCells?: GridCellRef[];
    otherAssignedCells?: GridCellRef[];
    candidateCells?: GridCellRef[];
    unassignedCells?: GridCellRef[];
    markedCells?: GridCellRef[];
    highlightedCells?: GridCellRef[];
    parkedCells?: GridCellRef[];
    onCellClick?: (
      cell: GridCellRef,
      event: MouseEvent | PointerEvent,
      localPoint: { x: number; y: number },
    ) => void;
    onCellRightClick?: (
      cell: GridCellRef,
      event: MouseEvent | PointerEvent,
      localPoint: { x: number; y: number },
    ) => void;
    onCellSweepStart?: (cell: GridCellRef) => void;
    onCellSweepMove?: (cell: GridCellRef) => void;
    onCellSweepEnd?: () => void;
    readOnly?: boolean;
  }

  let {
    src,
    fileName,
    rotation = 0,
    grid,
    detailSource = null,
    onSetCorner,
    onMoveMajorLine,
    onAddMajorLine,
    onRemoveMajorLine,
    onSetMajorLineIntersection,
    onSetMajorLineBoundaryPoint,
    onAddGridBoundaryWavePoint,
    onSetGridBoundaryWavePoint,
    onRemoveGridBoundaryWavePoint,
    onAddMajorLineWavePoint,
    onSetMajorLineWavePoint,
    onRemoveMajorLineWavePoint,
    onResetWarp,
    phase = $bindable<GridPhase>('corners'),
    showPhases,
    straighteningEnabled = false,
    straightenedView = false,
    onToggleStraightening,
    onToggleStraightenedView,
    onRequestEditPhase,
    assignmentRows,
    assignmentColumns,
    coloredCharts = false,
    assignedCells = [],
    otherAssignedCells = [],
    candidateCells = [],
    unassignedCells = [],
    markedCells = [],
    highlightedCells = [],
    parkedCells = [],
    onCellClick,
    onCellRightClick,
    onCellSweepStart,
    onCellSweepMove,
    onCellSweepEnd,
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

  interface VisibleViewport extends ViewportMetrics {
    visibleLeft: number;
    visibleTop: number;
    visibleRight: number;
    visibleBottom: number;
    clipLeft: number;
    clipTop: number;
    clipRight: number;
    clipBottom: number;
  }

  interface MajorLineCountLabel {
    axis: GridAxis;
    lineIndex: number;
    x: number;
    y: number;
    text: string;
    title: string;
  }

  interface StickyLineLabel {
    axis: GridAxis;
    lineIndex: number;
    text: string;
    title: string;
    left: number;
    top: number;
  }

  interface MajorLineSideLocation {
    axis: GridAxis;
    lineIndex: number;
    segmentIndex: number;
    localT: number;
  }

  type LineAdjustmentMode = 'waves' | 'intersections';
  const phasesVisible = $derived(showPhases ?? !readOnly);

  const LOUPE_SIZE = 144;
  const LOUPE_MAGNIFICATION = 6;
  const CORNER_BRACKET_ARM_PX = 28;
  const STICKY_LABEL_SIDE_PADDING = 16;
  const STICKY_LABEL_RAIL_OFFSET = 4;
  const STICKY_LABEL_HORIZONTAL_HALF_HEIGHT = 10;
  const STICKY_LABEL_HORIZONTAL_WIDTH = 34;
  const STICKY_LABEL_BOTTOM_PADDING = 8;
  const STICKY_LABEL_CLIP_MARGIN = 12;
  const STICKY_LABEL_TOLERANCE = 0.002;
  const EMPTY_MAJOR_LINE_BOUNDARY_OFFSETS: MajorLineBoundaryOffsets = {
    verticalTop: [],
    verticalBottom: [],
    horizontalLeft: [],
    horizontalRight: [],
  };
  const EMPTY_MAJOR_LINE_BOUNDARY_WAVES: MajorLineBoundaryWaves = {
    top: [],
    bottom: [],
    left: [],
    right: [],
  };
  const BOUNDARY_EDGE_LABELS: Record<GridBoundaryEdge, string> = {
    top: 'oben',
    bottom: 'unten',
    left: 'links',
    right: 'rechts',
  };
  const BOUNDARY_EDGES: readonly GridBoundaryEdge[] = ['top', 'bottom', 'left', 'right'];
  const BOUNDARY_WAVE_SAMPLES = 48;
  const BOUNDARY_WAVE_SAMPLES_PER_SEGMENT = 32;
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

  const markedCellPatternId = `marked-cell-pattern-${Math.random().toString(36).slice(2, 10)}`;
  const unassignedCellPatternId = `unassigned-cell-pattern-${Math.random().toString(36).slice(2, 10)}`;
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
  let sweepPointerId: number | null = null;
  let hoveredMajorLine = $state<{ axis: GridAxis; lineIndex: number } | null>(null);
  let addLineMode = $state<GridAxis | null>(null);
  let deleteLineMode = $state(false);
  let lineAdjustMode = $state<LineAdjustmentMode | null>(null);
  let editMode = $state(
    untrack(() => !readOnly && showOverlay && !!grid && isGridComplete(grid.corners)),
  );
  const warpMode = $derived(lineAdjustMode === 'waves');
  const intersectionMode = $derived(lineAdjustMode === 'intersections');
  let selectedCornerId = $state<GridCornerId | null>(null);
  let selectedMajorLine = $state<{ axis: GridAxis; lineIndex: number } | null>(null);
  type SelectedWarpTarget =
    | { kind: 'wave'; axis: GridAxis; lineIndex: number; waveIndex: number }
    | { kind: 'boundaryWave'; edge: GridBoundaryEdge; waveIndex: number }
    | { kind: 'intersection'; verticalLineIndex: number; horizontalLineIndex: number }
    | { kind: 'boundaryIntersection'; edge: GridBoundaryEdge; lineIndex: number };
  let selectedWarpTarget = $state<SelectedWarpTarget | null>(null);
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
  let draggingIntersection = $state<{
    verticalLineIndex: number;
    horizontalLineIndex: number;
    pointerId: number;
    offset: GridCoordinate;
    originalOffset: GridCoordinate;
    startU: number;
    startV: number;
  } | null>(null);
  let draggingBoundaryPoint = $state<{
    edge: 'top' | 'bottom' | 'left' | 'right';
    lineIndex: number;
    pointerId: number;
    offset: GridCoordinate;
    originalOffset: GridCoordinate;
    startU: number;
    startV: number;
  } | null>(null);
  let draggingBoundaryWavePoint = $state<{
    edge: GridBoundaryEdge;
    waveIndex: number;
    pointerId: number;
    offset: number;
    originalOffset: number;
    startU: number;
    startV: number;
  } | null>(null);
  let addLinePreview = $state<{ axis: GridAxis; points: NormalizedPoint[] } | null>(null);
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  let viewportMetrics = $state<ViewportMetrics | null>(null);

  const corners = $derived(grid?.corners ?? {});
  const nextCorner = $derived(getNextGridCorner(corners));
  const placedCount = $derived(getPlacedCornerCount(corners));
  let lastObservedNextCorner = untrack(() => nextCorner);
  const verticalMajorPositions = $derived(grid?.verticalMajorPositions ?? []);
  const horizontalMajorPositions = $derived(grid?.horizontalMajorPositions ?? []);
  const warpPoints = $derived(grid?.warpPoints ?? DEFAULT_GRID_WARP_POINTS);
  const verticalMajorCurves = $derived(grid?.verticalMajorCurves ?? []);
  const horizontalMajorCurves = $derived(grid?.horizontalMajorCurves ?? []);
  const verticalMajorWaves = $derived(grid?.verticalMajorWaves ?? []);
  const horizontalMajorWaves = $derived(grid?.horizontalMajorWaves ?? []);
  const intersectionOffsets = $derived(grid?.majorLineIntersectionOffsets ?? []);
  const boundaryOffsets = $derived(
    grid?.majorLineBoundaryOffsets ?? EMPTY_MAJOR_LINE_BOUNDARY_OFFSETS,
  );
  const boundaryWaves = $derived(
    grid?.majorLineBoundaryWaves ?? EMPTY_MAJOR_LINE_BOUNDARY_WAVES,
  );
  const displayedBoundaryWaves = $derived<MajorLineBoundaryWaves>({
    top: boundaryWaves.top.map((wave, waveIndex) =>
      draggingBoundaryWavePoint?.edge === 'top' &&
      draggingBoundaryWavePoint.waveIndex === waveIndex
        ? { ...wave, offset: draggingBoundaryWavePoint.offset }
        : wave,
    ),
    bottom: boundaryWaves.bottom.map((wave, waveIndex) =>
      draggingBoundaryWavePoint?.edge === 'bottom' &&
      draggingBoundaryWavePoint.waveIndex === waveIndex
        ? { ...wave, offset: draggingBoundaryWavePoint.offset }
        : wave,
    ),
    left: boundaryWaves.left.map((wave, waveIndex) =>
      draggingBoundaryWavePoint?.edge === 'left' &&
      draggingBoundaryWavePoint.waveIndex === waveIndex
        ? { ...wave, offset: draggingBoundaryWavePoint.offset }
        : wave,
    ),
    right: boundaryWaves.right.map((wave, waveIndex) =>
      draggingBoundaryWavePoint?.edge === 'right' &&
      draggingBoundaryWavePoint.waveIndex === waveIndex
        ? { ...wave, offset: draggingBoundaryWavePoint.offset }
        : wave,
    ),
  });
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
  const displayedBoundaryOffsets = $derived<MajorLineBoundaryOffsets>({
    verticalTop: boundaryOffsets.verticalTop.map((offset, lineIndex) =>
      draggingBoundaryPoint?.edge === 'top' && draggingBoundaryPoint.lineIndex === lineIndex
        ? draggingBoundaryPoint.offset
        : offset,
    ),
    verticalBottom: boundaryOffsets.verticalBottom.map((offset, lineIndex) =>
      draggingBoundaryPoint?.edge === 'bottom' && draggingBoundaryPoint.lineIndex === lineIndex
        ? draggingBoundaryPoint.offset
        : offset,
    ),
    horizontalLeft: boundaryOffsets.horizontalLeft.map((offset, lineIndex) =>
      draggingBoundaryPoint?.edge === 'left' && draggingBoundaryPoint.lineIndex === lineIndex
        ? draggingBoundaryPoint.offset
        : offset,
    ),
    horizontalRight: boundaryOffsets.horizontalRight.map((offset, lineIndex) =>
      draggingBoundaryPoint?.edge === 'right' && draggingBoundaryPoint.lineIndex === lineIndex
        ? draggingBoundaryPoint.offset
        : offset,
    ),
  });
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
  const displayedVerticalMajorIndexes = $derived(
    normalizeMajorLineIndexes(
      grid?.verticalMajorIndexes,
      displayedVerticalMajorLines,
      grid?.columns ?? 1,
    ),
  );
  const displayedHorizontalMajorIndexes = $derived(
    normalizeMajorLineIndexes(
      grid?.horizontalMajorIndexes,
      displayedHorizontalMajorLines,
      grid?.rows ?? 1,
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
      const armScale = CORNER_BRACKET_ARM_PX / length;
      return {
        x: pixelVector.x * armScale,
        y: pixelVector.y * armScale,
      };
    };

    for (const { cornerId } of cornerMarkers) {
      const point = points.get(cornerId);
      if (!point) continue;

      const pointX = point.x * stageWidth;
      const pointY = point.y * stageHeight;
      const adjacent = CORNER_ADJACENTS[cornerId];
      const fallback = CORNER_FALLBACK_DIRECTIONS[cornerId];
      const uVector = armVector(point, points.get(adjacent.u), fallback.u);
      const vVector = armVector(point, points.get(adjacent.v), fallback.v);
      const uArm = { x: pointX + uVector.x, y: pointY + uVector.y };
      const vArm = { x: pointX + vVector.x, y: pointY + vVector.y };
      brackets.push({
        cornerId,
        points: `${uArm.x},${uArm.y} ${pointX},${pointY} ${vArm.x},${vArm.y}`,
      });
    }

    return brackets;
  });
  const majorLineCountLabels = $derived.by(() => {
    if (!grid || !showOverlay || !isGridComplete(grid.corners)) return [];
    const labels: MajorLineCountLabel[] = [];
    displayedVerticalMajorLines.forEach((position, lineIndex) => {
      const base = getMajorLineSideBasePoint(
        'vertical',
        lineIndex,
        0,
        0,
        displayedVerticalMajorLines,
        displayedHorizontalMajorLines,
        displayedIntersectionOffsets,
        displayedBoundaryOffsets,
        displayedBoundaryWaves,
      );
      if (!base) return;
      const point = mapGridPoint(grid.corners as CompleteGridCorners, base.u, base.v, warpPoints);
      const majorIndex = displayedVerticalMajorIndexes[lineIndex];
      const text = formatGridCellCount(
        majorIndex === undefined ? position : majorIndex / grid.columns,
        grid.columns,
      );
      labels.push({
        axis: 'vertical',
        lineIndex,
        x: point.x,
        y: point.y,
        text,
        title: t('{count} Kästchen von links', { count: text }),
      });
    });
    displayedHorizontalMajorLines.forEach((position, lineIndex) => {
      const base = getMajorLineSideBasePoint(
        'horizontal',
        lineIndex,
        0,
        0,
        displayedVerticalMajorLines,
        displayedHorizontalMajorLines,
        displayedIntersectionOffsets,
        displayedBoundaryOffsets,
        displayedBoundaryWaves,
      );
      if (!base) return;
      const point = mapGridPoint(grid.corners as CompleteGridCorners, base.u, base.v, warpPoints);
      const majorIndex = displayedHorizontalMajorIndexes[lineIndex];
      const text = formatGridCellCount(
        majorIndex === undefined ? position : majorIndex / grid.rows,
        grid.rows,
      );
      labels.push({
        axis: 'horizontal',
        lineIndex,
        x: point.x,
        y: point.y,
        text,
        title: t('{count} Kästchen von oben', { count: text }),
      });
    });
    return labels;
  });
  const overlayStrokeStyle = $derived.by(() => {
    const scale = Math.min(zoom, 4);
    const thin = 1.0 * scale;
    const thick = 2.0 * scale;
    return `--grid-thin-stroke: ${thin.toFixed(2)}px; --grid-thick-stroke: ${thick.toFixed(2)}px; --grid-thick-hover-stroke: ${(thick + 1.25).toFixed(2)}px;`;
  });
  const lines = $derived.by(() => {
    if (!grid || !isGridComplete(grid.corners)) return [];
    const allLines = getGridLines(
      grid.corners,
      grid.rows,
      grid.columns,
      warpPoints,
      displayedVerticalMajorLines,
      displayedHorizontalMajorLines,
      displayedVerticalMajorIndexes,
      displayedHorizontalMajorIndexes,
      {
        verticalMajorCurves,
        horizontalMajorCurves,
        verticalMajorWaves: displayedVerticalMajorWaves,
        horizontalMajorWaves: displayedHorizontalMajorWaves,
        intersectionOffsets: displayedIntersectionOffsets,
        boundaryOffsets: displayedBoundaryOffsets,
        boundaryWaves: displayedBoundaryWaves,
      },
    );
    const verticalCount = grid.columns + 1;
    const verticalMajorIndexSet = new Set(displayedVerticalMajorIndexes);
    const horizontalMajorIndexSet = new Set(displayedHorizontalMajorIndexes);
    const buildBoundaryPoints = (edge: GridBoundaryEdge): NormalizedPoint[] => {
      const sampleCount = getBoundarySampleCount(edge, displayedBoundaryWaves);
      return Array.from({ length: sampleCount + 1 }, (_unused, step) => {
        const gridPoint = getGridBoundaryGridPoint(
          edge,
          step / sampleCount,
          verticalMajorPositions,
          horizontalMajorPositions,
          displayedBoundaryOffsets,
          displayedBoundaryWaves,
        );
        return mapGridPoint(grid.corners as CompleteGridCorners, gridPoint.u, gridPoint.v, warpPoints);
      });
    };
    const hasBoundaryShape = (edge: GridBoundaryEdge): boolean => {
      if (edge === 'left') {
        return (
          displayedBoundaryWaves.left.length > 0 ||
          displayedBoundaryOffsets.horizontalLeft.some((offset) => Math.abs(offset.u) > 1e-9)
        );
      }
      if (edge === 'right') {
        return (
          displayedBoundaryWaves.right.length > 0 ||
          displayedBoundaryOffsets.horizontalRight.some((offset) => Math.abs(offset.u) > 1e-9)
        );
      }
      if (edge === 'top') {
        return (
          displayedBoundaryWaves.top.length > 0 ||
          displayedBoundaryOffsets.verticalTop.some((offset) => Math.abs(offset.v) > 1e-9)
        );
      }
      return (
        displayedBoundaryWaves.bottom.length > 0 ||
        displayedBoundaryOffsets.verticalBottom.some((offset) => Math.abs(offset.v) > 1e-9)
      );
    };
    const hideBoundaryEdge = (edge: GridBoundaryEdge): boolean => {
      if (hasBoundaryShape(edge)) return false;
      if (edge === 'left' || edge === 'right') {
        const tolerance = 0.5 / grid.columns + 1e-9;
        return verticalMajorPositions.some((position) =>
          edge === 'left' ? position <= tolerance : 1 - position <= tolerance,
        );
      }
      const tolerance = 0.5 / grid.rows + 1e-9;
      return horizontalMajorPositions.some((position) =>
        edge === 'top' ? position <= tolerance : 1 - position <= tolerance,
      );
    };
    const customBoundaryLines: Array<GridLine & { boundaryEdge?: GridBoundaryEdge }> = [];
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      if (hideBoundaryEdge(edge)) continue;
      customBoundaryLines.push({
        major: true,
        boundaryEdge: edge,
        points: buildBoundaryPoints(edge),
      });
    }
    const renderedLines: Array<GridLine & { boundaryEdge?: GridBoundaryEdge }> = allLines.filter(
      (_line, index) => {
        if (index < verticalCount) {
          if (index === 0 || index === grid.columns) return false;
          return !verticalMajorIndexSet.has(index);
        }
        const rowIndex = index - verticalCount;
        if (rowIndex === 0 || rowIndex === grid.rows) return false;
        return !horizontalMajorIndexSet.has(rowIndex);
      },
    );
    return [...renderedLines, ...customBoundaryLines];
  });
  const majorLineSegments = $derived(
    grid && isGridComplete(grid.corners) && showOverlay
      ? getMajorLineSegments(
          grid.corners,
          displayedVerticalMajorLines,
          displayedHorizontalMajorLines,
          warpPoints,
          verticalMajorCurves,
          horizontalMajorCurves,
          displayedIntersectionOffsets,
          displayedVerticalMajorWaves,
          displayedHorizontalMajorWaves,
          displayedBoundaryOffsets,
          displayedBoundaryWaves,
        )
      : [],
  );
  const hitTestMajorLineSegments = $derived(
    grid && isGridComplete(grid.corners)
      ? getMajorLineSegments(
          grid.corners,
          verticalMajorPositions,
          horizontalMajorPositions,
          warpPoints,
          grid.verticalMajorCurves,
          grid.horizontalMajorCurves,
          grid.majorLineIntersectionOffsets,
          grid.verticalMajorWaves,
          grid.horizontalMajorWaves,
          boundaryOffsets,
          grid.majorLineBoundaryWaves,
        )
      : [],
  );
  const stageViewWidth = $derived(Math.max(1, stageWidth));
  const stageViewHeight = $derived(Math.max(1, stageHeight));
  function formatStagePoints(
    points: readonly NormalizedPoint[],
    width: number,
    height: number,
  ): string {
    return points.map((point) => `${point.x * width},${point.y * height}`).join(' ');
  }
  // Render grid artwork in stage pixel coordinates instead of scaling a tiny
  // 1×1 SVG viewBox. This avoids WebKit/iPadOS dropping strokes with
  // non-scaling vector effects while lines are updated during touch drags.
  const gridLineArtwork = $derived.by(() =>
    lines.map((line) => ({
      ...line,
      stagePoints: formatStagePoints(line.points, stageViewWidth, stageViewHeight),
    })),
  );
  const majorLineArtwork = $derived.by(() =>
    majorLineSegments.map((segment) => ({
      ...segment,
      stagePoints: formatStagePoints(segment.points, stageViewWidth, stageViewHeight),
    })),
  );
  const placedOutlinePoints = $derived(
    formatStagePoints(placedPoints, stageViewWidth, stageViewHeight),
  );
  const addLinePreviewPoints = $derived(
    addLinePreview
      ? formatStagePoints(addLinePreview.points, stageViewWidth, stageViewHeight)
      : '',
  );
  const cellPixelWidth = $derived(stageViewWidth / Math.max(1, assignmentColumns ?? 1));
  const cellPixelHeight = $derived(stageViewHeight / Math.max(1, assignmentRows ?? 1));
  const cellPatternWidth = $derived(Math.max(0.5, cellPixelWidth / 2));
  const cellPatternHeight = $derived(Math.max(0.5, cellPixelHeight / 2));
  const cellPatternStroke = $derived(
    Math.max(0.75, Math.min(cellPixelWidth, cellPixelHeight) * 0.08),
  );
  const parkedMarkerRadius = $derived(
    Math.max(2, Math.min(cellPixelWidth, cellPixelHeight) * 0.14),
  );
  const majorLineCountLabelByKey = $derived(
    new Map(majorLineCountLabels.map((label) => [`${label.axis}-${label.lineIndex}`, label])),
  );
  const stickyLineLabels = $derived.by(() => {
    const metrics = viewportMetrics;
    if (
      zoom <= MIN_ZOOM ||
      !showOverlay ||
      !metrics ||
      majorLineSegments.length === 0 ||
      majorLineCountLabels.length === 0
    ) {
      return [];
    }
    const clipLeft = Math.max(0, metrics.stageLeft);
    const clipTop = Math.max(0, metrics.stageTop);
    const clipRight = Math.min(metrics.viewportWidth, metrics.stageLeft + metrics.stageWidth);
    const clipBottom = Math.min(metrics.viewportHeight, metrics.stageTop + metrics.stageHeight);
    if (clipRight <= clipLeft || clipBottom <= clipTop) return [];
    const view: VisibleViewport = {
      ...metrics,
      clipLeft,
      clipTop,
      clipRight,
      clipBottom,
      visibleLeft: (clipLeft - metrics.stageLeft) / metrics.stageWidth,
      visibleTop: (clipTop - metrics.stageTop) / metrics.stageHeight,
      visibleRight: (clipRight - metrics.stageLeft) / metrics.stageWidth,
      visibleBottom: (clipBottom - metrics.stageTop) / metrics.stageHeight,
    };
    const labels: StickyLineLabel[] = [];
    for (const segment of majorLineSegments) {
      const base = majorLineCountLabelByKey.get(`${segment.axis}-${segment.lineIndex}`);
      if (!base) continue;
      const label = createStickyLineLabel(segment, base, view);
      if (label) labels.push(label);
    }
    return labels;
  });
  const waveHandles = $derived.by(() => {
    if (
      !warpMode ||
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
            verticalMajorCurves,
            horizontalMajorCurves,
            displayedVerticalMajorWaves,
            displayedHorizontalMajorWaves,
            displayedIntersectionOffsets,
            displayedBoundaryOffsets,
            displayedBoundaryWaves,
          );
          if (!gridPoint) return;
          const imagePoint = mapGridPoint(
            grid.corners as CompleteGridCorners,
            gridPoint.u,
            gridPoint.v,
            warpPoints,
          );
          handles.push({
            axis,
            lineIndex,
            waveIndex,
            label: t('Wellenpunkt {axis} {line} Nr. {point}', {
              axis: axisLabel,
              line: lineIndex + 1,
              point: waveIndex + 1,
            }),
            x: imagePoint.x,
            y: imagePoint.y,
          });
        });
      });
    };
    addHandles('vertical', displayedVerticalMajorWaves, t('Vertikal'));
    addHandles('horizontal', displayedHorizontalMajorWaves, t('Horizontal'));
    return handles;
  });
  const boundaryWaveHandles = $derived.by(() => {
    if (
      !warpMode ||
      readOnly ||
      !showOverlay ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !onSetGridBoundaryWavePoint
    ) {
      return [];
    }

    const handles: Array<{
      edge: GridBoundaryEdge;
      waveIndex: number;
      label: string;
      x: number;
      y: number;
    }> = [];
    for (const edge of BOUNDARY_EDGES) {
      displayedBoundaryWaves[edge].forEach((wave, waveIndex) => {
        const gridPoint = getGridBoundaryGridPoint(
          edge,
          wave.position,
          verticalMajorPositions,
          horizontalMajorPositions,
          displayedBoundaryOffsets,
          displayedBoundaryWaves,
        );
        const imagePoint = mapGridPoint(
          grid.corners as CompleteGridCorners,
          gridPoint.u,
          gridPoint.v,
          warpPoints,
        );
        handles.push({
          edge,
          waveIndex,
          label: t('Wellenpunkt Rahmen {edge} Nr. {point}', {
            edge: t(BOUNDARY_EDGE_LABELS[edge]),
            point: waveIndex + 1,
          }),
          x: imagePoint.x,
          y: imagePoint.y,
        });
      });
    }
    return handles;
  });
  const intersectionHandles = $derived.by(() => {
    if (
      !intersectionMode ||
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
          grid.corners as CompleteGridCorners,
          verticalPosition + offset.u,
          horizontalPosition + offset.v,
          warpPoints,
        );
        handles.push({
          verticalLineIndex,
          horizontalLineIndex,
          label: t('Kreuzung vertikal {vertical} horizontal {horizontal}', {
            vertical: verticalLineIndex + 1,
            horizontal: horizontalLineIndex + 1,
          }),
          x: imagePoint.x,
          y: imagePoint.y,
        });
      });
    });
    return handles;
  });
  const boundaryIntersectionHandles = $derived.by(() => {
    if (
      !intersectionMode ||
      readOnly ||
      !showOverlay ||
      !grid ||
      !isGridComplete(grid.corners) ||
      !onSetMajorLineBoundaryPoint
    ) {
      return [];
    }

    const handles: Array<{
      edge: 'top' | 'bottom' | 'left' | 'right';
      lineIndex: number;
      label: string;
      x: number;
      y: number;
    }> = [];
    const nearTopBoundary = horizontalMajorPositions.some(
      (position) => position <= 0.5 / Math.max(1, grid.rows) + 1e-9,
    );
    const nearBottomBoundary = horizontalMajorPositions.some(
      (position) => 1 - position <= 0.5 / Math.max(1, grid.rows) + 1e-9,
    );
    const nearLeftBoundary = verticalMajorPositions.some(
      (position) => position <= 0.5 / Math.max(1, grid.columns) + 1e-9,
    );
    const nearRightBoundary = verticalMajorPositions.some(
      (position) => 1 - position <= 0.5 / Math.max(1, grid.columns) + 1e-9,
    );

    verticalMajorPositions.forEach((verticalPosition, lineIndex) => {
      if (!nearTopBoundary) {
        const offset = displayedBoundaryOffsets.verticalTop[lineIndex] ?? { u: 0, v: 0 };
        const point = mapGridPoint(
          grid.corners as CompleteGridCorners,
          verticalPosition + offset.u,
          offset.v,
          warpPoints,
        );
        handles.push({
          edge: 'top',
          lineIndex,
          label: t('Kreuzung oben vertikal {line}', { line: lineIndex + 1 }),
          x: point.x,
          y: point.y,
        });
      }
      if (!nearBottomBoundary) {
        const offset = displayedBoundaryOffsets.verticalBottom[lineIndex] ?? { u: 0, v: 0 };
        const point = mapGridPoint(
          grid.corners as CompleteGridCorners,
          verticalPosition + offset.u,
          1 + offset.v,
          warpPoints,
        );
        handles.push({
          edge: 'bottom',
          lineIndex,
          label: t('Kreuzung unten vertikal {line}', { line: lineIndex + 1 }),
          x: point.x,
          y: point.y,
        });
      }
    });

    horizontalMajorPositions.forEach((horizontalPosition, lineIndex) => {
      if (!nearLeftBoundary) {
        const offset = displayedBoundaryOffsets.horizontalLeft[lineIndex] ?? { u: 0, v: 0 };
        const point = mapGridPoint(
          grid.corners as CompleteGridCorners,
          offset.u,
          horizontalPosition + offset.v,
          warpPoints,
        );
        handles.push({
          edge: 'left',
          lineIndex,
          label: t('Kreuzung links horizontal {line}', { line: lineIndex + 1 }),
          x: point.x,
          y: point.y,
        });
      }
      if (!nearRightBoundary) {
        const offset = displayedBoundaryOffsets.horizontalRight[lineIndex] ?? { u: 0, v: 0 };
        const point = mapGridPoint(
          grid.corners as CompleteGridCorners,
          1 + offset.u,
          horizontalPosition + offset.v,
          warpPoints,
        );
        handles.push({
          edge: 'right',
          lineIndex,
          label: t('Kreuzung rechts horizontal {line}', { line: lineIndex + 1 }),
          x: point.x,
          y: point.y,
        });
      }
    });
    return handles;
  });
  const canEditLines = $derived(
    !readOnly && showOverlay && !!grid && isGridComplete(grid.corners),
  );
  const canEditElements = $derived(
    !readOnly && showOverlay && !!grid && placedCount > 0,
  );

  function clearSelection(): void {
    selectedCornerId = null;
    selectedMajorLine = null;
  }

  function isMajorLineSelected(axis: GridAxis, lineIndex: number): boolean {
    return selectedMajorLine?.axis === axis && selectedMajorLine.lineIndex === lineIndex;
  }

  function clearWarpSelection(): void {
    selectedWarpTarget = null;
  }

  function clearWarpDragState(): void {
    draggingWavePoint = null;
    draggingIntersection = null;
    draggingBoundaryPoint = null;
    draggingBoundaryWavePoint = null;
  }

  function clearDragState(): void {
    draggingCorner = null;
    draggingMajorLine = null;
    clearWarpDragState();
  }

  function isWavePointSelected(axis: GridAxis, lineIndex: number, waveIndex: number): boolean {
    return (
      selectedWarpTarget?.kind === 'wave' &&
      selectedWarpTarget.axis === axis &&
      selectedWarpTarget.lineIndex === lineIndex &&
      selectedWarpTarget.waveIndex === waveIndex
    );
  }

  function isBoundaryWaveSelected(edge: GridBoundaryEdge, waveIndex: number): boolean {
    return (
      selectedWarpTarget?.kind === 'boundaryWave' &&
      selectedWarpTarget.edge === edge &&
      selectedWarpTarget.waveIndex === waveIndex
    );
  }

  function isIntersectionSelected(verticalLineIndex: number, horizontalLineIndex: number): boolean {
    return (
      selectedWarpTarget?.kind === 'intersection' &&
      selectedWarpTarget.verticalLineIndex === verticalLineIndex &&
      selectedWarpTarget.horizontalLineIndex === horizontalLineIndex
    );
  }

  function isBoundaryIntersectionSelected(edge: GridBoundaryEdge, lineIndex: number): boolean {
    return (
      selectedWarpTarget?.kind === 'boundaryIntersection' &&
      selectedWarpTarget.edge === edge &&
      selectedWarpTarget.lineIndex === lineIndex
    );
  }

  let lastGridContext = '';
  $effect(() => {
    const context = `${fileName}:${grid?.columns ?? 0}:${grid?.rows ?? 0}`;
    if (context === lastGridContext) return;
    lastGridContext = context;
    // Keep a selected corner when an automatic grid-size suggestion updates
    // the dimensions; the corner itself still exists. Other selections reset.
    if (selectedCornerId && grid?.corners?.[selectedCornerId]) {
      selectedMajorLine = null;
      return;
    }
    clearSelection();
  });
  $effect(() => {
    const current = nextCorner;
    if (current === lastObservedNextCorner) return;
    lastObservedNextCorner = current;
    if (current) {
      phase = 'corners';
      editMode = false;
      addLineMode = null;
      deleteLineMode = false;
      lineAdjustMode = null;
      addLinePreview = null;
      hoveredMajorLine = null;
      clearSelection();
      clearWarpSelection();
      clearDragState();
      loupe = null;
    } else if (untrack(() => phase) === 'corners') {
      phase = 'lines';
      editMode = untrack(() => canEditElements);
    }
  });

  const loupeActive = $derived(
    !readOnly && Boolean(onSetCorner) && Boolean(nextCorner) && showOverlay && !draggingCorner,
  );
  const canAddLine = $derived(canEditLines && !!onAddMajorLine);
  const canDeleteLine = $derived(
    canEditLines &&
      !!onRemoveMajorLine &&
      (verticalMajorPositions.length > 0 || horizontalMajorPositions.length > 0),
  );
  const canWaveMode = $derived(
    canEditLines &&
      ((!!onAddMajorLineWavePoint && !!onSetMajorLineWavePoint) ||
        (!!onAddGridBoundaryWavePoint && !!onSetGridBoundaryWavePoint)),
  );
  const canIntersectionMode = $derived(
    canEditLines && (!!onSetMajorLineIntersection || !!onSetMajorLineBoundaryPoint),
  );
  const hasWarpChanges = $derived(
    !!grid &&
      (!isDefaultWarpPoints(grid.warpPoints) ||
        !isDefaultMajorLineIntersections(intersectionOffsets) ||
        !isDefaultMajorLineBoundaryOffsets(boundaryOffsets) ||
        !isDefaultMajorLineBoundaryWaves(boundaryWaves) ||
        [...verticalMajorCurves, ...horizontalMajorCurves].some((curve) =>
          curve.some((offset) => Math.abs(offset) > 1e-9),
        ) ||
        [...verticalMajorWaves, ...horizontalMajorWaves].some(
          (lineWaves) => lineWaves.length > 0,
        )),
  );
  const canResetWarp = $derived(canWaveMode && !!onResetWarp && hasWarpChanges);
  const placingCorners = $derived(
    !readOnly &&
      showOverlay &&
      !!nextCorner &&
      !editMode &&
      !addLineMode &&
      !deleteLineMode &&
      !warpMode &&
      !intersectionMode,
  );
  const hintText = $derived.by(() => {
    if (!showOverlay) return t('Rasterhilfe ist ausgeblendet.');
    if (intersectionMode) {
      return t('Kreuzungen verschieben: Punkt auswählen, dann ziehen (Esc beendet).');
    }
    if (warpMode) {
      return t('Wellenmodus · dicke Linie oder Rahmen anklicken, um einen blauen Punkt zu setzen; Punkt auswählen, dann ziehen (Doppelklick löscht, Esc beendet).');
    }
    if (deleteLineMode) {
      return t('Dicke Linie zum Löschen anklicken (Esc bricht ab).');
    }
    if (addLineMode) {
      return t('{axis} dicke Linie: Position im Bild anklicken (Esc bricht ab).', {
        axis: addLineMode === 'vertical' ? t('Vertikale') : t('Horizontale'),
      });
    }
    if (readOnly) {
      return grid && isGridComplete(grid.corners)
        ? t('Raster: {columns} Spalten × {rows} Zeilen.', {
            columns: grid.columns,
            rows: grid.rows,
          })
        : t('Für dieses Bild ist noch kein vollständiges Grid vorhanden.');
    }
    if (editMode) {
      if (selectedMajorLine) {
        return t('Dicke Linie ausgewählt – ziehen oder Pfeiltasten zum Verschieben (Esc beendet).');
      }
      if (selectedCornerId) {
        return t('Ecke ausgewählt – ziehen zum Verschieben (Esc beendet).');
      }
      if (phase === 'corners') {
        return t('Ecken verschieben: Ecke antippen/anklicken, dann ziehen (Esc beendet).');
      }
      return t('Alle 4 Ecken gesetzt – Ecke oder dicke Linie antippen/anklicken, um sie auszuwählen.');
    }
    if (nextCorner) {
      return t('Nächste Ecke: {corner} · Ecke {index} von 4 im Bild anklicken.', {
        index: placedCount + 1,
        corner: t(GRID_CORNER_LABELS[nextCorner]),
      });
    }
    return t('Alle 4 Ecken gesetzt – zum Verschieben „Verschieben“ aktivieren.');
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
  const selectedPointLoupe = $derived.by((): LoupeState | null => {
    if (readOnly || !showOverlay || !viewportMetrics) return null;
    let point: NormalizedPoint | undefined;
    if (editMode && selectedCornerId) {
      point = corners[selectedCornerId];
    } else if (selectedWarpTarget) {
      const target = selectedWarpTarget;
      if (target.kind === 'wave') {
        const handle = waveHandles.find(
          (candidate) =>
            candidate.axis === target.axis &&
            candidate.lineIndex === target.lineIndex &&
            candidate.waveIndex === target.waveIndex,
        );
        if (handle) point = { x: handle.x, y: handle.y };
      } else if (target.kind === 'boundaryWave') {
        const handle = boundaryWaveHandles.find(
          (candidate) => candidate.edge === target.edge && candidate.waveIndex === target.waveIndex,
        );
        if (handle) point = { x: handle.x, y: handle.y };
      } else if (target.kind === 'intersection') {
        const handle = intersectionHandles.find(
          (candidate) =>
            candidate.verticalLineIndex === target.verticalLineIndex &&
            candidate.horizontalLineIndex === target.horizontalLineIndex,
        );
        if (handle) point = { x: handle.x, y: handle.y };
      } else {
        const handle = boundaryIntersectionHandles.find(
          (candidate) => candidate.edge === target.edge && candidate.lineIndex === target.lineIndex,
        );
        if (handle) point = { x: handle.x, y: handle.y };
      }
    }
    if (!point) return null;
    const stage = overlayElement?.parentElement;
    const rect = getStageRect();
    if (!stage || !rect) return null;
    const clientX = rect.left + point.x * rect.width;
    const clientY = rect.top + point.y * rect.height;
    const hit = document.elementFromPoint(clientX, clientY);
    if (!(hit instanceof Element) || !stage.contains(hit)) return null;
    return createLoupeAt(point, clientX, clientY, rect);
  });
  const activeLoupe = $derived(loupe ?? selectedPointLoupe);
  const loupeStyle = $derived.by(() => {
    const current = activeLoupe;
    if (!current) return '';
    if (rotation !== 0) return `left: ${current.left}px; top: ${current.top}px;`;
    const backgroundWidth = Math.max(1, Math.round(current.width * LOUPE_MAGNIFICATION));
    const backgroundHeight = Math.max(1, Math.round(current.height * LOUPE_MAGNIFICATION));
    const positionX = LOUPE_SIZE / 2 - current.x * backgroundWidth;
    const positionY = LOUPE_SIZE / 2 - current.y * backgroundHeight;
    return `left: ${current.left}px; top: ${current.top}px; background-image: url("${src}"); background-size: ${backgroundWidth}px ${backgroundHeight}px; background-position: ${positionX}px ${positionY}px;`;
  });
  const loupeImageStyle = $derived.by(() => {
    const current = activeLoupe;
    if (!current || rotation === 0) return '';
    const quarterTurn = isQuarterTurnRotation(rotation);
    const orientedWidth = Math.max(1, Math.round(current.width * LOUPE_MAGNIFICATION));
    const orientedHeight = Math.max(1, Math.round(current.height * LOUPE_MAGNIFICATION));
    const rawWidth = quarterTurn ? orientedHeight : orientedWidth;
    const rawHeight = quarterTurn ? orientedWidth : orientedHeight;
    const centerX = LOUPE_SIZE / 2 - current.x * orientedWidth + orientedWidth / 2;
    const centerY = LOUPE_SIZE / 2 - current.y * orientedHeight + orientedHeight / 2;
    return `left: ${centerX - rawWidth / 2}px; top: ${centerY - rawHeight / 2}px; width: ${rawWidth}px; height: ${rawHeight}px; background-image: url("${src}"); transform: rotate(${rotation}deg);`;
  });

  function toNormalizedPoint(clientX: number, clientY: number, rect: DOMRect): NormalizedPoint {
    return clampPoint({
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
    });
  }

  function createLoupeAt(
    point: NormalizedPoint,
    clientX: number,
    clientY: number,
    rect: DOMRect,
  ): LoupeState {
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

    return { x: point.x, y: point.y, left, top, width: rect.width, height: rect.height };
  }

  function updateLoupeAt(
    point: NormalizedPoint,
    clientX: number,
    clientY: number,
    rect: DOMRect,
  ): void {
    loupe = createLoupeAt(point, clientX, clientY, rect);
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

  function formatGridCellCount(position: number, total: number): string {
    return String(Math.max(0, Math.round(position * total)));
  }

  function clampValue(value: number, minimum: number, maximum: number): number {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function clampLabelCenter(value: number, viewportLength: number, padding: number): number {
    const center = viewportLength / 2;
    return clampValue(value, Math.min(padding, center), Math.max(viewportLength - padding, center));
  }

  function createStickyLineLabel(
    segment: MajorLineSegment,
    base: MajorLineCountLabel,
    view: VisibleViewport,
  ): StickyLineLabel | null {
    const points = segment.points;
    if (points.length < 2) return null;
    if (segment.axis === 'vertical') {
      let minimumY = Number.POSITIVE_INFINITY;
      let maximumY = Number.NEGATIVE_INFINITY;
      for (const point of points) {
        minimumY = Math.min(minimumY, point.y);
        maximumY = Math.max(maximumY, point.y);
      }
      if (maximumY < view.visibleTop || minimumY > view.visibleBottom) return null;
      const anchorY = clampValue(minimumY, view.visibleTop, view.visibleBottom);
      const lineX = polylineXAtY(points, anchorY);
      if (lineX === null) return null;
      if (
        lineX < view.visibleLeft - STICKY_LABEL_TOLERANCE ||
        lineX > view.visibleRight + STICKY_LABEL_TOLERANCE
      ) {
        return null;
      }
      const rawLeft = view.stageLeft + lineX * view.stageWidth;
      if (
        rawLeft < view.clipLeft - STICKY_LABEL_CLIP_MARGIN ||
        rawLeft > view.clipRight + STICKY_LABEL_CLIP_MARGIN
      ) {
        return null;
      }
      const rawTop = view.stageTop + anchorY * view.stageHeight + STICKY_LABEL_RAIL_OFFSET;
      return {
        axis: 'vertical',
        lineIndex: segment.lineIndex,
        text: base.text,
        title: base.title,
        left: clampLabelCenter(rawLeft, view.viewportWidth, STICKY_LABEL_SIDE_PADDING),
        top: clampValue(
          rawTop,
          view.clipTop + STICKY_LABEL_RAIL_OFFSET,
          Math.max(
            view.clipTop + STICKY_LABEL_RAIL_OFFSET,
            view.clipBottom - STICKY_LABEL_BOTTOM_PADDING,
          ),
        ),
      };
    }

    let minimumX = Number.POSITIVE_INFINITY;
    let maximumX = Number.NEGATIVE_INFINITY;
    for (const point of points) {
      minimumX = Math.min(minimumX, point.x);
      maximumX = Math.max(maximumX, point.x);
    }
    if (maximumX < view.visibleLeft || minimumX > view.visibleRight) return null;
    const anchorX = clampValue(minimumX, view.visibleLeft, view.visibleRight);
    const lineY = polylineYAtX(points, anchorX);
    if (lineY === null) return null;
    if (
      lineY < view.visibleTop - STICKY_LABEL_TOLERANCE ||
      lineY > view.visibleBottom + STICKY_LABEL_TOLERANCE
    ) {
      return null;
    }
    const rawTop = view.stageTop + lineY * view.stageHeight;
    if (
      rawTop < view.clipTop - STICKY_LABEL_CLIP_MARGIN ||
      rawTop > view.clipBottom + STICKY_LABEL_CLIP_MARGIN
    ) {
      return null;
    }
    const rawLeft = view.stageLeft + anchorX * view.stageWidth + STICKY_LABEL_RAIL_OFFSET;
    return {
      axis: 'horizontal',
      lineIndex: segment.lineIndex,
      text: base.text,
      title: base.title,
      left: clampValue(
        rawLeft,
        view.clipLeft + STICKY_LABEL_RAIL_OFFSET,
        Math.max(
          view.clipLeft + STICKY_LABEL_RAIL_OFFSET,
          view.viewportWidth - STICKY_LABEL_HORIZONTAL_WIDTH,
        ),
      ),
      top: clampLabelCenter(rawTop, view.viewportHeight, STICKY_LABEL_HORIZONTAL_HALF_HEIGHT),
    };
  }

  function polylineXAtY(points: readonly NormalizedPoint[], y: number): number | null {
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      if (!start || !end) continue;
      const minimumY = Math.min(start.y, end.y);
      const maximumY = Math.max(start.y, end.y);
      if (y < minimumY - 1e-9 || y > maximumY + 1e-9) continue;
      if (Math.abs(end.y - start.y) < 1e-9) return start.x;
      return start.x + ((y - start.y) / (end.y - start.y)) * (end.x - start.x);
    }
    return null;
  }

  function polylineYAtX(points: readonly NormalizedPoint[], x: number): number | null {
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      if (!start || !end) continue;
      const minimumX = Math.min(start.x, end.x);
      const maximumX = Math.max(start.x, end.x);
      if (x < minimumX - 1e-9 || x > maximumX + 1e-9) continue;
      if (Math.abs(end.x - start.x) < 1e-9) return start.y;
      return start.y + ((x - start.x) / (end.x - start.x)) * (end.y - start.y);
    }
    return null;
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

  function cellFromImagePoint(
    point: NormalizedPoint,
  ): { cell: GridCellRef; localPoint: { x: number; y: number } } | null {
    if (!assignmentRows || !assignmentColumns) return null;
    const scaledX = point.x * assignmentColumns;
    const scaledY = point.y * assignmentRows;
    const column = Math.min(assignmentColumns - 1, Math.max(0, Math.floor(scaledX)));
    const row = Math.min(assignmentRows - 1, Math.max(0, Math.floor(scaledY)));
    return {
      cell: { row, column },
      localPoint: {
        x: Math.min(1, Math.max(0, scaledX - column)),
        y: Math.min(1, Math.max(0, scaledY - row)),
      },
    };
  }

  function cellPartPolygonPoints(cell: GridCellRef, cellWidth: number, cellHeight: number): string {
    if (!cell.part) return '';
    return CELL_PART_CORNERS[cell.part]
      .map(
        ([x, y]) =>
          `${(cell.column + x) * cellWidth},${(cell.row + y) * cellHeight}`,
      )
      .join(' ');
  }

  function handleStageClick(event: MouseEvent | PointerEvent, rect: DOMRect): void {
    if (
      (onCellClick || onCellSweepStart) &&
      assignmentRows &&
      assignmentColumns
    ) {
      const hit = cellFromImagePoint(toNormalizedPoint(event.clientX, event.clientY, rect));
      if (hit) {
        if (onCellSweepStart && event.type === 'pointerdown' && 'pointerId' in event) {
          sweepPointerId = (event as PointerEvent).pointerId;
          onCellSweepStart(hit.cell);
        } else if (onCellSweepStart) {
          onCellSweepStart(hit.cell);
          onCellSweepEnd?.();
        } else {
          onCellClick?.(hit.cell, event, hit.localPoint);
        }
      }
      return;
    }
    if (readOnly || !showOverlay) return;
    if (warpMode || intersectionMode) {
      clearWarpSelection();
      return;
    }
    if (editMode) {
      clearSelection();
      hoveredMajorLine = null;
      loupe = null;
      setStageCursor('');
      return;
    }
    if (!onSetCorner || !nextCorner) return;
    onSetCorner(nextCorner, toNormalizedPoint(event.clientX, event.clientY, rect));
  }

  function handleStageTouchCellPointerDown(event: PointerEvent, rect: DOMRect): void {
    if (!onCellSweepStart || !assignmentRows || !assignmentColumns) return;
    if (event.pointerType !== 'touch') return;
    const hit = cellFromImagePoint(toNormalizedPoint(event.clientX, event.clientY, rect));
    if (!hit) return;
    event.preventDefault();
    sweepPointerId = event.pointerId;
    onCellSweepStart(hit.cell);
  }

  function handleStageRightClick(event: MouseEvent | PointerEvent, rect: DOMRect): void {
    if (!onCellRightClick || !assignmentRows || !assignmentColumns) return;
    const hit = cellFromImagePoint(toNormalizedPoint(event.clientX, event.clientY, rect));
    if (hit) onCellRightClick(hit.cell, event, hit.localPoint);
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
    if (readOnly || !onSetCorner || !editMode) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    if (selectedCornerId !== cornerId) {
      selectedCornerId = cornerId;
      selectedMajorLine = null;
      hoveredMajorLine = null;
      loupe = null;
      setStageCursor('');
      return;
    }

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
    const hitTolerance = event.pointerType === 'touch' ? 22 : 12;
    const segments = hitTestMajorLineSegments;

    let bestSegment: (typeof segments)[number] | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const segment of segments) {
      const distance = distanceToPolyline(pointX, pointY, segment.points, rect);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestSegment = segment;
      }
    }
    if (!bestSegment || bestDistance > hitTolerance) return null;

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
        intersectionOffsets,
        boundaryOffsets,
        boundaryWaves,
      );
      const end = getMajorLineSideBasePoint(
        hit.axis,
        hit.lineIndex,
        candidate,
        1,
        verticalMajorPositions,
        horizontalMajorPositions,
        intersectionOffsets,
        boundaryOffsets,
        boundaryWaves,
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

  function findGridBoundaryAt(
    event: PointerEvent,
    rect: DOMRect,
  ): { edge: GridBoundaryEdge; t: number } | null {
    if (!grid || !isGridComplete(grid.corners)) return null;
    const point = toNormalizedPoint(event.clientX, event.clientY, rect);
    const pointX = point.x * rect.width;
    const pointY = point.y * rect.height;
    let bestEdge: GridBoundaryEdge | null = null;
    let bestT = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const edge of BOUNDARY_EDGES) {
      const sampleCount = getBoundarySampleCount(edge, boundaryWaves);
      const startGridPoint = getGridBoundaryGridPoint(
        edge,
        0,
        verticalMajorPositions,
        horizontalMajorPositions,
        boundaryOffsets,
        boundaryWaves,
      );
      let previous = mapGridPoint(
        grid.corners,
        startGridPoint.u,
        startGridPoint.v,
        grid.warpPoints,
      );
      for (let step = 1; step <= sampleCount; step += 1) {
        const t = step / sampleCount;
        const gridPoint = getGridBoundaryGridPoint(
          edge,
          t,
          verticalMajorPositions,
          horizontalMajorPositions,
          boundaryOffsets,
          boundaryWaves,
        );
        const current = mapGridPoint(
          grid.corners,
          gridPoint.u,
          gridPoint.v,
          grid.warpPoints,
        );
        const startX = previous.x * rect.width;
        const startY = previous.y * rect.height;
        const endX = current.x * rect.width;
        const endY = current.y * rect.height;
        const dx = endX - startX;
        const dy = endY - startY;
        const lengthSquared = dx * dx + dy * dy;
        const segmentT =
          lengthSquared === 0
            ? 0
            : Math.max(
                0,
                Math.min(
                  1,
                  ((pointX - startX) * dx + (pointY - startY) * dy) / lengthSquared,
                ),
              );
        const distance = Math.hypot(
          pointX - (startX + dx * segmentT),
          pointY - (startY + dy * segmentT),
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          bestEdge = edge;
          bestT = (step - 1 + segmentT) / sampleCount;
        }
        previous = current;
      }
    }
    if (!bestEdge || bestDistance > 12) return null;
    return { edge: bestEdge, t: bestT };
  }

  function getBoundarySampleCount(
    edge: GridBoundaryEdge,
    waves: MajorLineBoundaryWaves,
  ): number {
    if (!grid || waves[edge].length === 0) return BOUNDARY_WAVE_SAMPLES;
    const segmentCount = Math.max(
      1,
      getBoundaryWaveStations(edge, verticalMajorPositions, horizontalMajorPositions).length - 1,
    );
    return Math.max(BOUNDARY_WAVE_SAMPLES, segmentCount * BOUNDARY_WAVE_SAMPLES_PER_SEGMENT);
  }

  let stageCursorImage: HTMLImageElement | null = null;
  let appliedStageCursor = '';

  function setStageCursor(cursor: string): void {
    if (!stageCursorImage || !stageCursorImage.isConnected) {
      stageCursorImage = overlayElement?.parentElement?.querySelector('img') ?? null;
      appliedStageCursor = '';
    }
    if (!stageCursorImage || cursor === appliedStageCursor) return;
    appliedStageCursor = cursor;
    stageCursorImage.style.cursor = cursor;
  }

  function selectPhase(next: GridPhase): void {
    if (readOnly) {
      if (next !== 'corners' && placedCount < 4) return;
      onRequestEditPhase?.(next);
      return;
    }
    if (phase === next) return;
    if (next !== 'corners' && placedCount < 4) return;
    if (next === 'intersections' && !canIntersectionMode) return;
    if (next === 'waves' && !canWaveMode) return;
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    clearWarpSelection();
    clearDragState();
    loupe = null;
    clearSelection();
    if (next === 'corners') {
      lineAdjustMode = null;
      phase = 'corners';
      editMode = !nextCorner && canEditElements;
      setStageCursor('');
      return;
    }
    if (next === 'lines') {
      lineAdjustMode = null;
      editMode = canEditElements;
      phase = 'lines';
      setStageCursor('');
      return;
    }
    editMode = false;
    lineAdjustMode = next === 'intersections' ? 'intersections' : 'waves';
    phase = next;
    setStageCursor('');
  }

  function toggleStraightening(): void {
    onToggleStraightening?.();
  }

  function toggleStraightenedView(): void {
    onToggleStraightenedView?.();
  }

  function toggleEditMode(): void {
    if (!canEditElements && !editMode) return;
    editMode = !editMode;
    addLineMode = null;
    deleteLineMode = false;
    lineAdjustMode = null;
    addLinePreview = null;
    hoveredMajorLine = null;
    clearSelection();
    clearWarpSelection();
    loupe = null;
    clearDragState();
    setStageCursor('');
  }

  function toggleAddLineMode(axis: GridAxis): void {
    if (!canAddLine) return;
    const next = addLineMode === axis ? null : axis;
    addLineMode = next;
    if (next) {
      editMode = false;
      clearSelection();
    }
    clearWarpSelection();
    deleteLineMode = false;
    lineAdjustMode = null;
    addLinePreview = null;
    hoveredMajorLine = null;
    loupe = null;
    clearDragState();
    phase = 'lines';
    setStageCursor(addLineMode ? 'crosshair' : '');
  }

  function toggleDeleteLineMode(): void {
    if (!canDeleteLine) return;
    deleteLineMode = !deleteLineMode;
    if (deleteLineMode) {
      editMode = false;
      clearSelection();
    }
    clearWarpSelection();
    addLineMode = null;
    lineAdjustMode = null;
    addLinePreview = null;
    hoveredMajorLine = null;
    loupe = null;
    clearDragState();
    phase = 'lines';
    setStageCursor(deleteLineMode ? 'pointer' : '');
  }

  function activateLineAdjustMode(mode: LineAdjustmentMode): void {
    const allowed = mode === 'waves' ? canWaveMode : canIntersectionMode;
    if (!allowed) return;
    if (lineAdjustMode === mode && phase === (mode === 'waves' ? 'waves' : 'intersections')) {
      return;
    }
    lineAdjustMode = mode;
    editMode = false;
    clearSelection();
    clearWarpSelection();
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    loupe = null;
    clearDragState();
    phase = mode === 'waves' ? 'waves' : 'intersections';
    setStageCursor('');
  }

  function resetWarp(): void {
    if (!canResetWarp) return;
    onResetWarp?.();
    clearWarpSelection();
    hoveredMajorLine = null;
    loupe = null;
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
      grid.majorLineBoundaryOffsets,
      grid.majorLineBoundaryWaves,
    );
    if (!gridPoint) return;
    const nodePoint = mapGridPoint(grid.corners, gridPoint.u, gridPoint.v, grid.warpPoints);

    event.preventDefault();
    event.stopPropagation();
    if (!isWavePointSelected(axis, lineIndex, waveIndex)) {
      selectedWarpTarget = { kind: 'wave', axis, lineIndex, waveIndex };
      hoveredMajorLine = null;
      loupe = null;
      return;
    }
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const pointerGrid = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
    const actualAxis = axis === 'vertical' ? gridPoint.u : gridPoint.v;
    const otherCoordinate = axis === 'vertical' ? gridPoint.v : gridPoint.u;
    clearDragState();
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
    updateLoupeAt(nodePoint, event.clientX, event.clientY, rect);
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
    clearWarpSelection();
    onRemoveMajorLineWavePoint(axis, lineIndex, waveIndex);
  }

  function removeWavePoint(axis: GridAxis, lineIndex: number, waveIndex: number): void {
    if (!onRemoveMajorLineWavePoint) return;
    clearWarpSelection();
    onRemoveMajorLineWavePoint(axis, lineIndex, waveIndex);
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
    const nodePoint = mapGridPoint(
      grid.corners,
      verticalPosition + original.u,
      horizontalPosition + original.v,
      grid.warpPoints,
    );
    if (!isIntersectionSelected(verticalLineIndex, horizontalLineIndex)) {
      selectedWarpTarget = { kind: 'intersection', verticalLineIndex, horizontalLineIndex };
      hoveredMajorLine = null;
      loupe = null;
      return;
    }
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const base = unmapGridPoint(grid.corners, pointer, grid.warpPoints);
    clearDragState();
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
    updateLoupeAt(nodePoint, event.clientX, event.clientY, rect);
  }

  function handleBoundaryPointerDown(
    event: PointerEvent,
    edge: 'top' | 'bottom' | 'left' | 'right',
    lineIndex: number,
  ): void {
    if (
      readOnly ||
      !grid ||
      !onSetMajorLineBoundaryPoint ||
      !isGridComplete(grid.corners)
    ) {
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const rect = getStageRect();
    if (!rect) return;
    let node: GridCoordinate;
    let initialOffset: GridCoordinate;
    if (edge === 'top' || edge === 'bottom') {
      const verticalPosition = verticalMajorPositions[lineIndex];
      if (verticalPosition === undefined) return;
      const storedOffset =
        edge === 'top'
          ? boundaryOffsets.verticalTop[lineIndex]
          : boundaryOffsets.verticalBottom[lineIndex];
      initialOffset = { u: storedOffset?.u ?? 0, v: storedOffset?.v ?? 0 };
      node = {
        u: verticalPosition + initialOffset.u,
        v: (edge === 'top' ? 0 : 1) + initialOffset.v,
      };
    } else {
      const horizontalPosition = horizontalMajorPositions[lineIndex];
      if (horizontalPosition === undefined) return;
      const storedOffset =
        edge === 'left'
          ? boundaryOffsets.horizontalLeft[lineIndex]
          : boundaryOffsets.horizontalRight[lineIndex];
      initialOffset = { u: storedOffset?.u ?? 0, v: storedOffset?.v ?? 0 };
      node = {
        u: (edge === 'left' ? 0 : 1) + initialOffset.u,
        v: horizontalPosition + initialOffset.v,
      };
    }

    event.preventDefault();
    event.stopPropagation();
    const nodePoint = mapGridPoint(grid.corners, node.u, node.v, grid.warpPoints);
    if (!isBoundaryIntersectionSelected(edge, lineIndex)) {
      selectedWarpTarget = { kind: 'boundaryIntersection', edge, lineIndex };
      hoveredMajorLine = null;
      loupe = null;
      return;
    }
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const pointerGrid = unmapGridPoint(grid.corners, pointer, grid.warpPoints, false);
    clearDragState();
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    draggingBoundaryPoint = {
      edge,
      lineIndex,
      pointerId: event.pointerId,
      offset: { u: initialOffset.u, v: initialOffset.v },
      originalOffset: { u: initialOffset.u, v: initialOffset.v },
      startU: pointerGrid.u,
      startV: pointerGrid.v,
    };
    updateLoupeAt(nodePoint, event.clientX, event.clientY, rect);
  }

  function handleBoundaryWavePointerDown(
    event: PointerEvent,
    edge: GridBoundaryEdge,
    waveIndex: number,
  ): void {
    if (
      readOnly ||
      !grid ||
      !onSetGridBoundaryWavePoint ||
      !isGridComplete(grid.corners)
    ) {
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const wave = boundaryWaves[edge][waveIndex];
    const rect = getStageRect();
    if (!wave || !rect) return;
    const gridPoint = getGridBoundaryGridPoint(
      edge,
      wave.position,
      verticalMajorPositions,
      horizontalMajorPositions,
      boundaryOffsets,
      boundaryWaves,
    );

    event.preventDefault();
    event.stopPropagation();
    const nodePoint = mapGridPoint(grid.corners, gridPoint.u, gridPoint.v, grid.warpPoints);
    if (!isBoundaryWaveSelected(edge, waveIndex)) {
      selectedWarpTarget = { kind: 'boundaryWave', edge, waveIndex };
      hoveredMajorLine = null;
      loupe = null;
      return;
    }
    const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
    const pointerGrid = unmapGridPoint(grid.corners, pointer, grid.warpPoints, false);
    clearDragState();
    addLineMode = null;
    deleteLineMode = false;
    addLinePreview = null;
    hoveredMajorLine = null;
    draggingBoundaryWavePoint = {
      edge,
      waveIndex,
      pointerId: event.pointerId,
      offset: wave.offset,
      originalOffset: wave.offset,
      startU: pointerGrid.u,
      startV: pointerGrid.v,
    };
    updateLoupeAt(nodePoint, event.clientX, event.clientY, rect);
  }

  function handleBoundaryWaveKeyDown(
    event: KeyboardEvent,
    edge: GridBoundaryEdge,
    waveIndex: number,
  ): void {
    if ((event.key !== 'Delete' && event.key !== 'Backspace') || !onRemoveGridBoundaryWavePoint) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    clearWarpSelection();
    onRemoveGridBoundaryWavePoint(edge, waveIndex);
  }

  function removeBoundaryWavePoint(edge: GridBoundaryEdge, waveIndex: number): void {
    if (!onRemoveGridBoundaryWavePoint) return;
    clearWarpSelection();
    onRemoveGridBoundaryWavePoint(edge, waveIndex);
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (
      event.key === 'Escape' &&
      (addLineMode || deleteLineMode || lineAdjustMode || editMode)
    ) {
      addLineMode = null;
      deleteLineMode = false;
      lineAdjustMode = null;
      editMode = false;
      clearSelection();
      clearWarpSelection();
      addLinePreview = null;
      hoveredMajorLine = null;
      clearDragState();
      loupe = null;
      phase = nextCorner ? 'corners' : 'lines';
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
      const side = findMajorLineSideAt(event, rect, 0);
      if (side && side !== 'dead-zone') {
        const position = Math.min(0.95, Math.max(0.05, side.localT));
        event.preventDefault();
        event.stopPropagation();
        const lineWaves =
          side.axis === 'vertical'
            ? verticalMajorWaves[side.lineIndex]
            : horizontalMajorWaves[side.lineIndex];
        const waveIndex = lineWaves?.length ?? 0;
        onAddMajorLineWavePoint?.(side.axis, side.lineIndex, side.segmentIndex, position);
        if (lineWaves && onAddMajorLineWavePoint) {
          selectedWarpTarget = {
            kind: 'wave',
            axis: side.axis,
            lineIndex: side.lineIndex,
            waveIndex,
          };
          hoveredMajorLine = null;
        }
        return;
      }
      if (onAddGridBoundaryWavePoint) {
        const boundary = findGridBoundaryAt(event, rect);
        if (boundary) {
          const position = clampBoundaryWavePosition(
            boundary.edge,
            boundary.t,
            verticalMajorPositions,
            horizontalMajorPositions,
          );
          event.preventDefault();
          event.stopPropagation();
          const waveIndex = boundaryWaves[boundary.edge].length;
          onAddGridBoundaryWavePoint(boundary.edge, position);
          selectedWarpTarget = { kind: 'boundaryWave', edge: boundary.edge, waveIndex };
          hoveredMajorLine = null;
        }
      }
      return;
    }
    if (intersectionMode) return;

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

    const hit = editMode || deleteLineMode ? findMajorLineAt(event, rect) : null;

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

    if (!editMode || !onMoveMajorLine || !hit) return;

    event.preventDefault();
    event.stopPropagation();
    if (!isMajorLineSelected(hit.axis, hit.lineIndex)) {
      selectedMajorLine = { axis: hit.axis, lineIndex: hit.lineIndex };
      selectedCornerId = null;
      hoveredMajorLine = { axis: hit.axis, lineIndex: hit.lineIndex };
      updateLoupeAt(hit.linePoint, event.clientX, event.clientY, rect);
      setStageCursor('grab');
      return;
    }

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
      !showOverlay ||
      draggingMajorLine ||
      draggingCorner ||
      draggingWavePoint ||
      draggingIntersection ||
      draggingBoundaryPoint ||
      draggingBoundaryWavePoint
    ) {
      return;
    }

    if (warpMode || intersectionMode) {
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

    if (nextCorner || !editMode) {
      hoveredMajorLine = null;
      setStageCursor('');
      return;
    }

    const rect = getStageRect();
    const hit = rect ? findMajorLineAt(event, rect) : null;
    hoveredMajorLine = hit ? { axis: hit.axis, lineIndex: hit.lineIndex } : null;
    if (hit && rect) {
      updateLoupeAt(hit.linePoint, event.clientX, event.clientY, rect);
    } else {
      loupe = null;
    }
    setStageCursor(
      hit
        ? isMajorLineSelected(hit.axis, hit.lineIndex)
          ? 'grab'
          : 'pointer'
        : '',
    );
  }

  $effect(() => {
    const stage = overlayElement?.parentElement;
    const viewportElement = stage?.parentElement;
    const imageRotation = rotation;
    if (!stage || !viewportElement) return;

    let frame: number | null = null;
    let baseStageWidth = 0;
    let baseStageHeight = 0;
    const updateStageSize = () => {
      stageWidth = stage.offsetWidth;
      stageHeight = stage.offsetHeight;
      const image = stage.querySelector('img');
      const rawWidth = Number.parseFloat(image?.style.width ?? '');
      const rawHeight = Number.parseFloat(image?.style.height ?? '');
      const quarterTurn = isQuarterTurnRotation(imageRotation);
      const currentZoom = Math.max(1, untrack(() => zoom));
      if (
        Number.isFinite(rawWidth) &&
        rawWidth > 0 &&
        Number.isFinite(rawHeight) &&
        rawHeight > 0
      ) {
        baseStageWidth = quarterTurn ? rawHeight : rawWidth;
        baseStageHeight = quarterTurn ? rawWidth : rawHeight;
      } else {
        baseStageWidth = stageWidth / currentZoom;
        baseStageHeight = stageHeight / currentZoom;
      }
    };
    const updateViewportMetrics = () => {
      const stageRect = stage.getBoundingClientRect();
      const viewportRect = viewportElement.getBoundingClientRect();
      const viewportWidth = viewportElement.clientWidth;
      const viewportHeight = viewportElement.clientHeight;
      if (
        stageRect.width <= 0 ||
        stageRect.height <= 0 ||
        viewportWidth <= 0 ||
        viewportHeight <= 0
      ) {
        viewportMetrics = null;
        return;
      }
      viewportMetrics = {
        stageLeft: stageRect.left - viewportRect.left,
        stageTop: stageRect.top - viewportRect.top,
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        baseWidth: Math.max(1, baseStageWidth),
        baseHeight: Math.max(1, baseStageHeight),
        viewportWidth,
        viewportHeight,
      };
    };
    const updateLayout = () => {
      updateStageSize();
      updateViewportMetrics();
    };
    const scheduleViewportMetrics = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        updateViewportMetrics();
      });
    };

    updateLayout();
    viewportElement.addEventListener('scroll', scheduleViewportMetrics, { passive: true });
    window.addEventListener('scroll', scheduleViewportMetrics, { passive: true });
    const resizeObserver = new ResizeObserver(updateLayout);
    resizeObserver.observe(viewportElement);
    resizeObserver.observe(stage);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      viewportElement.removeEventListener('scroll', scheduleViewportMetrics);
      window.removeEventListener('scroll', scheduleViewportMetrics);
      resizeObserver.disconnect();
    };
  });

  $effect(() => {
    const stage = overlayElement?.parentElement;
    if (!stage || readOnly) return;

    const pointerDownListener = (event: PointerEvent) => handleStagePointerDown(event);
    const pointerMoveListener = (event: PointerEvent) => handleStagePointerHover(event);
    // Keep iOS from taking over an active drag as a native touch gesture,
    // which can delay or cancel pointer events mid-drag.
    const touchMoveListener = (event: TouchEvent) => {
      if (
        draggingCorner ||
        draggingMajorLine ||
        draggingWavePoint ||
        draggingIntersection ||
        draggingBoundaryPoint ||
        draggingBoundaryWavePoint ||
        sweepPointerId !== null
      ) {
        event.preventDefault();
      }
    };
    const pointerLeaveListener = () => {
      if (
        draggingMajorLine ||
        draggingWavePoint ||
        draggingIntersection ||
        draggingBoundaryPoint ||
        draggingBoundaryWavePoint
      ) {
        return;
      }
      hoveredMajorLine = null;
      addLinePreview = null;
      if (!showOverlay) {
        loupe = null;
        setStageCursor('');
        return;
      }
      setStageCursor(addLineMode ? 'crosshair' : deleteLineMode ? 'pointer' : '');
      if (!draggingCorner) loupe = null;
    };

    stage.addEventListener('pointerdown', pointerDownListener);
    stage.addEventListener('pointermove', pointerMoveListener);
    stage.addEventListener('pointerleave', pointerLeaveListener);
    window.addEventListener('touchmove', touchMoveListener, { capture: true, passive: false });
    return () => {
      stage.removeEventListener('pointerdown', pointerDownListener);
      stage.removeEventListener('pointermove', pointerMoveListener);
      stage.removeEventListener('pointerleave', pointerLeaveListener);
      window.removeEventListener('touchmove', touchMoveListener, { capture: true });
      setStageCursor('');
    };
  });

  function handleMajorLineKeyDown(
    event: KeyboardEvent,
    axis: GridAxis,
    lineIndex: number,
    position: number,
  ): void {
    if (readOnly || !grid || !editMode || !isMajorLineSelected(axis, lineIndex)) return;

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
    if (sweepPointerId !== null && event.pointerId === sweepPointerId) {
      const rect = getStageRect();
      if (rect) {
        const hit = cellFromImagePoint(toNormalizedPoint(event.clientX, event.clientY, rect));
        if (hit) onCellSweepMove?.(hit.cell);
      }
      return;
    }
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

    if (draggingBoundaryWavePoint && event.pointerId === draggingBoundaryWavePoint.pointerId) {
      if (!grid || !isGridComplete(grid.corners)) return;
      const rect = getStageRect();
      if (!rect) return;
      const { edge } = draggingBoundaryWavePoint;
      const perpendicularAxis = edge === 'top' || edge === 'bottom' ? 'v' : 'u';
      const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
      const base = unmapGridPoint(grid.corners, pointer, grid.warpPoints, false);
      const currentCoordinate = perpendicularAxis === 'v' ? base.v : base.u;
      const startCoordinate =
        perpendicularAxis === 'v'
          ? draggingBoundaryWavePoint.startV
          : draggingBoundaryWavePoint.startU;
      const rawOffset =
        draggingBoundaryWavePoint.originalOffset + (currentCoordinate - startCoordinate);
      const offset = Math.min(1, Math.max(-1, rawOffset));
      draggingBoundaryWavePoint = { ...draggingBoundaryWavePoint, offset };
      const wave = boundaryWaves[edge][draggingBoundaryWavePoint.waveIndex];
      if (!wave) return;
      const gridPoint = getGridBoundaryGridPoint(
        edge,
        wave.position,
        verticalMajorPositions,
        horizontalMajorPositions,
        boundaryOffsets,
        displayedBoundaryWaves,
      );
      const handlePosition = mapGridPoint(grid.corners, gridPoint.u, gridPoint.v, grid.warpPoints);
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

    if (draggingBoundaryPoint && event.pointerId === draggingBoundaryPoint.pointerId) {
      if (!grid || !isGridComplete(grid.corners)) return;
      const rect = getStageRect();
      if (!rect) return;
      const { edge, lineIndex, originalOffset } = draggingBoundaryPoint;
      const pointer = toNormalizedPoint(event.clientX, event.clientY, rect);
      const current = unmapGridPoint(grid.corners, pointer, grid.warpPoints, false);
      const rawU = originalOffset.u + (current.u - draggingBoundaryPoint.startU);
      const rawV = originalOffset.v + (current.v - draggingBoundaryPoint.startV);
      let node: GridCoordinate;
      let offset: GridCoordinate;
      if (edge === 'top' || edge === 'bottom') {
        const verticalPosition = verticalMajorPositions[lineIndex];
        if (verticalPosition === undefined) return;
        const baseV = edge === 'top' ? 0 : 1;
        const offsetU = Math.min(1, Math.max(-1, rawU));
        const offsetV = Math.min(1, Math.max(-1, rawV));
        offset = { u: offsetU, v: offsetV };
        node = { u: verticalPosition + offsetU, v: baseV + offsetV };
      } else {
        const horizontalPosition = horizontalMajorPositions[lineIndex];
        if (horizontalPosition === undefined) return;
        const baseU = edge === 'left' ? 0 : 1;
        const offsetU = Math.min(1, Math.max(-1, rawU));
        const offsetV = Math.min(1, Math.max(-1, rawV));
        offset = { u: offsetU, v: offsetV };
        node = { u: baseU + offsetU, v: horizontalPosition + offsetV };
      }
      draggingBoundaryPoint = { ...draggingBoundaryPoint, offset };
      const handlePosition = mapGridPoint(grid.corners, node.u, node.v, grid.warpPoints);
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
    if (sweepPointerId !== null && event.pointerId === sweepPointerId) {
      sweepPointerId = null;
      onCellSweepEnd?.();
      return;
    }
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

    if (draggingBoundaryWavePoint && event.pointerId === draggingBoundaryWavePoint.pointerId) {
      const { edge, waveIndex, offset, originalOffset } = draggingBoundaryWavePoint;
      draggingBoundaryWavePoint = null;
      loupe = null;
      setStageCursor('');
      if (event.type === 'pointerup' && offset !== originalOffset) {
        onSetGridBoundaryWavePoint?.(edge, waveIndex, offset);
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

    if (draggingBoundaryPoint && event.pointerId === draggingBoundaryPoint.pointerId) {
      const { edge, lineIndex, offset, originalOffset } = draggingBoundaryPoint;
      draggingBoundaryPoint = null;
      loupe = null;
      setStageCursor('');
      if (event.type === 'pointerup' && offset !== originalOffset) {
        onSetMajorLineBoundaryPoint?.(edge, lineIndex, offset);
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
    loupe = null;
    clearDragState();
    hoveredMajorLine = null;
    addLinePreview = null;
    if (!showOverlay) {
      setStageCursor('');
      return;
    }
    // Modes and selections stay intact while the overlay is hidden; restore
    // the matching cursor when it becomes visible again.
    setStageCursor(addLineMode ? 'crosshair' : deleteLineMode ? 'pointer' : '');
  }
</script>

<svelte:window
  onpointermove={handleWindowPointerMove}
  onpointerup={handleWindowPointerEnd}
  onpointercancel={handleWindowPointerEnd}
  onkeydown={handleWindowKeyDown}
/>

{#snippet gridArtwork()}
  {#if gridLineArtwork.length > 0 && grid}
    {#key `${grid.imageId}:${grid.columns}x${grid.rows}`}
      <svg
        class="grid-svg"
        viewBox={`0 0 ${stageViewWidth} ${stageViewHeight}`}
        aria-hidden="true"
      >
        {#each gridLineArtwork as line, index (index)}
          <polyline
            class={line.major ? 'grid-line major' : 'grid-line'}
            points={line.stagePoints}
          />
        {/each}
      </svg>
    {/key}
  {:else if placedPoints.length > 1}
    <svg
      class="grid-svg"
      viewBox={`0 0 ${stageViewWidth} ${stageViewHeight}`}
      aria-hidden="true"
    >
      <polyline class="grid-outline" points={placedOutlinePoints} />
    </svg>
  {/if}
{/snippet}

{#snippet cellOverlay(cells: GridCellRef[], className: string, fill?: string)}
  {#if cells.length > 0}
    <g class={`cell-layer ${className}-layer`}>
      {#each cells as cell (gridCellKey(cell))}
        {#if cell.part}
          <polygon
            class={className}
            fill={fill}
            points={cellPartPolygonPoints(cell, cellPixelWidth, cellPixelHeight)}
          />
        {:else}
          <rect
            class={className}
            fill={fill}
            x={cell.column * cellPixelWidth}
            y={cell.row * cellPixelHeight}
            width={cellPixelWidth}
            height={cellPixelHeight}
          />
        {/if}
      {/each}
    </g>
  {/if}
{/snippet}

{#snippet overlay()}
  {#if detailSource}
    <GriddingZoomDetail
      sourceBlob={detailSource.blob}
      grid={detailSource.grid}
      rotation={detailSource.rotation}
      {zoom}
      metrics={viewportMetrics}
    />
  {/if}
  {#if showOverlay}
    <div bind:this={overlayElement} class="grid-overlay" aria-hidden="true">
      {@render gridArtwork()}
    </div>
    {#if assignmentRows && assignmentColumns && (assignedCells.length > 0 || otherAssignedCells.length > 0 || candidateCells.length > 0 || unassignedCells.length > 0 || markedCells.length > 0 || highlightedCells.length > 0 || parkedCells.length > 0)}
      <svg
        class={coloredCharts ? 'cell-assignment-layer colored-charts' : 'cell-assignment-layer'}
        viewBox={`0 0 ${stageViewWidth} ${stageViewHeight}`}
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={markedCellPatternId}
            width={cellPatternWidth}
            height={cellPatternHeight}
            patternUnits="userSpaceOnUse"
          >
            <rect
              width={cellPatternWidth}
              height={cellPatternHeight}
              fill="rgb(0 114 178 / 24%)"
            />
            <path
              d={`M0 ${cellPatternHeight} L${cellPatternWidth} 0`}
              stroke="#005a8f"
              stroke-width={cellPatternStroke}
              fill="none"
            />
          </pattern>
          {#if unassignedCells.length > 0}
            <pattern
              id={unassignedCellPatternId}
              width={cellPatternWidth}
              height={cellPatternHeight}
              patternUnits="userSpaceOnUse"
            >
              <rect
                width={cellPatternWidth}
                height={cellPatternHeight}
                fill="rgb(240 228 66 / 34%)"
              />
              <path
                d={`M0 ${cellPatternHeight} L${cellPatternWidth} 0 M0 0 L${cellPatternWidth} ${cellPatternHeight}`}
                stroke="#8a6d00"
                stroke-width={cellPatternStroke}
                fill="none"
              />
            </pattern>
          {/if}
        </defs>
        {@render cellOverlay(
          unassignedCells,
          'cell-unassigned',
          `url(#${unassignedCellPatternId})`,
        )}
        {@render cellOverlay(highlightedCells, 'cell-marking-highlight')}
        {@render cellOverlay(
          markedCells,
          'cell-marked',
          `url(#${markedCellPatternId})`,
        )}
        {@render cellOverlay(otherAssignedCells, 'cell-assigned-other')}
        {@render cellOverlay(assignedCells, 'cell-assigned')}
        {@render cellOverlay(candidateCells, 'cell-candidate')}
        {@render cellOverlay(highlightedCells, 'cell-marking-highlight-outline')}
        {#each parkedCells as cell (gridCellKey(cell))}
          <g
            class="cell-parked-marker"
            transform={`translate(${(cell.column + 0.78) * cellPixelWidth}, ${
              (cell.row + 0.22) * cellPixelHeight
            })`}
          >
            <circle class="cell-parked-halo" r={parkedMarkerRadius * 1.55} />
            <path
              class="cell-parked-shape"
              d={`M 0 ${-parkedMarkerRadius} L ${parkedMarkerRadius} 0 L 0 ${parkedMarkerRadius} L ${-parkedMarkerRadius} 0 Z`}
            />
          </g>
        {/each}
      </svg>
    {/if}
    {#if cornerBrackets.length > 0}
      <svg
        class="corner-brackets"
        viewBox={`0 0 ${stageViewWidth} ${stageViewHeight}`}
        aria-hidden="true"
      >
        {#each cornerBrackets as bracket (bracket.cornerId)}
          <polyline class="corner-bracket-halo" points={bracket.points} />
          <polyline class="corner-bracket" points={bracket.points} />
        {/each}
      </svg>
    {/if}
    {#if majorLineArtwork.length > 0 || (addLineMode && addLinePreview)}
      <svg
        class="major-line-handles"
        viewBox={`0 0 ${stageViewWidth} ${stageViewHeight}`}
        aria-hidden={readOnly ? 'true' : undefined}
      >
        {#each majorLineArtwork as segment (`${segment.axis}-${segment.lineIndex}`)}
          {#if readOnly}
            <polyline class="major-line-visual" points={segment.stagePoints} />
          {:else}
            <polyline
              class={`major-line-handle ${segment.axis === 'vertical' ? 'vertical' : 'horizontal'}${
                isMajorLineSelected(segment.axis, segment.lineIndex) ? ' selected' : ''
              }${
                draggingMajorLine?.axis === segment.axis &&
                draggingMajorLine.lineIndex === segment.lineIndex
                  ? ' dragging'
                  : hoveredMajorLine?.axis === segment.axis &&
                      hoveredMajorLine.lineIndex === segment.lineIndex
                    ? ' hovered'
                    : ''
              }`}
              points={segment.stagePoints}
              role="slider"
              aria-label={segment.axis === 'vertical'
                ? t('Vertikale dicke Linie verschieben')
                : t('Horizontale dicke Linie verschieben')}
              aria-valuemin={0}
              aria-valuemax={1}
              aria-valuenow={Number(segment.position.toFixed(6))}
              tabindex={editMode ? 0 : -1}
              onkeydown={(event) =>
                handleMajorLineKeyDown(event, segment.axis, segment.lineIndex, segment.position)}
            />
          {/if}
        {/each}
        {#if !readOnly && addLineMode && addLinePreview}
          <polyline class="major-line-preview" points={addLinePreviewPoints} />
        {/if}
      </svg>
    {/if}
    {#each cornerMarkers as { cornerId, index, point } (cornerId)}
      {#if readOnly || warpMode || intersectionMode || !editMode}
        <span
          class="corner-marker"
          style={`left: ${point.x * 100}%; top: ${point.y * 100}%;`}
          aria-hidden="true"
        >
          {index + 1}
        </span>
      {:else}
        <button
          class={`corner-marker interactive${
            selectedCornerId === cornerId ? ' selected' : ''
          }${draggingCorner?.cornerId === cornerId ? ' dragging' : ''}`}
          type="button"
          style={`left: ${point.x * 100}%; top: ${point.y * 100}%;`}
          onpointerdown={(event) => handleMarkerPointerDown(event, cornerId)}
          onclick={(event) => event.stopPropagation()}
          aria-pressed={selectedCornerId === cornerId}
          aria-label={selectedCornerId === cornerId
            ? t('Ecke {index} ({corner}) verschieben', {
                index: index + 1,
                corner: t(GRID_CORNER_LABELS[cornerId]),
              })
            : t('Ecke {index} ({corner}) auswählen', {
                index: index + 1,
                corner: t(GRID_CORNER_LABELS[cornerId]),
              })}
          title={selectedCornerId === cornerId
            ? t('Ecke {index} verschieben', { index: index + 1 })
            : t('Ecke {index} auswählen', { index: index + 1 })}
        >
          {index + 1}
        </button>
      {/if}
    {/each}
    {#if zoom <= MIN_ZOOM && majorLineCountLabels.length > 0}
      {#each majorLineCountLabels as label (`${label.axis}-${label.lineIndex}`)}
        <span
          class={`major-line-count ${label.axis}`}
          style={`left: ${label.x * 100}%; top: ${label.y * 100}%;`}
          title={label.title}
        >
          {label.text}
        </span>
      {/each}
    {/if}
    {#if warpMode || intersectionMode}
      {#each waveHandles as handle (`${handle.axis}-${handle.lineIndex}-${handle.waveIndex}`)}
        <button
          class={`wave-handle${isWavePointSelected(handle.axis, handle.lineIndex, handle.waveIndex) ? ' selected' : ''}${draggingWavePoint?.axis === handle.axis &&
          draggingWavePoint.lineIndex === handle.lineIndex &&
          draggingWavePoint.waveIndex === handle.waveIndex
            ? ' dragging'
            : ''}`}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          aria-pressed={isWavePointSelected(handle.axis, handle.lineIndex, handle.waveIndex)}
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
          aria-label={t('{label} verschieben', { label: handle.label })}
          title={t('{label} verschieben (Doppelklick löscht)', { label: handle.label })}
        >
          <span class="wave-handle-dot"></span>
        </button>
      {/each}
      {#each boundaryWaveHandles as handle (`${handle.edge}-${handle.waveIndex}`)}
        <button
          class={`wave-handle${isBoundaryWaveSelected(handle.edge, handle.waveIndex) ? ' selected' : ''}${draggingBoundaryWavePoint?.edge === handle.edge &&
          draggingBoundaryWavePoint.waveIndex === handle.waveIndex
            ? ' dragging'
            : ''}`}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          aria-pressed={isBoundaryWaveSelected(handle.edge, handle.waveIndex)}
          onpointerdown={(event) =>
            handleBoundaryWavePointerDown(event, handle.edge, handle.waveIndex)}
          onkeydown={(event) =>
            handleBoundaryWaveKeyDown(event, handle.edge, handle.waveIndex)}
          ondblclick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            removeBoundaryWavePoint(handle.edge, handle.waveIndex);
          }}
          onclick={(event) => event.stopPropagation()}
          aria-label={t('{label} verschieben', { label: handle.label })}
          title={t('{label} verschieben (Doppelklick löscht)', { label: handle.label })}
        >
          <span class="wave-handle-dot"></span>
        </button>
      {/each}
      {#each intersectionHandles as handle (`${handle.verticalLineIndex}-${handle.horizontalLineIndex}`)}
        <button
          class={`intersection-handle${isIntersectionSelected(handle.verticalLineIndex, handle.horizontalLineIndex) ? ' selected' : ''}${
            draggingIntersection?.verticalLineIndex === handle.verticalLineIndex &&
            draggingIntersection.horizontalLineIndex === handle.horizontalLineIndex
              ? ' dragging'
              : ''
          }`}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          aria-pressed={isIntersectionSelected(handle.verticalLineIndex, handle.horizontalLineIndex)}
          onpointerdown={(event) =>
            handleIntersectionPointerDown(
              event,
              handle.verticalLineIndex,
              handle.horizontalLineIndex,
            )}
          onclick={(event) => event.stopPropagation()}
          aria-label={t('{label} verschieben', { label: handle.label })}
          title={t('{label} verschieben', { label: handle.label })}
        >
          <span class="intersection-handle-dot"></span>
        </button>
      {/each}
      {#each boundaryIntersectionHandles as handle (`${handle.edge}-${handle.lineIndex}`)}
        <button
          class={`intersection-handle${isBoundaryIntersectionSelected(handle.edge, handle.lineIndex) ? ' selected' : ''}${
            draggingBoundaryPoint?.edge === handle.edge &&
            draggingBoundaryPoint.lineIndex === handle.lineIndex
              ? ' dragging'
              : ''
          }`}
          type="button"
          style={`left: ${handle.x * 100}%; top: ${handle.y * 100}%;`}
          aria-pressed={isBoundaryIntersectionSelected(handle.edge, handle.lineIndex)}
          onpointerdown={(event) =>
            handleBoundaryPointerDown(event, handle.edge, handle.lineIndex)}
          onclick={(event) => event.stopPropagation()}
          aria-label={t('{label} verschieben', { label: handle.label })}
          title={t('{label} verschieben', { label: handle.label })}
        >
          <span class="intersection-handle-dot"></span>
        </button>
      {/each}
    {/if}
  {/if}
{/snippet}

<div class="gridding-canvas" style={overlayStrokeStyle}>
  <div class="canvas-toolbar">
    <p class={placingCorners ? 'canvas-hint corner-next' : 'canvas-hint'}>
      {#if placingCorners}
        <span class="next-corner-badge" aria-hidden="true">{placedCount + 1}</span>
      {/if}
      <span>{hintText}</span>
    </p>
    {#if phasesVisible}
      <div class="grid-phases" role="group" aria-label={t('Raster-Phasen')}>
        <button
          class={phase === 'corners' ? 'button button-small phase-button active' : 'button button-small phase-button'}
          type="button"
          aria-pressed={phase === 'corners'}
          onclick={() => selectPhase('corners')}
          title={t('Ecken setzen oder verschieben')}
        >
          <Icon name="corners" />
          {t('1 Ecken setzen')}
        </button>
        <button
          class={phase === 'lines' ? 'button button-small phase-button active' : 'button button-small phase-button'}
          type="button"
          aria-pressed={phase === 'lines'}
          disabled={placedCount < 4}
          onclick={() => selectPhase('lines')}
          title={placedCount < 4
            ? t('Zuerst alle 4 Ecken setzen')
            : t('Dicke Linien verschieben, hinzufügen oder löschen')}
        >
          <Icon name="bold-lines" />
          {t('2 Dicke Linien')}
        </button>
        <button
          class={phase === 'intersections' ? 'button button-small phase-button active' : 'button button-small phase-button'}
          type="button"
          aria-pressed={phase === 'intersections'}
          disabled={placedCount < 4 || (!readOnly && !canIntersectionMode)}
          onclick={() => selectPhase('intersections')}
          title={placedCount < 4 || (!readOnly && !canIntersectionMode)
            ? t('Zuerst alle 4 Ecken setzen')
            : t('Kreuzungen verschieben')}
        >
          <Icon name="intersections" />
          {t('3 Kreuzungen')}
        </button>
        <button
          class={phase === 'waves' ? 'button button-small phase-button active' : 'button button-small phase-button'}
          type="button"
          aria-pressed={phase === 'waves'}
          disabled={placedCount < 4 || (!readOnly && !canWaveMode)}
          onclick={() => selectPhase('waves')}
          title={placedCount < 4 || (!readOnly && !canWaveMode)
            ? t('Zuerst alle 4 Ecken setzen')
            : t('Linien wellen')}
        >
          <Icon name="waves" />
          {t('4 Wellenpunkte')}
        </button>
      </div>
    {/if}
    <div class="canvas-actions">
      <div class="canvas-actions-primary">
        {#if !readOnly && phase === 'corners'}
          <button
            class={editMode ? 'button button-small active-toggle' : 'button button-small'}
            type="button"
            onclick={toggleEditMode}
            disabled={placedCount < 4 || (!canEditElements && !editMode)}
            aria-pressed={editMode}
            title={placedCount < 4
              ? t('Zuerst alle 4 Ecken setzen')
              : t('Ecken und dicke Linien auswählen und verschieben')}
          >
            <Icon name="pencil" />
            {t('Verschieben')}
          </button>
        {:else if !readOnly && phase === 'lines'}
          <button
            class={editMode ? 'button button-small active-toggle' : 'button button-small'}
            type="button"
            onclick={toggleEditMode}
            disabled={!canEditElements}
            aria-pressed={editMode}
            title={t('Ecken und dicke Linien auswählen und verschieben')}
          >
            <Icon name="pencil" />
            {t('Verschieben')}
          </button>
          <button
            class={addLineMode === 'horizontal'
              ? 'button button-small active-toggle'
              : 'button button-small'}
            type="button"
            onclick={() => toggleAddLineMode('horizontal')}
            disabled={!canAddLine}
            aria-pressed={addLineMode === 'horizontal'}
            title={t('Horizontale dicke Linie hinzufügen')}
          >
            <Icon name="plus" />
            {t('Horizontal')}
          </button>
          <button
            class={addLineMode === 'vertical'
              ? 'button button-small active-toggle'
              : 'button button-small'}
            type="button"
            onclick={() => toggleAddLineMode('vertical')}
            disabled={!canAddLine}
            aria-pressed={addLineMode === 'vertical'}
            title={t('Vertikale dicke Linie hinzufügen')}
          >
            <Icon name="plus" />
            {t('Vertikal')}
          </button>
          <button
            class={deleteLineMode
              ? 'button button-small active-toggle'
              : 'button button-small'}
            type="button"
            onclick={toggleDeleteLineMode}
            disabled={!canDeleteLine}
            aria-pressed={deleteLineMode}
            title={t('Dicke Linie löschen')}
          >
            <Icon name="trash-line" />
            {t('Löschen')}
          </button>
        {:else if !readOnly && phase === 'intersections'}
          <button
            class={intersectionMode
              ? 'button button-small active-toggle'
              : 'button button-small'}
            type="button"
            onclick={() => activateLineAdjustMode('intersections')}
            disabled={!canIntersectionMode && !intersectionMode}
            aria-pressed={intersectionMode}
            title={t('Kreuzungen verschieben')}
          >
            <Icon name="pencil" />
            {t('Verschieben')}
          </button>
        {:else if !readOnly && phase === 'waves'}
          <button
            class={warpMode ? 'button button-small active-toggle' : 'button button-small'}
            type="button"
            onclick={() => activateLineAdjustMode('waves')}
            disabled={!canWaveMode && !warpMode}
            aria-pressed={warpMode}
            title={t('Linien wellen')}
          >
            <Icon name="waves" />
            {t('Wellenmodus')}
          </button>
          {#if warpMode}
            <button
              class="button button-small"
              type="button"
              onclick={resetWarp}
              disabled={!canResetWarp}
              title={t('Wellen zurücksetzen')}
            >
              <Icon name="reset-waves" />
              {t('Zurücksetzen')}
            </button>
          {/if}
        {/if}
      </div>
      <div class="canvas-actions-secondary">
        {#if onToggleStraightening}
          <div class="straighten-controls" role="group" aria-label={t('Bild begradigen')}>
            <button
              class={straighteningEnabled
                ? 'button button-small active-toggle straighten-button'
                : 'button button-small button-primary straighten-button'}
              type="button"
              onclick={toggleStraightening}
              disabled={placedCount < 4}
              aria-pressed={straighteningEnabled}
              title={placedCount < 4
                ? t('Zuerst alle 4 Ecken setzen')
                : straighteningEnabled
                  ? t('Begradigung zurücksetzen (Originalbild bleibt erhalten)')
                  : t('Bild anhand des Rasters nicht-destruktiv begradigen')}
            >
              <Icon name={straighteningEnabled ? 'rotate-ccw' : 'straighten'} />
              {straighteningEnabled ? t('Begradigung zurücksetzen') : t('Begradigen')}
            </button>
            {#if straighteningEnabled && onToggleStraightenedView}
              <button
                class="button button-small"
                type="button"
                onclick={toggleStraightenedView}
                title={straightenedView
                  ? t('Zur bearbeitbaren Originalansicht wechseln (Begradigung bleibt erhalten)')
                  : t('Bereits berechnete begradigte Ansicht anzeigen')}
              >
                <Icon name={straightenedView ? 'pencil' : 'straighten'} />
                {straightenedView ? t('Originalansicht') : t('Begradigte Ansicht')}
              </button>
            {/if}
          </div>
        {/if}
        <button
          class="button button-small"
          type="button"
          onclick={toggleOverlay}
          aria-pressed={showOverlay}
          title={showOverlay ? t('Rasterhilfe ausblenden') : t('Rasterhilfe einblenden')}
        >
          <Icon name={showOverlay ? 'eye-off' : 'eye'} />
          {showOverlay ? t('Ausblenden') : t('Einblenden')}
        </button>
        <ZoomControls
          {zoom}
          onZoomIn={() => viewport?.zoomIn()}
          onZoomOut={() => viewport?.zoomOut()}
          onReset={() => viewport?.resetZoom()}
        />
      </div>
    </div>
  </div>

  <div class="canvas-viewport">
    <ImageViewport
      bind:this={viewport}
      bind:zoom
      {src}
      {rotation}
      alt={fileName}
      title={t('Doppelklick zum Zoomen · Rechtsklick-Ziehen oder zwei Finger zum Verschieben')}
      {overlay}
      onstageclick={handleStageClick}
      onstagerightclick={handleStageRightClick}
      onstagepointerdown={handleStageTouchCellPointerDown}
      disableTouchPan={Boolean(onCellSweepStart)}
      onstagepointermove={loupeActive ? handleStagePointerMove : undefined}
      onstagepointerleave={loupeActive ? handleStagePointerLeave : undefined}
    />
    {#if stickyLineLabels.length > 0}
      <div class="viewport-overlay" aria-hidden="true">
        {#each stickyLineLabels as label (`${label.axis}-${label.lineIndex}`)}
          <span
            class={`viewport-line-label ${label.axis}`}
            style={`left: ${label.left.toFixed(1)}px; top: ${label.top.toFixed(1)}px;`}
            title={label.title}
          >
            {label.text}
          </span>
        {/each}
      </div>
    {/if}
  </div>
</div>

{#if !readOnly && showOverlay && activeLoupe}
  <div class="corner-loupe" style={loupeStyle} aria-hidden="true">
    {#if rotation !== 0}
      <div class="corner-loupe-image" style={loupeImageStyle}></div>
    {/if}
  </div>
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
    gap: var(--space-2);
  }

  .canvas-toolbar {
    display: grid;
    gap: var(--space-2);
  }

  .grid-phases {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    width: fit-content;
    max-width: 100%;
    padding: 0.16rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  .phase-button.active {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 18%, var(--color-surface));
    color: var(--color-text);
    font-weight: 700;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 22%, transparent);
  }

  .canvas-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .canvas-actions-primary,
  .canvas-actions-secondary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .canvas-actions-secondary {
    margin-left: auto;
  }

  .straighten-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .straighten-button {
    font-weight: 700;
  }

  .straighten-button:not(.active-toggle):not(:disabled) {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 22%, transparent);
  }

    .canvas-hint {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    width: fit-content;
    max-width: 100%;
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .canvas-hint.corner-next {
    padding: 0.16rem 0.55rem 0.16rem 0.28rem;
    border: 1px solid var(--color-accent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
    color: var(--color-text);
    font-weight: 700;
    line-height: 1.25;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 18%, transparent);
  }

  .next-corner-badge {
    display: inline-grid;
    flex: 0 0 auto;
    width: 1.35rem;
    height: 1.35rem;
    place-content: center;
    border-radius: 999px;
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-size: var(--font-size-xs);
    font-weight: 800;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent) 25%, transparent);
  }

  .canvas-viewport {
    position: relative;
    /* Contain overlay z-indexes below sticky toolbars and page chrome. */
    isolation: isolate;
    display: flex;
    height: min(70dvh, 44rem);
    min-height: 22rem;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }

  .viewport-overlay {
    position: absolute;
    inset: 0;
    z-index: 30;
    overflow: hidden;
    pointer-events: none;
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
    stroke: rgb(196 24 24 / 68%);
    stroke-width: var(--grid-thin-stroke, 1px);
  }

  .grid-line.major {
    stroke: #9d0208;
    stroke-width: var(--grid-thick-stroke, 2px);
  }

  .major-line-count,
  .viewport-line-label {
    position: absolute;
    z-index: 30;
    display: grid;
    min-width: 1.3rem;
    place-content: center;
    padding: 0.1rem 0.3rem;
    border: 1px solid rgb(255 255 255 / 85%);
    border-radius: 999px;
    background: rgb(157 2 8 / 92%);
    color: #ffffff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 35%);
    font-size: var(--font-size-xs);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    line-height: 1.2;
    pointer-events: none;
  }

  .major-line-count.vertical {
    transform: translate(-50%, calc(-100% - 6px));
  }

  .major-line-count.horizontal {
    transform: translate(calc(-100% - 6px), -50%);
  }

  .viewport-line-label.vertical {
    transform: translate(-50%, 0);
  }

  .viewport-line-label.horizontal {
    transform: translate(0, -50%);
  }

  .major-line-handles {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .cell-assignment-layer {
    position: absolute;
    inset: 0;
    z-index: 4;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  /* Colorblind-friendly palette based on Okabe-Ito hues: blue (active),
     reddish purple (other flosses) and vermillion (candidates, dashed). */
  .cell-assigned {
    fill: rgb(0 114 178 / 30%);
    stroke: #0072b2;
    stroke-width: 1.25px;
  }

  .cell-assigned-other {
    fill: rgb(204 121 167 / 32%);
    stroke: #9c4f86;
    stroke-width: 1px;
  }

  .cell-unassigned {
    stroke: #8a6d00;
    stroke-width: 1.5px;
  }

  .cell-candidate {
    fill: rgb(213 94 0 / 16%);
    stroke: #d55e00;
    stroke-width: 1.5px;
    stroke-dasharray: 4 3;
  }

  .cell-marked {
    stroke: #0072b2;
    stroke-width: 1.25px;
  }

  /* Blue diagonal hatch marks finished cells. The active-floss tint sits
     below the hatch while its dashed outline stays above, so cells that are
     both active and finished keep both cues (also distinguishable without
     color). */
  .cell-marking-highlight {
    fill: rgb(213 94 0 / 30%);
  }

  .cell-marking-highlight-outline {
    fill: none;
    stroke: #d55e00;
    stroke-width: 2.5px;
    stroke-dasharray: 5 3;
  }

  .cell-parked-halo {
    fill: #ffffff;
    stroke: #ffffff;
    stroke-width: 2px;
  }

  .cell-parked-shape {
    fill: #009e73;
    stroke: #003b2c;
    stroke-width: 1.5px;
  }

  /* Colored chart cells need stronger tint, thicker strokes and a light/dark
     halo so they remain readable on saturated paper. Applying the halo once
     per overlay group avoids running an SVG filter for every single cell. */
  .cell-assignment-layer.colored-charts .cell-layer {
    filter: drop-shadow(0 0 1px #ffffff) drop-shadow(0 0 1px #111111);
  }

  .cell-assignment-layer.colored-charts .cell-assigned {
    fill: rgb(0 114 178 / 46%);
    stroke-width: 2.4px;
  }

  .cell-assignment-layer.colored-charts .cell-assigned-other {
    fill: rgb(204 121 167 / 44%);
    stroke-width: 2.2px;
  }

  .cell-assignment-layer.colored-charts .cell-unassigned {
    stroke-width: 2.2px;
  }

  .cell-assignment-layer.colored-charts .cell-candidate {
    fill: rgb(213 94 0 / 30%);
    stroke-width: 2.4px;
  }

  .cell-assignment-layer.colored-charts .cell-marked {
    stroke-width: 2.2px;
  }

  .cell-assignment-layer.colored-charts .cell-marking-highlight-outline {
    stroke-width: 3.2px;
  }

  .cell-assignment-layer.colored-charts .cell-parked-shape {
    filter: drop-shadow(0 0 1px #ffffff) drop-shadow(0 0 1px #111111);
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
    stroke-width: var(--grid-thick-stroke, 2px);
    pointer-events: none;
  }

  .major-line-handle.hovered,
  .major-line-handle.dragging,
  .major-line-handle:focus-visible {
    stroke: #d62828;
    stroke-width: var(--grid-thick-hover-stroke, 3.25px);
    outline: none;
  }

  .major-line-handle.selected {
    stroke: #0072b2;
    stroke-width: var(--grid-thick-selected-stroke, 3.8px);
  }

  .major-line-preview {
    fill: none;
    stroke: #d62828;
    stroke-width: var(--grid-thick-stroke, 2px);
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
    background: #0072b2;
    box-shadow: 0 1px 4px rgb(0 0 0 / 40%);
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .wave-handle.selected {
    box-shadow:
      0 0 0 3px #ffffff,
      0 0 0 6px #0072b2;
  }

  .wave-handle.dragging {
    background: #005a8e;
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
    background: #d55e00;
    box-shadow: 0 1px 4px rgb(0 0 0 / 40%);
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .intersection-handle.selected {
    box-shadow:
      0 0 0 3px #ffffff,
      0 0 0 6px #d55e00;
  }

  .intersection-handle.dragging {
    background: #b34700;
    cursor: grabbing;
  }

  .intersection-handle-dot {
    width: 0.35rem;
    height: 0.35rem;
    border-radius: 999px;
    background: #ffffff;
  }

  .major-line-badge {
    position: fixed;
    z-index: 60;
    padding: 0.2rem var(--space-2);
    border-radius: 999px;
    background: rgb(24 24 24 / 90%);
    color: #ffffff;
    font-size: var(--font-size-xs);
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
    font-size: var(--font-size-xs);
    font-weight: 700;
    pointer-events: none;
  }

  .corner-marker.interactive {
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }

  .corner-marker.selected {
    box-shadow:
      0 0 0 3px #ffffff,
      0 0 0 6px var(--color-accent);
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
    box-shadow: 0 6px 20px rgb(0 0 0 / 45%);
    pointer-events: none;
  }

  .corner-loupe-image {
    position: absolute;
    background-position: center;
    background-repeat: no-repeat;
    background-size: 100% 100%;
    transform-origin: center;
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
  @media (pointer: coarse) {
    .corner-marker {
      width: 2.75rem;
      height: 2.75rem;
      font-size: var(--font-size-sm);
    }

    .wave-handle,
    .intersection-handle {
      width: 2.75rem;
      height: 2.75rem;
    }
  }
</style>
