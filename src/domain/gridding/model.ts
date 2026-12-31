export interface NormalizedPoint {
  x: number;
  y: number;
}

export const GRID_CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const;

export type GridCornerId = (typeof GRID_CORNERS)[number];

export const GRID_CORNER_LABELS: Record<GridCornerId, string> = {
  topLeft: 'oben links',
  topRight: 'oben rechts',
  bottomRight: 'unten rechts',
  bottomLeft: 'unten links',
};

export type GridCorners = Partial<Record<GridCornerId, NormalizedPoint>>;

export interface CompleteGridCorners {
  topLeft: NormalizedPoint;
  topRight: NormalizedPoint;
  bottomRight: NormalizedPoint;
  bottomLeft: NormalizedPoint;
}

export type GridAxis = 'vertical' | 'horizontal';

export type GridWarpPoints = NormalizedPoint[];

export interface GridCoordinate {
  u: number;
  v: number;
}

export interface MajorLineWavePoint {
  segmentIndex: number;
  // Local position (0..1) along the thick side between two crossings.
  position: number;
  // Perpendicular grid offset at the wave point.
  offset: number;
}

export interface MajorLineBoundaryOffsets {
  // Grid offsets (u, v) for the endpoint nodes of thick lines.
  verticalTop: GridCoordinate[];
  verticalBottom: GridCoordinate[];
  horizontalLeft: GridCoordinate[];
  horizontalRight: GridCoordinate[];
}

export type GridBoundaryEdge = 'top' | 'bottom' | 'left' | 'right';

export interface MajorLineBoundaryWaves {
  top: MajorLineWavePoint[];
  bottom: MajorLineWavePoint[];
  left: MajorLineWavePoint[];
  right: MajorLineWavePoint[];
}

export const DEFAULT_MAJOR_LINE_BOUNDARY_OFFSETS: MajorLineBoundaryOffsets = {
  verticalTop: [],
  verticalBottom: [],
  horizontalLeft: [],
  horizontalRight: [],
};

export const DEFAULT_GRID_BOUNDARY_WAVES: MajorLineBoundaryWaves = {
  top: [],
  bottom: [],
  left: [],
  right: [],
};

export interface ImageGrid {
  imageId: string;
  corners: GridCorners;
  rows: number;
  columns: number;
  // Normalized positions (0..1) along the grid axes.
  verticalMajorPositions: number[];
  horizontalMajorPositions: number[];
  // Nominal cell boundary index for each thick line (parallel to positions,
  // strictly increasing between 1 and columns/rows - 1).
  verticalMajorIndexes: number[];
  horizontalMajorIndexes: number[];
  // Parallel to the major line positions: two perpendicular offsets per thick
  // side between perpendicular thick lines (flattened segment by segment).
  verticalMajorCurves: number[][];
  horizontalMajorCurves: number[][];
  // Free local wave points per thick line.
  verticalMajorWaves: MajorLineWavePoint[][];
  horizontalMajorWaves: MajorLineWavePoint[][];
  // Offsets from the base crossing, indexed [vertical line][horizontal line].
  majorLineIntersectionOffsets: GridCoordinate[][];
  // Movable endpoints of thick lines along the grid boundary edges.
  majorLineBoundaryOffsets: MajorLineBoundaryOffsets;
  // Free local wave points on the four outer grid boundary edges.
  majorLineBoundaryWaves: MajorLineBoundaryWaves;
  // 3x3 mesh of grid-coordinate positions, row-major from top-left.
  warpPoints: GridWarpPoints;
  // Non-destructive straightened view of the image using the grid geometry.
  straighteningEnabled: boolean;
}

export interface GridLine {
  points: NormalizedPoint[];
  major: boolean;
}

export interface MajorLineSegment {
  axis: GridAxis;
  lineIndex: number;
  position: number;
  curve: number[];
  points: NormalizedPoint[];
}

export const DEFAULT_GRID_ROWS = 10;
export const DEFAULT_GRID_COLUMNS = 10;
export const MIN_GRID_SIZE = 1;
export const MAX_GRID_SIZE = 500;
export const MAJOR_GRID_LINE_INTERVAL = 10;
export const MIN_MAJOR_LINE_GAP = 0.0005;
export const GRID_WARP_POINT_COUNT = 9;
export const GRID_WARP_SAMPLE_SEGMENTS = 16;
export const WARP_MOVABLE_INDICES = [1, 3, 4, 5, 7] as const;
export const MAJOR_LINE_CURVE_SAMPLE_SEGMENTS = 8;
export const MAJOR_LINE_CURVE_HANDLE_FRACTIONS = [1 / 3, 2 / 3] as const;
export const MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT = MAJOR_LINE_CURVE_HANDLE_FRACTIONS.length;

export function createDefaultMajorCurve(segmentCount: number): number[] {
  return Array.from({ length: segmentCount * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT }, () => 0);
}

export function createDefaultMajorCurves(lineCount: number, segmentCount: number): number[][] {
  return Array.from({ length: lineCount }, () => createDefaultMajorCurve(segmentCount));
}

export function normalizeMajorCurve(
  curve: readonly number[] | undefined,
  segmentCount: number,
): number[] {
  const expectedLength = segmentCount * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT;
  const sanitize = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const isFiniteCurve = (candidate: readonly number[]): boolean =>
    candidate.every((value) => typeof value === 'number' && Number.isFinite(value));
  if (!Array.isArray(curve)) return createDefaultMajorCurve(segmentCount);
  if (curve.length === expectedLength && isFiniteCurve(curve)) return curve as number[];
  if (curve.length === expectedLength) return curve.map(sanitize);
  // Projects from the one-handle version stored one midpoint offset per segment.
  if (curve.length === segmentCount) {
    return curve.flatMap((value) => {
      const offset = sanitize(value);
      return [offset, offset];
    });
  }
  return Array.from({ length: expectedLength }, (_, index) => sanitize(curve[index]));
}

export function normalizeMajorCurves(
  curves: readonly (readonly number[])[] | undefined,
  lineCount: number,
  segmentCount: number,
): number[][] {
  if (!Array.isArray(curves)) return createDefaultMajorCurves(lineCount, segmentCount);
  let changed = curves.length !== lineCount;
  const normalized = Array.from({ length: lineCount }, (_, lineIndex) => {
    const existing = curves[lineIndex];
    const curve = normalizeMajorCurve(existing, segmentCount);
    if (curve !== existing) changed = true;
    return curve;
  });
  return changed ? normalized : (curves as number[][]);
}

export function createDefaultMajorLineIntersections(
  verticalLineCount: number,
  horizontalLineCount: number,
): GridCoordinate[][] {
  return Array.from({ length: verticalLineCount }, () =>
    Array.from({ length: horizontalLineCount }, () => ({ u: 0, v: 0 })),
  );
}

export function createDefaultMajorLineBoundaryOffsets(
  verticalLineCount: number,
  horizontalLineCount: number,
): MajorLineBoundaryOffsets {
  return {
    verticalTop: Array.from({ length: verticalLineCount }, () => ({ u: 0, v: 0 })),
    verticalBottom: Array.from({ length: verticalLineCount }, () => ({ u: 0, v: 0 })),
    horizontalLeft: Array.from({ length: horizontalLineCount }, () => ({ u: 0, v: 0 })),
    horizontalRight: Array.from({ length: horizontalLineCount }, () => ({ u: 0, v: 0 })),
  };
}

export function isDefaultMajorLineIntersections(
  intersections: readonly (readonly GridCoordinate[])[],
): boolean {
  return intersections.every((row) =>
    row.every((point) => Math.abs(point.u) < 1e-9 && Math.abs(point.v) < 1e-9),
  );
}

export function isDefaultMajorLineBoundaryOffsets(offsets: MajorLineBoundaryOffsets): boolean {
  return [
    ...offsets.verticalTop,
    ...offsets.verticalBottom,
    ...offsets.horizontalLeft,
    ...offsets.horizontalRight,
  ].every((offset) => Math.abs(offset.u) < 1e-9 && Math.abs(offset.v) < 1e-9);
}

type StoredBoundaryOffset = number | GridCoordinate | undefined;

function normalizeBoundaryOffsetArray(
  values: readonly StoredBoundaryOffset[] | undefined,
  count: number,
  legacyAxis: 'u' | 'v',
): GridCoordinate[] {
  const isPoint = (value: StoredBoundaryOffset): value is GridCoordinate =>
    typeof value === 'object' &&
    value !== null &&
    Number.isFinite(value.u) &&
    Number.isFinite(value.v);
  if (Array.isArray(values) && values.length === count && values.every((value) => isPoint(value))) {
    return values as GridCoordinate[];
  }
  return Array.from({ length: count }, (_, index) => {
    const value = Array.isArray(values) ? values[index] : undefined;
    if (isPoint(value)) return { u: value.u, v: value.v };
    if (typeof value === 'number' && Number.isFinite(value)) {
      return legacyAxis === 'u' ? { u: value, v: 0 } : { u: 0, v: value };
    }
    return { u: 0, v: 0 };
  });
}

export function normalizeMajorLineBoundaryOffsets(
  offsets:
    | {
        verticalTop?: readonly StoredBoundaryOffset[];
        verticalBottom?: readonly StoredBoundaryOffset[];
        horizontalLeft?: readonly StoredBoundaryOffset[];
        horizontalRight?: readonly StoredBoundaryOffset[];
      }
    | undefined,
  verticalLineCount: number,
  horizontalLineCount: number,
): MajorLineBoundaryOffsets {
  const verticalTop = normalizeBoundaryOffsetArray(offsets?.verticalTop, verticalLineCount, 'u');
  const verticalBottom = normalizeBoundaryOffsetArray(
    offsets?.verticalBottom,
    verticalLineCount,
    'u',
  );
  const horizontalLeft = normalizeBoundaryOffsetArray(
    offsets?.horizontalLeft,
    horizontalLineCount,
    'v',
  );
  const horizontalRight = normalizeBoundaryOffsetArray(
    offsets?.horizontalRight,
    horizontalLineCount,
    'v',
  );
  if (
    offsets &&
    offsets.verticalTop === verticalTop &&
    offsets.verticalBottom === verticalBottom &&
    offsets.horizontalLeft === horizontalLeft &&
    offsets.horizontalRight === horizontalRight
  ) {
    return offsets as MajorLineBoundaryOffsets;
  }
  return { verticalTop, verticalBottom, horizontalLeft, horizontalRight };
}

export function normalizeMajorLineIntersections(
  intersections: readonly (readonly (GridCoordinate | undefined)[] | undefined)[] | undefined,
  verticalLineCount: number,
  horizontalLineCount: number,
): GridCoordinate[][] {
  const isFinitePoint = (point: GridCoordinate | undefined): point is GridCoordinate =>
    point !== undefined &&
    typeof point === 'object' &&
    point !== null &&
    Number.isFinite(point.u) &&
    Number.isFinite(point.v);

  if (Array.isArray(intersections) && intersections.length === verticalLineCount) {
    const valid = intersections.every(
      (row) =>
        Array.isArray(row) &&
        row.length === horizontalLineCount &&
        row.every((point) => isFinitePoint(point)),
    );
    if (valid) return intersections as GridCoordinate[][];
  }

  const source = Array.isArray(intersections) ? intersections : [];
  const sanitize = (value: number | undefined): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Array.from({ length: verticalLineCount }, (_, verticalIndex) => {
    const row = source[verticalIndex];
    return Array.from({ length: horizontalLineCount }, (_, horizontalIndex) => {
      const point = Array.isArray(row) ? row[horizontalIndex] : undefined;
      return {
        u: sanitize(point?.u),
        v: sanitize(point?.v),
      };
    });
  });
}

export function createDefaultMajorWaves(lineCount: number): MajorLineWavePoint[][] {
  return Array.from({ length: lineCount }, () => []);
}

function isValidMajorLineWavePoint(
  point: MajorLineWavePoint | undefined,
  segmentCount: number,
): point is MajorLineWavePoint {
  return (
    point !== undefined &&
    typeof point === 'object' &&
    point !== null &&
    Number.isInteger(point.segmentIndex) &&
    point.segmentIndex >= 0 &&
    point.segmentIndex < segmentCount &&
    Number.isFinite(point.position) &&
    point.position > 0 &&
    point.position < 1 &&
    Number.isFinite(point.offset)
  );
}

export function normalizeMajorWaves(
  waves: readonly (readonly (MajorLineWavePoint | undefined)[] | undefined)[] | undefined,
  lineCount: number,
  segmentCount: number,
): MajorLineWavePoint[][] {
  if (Array.isArray(waves) && waves.length === lineCount) {
    const valid = waves.every(
      (lineWaves) =>
        Array.isArray(lineWaves) &&
        lineWaves.every((point) => isValidMajorLineWavePoint(point, segmentCount)),
    );
    if (valid) return waves as MajorLineWavePoint[][];
  }

  const source = Array.isArray(waves) ? waves : [];
  let changed = !Array.isArray(waves) || source.length !== lineCount;
  const normalized = Array.from({ length: lineCount }, (_, lineIndex) => {
    const existing = source[lineIndex];
    if (!Array.isArray(existing)) {
      changed = true;
      return [];
    }
    const lineValid =
      existing.length === 0 ||
      existing.every((point) => isValidMajorLineWavePoint(point, segmentCount));
    if (lineValid && Array.isArray(existing)) return existing as MajorLineWavePoint[];
    changed = true;
    return existing
      .filter((point): point is MajorLineWavePoint =>
        isValidMajorLineWavePoint(point, segmentCount),
      )
      .map((point) => ({ ...point }));
  });
  return changed ? normalized : (waves as MajorLineWavePoint[][]);
}

export function createDefaultMajorLineBoundaryWaves(): MajorLineBoundaryWaves {
  return { top: [], bottom: [], left: [], right: [] };
}

export function isDefaultMajorLineBoundaryWaves(waves: MajorLineBoundaryWaves): boolean {
  return (
    waves.top.length === 0 &&
    waves.bottom.length === 0 &&
    waves.left.length === 0 &&
    waves.right.length === 0
  );
}

export function normalizeMajorLineBoundaryWaves(
  waves: Partial<MajorLineBoundaryWaves> | undefined,
): MajorLineBoundaryWaves {
  const normalizeEdge = (edge: readonly MajorLineWavePoint[] | undefined): MajorLineWavePoint[] =>
    normalizeMajorWaves([edge], 1, 1)[0] ?? [];
  const top = normalizeEdge(waves?.top);
  const bottom = normalizeEdge(waves?.bottom);
  const left = normalizeEdge(waves?.left);
  const right = normalizeEdge(waves?.right);
  if (
    waves &&
    waves.top === top &&
    waves.bottom === bottom &&
    waves.left === left &&
    waves.right === right
  ) {
    return waves as MajorLineBoundaryWaves;
  }
  return { top, bottom, left, right };
}

export function getBoundaryWaveStations(
  edge: GridBoundaryEdge,
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
): number[] {
  const positions =
    edge === 'top' || edge === 'bottom' ? verticalMajorPositions : horizontalMajorPositions;
  return [0, ...positions.filter((position) => position > 0 && position < 1), 1];
}

interface BoundaryWaveSegment {
  index: number;
  start: number;
  end: number;
}

function findBoundaryWaveSegment(
  stations: readonly number[],
  position: number,
): BoundaryWaveSegment {
  const fallback: BoundaryWaveSegment = { index: 0, start: 0, end: 1 };
  if (stations.length < 2) return fallback;
  const s = Math.min(1, Math.max(0, position));
  let result: BoundaryWaveSegment | null = null;
  for (let index = 0; index < stations.length - 1; index += 1) {
    const start = stations[index] ?? 0;
    const end = stations[index + 1] ?? 1;
    if (end - start <= 1e-12) continue;
    result = { index, start, end };
    if (s <= end) break;
  }
  return result ?? fallback;
}

export function clampBoundaryWavePosition(
  edge: GridBoundaryEdge,
  position: number,
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
): number {
  const stations = getBoundaryWaveStations(edge, verticalMajorPositions, horizontalMajorPositions);
  const s = Math.min(1, Math.max(0, position));
  const segment = findBoundaryWaveSegment(stations, s);
  const span = segment.end - segment.start;
  if (span <= 1e-12) return s;
  const local = (s - segment.start) / span;
  if (local >= 0.05 - 1e-9 && local <= 0.95 + 1e-9) return s;
  const limited = Math.min(0.95, Math.max(0.05, local));
  return segment.start + limited * span;
}

function evaluateEdgeBoundaryWave(
  edge: GridBoundaryEdge,
  position: number,
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
  boundaryWaves: MajorLineBoundaryWaves,
): number {
  const waves =
    edge === 'top'
      ? boundaryWaves.top
      : edge === 'bottom'
        ? boundaryWaves.bottom
        : edge === 'left'
          ? boundaryWaves.left
          : boundaryWaves.right;
  if (waves.length === 0) return 0;
  return evaluateBoundaryWave(
    waves,
    position,
    getBoundaryWaveStations(edge, verticalMajorPositions, horizontalMajorPositions),
  );
}

export function getMajorLineSideBasePoint(
  axis: GridAxis,
  lineIndex: number,
  segmentIndex: number,
  localT: number,
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
  intersectionOffsets: readonly (readonly GridCoordinate[])[] = [],
  boundaryOffsets: MajorLineBoundaryOffsets = DEFAULT_MAJOR_LINE_BOUNDARY_OFFSETS,
  boundaryWaves: MajorLineBoundaryWaves = DEFAULT_GRID_BOUNDARY_WAVES,
): GridCoordinate | null {
  const t = Math.min(1, Math.max(0, localT));

  if (axis === 'vertical') {
    const position = verticalMajorPositions[lineIndex];
    const segmentCount = horizontalMajorPositions.length + 1;
    if (
      position === undefined ||
      !Number.isInteger(segmentIndex) ||
      segmentIndex < 0 ||
      segmentIndex >= segmentCount
    ) {
      return null;
    }
    const getNode = (nodeIndex: number): GridCoordinate | null => {
      if (nodeIndex === 0) {
        const offset = boundaryOffsets.verticalTop[lineIndex] ?? { u: 0, v: 0 };
        const wave = evaluateEdgeBoundaryWave(
          'top',
          position,
          verticalMajorPositions,
          horizontalMajorPositions,
          boundaryWaves,
        );
        return { u: position + offset.u, v: offset.v + wave };
      }
      if (nodeIndex === segmentCount) {
        const offset = boundaryOffsets.verticalBottom[lineIndex] ?? { u: 0, v: 0 };
        const wave = evaluateEdgeBoundaryWave(
          'bottom',
          position,
          verticalMajorPositions,
          horizontalMajorPositions,
          boundaryWaves,
        );
        return { u: position + offset.u, v: 1 + offset.v + wave };
      }
      const horizontalIndex = nodeIndex - 1;
      const horizontalPosition = horizontalMajorPositions[horizontalIndex];
      if (horizontalPosition === undefined) return null;
      const offset = intersectionOffsets[lineIndex]?.[horizontalIndex] ?? { u: 0, v: 0 };
      return { u: position + offset.u, v: horizontalPosition + offset.v };
    };
    const start = getNode(segmentIndex);
    const end = getNode(segmentIndex + 1);
    if (!start || !end) return null;
    return {
      u: start.u + (end.u - start.u) * t,
      v: start.v + (end.v - start.v) * t,
    };
  }

  const position = horizontalMajorPositions[lineIndex];
  const segmentCount = verticalMajorPositions.length + 1;
  if (
    position === undefined ||
    !Number.isInteger(segmentIndex) ||
    segmentIndex < 0 ||
    segmentIndex >= segmentCount
  ) {
    return null;
  }
  const getNode = (nodeIndex: number): GridCoordinate | null => {
    if (nodeIndex === 0) {
      const offset = boundaryOffsets.horizontalLeft[lineIndex] ?? { u: 0, v: 0 };
      const wave = evaluateEdgeBoundaryWave(
        'left',
        position,
        verticalMajorPositions,
        horizontalMajorPositions,
        boundaryWaves,
      );
      return { u: offset.u + wave, v: position + offset.v };
    }
    if (nodeIndex === segmentCount) {
      const offset = boundaryOffsets.horizontalRight[lineIndex] ?? { u: 0, v: 0 };
      const wave = evaluateEdgeBoundaryWave(
        'right',
        position,
        verticalMajorPositions,
        horizontalMajorPositions,
        boundaryWaves,
      );
      return { u: 1 + offset.u + wave, v: position + offset.v };
    }
    const verticalIndex = nodeIndex - 1;
    const verticalPosition = verticalMajorPositions[verticalIndex];
    if (verticalPosition === undefined) return null;
    const offset = intersectionOffsets[verticalIndex]?.[lineIndex] ?? { u: 0, v: 0 };
    return { u: verticalPosition + offset.u, v: position + offset.v };
  };
  const start = getNode(segmentIndex);
  const end = getNode(segmentIndex + 1);
  if (!start || !end) return null;
  return {
    u: start.u + (end.u - start.u) * t,
    v: start.v + (end.v - start.v) * t,
  };
}

export function evaluateMajorLineSegmentCurve(
  curve: readonly number[],
  segmentIndex: number,
  localT: number,
): number {
  const clamped = Math.min(1, Math.max(0, localT));
  if (clamped <= 0 || clamped >= 1) return 0;

  const handleOffset = segmentIndex * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT;
  const first = curve[handleOffset] ?? 0;
  const second = curve[handleOffset + 1] ?? 0;
  const base = clamped * clamped * (1 - clamped) * (1 - clamped);
  return base * (81 / 4) * (2 * first - second + 3 * (second - first) * clamped);
}

export function evaluateMajorLineWaves(
  waves: readonly MajorLineWavePoint[],
  segmentIndex: number,
  localT: number,
): number {
  if (localT <= 0 || localT >= 1) return 0;
  let total = 0;
  for (const wave of waves) {
    if (wave.segmentIndex !== segmentIndex) continue;
    const radius = Math.min(wave.position, 1 - wave.position);
    if (radius <= 1e-9) continue;
    const distance = Math.abs(localT - wave.position);
    if (distance >= radius) continue;
    const factor = Math.cos((Math.PI / 2) * (distance / radius));
    total += wave.offset * factor * factor;
  }
  return total;
}

export function evaluateBoundaryWave(
  waves: readonly MajorLineWavePoint[],
  position: number,
  stations: readonly number[] = [0, 1],
): number {
  if (waves.length === 0) return 0;
  const s = Math.min(1, Math.max(0, position));
  const segment = findBoundaryWaveSegment(stations, s);
  const span = segment.end - segment.start;
  if (span <= 1e-12) return 0;
  const localT = (s - segment.start) / span;
  if (localT <= 0 || localT >= 1) return 0;
  let total = 0;
  for (const wave of waves) {
    const wavePosition = Math.min(1, Math.max(0, wave.position));
    const waveSegment = findBoundaryWaveSegment(stations, wavePosition);
    if (waveSegment.index !== segment.index) continue;
    const localPosition = (wavePosition - waveSegment.start) / span;
    const radius = Math.min(localPosition, 1 - localPosition);
    if (radius <= 1e-9) continue;
    const distance = Math.abs(localT - localPosition);
    if (distance >= radius) continue;
    const factor = Math.cos((Math.PI / 2) * (distance / radius));
    total += wave.offset * factor * factor;
  }
  return total;
}

export function getGridBoundaryGridPoint(
  edge: GridBoundaryEdge,
  t: number,
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
  boundaryOffsets: MajorLineBoundaryOffsets = DEFAULT_MAJOR_LINE_BOUNDARY_OFFSETS,
  boundaryWaves: MajorLineBoundaryWaves = DEFAULT_GRID_BOUNDARY_WAVES,
): GridCoordinate {
  const s = Math.min(1, Math.max(0, t));
  const anchors: Array<{ position: number; point: GridCoordinate }> = [];
  if (edge === 'top' || edge === 'bottom') {
    const baseV = edge === 'top' ? 0 : 1;
    const offsets = edge === 'top' ? boundaryOffsets.verticalTop : boundaryOffsets.verticalBottom;
    anchors.push({ position: 0, point: { u: 0, v: baseV } });
    verticalMajorPositions.forEach((position, lineIndex) => {
      const offset = offsets[lineIndex] ?? { u: 0, v: 0 };
      anchors.push({
        position,
        point: { u: position + offset.u, v: baseV + offset.v },
      });
    });
    anchors.push({ position: 1, point: { u: 1, v: baseV } });
  } else {
    const baseU = edge === 'left' ? 0 : 1;
    const offsets =
      edge === 'left' ? boundaryOffsets.horizontalLeft : boundaryOffsets.horizontalRight;
    anchors.push({ position: 0, point: { u: baseU, v: 0 } });
    horizontalMajorPositions.forEach((position, lineIndex) => {
      const offset = offsets[lineIndex] ?? { u: 0, v: 0 };
      anchors.push({
        position,
        point: { u: baseU + offset.u, v: position + offset.v },
      });
    });
    anchors.push({ position: 1, point: { u: baseU, v: 1 } });
  }

  let start = anchors[0] ?? { position: 0, point: { u: 0, v: 0 } };
  let end = anchors[anchors.length - 1] ?? start;
  for (let index = 1; index < anchors.length; index += 1) {
    const candidate = anchors[index];
    if (!candidate) continue;
    if (s <= candidate.position) {
      const previous = anchors[index - 1];
      if (previous) {
        start = previous;
        end = candidate;
      }
      break;
    }
  }
  const span = end.position - start.position;
  const ratio = span <= 1e-12 ? 0 : Math.min(1, Math.max(0, (s - start.position) / span));
  const point = {
    u: start.point.u + (end.point.u - start.point.u) * ratio,
    v: start.point.v + (end.point.v - start.point.v) * ratio,
  };
  const wave = evaluateEdgeBoundaryWave(
    edge,
    s,
    verticalMajorPositions,
    horizontalMajorPositions,
    boundaryWaves,
  );
  return edge === 'top' || edge === 'bottom'
    ? { u: point.u, v: point.v + wave }
    : { u: point.u + wave, v: point.v };
}

export function getMajorLineGridPoint(
  axis: GridAxis,
  lineIndex: number,
  segmentIndex: number,
  localT: number,
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
  verticalMajorCurves: readonly (readonly number[])[] = [],
  horizontalMajorCurves: readonly (readonly number[])[] = [],
  verticalMajorWaves: readonly (readonly MajorLineWavePoint[])[] = [],
  horizontalMajorWaves: readonly (readonly MajorLineWavePoint[])[] = [],
  intersectionOffsets: readonly (readonly GridCoordinate[])[] = [],
  boundaryOffsets: MajorLineBoundaryOffsets = DEFAULT_MAJOR_LINE_BOUNDARY_OFFSETS,
  boundaryWaves: MajorLineBoundaryWaves = DEFAULT_GRID_BOUNDARY_WAVES,
): GridCoordinate | null {
  const base = getMajorLineSideBasePoint(
    axis,
    lineIndex,
    segmentIndex,
    localT,
    verticalMajorPositions,
    horizontalMajorPositions,
    intersectionOffsets,
    boundaryOffsets,
    boundaryWaves,
  );
  if (!base) return null;
  const curves = axis === 'vertical' ? verticalMajorCurves : horizontalMajorCurves;
  const waves = axis === 'vertical' ? verticalMajorWaves : horizontalMajorWaves;
  const offset =
    evaluateMajorLineSegmentCurve(curves[lineIndex] ?? [], segmentIndex, localT) +
    evaluateMajorLineWaves(waves[lineIndex] ?? [], segmentIndex, localT);
  return axis === 'vertical'
    ? { u: base.u + offset, v: base.v }
    : { u: base.u, v: base.v + offset };
}

// Every thick side has two handles at one third and two thirds of its length.
// A degree-5 polynomial passes through both handles and meets adjacent sides
// with zero slope at the crossings, keeping the whole line smooth.
export function evaluateMajorLineCurve(
  curve: readonly number[],
  stations: readonly number[],
  t: number,
): number {
  if (stations.length < 2) return 0;
  const clamped = Math.min(1, Math.max(0, t));
  if (clamped <= 0 || clamped >= 1) return 0;

  let segment = 0;
  while (segment < stations.length - 2 && clamped > stations[segment + 1]) {
    segment += 1;
  }
  const start = stations[segment];
  const end = stations[segment + 1];
  if (start === undefined || end === undefined || end <= start) return 0;

  const localT = (clamped - start) / (end - start);
  return evaluateMajorLineSegmentCurve(curve, segment, localT);
}

export const DEFAULT_GRID_WARP_POINTS: readonly NormalizedPoint[] = [
  { x: 0, y: 0 },
  { x: 0.5, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 0.5 },
  { x: 0.5, y: 0.5 },
  { x: 1, y: 0.5 },
  { x: 0, y: 1 },
  { x: 0.5, y: 1 },
  { x: 1, y: 1 },
];

export function createDefaultWarpPoints(): GridWarpPoints {
  return DEFAULT_GRID_WARP_POINTS.map((point) => ({ ...point }));
}

export function isMovableWarpPointIndex(index: number): boolean {
  return WARP_MOVABLE_INDICES.some((candidate) => candidate === index);
}

export function isDefaultWarpPoints(warpPoints: readonly NormalizedPoint[]): boolean {
  if (warpPoints.length !== GRID_WARP_POINT_COUNT) return false;
  return DEFAULT_GRID_WARP_POINTS.every((point, index) => {
    const candidate = warpPoints[index];
    return (
      candidate !== undefined &&
      Math.abs(candidate.x - point.x) < 1e-9 &&
      Math.abs(candidate.y - point.y) < 1e-9
    );
  });
}

export function getDefaultMajorPositions(total: number): number[] {
  if (total <= MAJOR_GRID_LINE_INTERVAL) return [];
  const positions: number[] = [];
  for (
    let position = MAJOR_GRID_LINE_INTERVAL;
    position < total;
    position += MAJOR_GRID_LINE_INTERVAL
  ) {
    positions.push(position / total);
  }
  return positions;
}

export function getDefaultMajorLineIndexes(total: number): number[] {
  if (total <= MAJOR_GRID_LINE_INTERVAL) return [];
  const indexes: number[] = [];
  for (let index = MAJOR_GRID_LINE_INTERVAL; index < total; index += MAJOR_GRID_LINE_INTERVAL) {
    indexes.push(index);
  }
  return indexes;
}

export function normalizeMajorLineIndexes(
  indexes: readonly number[] | undefined,
  positions: readonly number[],
  total: number,
): number[] {
  void indexes;
  const cellTotal = Math.max(1, Math.floor(total));
  const count = positions.length;
  if (count === 0) return [];
  // Thick lines are aligned manually to the chart; their nominal whole-cell
  // boundaries follow the geometric position so blocks with different cell
  // counts (e.g. a 10x3 edge block before 10x10 blocks) stay consistent.
  // Chart blocks are normally 10 cells wide; small geometric drift (camera
  // perspective, slightly imprecise corners) is snapped to whole 10-cell steps.
  const result: number[] = [];
  const rawPositions = positions.map((position) =>
    Number.isFinite(position) ? position * cellTotal : Number.NaN,
  );
  const rawGaps = rawPositions.map((raw, index) =>
    index === 0 ? 0 : raw - (rawPositions[index - 1] ?? raw),
  );
  const gapCount = Math.max(0, rawGaps.length - 1);
  let medianGap = 0;
  if (gapCount >= 2) {
    const sortedGaps = rawGaps.slice(1).sort((a, b) => a - b);
    medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)] ?? 0;
  }
  const medianNearestTen = Math.round(medianGap / 10) * 10;
  const snapTenSteps =
    gapCount >= 2 && medianNearestTen >= 10 && Math.abs(medianGap - medianNearestTen) <= 1.25;

  let previous = 0;
  rawPositions.forEach((raw, index) => {
    const rawDelta = rawGaps[index] ?? Number.NaN;
    let desired: number;
    if (index === 0) {
      const rounded = Number.isFinite(raw) ? Math.round(raw) : 1;
      // A regular 10-cell block grid can drift slightly past a half cell near
      // the left/top edge. An edge block is never wider than a full block, so
      // keep it at 10 instead of shifting every later line by one cell (which
      // would shrink the last block by one column).
      desired =
        snapTenSteps && rounded > MAJOR_GRID_LINE_INTERVAL ? MAJOR_GRID_LINE_INTERVAL : rounded;
    } else if (snapTenSteps) {
      let delta = Number.isFinite(rawDelta) ? Math.max(1, Math.round(rawDelta)) : 10;
      if (Number.isFinite(rawDelta)) {
        const nearestTen = Math.round(rawDelta / 10) * 10;
        if (nearestTen >= 10 && Math.abs(rawDelta - nearestTen) <= 1.25) {
          delta = nearestTen;
        }
      }
      desired = previous + delta;
    } else {
      desired = Number.isFinite(raw) ? Math.round(raw) : previous + 10;
    }
    const remaining = count - index - 1;
    const maximum = Math.max(previous + 1, cellTotal - 1 - remaining);
    const next = Math.min(maximum, Math.max(previous + 1, desired));
    result.push(Math.min(cellTotal - 1, next));
    previous = result[index] ?? previous;
  });
  return result;
}

export function mapGridCellBoundaryToPosition(
  cellIndex: number,
  total: number,
  majorPositions: readonly number[] = [],
  majorIndexes: readonly number[] = [],
): number {
  const cellTotal = Math.max(1, Math.floor(total));
  const clampedIndex = Math.min(cellTotal, Math.max(0, cellIndex));
  if (
    majorPositions.length === 0 ||
    majorIndexes.length !== majorPositions.length ||
    cellTotal <= 1
  ) {
    return clampedIndex / cellTotal;
  }

  const anchors: Array<{ index: number; position: number }> = [{ index: 0, position: 0 }];
  let lastIndex = 0;
  let lastPosition = 0;
  majorPositions.forEach((position, lineIndex) => {
    const index = majorIndexes[lineIndex];
    if (
      index === undefined ||
      !Number.isInteger(index) ||
      index <= lastIndex ||
      index >= cellTotal ||
      !Number.isFinite(position) ||
      position <= lastPosition ||
      position >= 1
    ) {
      return;
    }
    anchors.push({ index, position });
    lastIndex = index;
    lastPosition = position;
  });
  anchors.push({ index: cellTotal, position: 1 });

  if (clampedIndex <= 0) return 0;
  if (clampedIndex >= cellTotal) return 1;
  for (let anchorIndex = 1; anchorIndex < anchors.length; anchorIndex += 1) {
    const end = anchors[anchorIndex];
    const start = anchors[anchorIndex - 1];
    if (!start || !end) continue;
    if (clampedIndex > end.index) continue;
    const indexSpan = end.index - start.index;
    if (indexSpan <= 0) continue;
    const ratio = (clampedIndex - start.index) / indexSpan;
    return start.position + (end.position - start.position) * ratio;
  }
  return clampedIndex / cellTotal;
}

export function createImageGrid(imageId: string): ImageGrid {
  const verticalMajorPositions = getDefaultMajorPositions(DEFAULT_GRID_COLUMNS);
  const horizontalMajorPositions = getDefaultMajorPositions(DEFAULT_GRID_ROWS);
  const verticalLineCount = verticalMajorPositions.length;
  const horizontalLineCount = horizontalMajorPositions.length;
  return {
    imageId,
    corners: {},
    rows: DEFAULT_GRID_ROWS,
    columns: DEFAULT_GRID_COLUMNS,
    verticalMajorPositions,
    horizontalMajorPositions,
    verticalMajorIndexes: getDefaultMajorLineIndexes(DEFAULT_GRID_COLUMNS),
    horizontalMajorIndexes: getDefaultMajorLineIndexes(DEFAULT_GRID_ROWS),
    verticalMajorCurves: createDefaultMajorCurves(verticalLineCount, horizontalLineCount + 1),
    horizontalMajorCurves: createDefaultMajorCurves(horizontalLineCount, verticalLineCount + 1),
    verticalMajorWaves: createDefaultMajorWaves(verticalLineCount),
    horizontalMajorWaves: createDefaultMajorWaves(horizontalLineCount),
    majorLineIntersectionOffsets: createDefaultMajorLineIntersections(
      verticalLineCount,
      horizontalLineCount,
    ),
    majorLineBoundaryOffsets: createDefaultMajorLineBoundaryOffsets(
      verticalLineCount,
      horizontalLineCount,
    ),
    majorLineBoundaryWaves: createDefaultMajorLineBoundaryWaves(),
    warpPoints: createDefaultWarpPoints(),
    straighteningEnabled: false,
  };
}

export function createStraightenedGrid(grid: ImageGrid): ImageGrid {
  const corners: CompleteGridCorners = {
    topLeft: { x: 0, y: 0 },
    topRight: { x: 1, y: 0 },
    bottomRight: { x: 1, y: 1 },
    bottomLeft: { x: 0, y: 1 },
  };
  const verticalCount = grid.verticalMajorIndexes.length;
  const horizontalCount = grid.horizontalMajorIndexes.length;
  return {
    imageId: grid.imageId,
    corners,
    rows: grid.rows,
    columns: grid.columns,
    verticalMajorPositions: grid.verticalMajorIndexes.map((index) => index / grid.columns),
    horizontalMajorPositions: grid.horizontalMajorIndexes.map((index) => index / grid.rows),
    verticalMajorIndexes: [...grid.verticalMajorIndexes],
    horizontalMajorIndexes: [...grid.horizontalMajorIndexes],
    verticalMajorCurves: createDefaultMajorCurves(verticalCount, horizontalCount + 1),
    horizontalMajorCurves: createDefaultMajorCurves(horizontalCount, verticalCount + 1),
    verticalMajorWaves: createDefaultMajorWaves(verticalCount),
    horizontalMajorWaves: createDefaultMajorWaves(horizontalCount),
    majorLineIntersectionOffsets: createDefaultMajorLineIntersections(
      verticalCount,
      horizontalCount,
    ),
    majorLineBoundaryOffsets: createDefaultMajorLineBoundaryOffsets(verticalCount, horizontalCount),
    majorLineBoundaryWaves: createDefaultMajorLineBoundaryWaves(),
    warpPoints: createDefaultWarpPoints(),
    straighteningEnabled: true,
  };
}

export function clampMajorLinePosition(
  positions: number[],
  lineIndex: number,
  position: number,
): number {
  const current = positions[lineIndex];
  if (current === undefined) return position;

  const previous = lineIndex > 0 ? positions[lineIndex - 1] : 0;
  const next = lineIndex < positions.length - 1 ? positions[lineIndex + 1] : 1;
  const minimum = previous + MIN_MAJOR_LINE_GAP;
  const maximum = next - MIN_MAJOR_LINE_GAP;
  if (minimum > maximum) return current;

  return Math.min(maximum, Math.max(minimum, position));
}

export function getInsertableMajorLinePosition(
  positions: number[],
  position: number,
): number | null {
  if (!Number.isFinite(position)) return null;
  const clamped = Math.min(1 - MIN_MAJOR_LINE_GAP, Math.max(MIN_MAJOR_LINE_GAP, position));
  if (positions.some((existing) => Math.abs(existing - clamped) < MIN_MAJOR_LINE_GAP)) {
    return null;
  }
  return clamped;
}

export function clampPoint(point: NormalizedPoint): NormalizedPoint {
  return {
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
  };
}

export function normalizeGridSize(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, rounded));
}

export function getPlacedCornerCount(corners: GridCorners): number {
  return GRID_CORNERS.filter((corner) => corners[corner] !== undefined).length;
}

export function getNextGridCorner(corners: GridCorners): GridCornerId | null {
  return GRID_CORNERS.find((corner) => corners[corner] === undefined) ?? null;
}

export function isGridComplete(corners: GridCorners): corners is CompleteGridCorners {
  return GRID_CORNERS.every((corner) => corners[corner] !== undefined);
}

const warpAxisResult = { x: 0, y: 0 };
const warpGridScratch = { u: 0, v: 0 };

function hermiteValue(p0: number, p1: number, m0: number, m1: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
}

function interpolateWarpAxisValuesInto(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  s: number,
  target: { x: number; y: number },
): void {
  const d0x = (x1 - x0) * 2;
  const d0y = (y1 - y0) * 2;
  const d1x = x2 - x0;
  const d1y = y2 - y0;
  const d2x = (x2 - x1) * 2;
  const d2y = (y2 - y1) * 2;

  const secondSegment = s > 0.5;
  const t = secondSegment ? (s - 0.5) / 0.5 : s / 0.5;
  const startX = secondSegment ? x1 : x0;
  const startY = secondSegment ? y1 : y0;
  const endX = secondSegment ? x2 : x1;
  const endY = secondSegment ? y2 : y1;
  const startTangentX = secondSegment ? d1x : d0x;
  const startTangentY = secondSegment ? d1y : d0y;
  const endTangentX = secondSegment ? d2x : d1x;
  const endTangentY = secondSegment ? d2y : d1y;

  target.x = hermiteValue(startX, endX, startTangentX * 0.5, endTangentX * 0.5, t);
  target.y = hermiteValue(startY, endY, startTangentY * 0.5, endTangentY * 0.5, t);
}

function warpGridPointInto(
  warpPoints: readonly NormalizedPoint[],
  u: number,
  v: number,
  target: GridCoordinate,
): void {
  const p0 = warpPoints[0];
  const p1 = warpPoints[1];
  const p2 = warpPoints[2];
  const p3 = warpPoints[3];
  const p4 = warpPoints[4];
  const p5 = warpPoints[5];
  const p6 = warpPoints[6];
  const p7 = warpPoints[7];
  const p8 = warpPoints[8];
  if (!p0 || !p1 || !p2 || !p3 || !p4 || !p5 || !p6 || !p7 || !p8) {
    target.u = u;
    target.v = v;
    return;
  }

  interpolateWarpAxisValuesInto(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, u, warpAxisResult);
  const row0X = warpAxisResult.x;
  const row0Y = warpAxisResult.y;
  interpolateWarpAxisValuesInto(p3.x, p3.y, p4.x, p4.y, p5.x, p5.y, u, warpAxisResult);
  const row1X = warpAxisResult.x;
  const row1Y = warpAxisResult.y;
  interpolateWarpAxisValuesInto(p6.x, p6.y, p7.x, p7.y, p8.x, p8.y, u, warpAxisResult);
  const row2X = warpAxisResult.x;
  const row2Y = warpAxisResult.y;
  interpolateWarpAxisValuesInto(row0X, row0Y, row1X, row1Y, row2X, row2Y, v, warpAxisResult);
  target.u = warpAxisResult.x;
  target.v = warpAxisResult.y;
}

// Maps grid coordinates through the 3x3 warp mesh in grid space.
export function warpGridPoint(
  warpPoints: readonly NormalizedPoint[],
  u: number,
  v: number,
): GridCoordinate {
  const result = { u: 0, v: 0 };
  warpGridPointInto(warpPoints, u, v, result);
  return result;
}

export function mapGridPointInto(
  corners: CompleteGridCorners,
  u: number,
  v: number,
  target: NormalizedPoint,
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
): void {
  warpGridPointInto(warpPoints, u, v, warpGridScratch);
  const warpedU = warpGridScratch.u;
  const warpedV = warpGridScratch.v;
  const topX = corners.topLeft.x + (corners.topRight.x - corners.topLeft.x) * warpedU;
  const topY = corners.topLeft.y + (corners.topRight.y - corners.topLeft.y) * warpedU;
  const bottomX = corners.bottomLeft.x + (corners.bottomRight.x - corners.bottomLeft.x) * warpedU;
  const bottomY = corners.bottomLeft.y + (corners.bottomRight.y - corners.bottomLeft.y) * warpedU;
  target.x = topX + (bottomX - topX) * warpedV;
  target.y = topY + (bottomY - topY) * warpedV;
}

// Bilinear interpolation maps normalized grid coordinates (0..1) onto the
// quadrilateral defined by the four corners, after applying the warp mesh.
export function mapGridPoint(
  corners: CompleteGridCorners,
  u: number,
  v: number,
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
): NormalizedPoint {
  const result = { x: 0, y: 0 };
  mapGridPointInto(corners, u, v, result, warpPoints);
  return result;
}

export function sampleGridLine(
  corners: CompleteGridCorners,
  axis: GridAxis,
  position: number,
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
): NormalizedPoint[] {
  const segments = isDefaultWarpPoints(warpPoints) ? 1 : GRID_WARP_SAMPLE_SEGMENTS;
  const points: NormalizedPoint[] = [];
  for (let step = 0; step <= segments; step += 1) {
    const t = step / segments;
    points.push(
      axis === 'vertical'
        ? mapGridPoint(corners, position, t, warpPoints)
        : mapGridPoint(corners, t, position, warpPoints),
    );
  }
  return points;
}

// Newton iteration inverts the bilinear mapping for pointer positions.
export function unmapGridPoint(
  corners: CompleteGridCorners,
  point: NormalizedPoint,
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
  clampToGrid = true,
): GridCoordinate {
  const epsilon = 1e-4;
  let u = 0.5;
  let v = 0.5;

  for (let iteration = 0; iteration < 12; iteration += 1) {
    const current = mapGridPoint(corners, u, v, warpPoints);
    const errorX = point.x - current.x;
    const errorY = point.y - current.y;
    if (Math.abs(errorX) < 1e-7 && Math.abs(errorY) < 1e-7) break;

    const uStep = u < 1 - epsilon ? epsilon : -epsilon;
    const vStep = v < 1 - epsilon ? epsilon : -epsilon;
    const alongU = mapGridPoint(corners, u + uStep, v, warpPoints);
    const alongV = mapGridPoint(corners, u, v + vStep, warpPoints);

    const dxdu = (alongU.x - current.x) / uStep;
    const dydu = (alongU.y - current.y) / uStep;
    const dxdv = (alongV.x - current.x) / vStep;
    const dydv = (alongV.y - current.y) / vStep;

    const determinant = dxdu * dydv - dxdv * dydu;
    if (Math.abs(determinant) < 1e-12) break;

    u += (errorX * dydv - errorY * dxdv) / determinant;
    v += (dxdu * errorY - dydu * errorX) / determinant;
    if (clampToGrid) {
      u = Math.min(1, Math.max(0, u));
      v = Math.min(1, Math.max(0, v));
    }
  }

  return { u, v };
}

export function sampleMajorLine(
  corners: CompleteGridCorners,
  axis: GridAxis,
  position: number,
  curve: readonly number[],
  stations: readonly number[],
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
): NormalizedPoint[] {
  const hasCurve = curve.some((offset) => Math.abs(offset) > 1e-9);
  const wallSegments = isDefaultWarpPoints(warpPoints) && !hasCurve ? 1 : GRID_WARP_SAMPLE_SEGMENTS;
  const segments = hasCurve
    ? Math.max(wallSegments, (stations.length - 1) * MAJOR_LINE_CURVE_SAMPLE_SEGMENTS)
    : wallSegments;
  const points: NormalizedPoint[] = [];

  for (let step = 0; step <= segments; step += 1) {
    const t = step / segments;
    const offset = evaluateMajorLineCurve(curve, stations, t);
    points.push(
      axis === 'vertical'
        ? mapGridPoint(corners, position + offset, t, warpPoints)
        : mapGridPoint(corners, t, position + offset, warpPoints),
    );
  }
  return points;
}

function sampleMajorLineWithIntersections(
  corners: CompleteGridCorners,
  axis: GridAxis,
  lineIndex: number,
  position: number,
  curve: readonly number[],
  waves: readonly MajorLineWavePoint[],
  verticalMajorPositions: readonly number[],
  horizontalMajorPositions: readonly number[],
  intersectionOffsets: readonly (readonly GridCoordinate[])[],
  boundaryOffsets: MajorLineBoundaryOffsets,
  boundaryWaves: MajorLineBoundaryWaves,
  warpPoints: readonly NormalizedPoint[],
): NormalizedPoint[] {
  const hasCurve = curve.some((offset) => Math.abs(offset) > 1e-9);
  const hasWaves = waves.some((wave) => Math.abs(wave.offset) > 1e-9);
  const lineIntersections =
    axis === 'vertical'
      ? (intersectionOffsets[lineIndex] ?? [])
      : intersectionOffsets.flatMap((row) =>
          row[lineIndex] === undefined ? [] : [row[lineIndex]],
        );
  const hasMovedNodes = lineIntersections.some(
    (point) => Math.abs(point.u) > 1e-9 || Math.abs(point.v) > 1e-9,
  );
  const boundaryAtStart =
    axis === 'vertical'
      ? boundaryOffsets.verticalTop[lineIndex]
      : boundaryOffsets.horizontalLeft[lineIndex];
  const boundaryAtEnd =
    axis === 'vertical'
      ? boundaryOffsets.verticalBottom[lineIndex]
      : boundaryOffsets.horizontalRight[lineIndex];
  const hasMovedBoundary =
    Math.abs(boundaryAtStart?.u ?? 0) > 1e-9 ||
    Math.abs(boundaryAtStart?.v ?? 0) > 1e-9 ||
    Math.abs(boundaryAtEnd?.u ?? 0) > 1e-9 ||
    Math.abs(boundaryAtEnd?.v ?? 0) > 1e-9 ||
    Math.abs(
      evaluateBoundaryWave(
        axis === 'vertical' ? boundaryWaves.top : boundaryWaves.left,
        position,
        getBoundaryWaveStations(
          axis === 'vertical' ? 'top' : 'left',
          verticalMajorPositions,
          horizontalMajorPositions,
        ),
      ),
    ) > 1e-9 ||
    Math.abs(
      evaluateBoundaryWave(
        axis === 'vertical' ? boundaryWaves.bottom : boundaryWaves.right,
        position,
        getBoundaryWaveStations(
          axis === 'vertical' ? 'bottom' : 'right',
          verticalMajorPositions,
          horizontalMajorPositions,
        ),
      ),
    ) > 1e-9;

  if (!hasCurve && !hasWaves && !hasMovedNodes && !hasMovedBoundary) {
    const segments = isDefaultWarpPoints(warpPoints) ? 1 : GRID_WARP_SAMPLE_SEGMENTS;
    const points: NormalizedPoint[] = [];
    for (let step = 0; step <= segments; step += 1) {
      const t = step / segments;
      points.push(
        axis === 'vertical'
          ? mapGridPoint(corners, position, t, warpPoints)
          : mapGridPoint(corners, t, position, warpPoints),
      );
    }
    return points;
  }

  const segmentCount =
    axis === 'vertical' ? horizontalMajorPositions.length + 1 : verticalMajorPositions.length + 1;
  const stepsPerSegment = Math.max(
    isDefaultWarpPoints(warpPoints) ? 1 : GRID_WARP_SAMPLE_SEGMENTS,
    hasCurve || hasWaves ? MAJOR_LINE_CURVE_SAMPLE_SEGMENTS : 1,
  );
  const points: NormalizedPoint[] = [];
  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    for (let step = segmentIndex === 0 ? 0 : 1; step <= stepsPerSegment; step += 1) {
      const localT = step / stepsPerSegment;
      const base = getMajorLineSideBasePoint(
        axis,
        lineIndex,
        segmentIndex,
        localT,
        verticalMajorPositions,
        horizontalMajorPositions,
        intersectionOffsets,
        boundaryOffsets,
        boundaryWaves,
      );
      if (!base) continue;
      const offset =
        evaluateMajorLineSegmentCurve(curve, segmentIndex, localT) +
        evaluateMajorLineWaves(waves, segmentIndex, localT);
      const u = axis === 'vertical' ? base.u + offset : base.u;
      const v = axis === 'vertical' ? base.v : base.v + offset;
      points.push(mapGridPoint(corners, u, v, warpPoints));
    }
  }
  return points;
}

export function getMajorLineSegments(
  corners: CompleteGridCorners,
  verticalMajorPositions: number[],
  horizontalMajorPositions: number[],
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
  verticalMajorCurves: readonly (readonly number[])[] = [],
  horizontalMajorCurves: readonly (readonly number[])[] = [],
  intersectionOffsets: readonly (readonly GridCoordinate[])[] = [],
  verticalMajorWaves: readonly (readonly MajorLineWavePoint[])[] = [],
  horizontalMajorWaves: readonly (readonly MajorLineWavePoint[])[] = [],
  boundaryOffsets: MajorLineBoundaryOffsets = DEFAULT_MAJOR_LINE_BOUNDARY_OFFSETS,
  boundaryWaves: MajorLineBoundaryWaves = DEFAULT_GRID_BOUNDARY_WAVES,
): MajorLineSegment[] {
  const segments: MajorLineSegment[] = [];

  verticalMajorPositions.forEach((position, lineIndex) => {
    if (position <= 0 || position >= 1) return;
    const curve = [...(verticalMajorCurves[lineIndex] ?? [])];
    segments.push({
      axis: 'vertical',
      lineIndex,
      position,
      curve,
      points: sampleMajorLineWithIntersections(
        corners,
        'vertical',
        lineIndex,
        position,
        curve,
        verticalMajorWaves[lineIndex] ?? [],
        verticalMajorPositions,
        horizontalMajorPositions,
        intersectionOffsets,
        boundaryOffsets,
        boundaryWaves,
        warpPoints,
      ),
    });
  });

  horizontalMajorPositions.forEach((position, lineIndex) => {
    if (position <= 0 || position >= 1) return;
    const curve = [...(horizontalMajorCurves[lineIndex] ?? [])];
    segments.push({
      axis: 'horizontal',
      lineIndex,
      position,
      curve,
      points: sampleMajorLineWithIntersections(
        corners,
        'horizontal',
        lineIndex,
        position,
        curve,
        horizontalMajorWaves[lineIndex] ?? [],
        verticalMajorPositions,
        horizontalMajorPositions,
        intersectionOffsets,
        boundaryOffsets,
        boundaryWaves,
        warpPoints,
      ),
    });
  });

  return segments;
}

export interface GridDisplacementGeometry {
  verticalMajorPositions: readonly number[];
  horizontalMajorPositions: readonly number[];
  verticalMajorCurves: readonly (readonly number[])[];
  horizontalMajorCurves: readonly (readonly number[])[];
  verticalMajorWaves: readonly (readonly MajorLineWavePoint[])[];
  horizontalMajorWaves: readonly (readonly MajorLineWavePoint[])[];
  majorLineIntersectionOffsets: readonly (readonly GridCoordinate[])[];
  majorLineBoundaryOffsets: MajorLineBoundaryOffsets;
  majorLineBoundaryWaves: MajorLineBoundaryWaves;
  warpPoints: readonly NormalizedPoint[];
}

export interface GridLineGeometry {
  verticalMajorCurves?: readonly (readonly number[])[];
  horizontalMajorCurves?: readonly (readonly number[])[];
  verticalMajorWaves?: readonly (readonly MajorLineWavePoint[])[];
  horizontalMajorWaves?: readonly (readonly MajorLineWavePoint[])[];
  intersectionOffsets?: readonly (readonly GridCoordinate[])[];
  boundaryOffsets?: MajorLineBoundaryOffsets;
  boundaryWaves?: MajorLineBoundaryWaves;
}

interface MajorSegmentLocation {
  segmentIndex: number;
  localT: number;
}

function locateMajorSegment(stations: readonly number[], coordinate: number): MajorSegmentLocation {
  const count = Math.max(1, stations.length - 1);
  if (coordinate <= 0) return { segmentIndex: 0, localT: 0 };
  if (coordinate >= 1) return { segmentIndex: count - 1, localT: 1 };
  for (let index = 0; index < count; index += 1) {
    const start = stations[index] ?? 0;
    const end = stations[index + 1] ?? 1;
    if (coordinate <= end) {
      const span = end - start;
      return {
        segmentIndex: index,
        localT: span <= 1e-12 ? 0 : (coordinate - start) / span,
      };
    }
  }
  return { segmentIndex: count - 1, localT: 1 };
}

function interpolateAnchorOffset(
  anchors: ReadonlyArray<{ position: number; offset: number }>,
  coordinate: number,
): number {
  if (anchors.length === 0) return 0;
  const clamped = Math.min(1, Math.max(0, coordinate));
  for (let index = 1; index < anchors.length; index += 1) {
    const start = anchors[index - 1];
    const end = anchors[index];
    if (!start || !end) continue;
    if (clamped > end.position) continue;
    const span = end.position - start.position;
    const ratio = span <= 1e-12 ? 0 : (clamped - start.position) / span;
    return start.offset + (end.offset - start.offset) * ratio;
  }
  return anchors.at(-1)?.offset ?? 0;
}

export function getMajorLineDisplacement(
  geometry: GridDisplacementGeometry,
  axis: GridAxis,
  lineIndex: number,
  linkCoordinate: number,
): number {
  const positions =
    axis === 'vertical' ? geometry.verticalMajorPositions : geometry.horizontalMajorPositions;
  const position = positions[lineIndex];
  if (position === undefined) return 0;
  const stations =
    axis === 'vertical'
      ? [0, ...geometry.horizontalMajorPositions, 1]
      : [0, ...geometry.verticalMajorPositions, 1];
  const location = locateMajorSegment(stations, linkCoordinate);
  const point = getMajorLineGridPoint(
    axis,
    lineIndex,
    location.segmentIndex,
    location.localT,
    geometry.verticalMajorPositions,
    geometry.horizontalMajorPositions,
    geometry.verticalMajorCurves,
    geometry.horizontalMajorCurves,
    geometry.verticalMajorWaves,
    geometry.horizontalMajorWaves,
    geometry.majorLineIntersectionOffsets,
    geometry.majorLineBoundaryOffsets,
    geometry.majorLineBoundaryWaves,
  );
  if (!point) return 0;
  return axis === 'vertical' ? point.u - position : point.v - position;
}

export function getBoundaryDisplacement(
  geometry: GridDisplacementGeometry,
  edge: GridBoundaryEdge,
  coordinate: number,
): number {
  const point = getGridBoundaryGridPoint(
    edge,
    coordinate,
    geometry.verticalMajorPositions,
    geometry.horizontalMajorPositions,
    geometry.majorLineBoundaryOffsets,
    geometry.majorLineBoundaryWaves,
  );
  if (edge === 'left') return point.u;
  if (edge === 'right') return point.u - 1;
  if (edge === 'top') return point.v;
  return point.v - 1;
}

// Smoothly interpolates the displacement of the frame and all thick lines so
// thin grid lines and the straightened image stay aligned with moved geometry.
export function mapDeformedGridPoint(
  geometry: GridDisplacementGeometry,
  corners: CompleteGridCorners,
  uAnchor: number,
  vAnchor: number,
  warpPoints: readonly NormalizedPoint[] = geometry.warpPoints,
): NormalizedPoint {
  const horizontalAnchors: Array<{ position: number; offset: number }> = [
    { position: 0, offset: getBoundaryDisplacement(geometry, 'left', vAnchor) },
  ];
  geometry.verticalMajorPositions.forEach((position, lineIndex) => {
    horizontalAnchors.push({
      position,
      offset: getMajorLineDisplacement(geometry, 'vertical', lineIndex, vAnchor),
    });
  });
  horizontalAnchors.push({
    position: 1,
    offset: getBoundaryDisplacement(geometry, 'right', vAnchor),
  });

  const verticalAnchors: Array<{ position: number; offset: number }> = [
    { position: 0, offset: getBoundaryDisplacement(geometry, 'top', uAnchor) },
  ];
  geometry.horizontalMajorPositions.forEach((position, lineIndex) => {
    verticalAnchors.push({
      position,
      offset: getMajorLineDisplacement(geometry, 'horizontal', lineIndex, uAnchor),
    });
  });
  verticalAnchors.push({
    position: 1,
    offset: getBoundaryDisplacement(geometry, 'bottom', uAnchor),
  });

  const u = uAnchor + interpolateAnchorOffset(horizontalAnchors, uAnchor);
  const v = vAnchor + interpolateAnchorOffset(verticalAnchors, vAnchor);
  return mapGridPoint(corners, u, v, warpPoints);
}

export function getGridLines(
  corners: CompleteGridCorners,
  rows: number,
  columns: number,
  warpPoints: readonly NormalizedPoint[] = DEFAULT_GRID_WARP_POINTS,
  verticalMajorPositions: readonly number[] = [],
  horizontalMajorPositions: readonly number[] = [],
  verticalMajorIndexes: readonly number[] = [],
  horizontalMajorIndexes: readonly number[] = [],
  lineGeometry: GridLineGeometry = {},
): GridLine[] {
  const verticalMajorCurves = lineGeometry.verticalMajorCurves ?? [];
  const horizontalMajorCurves = lineGeometry.horizontalMajorCurves ?? [];
  const verticalMajorWaves = lineGeometry.verticalMajorWaves ?? [];
  const horizontalMajorWaves = lineGeometry.horizontalMajorWaves ?? [];
  const intersectionOffsets = lineGeometry.intersectionOffsets ?? [];
  const boundaryOffsets = lineGeometry.boundaryOffsets ?? DEFAULT_MAJOR_LINE_BOUNDARY_OFFSETS;
  const boundaryWaves = lineGeometry.boundaryWaves ?? DEFAULT_GRID_BOUNDARY_WAVES;
  const displacementGeometry: GridDisplacementGeometry = {
    verticalMajorPositions,
    horizontalMajorPositions,
    verticalMajorCurves,
    horizontalMajorCurves,
    verticalMajorWaves,
    horizontalMajorWaves,
    majorLineIntersectionOffsets: intersectionOffsets,
    majorLineBoundaryOffsets: boundaryOffsets,
    majorLineBoundaryWaves: boundaryWaves,
    warpPoints,
  };
  const hasLineDeformation =
    [...verticalMajorCurves, ...horizontalMajorCurves].some((curve) =>
      curve.some((offset) => Math.abs(offset) > 1e-9),
    ) ||
    [...verticalMajorWaves, ...horizontalMajorWaves].some((lineWaves) =>
      lineWaves.some((wave) => Math.abs(wave.offset) > 1e-9),
    ) ||
    !isDefaultMajorLineIntersections(intersectionOffsets) ||
    !isDefaultMajorLineBoundaryOffsets(boundaryOffsets) ||
    !isDefaultMajorLineBoundaryWaves(boundaryWaves);
  const hasDeformation = hasLineDeformation || !isDefaultWarpPoints(warpPoints);
  const sampleLine = (axis: GridAxis, position: number): NormalizedPoint[] => {
    if (!hasDeformation) {
      return sampleGridLine(corners, axis, position, warpPoints);
    }
    const points: NormalizedPoint[] = [];
    for (let step = 0; step <= GRID_WARP_SAMPLE_SEGMENTS; step += 1) {
      const t = step / GRID_WARP_SAMPLE_SEGMENTS;
      points.push(
        axis === 'vertical'
          ? mapDeformedGridPoint(displacementGeometry, corners, position, t, warpPoints)
          : mapDeformedGridPoint(displacementGeometry, corners, t, position, warpPoints),
      );
    }
    return points;
  };

  const lines: GridLine[] = [];

  for (let column = 0; column <= columns; column += 1) {
    lines.push({
      points: sampleLine(
        'vertical',
        mapGridCellBoundaryToPosition(
          column,
          columns,
          verticalMajorPositions,
          verticalMajorIndexes,
        ),
      ),
      major: column === 0 || column === columns,
    });
  }

  for (let row = 0; row <= rows; row += 1) {
    lines.push({
      points: sampleLine(
        'horizontal',
        mapGridCellBoundaryToPosition(row, rows, horizontalMajorPositions, horizontalMajorIndexes),
      ),
      major: row === 0 || row === rows,
    });
  }

  return lines;
}
