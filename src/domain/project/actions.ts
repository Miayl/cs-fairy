import { type Draft, enablePatches, type Patch, produceWithPatches } from 'immer';
import {
  clampBoundaryWavePosition,
  clampMajorLinePosition,
  clampPoint,
  createDefaultMajorCurve,
  createDefaultMajorCurves,
  createDefaultMajorLineBoundaryOffsets,
  createDefaultMajorLineBoundaryWaves,
  createDefaultMajorLineIntersections,
  createDefaultMajorWaves,
  createDefaultWarpPoints,
  createImageGrid,
  evaluateMajorLineWaves,
  GRID_CORNERS,
  GRID_WARP_POINT_COUNT,
  type GridAxis,
  type GridBoundaryEdge,
  type GridCoordinate,
  type GridCornerId,
  getDefaultMajorLineIndexes,
  getDefaultMajorPositions,
  getInsertableMajorLinePosition,
  getMajorLineGridPoint,
  getMajorLineSideBasePoint,
  type ImageGrid,
  isDefaultMajorLineBoundaryOffsets,
  isDefaultMajorLineBoundaryWaves,
  isDefaultMajorLineIntersections,
  isDefaultWarpPoints,
  isMovableWarpPointIndex,
  MAJOR_LINE_CURVE_HANDLE_FRACTIONS,
  MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT,
  type MajorLineWavePoint,
  type NormalizedPoint,
  normalizeGridSize,
  normalizeMajorCurves,
  normalizeMajorLineBoundaryOffsets,
  normalizeMajorLineBoundaryWaves,
  normalizeMajorLineIndexes,
  normalizeMajorLineIntersections,
  normalizeMajorWaves,
} from '../gridding/model';
import { getFlossMergePlan } from './floss-matching';
import {
  getImageRotation,
  type ImageRotationDirection,
  rotateImageRotation,
  rotateNormalizedPoint,
} from './image-rotation';
import {
  createFloss,
  DEFAULT_STITCH_TYPE,
  type Floss,
  type FlossAssignment,
  type FlossBrandId,
  flossIdentityKey,
  type GridCellRef,
  gridCellBaseKey,
  gridCellKey,
  gridCellRefsConflict,
  type ImageKind,
  type ImageMarking,
  isCellPart,
  isStitchTypeId,
  type KeyFlossCandidate,
  type KeyFlossDiscard,
  normalizeFlossColor,
  normalizeFlossCount,
  normalizeFlossNumber,
  normalizeKeyFlossDiscardReason,
  normalizeOptionalFlossCount,
  normalizeProjectName,
  normalizeSymbolId,
  type ParkedFloss,
  type Project,
  type ProjectImage,
  type ProjectStep,
  resolveFlossBrand,
  type StitchTypeId,
  type XsdImagePosition,
} from './model';
import { countMarkedBaseCells, getLocalDateKey, recordMarkingActivityDelta } from './statistics';
import { normalizeXsdImagePositions, sameXsdImagePositions } from './xsd-layout';

enablePatches();

function normalizeCellRef(cell: GridCellRef, grid: ImageGrid | undefined): GridCellRef | null {
  if (
    !Number.isInteger(cell.row) ||
    !Number.isInteger(cell.column) ||
    cell.row < 0 ||
    cell.column < 0 ||
    (grid !== undefined && (cell.row >= grid.rows || cell.column >= grid.columns)) ||
    (cell.part !== undefined && !isCellPart(cell.part))
  ) {
    return null;
  }
  return cell.part
    ? { row: cell.row, column: cell.column, part: cell.part }
    : { row: cell.row, column: cell.column };
}

function normalizeCellRefs(
  cells: readonly GridCellRef[],
  grid: ImageGrid | undefined,
): GridCellRef[] {
  const result: GridCellRef[] = [];
  const seen = new Set<string>();
  for (const candidate of cells) {
    const cell = normalizeCellRef(candidate, grid);
    if (!cell) continue;
    const key = gridCellKey(cell);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cell);
  }
  return result;
}

function ensureMarking(draft: Draft<Project>, imageId: string): Draft<ImageMarking> | undefined {
  const image = draft.images.find((candidate) => candidate.id === imageId);
  if (image?.kind !== 'chart') return undefined;
  let marking = draft.markings.find((candidate) => candidate.imageId === imageId);
  if (!marking) {
    draft.markings.push({ imageId, cells: [] });
    marking = draft.markings[draft.markings.length - 1];
  }
  return marking;
}

function recordMarkingActivity(draft: Draft<Project>, date: string, delta: number): void {
  if (delta === 0) return;
  const current = Array.isArray(draft.markingActivity) ? draft.markingActivity : [];
  draft.markingActivity = recordMarkingActivityDelta(current, date, delta);
}

function removeInvalidParkedFlosses(draft: Draft<Project>): void {
  if (!Array.isArray(draft.parkedFlosses)) {
    draft.parkedFlosses = [];
    return;
  }
  draft.parkedFlosses = draft.parkedFlosses.filter((parked) => {
    const image = draft.images.find((candidate) => candidate.id === parked.imageId);
    if (image?.kind !== 'chart') return false;
    if (!draft.flosses.some((floss) => floss.id === parked.flossId)) return false;
    const grid = draft.grids.find((candidate) => candidate.imageId === parked.imageId);
    if (
      grid &&
      (parked.cell.row < 0 ||
        parked.cell.column < 0 ||
        parked.cell.row >= grid.rows ||
        parked.cell.column >= grid.columns)
    ) {
      return false;
    }
    const assignment = draft.assignments.find(
      (candidate) => candidate.imageId === parked.imageId && candidate.flossId === parked.flossId,
    );
    if (!assignment) return false;
    const parkedKey = gridCellBaseKey(parked.cell);
    return assignment.cells.some((cell) => gridCellBaseKey(cell) === parkedKey);
  });
}

function findNextParkingCell(
  draft: Draft<Project>,
  imageId: string,
  flossId: string,
  current: GridCellRef,
): GridCellRef | null {
  const assignment = draft.assignments.find(
    (candidate) => candidate.imageId === imageId && candidate.flossId === flossId,
  );
  if (!assignment) return null;
  const marking = draft.markings.find((candidate) => candidate.imageId === imageId);
  const markedBaseKeys = new Set((marking?.cells ?? []).map(gridCellBaseKey));
  const assignedBaseCells = new Map<string, GridCellRef>();
  for (const cell of assignment.cells) {
    const key = gridCellBaseKey(cell);
    if (!assignedBaseCells.has(key)) {
      assignedBaseCells.set(key, { row: cell.row, column: cell.column });
    }
  }
  const currentKey = gridCellBaseKey(current);
  return (
    [...assignedBaseCells.values()]
      .filter((cell) => {
        const key = gridCellBaseKey(cell);
        return key !== currentKey && !markedBaseKeys.has(key);
      })
      .sort((left, right) => left.row - right.row || left.column - right.column)
      .find(
        (cell) =>
          cell.row > current.row || (cell.row === current.row && cell.column > current.column),
      ) ?? null
  );
}

function advanceParkedFlosses(draft: Draft<Project>, imageId: string): void {
  if (!draft.parkingAutoAdvance || !draft.parkedFlosses?.length) return;
  const marking = draft.markings.find((candidate) => candidate.imageId === imageId);
  const markedBaseKeys = new Set((marking?.cells ?? []).map(gridCellBaseKey));
  let changed = false;
  const next: ParkedFloss[] = [];
  for (const parked of draft.parkedFlosses) {
    if (parked.imageId !== imageId || !markedBaseKeys.has(gridCellBaseKey(parked.cell))) {
      next.push(parked);
      continue;
    }
    changed = true;
    const nextCell = findNextParkingCell(draft, imageId, parked.flossId, parked.cell);
    if (nextCell) next.push({ ...parked, cell: nextCell });
  }
  if (changed) draft.parkedFlosses = next;
}

function removeConflictingCellRefs(
  assignments: Draft<FlossAssignment>[],
  imageId: string,
  incoming: GridCellRef,
  keepExactForFlossId?: string,
): void {
  const incomingKey = gridCellKey(incoming);
  for (const assignment of assignments) {
    if (assignment.imageId !== imageId) continue;
    const keepExact =
      keepExactForFlossId !== undefined && assignment.flossId === keepExactForFlossId;
    const conflicts = (candidate: GridCellRef): boolean => {
      if (!gridCellRefsConflict(candidate, incoming)) return false;
      return !(keepExact && gridCellKey(candidate) === incomingKey);
    };
    assignment.cells = assignment.cells.filter((candidate) => !conflicts(candidate));
    assignment.referenceCells = assignment.referenceCells.filter(
      (candidate) => !conflicts(candidate),
    );
    assignment.dismissedCandidates = assignment.dismissedCandidates.filter(
      (candidate) => !gridCellRefsConflict(candidate, incoming),
    );
  }
}

function ensureAssignment(
  draft: Draft<Project>,
  imageId: string,
  flossId: string,
): Draft<FlossAssignment> | undefined {
  let assignment = draft.assignments.find(
    (candidate) => candidate.imageId === imageId && candidate.flossId === flossId,
  );
  if (!assignment) {
    draft.assignments.push({
      imageId,
      flossId,
      cells: [],
      referenceCells: [],
      dismissedCandidates: [],
    });
    assignment = draft.assignments[draft.assignments.length - 1];
  }
  return assignment;
}

function resetAllMajorCurves(grid: Draft<ImageGrid>): void {
  grid.verticalMajorCurves = createDefaultMajorCurves(
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length + 1,
  );
  grid.horizontalMajorCurves = createDefaultMajorCurves(
    grid.horizontalMajorPositions.length,
    grid.verticalMajorPositions.length + 1,
  );
}

function resetAllMajorLineIntersections(grid: Draft<ImageGrid>): void {
  grid.majorLineIntersectionOffsets = createDefaultMajorLineIntersections(
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length,
  );
  resetAllMajorLineBoundaryOffsets(grid);
}

function resetAllMajorLineBoundaryOffsets(grid: Draft<ImageGrid>): void {
  grid.majorLineBoundaryOffsets = createDefaultMajorLineBoundaryOffsets(
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length,
  );
  grid.majorLineBoundaryWaves = createDefaultMajorLineBoundaryWaves();
}

function sameNumberArray(left: readonly number[] | undefined, right: readonly number[]): boolean {
  return (
    Array.isArray(left) &&
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function syncMajorLineIndexes(grid: Draft<ImageGrid>, axis: GridAxis): void {
  if (axis === 'vertical') {
    const indexes = normalizeMajorLineIndexes(
      grid.verticalMajorIndexes,
      grid.verticalMajorPositions,
      grid.columns,
    );
    if (!sameNumberArray(grid.verticalMajorIndexes, indexes)) {
      grid.verticalMajorIndexes = indexes;
    }
  } else {
    const indexes = normalizeMajorLineIndexes(
      grid.horizontalMajorIndexes,
      grid.horizontalMajorPositions,
      grid.rows,
    );
    if (!sameNumberArray(grid.horizontalMajorIndexes, indexes)) {
      grid.horizontalMajorIndexes = indexes;
    }
  }
}

function resetAllMajorWaves(grid: Draft<ImageGrid>): void {
  grid.verticalMajorWaves = createDefaultMajorWaves(grid.verticalMajorPositions.length);
  grid.horizontalMajorWaves = createDefaultMajorWaves(grid.horizontalMajorPositions.length);
}

function rotateGridGeometry(grid: Draft<ImageGrid>, direction: ImageRotationDirection): void {
  const rotation = direction === 'right' ? 90 : 270;
  for (const corner of GRID_CORNERS) {
    const point = grid.corners[corner];
    if (point) grid.corners[corner] = rotateNormalizedPoint(point, rotation);
  }
  if (!isDefaultWarpPoints(grid.warpPoints)) {
    grid.warpPoints = grid.warpPoints.map((point) => rotateNormalizedPoint(point, rotation));
  }
}

function resetIntersectionRow(grid: Draft<ImageGrid>, verticalLineIndex: number): void {
  grid.majorLineIntersectionOffsets[verticalLineIndex]?.forEach((point) => {
    point.u = 0;
    point.v = 0;
  });
}

function resetIntersectionColumn(grid: Draft<ImageGrid>, horizontalLineIndex: number): void {
  grid.majorLineIntersectionOffsets.forEach((row) => {
    const point = row[horizontalLineIndex];
    if (!point) return;
    point.u = 0;
    point.v = 0;
  });
}

function ensureGrid(draft: Draft<Project>, imageId: string): Draft<ImageGrid> | undefined {
  const image = draft.images.find((candidate) => candidate.id === imageId);
  if (image?.kind !== 'chart') return undefined;

  let grid = draft.grids.find((candidate) => candidate.imageId === imageId);
  if (!grid) {
    draft.grids.push(createImageGrid(imageId));
    grid = draft.grids[draft.grids.length - 1];
  }
  if (!Array.isArray(grid.verticalMajorPositions)) {
    grid.verticalMajorPositions = getDefaultMajorPositions(grid.columns);
  }
  if (!Array.isArray(grid.horizontalMajorPositions)) {
    grid.horizontalMajorPositions = getDefaultMajorPositions(grid.rows);
  }
  syncMajorLineIndexes(grid, 'vertical');
  syncMajorLineIndexes(grid, 'horizontal');
  if (!Array.isArray(grid.warpPoints) || grid.warpPoints.length !== GRID_WARP_POINT_COUNT) {
    grid.warpPoints = createDefaultWarpPoints();
  }
  if (typeof grid.straighteningEnabled !== 'boolean') {
    grid.straighteningEnabled = false;
  }
  grid.verticalMajorCurves = normalizeMajorCurves(
    grid.verticalMajorCurves,
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length + 1,
  );
  grid.horizontalMajorCurves = normalizeMajorCurves(
    grid.horizontalMajorCurves,
    grid.horizontalMajorPositions.length,
    grid.verticalMajorPositions.length + 1,
  );
  grid.verticalMajorWaves = normalizeMajorWaves(
    grid.verticalMajorWaves,
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length + 1,
  );
  grid.horizontalMajorWaves = normalizeMajorWaves(
    grid.horizontalMajorWaves,
    grid.horizontalMajorPositions.length,
    grid.verticalMajorPositions.length + 1,
  );
  grid.majorLineIntersectionOffsets = normalizeMajorLineIntersections(
    grid.majorLineIntersectionOffsets,
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length,
  );
  grid.majorLineBoundaryOffsets = normalizeMajorLineBoundaryOffsets(
    grid.majorLineBoundaryOffsets,
    grid.verticalMajorPositions.length,
    grid.horizontalMajorPositions.length,
  );
  grid.majorLineBoundaryWaves = normalizeMajorLineBoundaryWaves(grid.majorLineBoundaryWaves);
  return grid;
}

function getMajorLineAxis(grid: Draft<ImageGrid>, axis: GridAxis) {
  return axis === 'vertical'
    ? {
        positions: grid.verticalMajorPositions,
        curves: grid.verticalMajorCurves,
        waves: grid.verticalMajorWaves,
      }
    : {
        positions: grid.horizontalMajorPositions,
        curves: grid.horizontalMajorCurves,
        waves: grid.horizontalMajorWaves,
      };
}

export interface FlossChanges {
  stitchType?: StitchTypeId;
  count?: number;
  count2?: number | null;
  brand?: FlossBrandId;
  number?: string;
  number2?: string;
  symbolId?: string | null;
  symbolColor?: string | null;
}

export interface KeyFlossCandidateChanges {
  brand?: FlossBrandId;
  stitchType?: StitchTypeId;
  count?: number;
  count2?: number | null;
  number?: string;
  number2?: string;
}

export type ProjectAction =
  | { type: 'renameProject'; name: string }
  | { type: 'setActiveStep'; step: ProjectStep }
  | { type: 'addFloss'; floss: Floss }
  | { type: 'updateFloss'; flossId: string; changes: FlossChanges }
  | { type: 'removeFloss'; flossId: string }
  | {
      type: 'assignGridCells';
      imageId: string;
      flossId: string;
      cells: GridCellRef[];
      symbolIcon?: string;
      newFloss?: Floss;
    }
  | {
      type: 'unassignGridCells';
      imageId: string;
      flossId: string;
      cells: GridCellRef[];
    }
  | {
      type: 'dismissSymbolCandidates';
      imageId: string;
      flossId: string;
      cells: GridCellRef[];
    }
  | {
      type: 'resolveSymbolCandidates';
      imageId: string;
      flossId: string;
      acceptedCells: GridCellRef[];
      dismissedCells: GridCellRef[];
    }
  | { type: 'toggleMarkedCell'; imageId: string; cell: GridCellRef }
  | { type: 'markGridCells'; imageId: string; cells: GridCellRef[] }
  | { type: 'unmarkGridCells'; imageId: string; cells: GridCellRef[] }
  | { type: 'parkFloss'; imageId: string; flossId: string; cell: GridCellRef }
  | { type: 'unparkFloss'; imageId: string; flossId: string }
  | { type: 'setParkingAutoAdvance'; enabled: boolean }
  | { type: 'setSymbolThreshold'; threshold: number }
  | { type: 'setColoredCharts'; colored: boolean; manual?: boolean }
  | { type: 'resetColoredCharts'; colored: boolean }
  | { type: 'setXsdImagePositions'; positions: XsdImagePosition[] }
  | {
      type: 'setKeyFlossCandidates';
      keyImageId: string;
      candidates: KeyFlossCandidate[];
      discards?: KeyFlossDiscard[];
    }
  | {
      type: 'updateKeyFlossCandidate';
      candidateId: string;
      changes: KeyFlossCandidateChanges;
    }
  | { type: 'dismissKeyFlossCandidates'; candidateIds: string[] }
  | { type: 'removeDismissedKeyFlossCandidates'; candidateIds: string[] }
  | { type: 'acceptKeyFlossCandidates'; candidateIds: string[] }
  | {
      type: 'mergeKeyFlossCandidate';
      candidateId: string;
      flossId: string;
      includeSymbolIcon?: boolean;
    }
  | { type: 'addImage'; image: ProjectImage; detectedColoredCharts?: boolean }
  | { type: 'removeImage'; imageId: string }
  | { type: 'setImageKind'; imageId: string; kind: ImageKind }
  | {
      type: 'updateImageDetails';
      imageId: string;
      displayName?: string;
      description?: string;
    }
  | { type: 'moveImage'; imageId: string; toIndex: number }
  | { type: 'rotateImage'; imageId: string; direction: ImageRotationDirection }
  | { type: 'setGridCorner'; imageId: string; corner: GridCornerId; point: NormalizedPoint }
  | { type: 'resetGridCorners'; imageId: string }
  | { type: 'setGridSize'; imageId: string; rows?: number; columns?: number }
  | {
      type: 'moveGridMajorLine';
      imageId: string;
      axis: GridAxis;
      lineIndex: number;
      position: number;
    }
  | { type: 'addGridMajorLine'; imageId: string; axis: GridAxis; position: number }
  | { type: 'removeGridMajorLine'; imageId: string; axis: GridAxis; lineIndex: number }
  | {
      type: 'setGridMajorLineCurvePoint';
      imageId: string;
      axis: GridAxis;
      lineIndex: number;
      segmentIndex: number;
      handleIndex: number;
      offset: number;
    }
  | {
      type: 'addGridBoundaryWavePoint';
      imageId: string;
      edge: GridBoundaryEdge;
      position: number;
    }
  | {
      type: 'setGridBoundaryWavePoint';
      imageId: string;
      edge: GridBoundaryEdge;
      waveIndex: number;
      offset: number;
    }
  | {
      type: 'removeGridBoundaryWavePoint';
      imageId: string;
      edge: GridBoundaryEdge;
      waveIndex: number;
    }
  | {
      type: 'addGridMajorLineWavePoint';
      imageId: string;
      axis: GridAxis;
      lineIndex: number;
      segmentIndex: number;
      position: number;
    }
  | {
      type: 'setGridMajorLineWavePoint';
      imageId: string;
      axis: GridAxis;
      lineIndex: number;
      waveIndex: number;
      offset: number;
    }
  | {
      type: 'removeGridMajorLineWavePoint';
      imageId: string;
      axis: GridAxis;
      lineIndex: number;
      waveIndex: number;
    }
  | {
      type: 'setGridMajorLineBoundaryPoint';
      imageId: string;
      edge: 'top' | 'bottom' | 'left' | 'right';
      lineIndex: number;
      offset: GridCoordinate;
    }
  | {
      type: 'setGridMajorLineIntersection';
      imageId: string;
      verticalLineIndex: number;
      horizontalLineIndex: number;
      offset: GridCoordinate;
    }
  | {
      type: 'setGridWarpPoint';
      imageId: string;
      pointIndex: number;
      point: NormalizedPoint;
    }
  | { type: 'resetGridWarp'; imageId: string }
  | { type: 'setGridStraightening'; imageId: string; enabled: boolean };

export interface ProjectTransition {
  project: Project;
  patches: Patch[];
  inversePatches: Patch[];
}

export function applyProjectAction(
  draft: Draft<Project>,
  action: ProjectAction,
  dateKey: string = getLocalDateKey(),
): void {
  switch (action.type) {
    case 'renameProject': {
      const name = normalizeProjectName(action.name);
      if (name) {
        draft.name = name;
      }
      break;
    }
    case 'setActiveStep': {
      draft.activeStep = action.step;
      break;
    }
    case 'addFloss': {
      if (draft.flosses.some((floss) => floss.id === action.floss.id)) return;
      const key = flossIdentityKey(action.floss);
      if (draft.flosses.some((floss) => flossIdentityKey(floss) === key)) return;
      draft.flosses.push(action.floss);
      break;
    }
    case 'updateFloss': {
      const floss = draft.flosses.find((candidate) => candidate.id === action.flossId);
      if (!floss) return;

      if (action.changes.stitchType !== undefined) {
        floss.stitchType = action.changes.stitchType;
      }

      if (
        action.changes.count !== undefined &&
        Number.isInteger(action.changes.count) &&
        action.changes.count >= 1
      ) {
        floss.count = action.changes.count;
      }

      if ('count2' in action.changes) {
        const count2 = normalizeOptionalFlossCount(action.changes.count2);
        if (count2 === undefined) {
          delete floss.count2;
        } else {
          floss.count2 = count2;
        }
      }

      if (action.changes.brand !== undefined) {
        floss.brand = action.changes.brand;
      }

      if ('number' in action.changes) {
        const number = normalizeFlossNumber(action.changes.number);
        if (number === undefined) {
          delete floss.number;
        } else {
          floss.number = number;
        }
      }

      if ('number2' in action.changes) {
        const number2 = normalizeFlossNumber(action.changes.number2);
        if (number2 === undefined) {
          delete floss.number2;
        } else {
          floss.number2 = number2;
        }
      }

      if ('symbolId' in action.changes) {
        const symbolId = normalizeSymbolId(action.changes.symbolId);
        if (symbolId === undefined) {
          delete floss.symbolId;
        } else {
          floss.symbolId = symbolId;
          delete floss.symbolColor;
        }
      }

      if ('symbolColor' in action.changes) {
        const symbolColor = normalizeFlossColor(action.changes.symbolColor);
        if (symbolColor === undefined) {
          delete floss.symbolColor;
        } else {
          floss.symbolColor = symbolColor;
          delete floss.symbolId;
        }
      }
      break;
    }
    case 'removeFloss': {
      const index = draft.flosses.findIndex((floss) => floss.id === action.flossId);
      if (index >= 0) {
        draft.flosses.splice(index, 1);
      }
      draft.assignments = draft.assignments.filter(
        (assignment) => assignment.flossId !== action.flossId,
      );
      removeInvalidParkedFlosses(draft);
      break;
    }
    case 'assignGridCells': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (image?.kind !== 'chart') return;
      let flossId = action.flossId;
      if (action.newFloss) {
        const newFloss = action.newFloss;
        if (!draft.flosses.some((floss) => floss.id === newFloss.id)) {
          const newFlossKey = flossIdentityKey(newFloss);
          const existing = draft.flosses.find((floss) => flossIdentityKey(floss) === newFlossKey);
          if (existing) {
            flossId = existing.id;
          } else {
            draft.flosses.push(newFloss);
          }
        }
      }
      const floss = draft.flosses.find((candidate) => candidate.id === flossId);
      if (!floss) return;
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const validCells = normalizeCellRefs(action.cells, grid);
      if (validCells.length === 0) return;

      const target = ensureAssignment(draft, action.imageId, flossId);
      if (!target) return;

      if (action.symbolIcon && !floss.symbolIcon) {
        floss.symbolIcon = action.symbolIcon;
      }

      for (const cell of validCells) {
        const key = gridCellKey(cell);
        removeConflictingCellRefs(draft.assignments, action.imageId, cell, flossId);
        if (!target.cells.some((candidate) => gridCellKey(candidate) === key)) {
          target.cells.push(cell);
        }
        if (!target.referenceCells.some((candidate) => gridCellKey(candidate) === key)) {
          target.referenceCells.push(cell);
        }
      }
      removeInvalidParkedFlosses(draft);
      break;
    }
    case 'unassignGridCells': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (image?.kind !== 'chart') return;
      const floss = draft.flosses.find((candidate) => candidate.id === action.flossId);
      if (!floss) return;
      const assignment = draft.assignments.find(
        (candidate) => candidate.imageId === action.imageId && candidate.flossId === action.flossId,
      );
      if (!assignment) return;
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const validCells = normalizeCellRefs(action.cells, grid);
      const keysToRemove = new Set(validCells.map(gridCellKey));
      if (keysToRemove.size === 0) return;
      const previousCellCount = assignment.cells.length;
      const previousReferenceCount = assignment.referenceCells.length;
      const nextCells = assignment.cells.filter((cell) => !keysToRemove.has(gridCellKey(cell)));
      const nextReferenceCells = assignment.referenceCells.filter(
        (cell) => !keysToRemove.has(gridCellKey(cell)),
      );
      if (
        nextCells.length === previousCellCount &&
        nextReferenceCells.length === previousReferenceCount
      ) {
        return;
      }
      const removedKeys = new Set<string>();
      for (const cell of [...assignment.cells, ...assignment.referenceCells]) {
        const key = gridCellKey(cell);
        if (keysToRemove.has(key)) removedKeys.add(key);
      }
      assignment.cells = nextCells;
      assignment.referenceCells = nextReferenceCells;
      for (const cell of validCells) {
        const key = gridCellKey(cell);
        if (!removedKeys.has(key)) continue;
        if (!assignment.dismissedCandidates.some((candidate) => gridCellKey(candidate) === key)) {
          assignment.dismissedCandidates.push(cell);
        }
      }
      if (
        assignment.cells.length === 0 &&
        assignment.referenceCells.length === 0 &&
        assignment.dismissedCandidates.length === 0
      ) {
        draft.assignments = draft.assignments.filter((candidate) => candidate !== assignment);
      }
      removeInvalidParkedFlosses(draft);
      break;
    }
    case 'dismissSymbolCandidates': {
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      if (!grid) return;
      const floss = draft.flosses.find((candidate) => candidate.id === action.flossId);
      if (!floss) return;
      const validCells = normalizeCellRefs(action.cells, grid);
      if (validCells.length === 0) return;
      const assignment = ensureAssignment(draft, action.imageId, action.flossId);
      if (!assignment) return;
      for (const cell of validCells) {
        const key = gridCellKey(cell);
        if (assignment.cells.some((candidate) => gridCellRefsConflict(candidate, cell))) continue;
        if (!assignment.dismissedCandidates.some((candidate) => gridCellKey(candidate) === key)) {
          assignment.dismissedCandidates.push(cell);
        }
      }
      break;
    }
    case 'resolveSymbolCandidates': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (image?.kind !== 'chart') return;
      const floss = draft.flosses.find((candidate) => candidate.id === action.flossId);
      if (!floss) return;
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const acceptedCells = normalizeCellRefs(action.acceptedCells, grid);
      const dismissedCells = normalizeCellRefs(action.dismissedCells, grid);
      if (acceptedCells.length === 0 && dismissedCells.length === 0) return;

      const target = ensureAssignment(draft, action.imageId, action.flossId);
      if (!target) return;

      for (const cell of acceptedCells) {
        const key = gridCellKey(cell);
        removeConflictingCellRefs(draft.assignments, action.imageId, cell);
        if (!target.cells.some((candidate) => gridCellKey(candidate) === key)) {
          target.cells.push(cell);
        }
      }
      for (const cell of dismissedCells) {
        const key = gridCellKey(cell);
        if (target.cells.some((candidate) => gridCellRefsConflict(candidate, cell))) continue;
        if (!target.dismissedCandidates.some((candidate) => gridCellKey(candidate) === key)) {
          target.dismissedCandidates.push(cell);
        }
      }
      removeInvalidParkedFlosses(draft);
      break;
    }
    case 'toggleMarkedCell': {
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const normalized = normalizeCellRefs([action.cell], grid);
      const cell = normalized[0];
      if (!cell) return;
      const marking = ensureMarking(draft, action.imageId);
      if (!marking) return;
      const beforeCount = countMarkedBaseCells(marking.cells);
      const key = gridCellKey(cell);
      const index = marking.cells.findIndex((candidate) => gridCellKey(candidate) === key);
      let markedAdded = false;
      if (index >= 0) {
        marking.cells.splice(index, 1);
      } else {
        marking.cells = marking.cells.filter(
          (candidate) => gridCellKey(candidate) === key || !gridCellRefsConflict(candidate, cell),
        );
        marking.cells.push(cell);
        markedAdded = true;
      }
      const afterCount = countMarkedBaseCells(marking.cells);
      if (marking.cells.length === 0) {
        draft.markings = draft.markings.filter((candidate) => candidate.imageId !== action.imageId);
      }
      recordMarkingActivity(draft, dateKey, afterCount - beforeCount);
      if (markedAdded) advanceParkedFlosses(draft, action.imageId);
      break;
    }
    case 'markGridCells': {
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const cells = normalizeCellRefs(action.cells, grid);
      if (cells.length === 0) return;
      const existingImage = draft.images.find((image) => image.id === action.imageId);
      if (existingImage?.kind !== 'chart') return;
      let marking = draft.markings.find((candidate) => candidate.imageId === action.imageId);
      const existing = marking?.cells ?? [];
      const beforeCount = countMarkedBaseCells(existing);
      const existingKeys = new Set(existing.map((cell) => gridCellKey(cell)));
      const incoming = cells.map((cell) => ({
        cell,
        key: gridCellKey(cell),
        baseKey: gridCellBaseKey(cell),
      }));
      const newCells = incoming
        .filter((entry) => !existingKeys.has(entry.key))
        .map((entry) => entry.cell);
      const incomingByBase = new Map<string, typeof incoming>();
      for (const entry of incoming) {
        const group = incomingByBase.get(entry.baseKey);
        if (group) group.push(entry);
        else incomingByBase.set(entry.baseKey, [entry]);
      }
      const kept = existing.filter((existingCell) => {
        const group = incomingByBase.get(gridCellBaseKey(existingCell));
        if (!group) return true;
        const existingKey = gridCellKey(existingCell);
        return group.every(
          (entry) => existingKey === entry.key || !gridCellRefsConflict(existingCell, entry.cell),
        );
      });
      if (newCells.length === 0 && kept.length === existing.length) return;
      if (!marking) {
        draft.markings.push({ imageId: action.imageId, cells: [] });
        marking = draft.markings[draft.markings.length - 1];
        if (!marking) return;
      }
      marking.cells = [...kept, ...newCells];
      const afterCount = countMarkedBaseCells(marking.cells);
      recordMarkingActivity(draft, dateKey, afterCount - beforeCount);
      advanceParkedFlosses(draft, action.imageId);
      break;
    }
    case 'unmarkGridCells': {
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const cells = normalizeCellRefs(action.cells, grid);
      if (cells.length === 0) return;
      const marking = draft.markings.find((candidate) => candidate.imageId === action.imageId);
      if (!marking) return;
      const beforeCount = countMarkedBaseCells(marking.cells);
      const removeKeys = new Set(cells.map((cell) => gridCellKey(cell)));
      const removeBaseKeys = new Set(
        cells.filter((cell) => !cell.part).map((cell) => gridCellBaseKey(cell)),
      );
      marking.cells = marking.cells.filter((cell) => {
        if (removeKeys.has(gridCellKey(cell))) return false;
        return !removeBaseKeys.has(gridCellBaseKey(cell));
      });
      const afterCount = countMarkedBaseCells(marking.cells);
      if (marking.cells.length === 0) {
        draft.markings = draft.markings.filter((candidate) => candidate.imageId !== action.imageId);
      }
      recordMarkingActivity(draft, dateKey, afterCount - beforeCount);
      break;
    }
    case 'parkFloss': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (image?.kind !== 'chart') return;
      if (!draft.flosses.some((floss) => floss.id === action.flossId)) return;
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      const cell = normalizeCellRef({ row: action.cell.row, column: action.cell.column }, grid);
      if (!cell) return;
      const assignment = draft.assignments.find(
        (candidate) => candidate.imageId === action.imageId && candidate.flossId === action.flossId,
      );
      const cellKey = gridCellBaseKey(cell);
      if (!assignment?.cells.some((candidate) => gridCellBaseKey(candidate) === cellKey)) {
        return;
      }
      const marking = draft.markings.find((candidate) => candidate.imageId === action.imageId);
      if (marking?.cells.some((candidate) => gridCellBaseKey(candidate) === cellKey)) {
        return;
      }
      if (!Array.isArray(draft.parkedFlosses)) draft.parkedFlosses = [];
      const index = draft.parkedFlosses.findIndex(
        (candidate) => candidate.imageId === action.imageId && candidate.flossId === action.flossId,
      );
      if (index >= 0) {
        const existing = draft.parkedFlosses[index];
        if (existing && gridCellBaseKey(existing.cell) === cellKey) return;
        draft.parkedFlosses[index] = {
          imageId: action.imageId,
          flossId: action.flossId,
          cell,
        };
      } else {
        draft.parkedFlosses.push({
          imageId: action.imageId,
          flossId: action.flossId,
          cell,
        });
      }
      break;
    }
    case 'unparkFloss': {
      if (!Array.isArray(draft.parkedFlosses)) return;
      const index = draft.parkedFlosses.findIndex(
        (candidate) => candidate.imageId === action.imageId && candidate.flossId === action.flossId,
      );
      if (index < 0) return;
      draft.parkedFlosses.splice(index, 1);
      break;
    }
    case 'setParkingAutoAdvance': {
      if (draft.parkingAutoAdvance === action.enabled) return;
      draft.parkingAutoAdvance = action.enabled;
      break;
    }
    case 'setSymbolThreshold': {
      if (!Number.isFinite(action.threshold)) return;
      const threshold = Math.min(1, Math.max(0, action.threshold));
      if (threshold === draft.symbolThreshold) return;
      draft.symbolThreshold = threshold;
      break;
    }
    case 'setColoredCharts': {
      const manual = action.manual === true;
      if (!manual && draft.coloredChartsManual) return;
      if (draft.coloredCharts === action.colored && draft.coloredChartsManual === manual) return;
      draft.coloredCharts = action.colored;
      draft.coloredChartsManual = manual;
      break;
    }
    case 'resetColoredCharts': {
      const colored = action.colored === true;
      if (draft.coloredCharts === colored && !draft.coloredChartsManual) return;
      draft.coloredCharts = colored;
      draft.coloredChartsManual = false;
      break;
    }
    case 'setXsdImagePositions': {
      const positions = normalizeXsdImagePositions(action.positions, draft.images);
      if (sameXsdImagePositions(positions, draft.xsdImagePositions)) return;
      draft.xsdImagePositions = positions;
      break;
    }
    case 'setKeyFlossCandidates': {
      const image = draft.images.find((candidate) => candidate.id === action.keyImageId);
      if (image?.kind !== 'key') return;
      const dismissed = draft.keyFlossCandidates.filter(
        (candidate) => candidate.keyImageId === action.keyImageId && candidate.dismissed,
      );
      const dismissedIds = new Set(dismissed.map((candidate) => candidate.id));
      const incoming = new Map<string, KeyFlossCandidate>();
      for (const candidate of action.candidates) {
        if (!candidate.id || dismissedIds.has(candidate.id)) continue;
        const normalized: KeyFlossCandidate = {
          id: candidate.id,
          keyImageId: action.keyImageId,
          brand: resolveFlossBrand(candidate.brand),
          stitchType: isStitchTypeId(candidate.stitchType)
            ? candidate.stitchType
            : DEFAULT_STITCH_TYPE,
          count: normalizeFlossCount(candidate.count),
          dismissed: false,
        };
        const count2 = normalizeOptionalFlossCount(candidate.count2);
        if (count2 !== undefined) normalized.count2 = count2;
        const number = normalizeFlossNumber(candidate.number);
        if (number !== undefined) normalized.number = number;
        const number2 = normalizeFlossNumber(candidate.number2);
        if (number2 !== undefined) normalized.number2 = number2;
        if (candidate.symbolIcon) normalized.symbolIcon = candidate.symbolIcon;
        if (
          typeof candidate.ocrConfidence === 'number' &&
          Number.isFinite(candidate.ocrConfidence)
        ) {
          normalized.ocrConfidence = Math.min(1, Math.max(0, candidate.ocrConfidence));
        }
        incoming.set(candidate.id, normalized);
      }
      const nextCandidates = [...dismissed, ...incoming.values()];
      draft.keyFlossCandidates = draft.keyFlossCandidates.filter(
        (candidate) => candidate.keyImageId !== action.keyImageId,
      );
      draft.keyFlossCandidates.push(...nextCandidates);
      if (action.discards !== undefined) {
        const nextDiscards: KeyFlossDiscard[] = [];
        const seenIds = new Set<string>();
        for (const discard of action.discards) {
          if (!discard.id || seenIds.has(discard.id)) continue;
          if (discard.keyImageId !== action.keyImageId) continue;
          seenIds.add(discard.id);
          const normalized: KeyFlossDiscard = {
            id: discard.id,
            keyImageId: action.keyImageId,
            reason: normalizeKeyFlossDiscardReason(discard.reason),
          };
          if (discard.symbolIcon) normalized.symbolIcon = discard.symbolIcon;
          if (discard.previewImage) normalized.previewImage = discard.previewImage;
          nextDiscards.push(normalized);
        }
        draft.keyFlossDiscards = draft.keyFlossDiscards.filter(
          (discard) => discard.keyImageId !== action.keyImageId,
        );
        draft.keyFlossDiscards.push(...nextDiscards);
      }
      break;
    }
    case 'updateKeyFlossCandidate': {
      const candidate = draft.keyFlossCandidates.find(
        (entry) => entry.id === action.candidateId && !entry.dismissed,
      );
      if (!candidate) return;
      if (action.changes.brand !== undefined) {
        candidate.brand = resolveFlossBrand(action.changes.brand);
      }
      if (action.changes.stitchType !== undefined && isStitchTypeId(action.changes.stitchType)) {
        candidate.stitchType = action.changes.stitchType;
      }
      if (
        action.changes.count !== undefined &&
        Number.isInteger(action.changes.count) &&
        action.changes.count >= 1
      ) {
        candidate.count = action.changes.count;
      }
      if ('count2' in action.changes) {
        const count2 = normalizeOptionalFlossCount(action.changes.count2);
        if (count2 === undefined) {
          delete candidate.count2;
        } else {
          candidate.count2 = count2;
        }
      }
      if ('number' in action.changes) {
        const number = normalizeFlossNumber(action.changes.number);
        if (number === undefined) {
          delete candidate.number;
        } else {
          candidate.number = number;
        }
      }
      if ('number2' in action.changes) {
        const number2 = normalizeFlossNumber(action.changes.number2);
        if (number2 === undefined) {
          delete candidate.number2;
        } else {
          candidate.number2 = number2;
        }
      }
      break;
    }
    case 'dismissKeyFlossCandidates': {
      const ids = new Set(action.candidateIds);
      for (const candidate of draft.keyFlossCandidates) {
        if (ids.has(candidate.id) && !candidate.dismissed) candidate.dismissed = true;
      }
      break;
    }
    case 'removeDismissedKeyFlossCandidates': {
      const ids = new Set(action.candidateIds);
      if (ids.size === 0) return;
      // Removing a dismissed entry clears its suppression so a later rescan can
      // offer the same legend row as a candidate again.
      draft.keyFlossCandidates = draft.keyFlossCandidates.filter(
        (candidate) => !(candidate.dismissed && ids.has(candidate.id)),
      );
      break;
    }
    case 'acceptKeyFlossCandidates': {
      const ids = new Set(action.candidateIds);
      if (ids.size === 0) return;
      const accepted = draft.keyFlossCandidates.filter(
        (candidate) => !candidate.dismissed && ids.has(candidate.id),
      );
      if (accepted.length === 0) return;
      const existingKeys = new Set(draft.flosses.map((entry) => flossIdentityKey(entry)));
      for (const candidate of accepted) {
        const floss = createFloss({
          stitchType: candidate.stitchType,
          count: candidate.count,
          count2: candidate.count2,
          brand: candidate.brand,
          number: candidate.number,
          number2: candidate.number2,
          symbolIcon: candidate.symbolIcon,
        });
        const key = flossIdentityKey(floss);
        if (!existingKeys.has(key)) {
          draft.flosses.push(floss);
          existingKeys.add(key);
        }
      }
      draft.keyFlossCandidates = draft.keyFlossCandidates.filter(
        (candidate) => !(ids.has(candidate.id) && !candidate.dismissed),
      );
      break;
    }
    case 'mergeKeyFlossCandidate': {
      const index = draft.keyFlossCandidates.findIndex(
        (candidate) => candidate.id === action.candidateId && !candidate.dismissed,
      );
      if (index < 0) return;
      const candidate = draft.keyFlossCandidates[index];
      const floss = draft.flosses.find((entry) => entry.id === action.flossId);
      if (!candidate || !floss) return;
      const plan = getFlossMergePlan(floss, candidate);
      let changed = false;
      if (plan.number !== undefined && !floss.number) {
        floss.number = plan.number;
        changed = true;
      }
      if (plan.number2 !== undefined && !floss.number2) {
        floss.number2 = plan.number2;
        changed = true;
      }
      if (plan.brand !== undefined && resolveFlossBrand(floss.brand) !== plan.brand) {
        floss.brand = plan.brand;
        changed = true;
      }
      if (
        action.includeSymbolIcon &&
        candidate.symbolIcon &&
        floss.symbolIcon !== candidate.symbolIcon
      ) {
        floss.symbolIcon = candidate.symbolIcon;
        changed = true;
      }
      if (!changed) return;
      draft.keyFlossCandidates.splice(index, 1);
      break;
    }
    case 'addImage': {
      if (draft.images.some((image) => image.id === action.image.id)) return;
      draft.images.push(action.image);
      if (action.detectedColoredCharts && !draft.coloredChartsManual) {
        draft.coloredCharts = true;
      }
      break;
    }
    case 'removeImage': {
      const index = draft.images.findIndex((image) => image.id === action.imageId);
      if (index >= 0) {
        draft.images.splice(index, 1);
      }
      for (let gridIndex = draft.grids.length - 1; gridIndex >= 0; gridIndex -= 1) {
        if (draft.grids[gridIndex].imageId === action.imageId) {
          draft.grids.splice(gridIndex, 1);
        }
      }
      draft.assignments = draft.assignments.filter(
        (assignment) => assignment.imageId !== action.imageId,
      );
      draft.keyFlossCandidates = draft.keyFlossCandidates.filter(
        (candidate) => candidate.keyImageId !== action.imageId,
      );
      draft.keyFlossDiscards = draft.keyFlossDiscards.filter(
        (discard) => discard.keyImageId !== action.imageId,
      );
      draft.markings = draft.markings.filter((marking) => marking.imageId !== action.imageId);
      draft.xsdImagePositions = draft.xsdImagePositions.filter(
        (position) => position.imageId !== action.imageId,
      );
      removeInvalidParkedFlosses(draft);
      break;
    }
    case 'setImageKind': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (!image || image.kind === action.kind) return;
      image.kind = action.kind;
      if (action.kind !== 'key') {
        draft.keyFlossCandidates = draft.keyFlossCandidates.filter(
          (candidate) => candidate.keyImageId !== action.imageId,
        );
        draft.keyFlossDiscards = draft.keyFlossDiscards.filter(
          (discard) => discard.keyImageId !== action.imageId,
        );
      }
      if (action.kind !== 'chart') {
        draft.markings = draft.markings.filter((marking) => marking.imageId !== action.imageId);
        draft.xsdImagePositions = draft.xsdImagePositions.filter(
          (position) => position.imageId !== action.imageId,
        );
        removeInvalidParkedFlosses(draft);
      }
      break;
    }
    case 'updateImageDetails': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (!image) return;
      if (action.displayName !== undefined) {
        const displayName = action.displayName.trim();
        if (displayName) image.displayName = displayName;
        else delete image.displayName;
      }
      if (action.description !== undefined) {
        const description = action.description.trim();
        if (description) image.description = description;
        else delete image.description;
      }
      break;
    }
    case 'moveImage': {
      const fromIndex = draft.images.findIndex((image) => image.id === action.imageId);
      if (fromIndex < 0) return;

      const toIndex = Math.max(0, Math.min(action.toIndex, draft.images.length - 1));
      if (fromIndex === toIndex) return;

      const [image] = draft.images.splice(fromIndex, 1);
      draft.images.splice(toIndex, 0, image);
      break;
    }
    case 'rotateImage': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (!image) return;

      const currentRotation = getImageRotation(image);
      const nextRotation = rotateImageRotation(currentRotation, action.direction);
      if (nextRotation === currentRotation) return;
      if (nextRotation === 0) delete image.rotation;
      else image.rotation = nextRotation;

      // Keep existing grid geometry attached to the rotated image content.
      // Grid corners keep their labels so the rectified chart orientation and
      // cell assignments stay unchanged.
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      if (grid) rotateGridGeometry(grid, action.direction);
      break;
    }
    case 'setGridCorner': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      grid.corners[action.corner] = clampPoint(action.point);
      break;
    }
    case 'resetGridCorners': {
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      if (!grid || Object.keys(grid.corners).length === 0) return;
      grid.corners = {};
      grid.straighteningEnabled = false;
      break;
    }
    case 'setGridSize': {
      const rows = action.rows === undefined ? undefined : normalizeGridSize(action.rows);
      const columns = action.columns === undefined ? undefined : normalizeGridSize(action.columns);
      if (rows === undefined && columns === undefined) return;

      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      let sizeChanged = false;
      if (rows !== undefined && rows !== grid.rows) {
        grid.rows = rows;
        grid.horizontalMajorPositions = getDefaultMajorPositions(rows);
        grid.horizontalMajorIndexes = getDefaultMajorLineIndexes(rows);
        sizeChanged = true;
      }
      if (columns !== undefined && columns !== grid.columns) {
        grid.columns = columns;
        grid.verticalMajorPositions = getDefaultMajorPositions(columns);
        grid.verticalMajorIndexes = getDefaultMajorLineIndexes(columns);
        sizeChanged = true;
      }
      if (sizeChanged) {
        resetAllMajorCurves(grid);
        resetAllMajorWaves(grid);
        resetAllMajorLineIntersections(grid);
        for (const assignment of draft.assignments) {
          if (assignment.imageId !== action.imageId) continue;
          assignment.cells = assignment.cells.filter(
            (cell) => cell.row < grid.rows && cell.column < grid.columns,
          );
          assignment.referenceCells = assignment.referenceCells.filter(
            (cell) => cell.row < grid.rows && cell.column < grid.columns,
          );
          assignment.dismissedCandidates = assignment.dismissedCandidates.filter(
            (cell) => cell.row < grid.rows && cell.column < grid.columns,
          );
        }
        if (Array.isArray(draft.markings)) {
          for (const marking of draft.markings) {
            if (marking.imageId !== action.imageId) continue;
            marking.cells = marking.cells.filter(
              (cell) => cell.row < grid.rows && cell.column < grid.columns,
            );
          }
          draft.markings = draft.markings.filter(
            (marking) => marking.imageId !== action.imageId || marking.cells.length > 0,
          );
        }
        removeInvalidParkedFlosses(draft);
      }
      break;
    }
    case 'moveGridMajorLine': {
      if (!Number.isFinite(action.position)) return;
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const { positions } = getMajorLineAxis(grid, action.axis);
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length
      ) {
        return;
      }

      const position = clampMajorLinePosition(positions, action.lineIndex, action.position);
      if (position === positions[action.lineIndex]) return;
      positions[action.lineIndex] = position;
      syncMajorLineIndexes(grid, action.axis);
      if (action.axis === 'vertical') {
        grid.horizontalMajorCurves = createDefaultMajorCurves(
          grid.horizontalMajorPositions.length,
          grid.verticalMajorPositions.length + 1,
        );
        grid.horizontalMajorWaves = createDefaultMajorWaves(grid.horizontalMajorPositions.length);
        resetIntersectionRow(grid, action.lineIndex);
        grid.majorLineBoundaryOffsets.verticalTop[action.lineIndex] = { u: 0, v: 0 };
        grid.majorLineBoundaryOffsets.verticalBottom[action.lineIndex] = { u: 0, v: 0 };
      } else {
        grid.verticalMajorCurves = createDefaultMajorCurves(
          grid.verticalMajorPositions.length,
          grid.horizontalMajorPositions.length + 1,
        );
        grid.verticalMajorWaves = createDefaultMajorWaves(grid.verticalMajorPositions.length);
        resetIntersectionColumn(grid, action.lineIndex);
        grid.majorLineBoundaryOffsets.horizontalLeft[action.lineIndex] = { u: 0, v: 0 };
        grid.majorLineBoundaryOffsets.horizontalRight[action.lineIndex] = { u: 0, v: 0 };
      }
      break;
    }
    case 'addGridMajorLine': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const { positions, curves } = getMajorLineAxis(grid, action.axis);
      const position = getInsertableMajorLinePosition(positions, action.position);
      if (position === null) return;

      const segmentCount =
        action.axis === 'vertical'
          ? grid.horizontalMajorPositions.length + 1
          : grid.verticalMajorPositions.length + 1;
      const newCurve = createDefaultMajorCurve(segmentCount);
      const insertIndex = positions.findIndex((existing) => existing > position);
      const targetIndex = insertIndex === -1 ? positions.length : insertIndex;
      if (insertIndex === -1) {
        positions.push(position);
        curves.push(newCurve);
      } else {
        positions.splice(insertIndex, 0, position);
        curves.splice(insertIndex, 0, newCurve);
      }
      syncMajorLineIndexes(grid, action.axis);
      if (action.axis === 'vertical') {
        grid.horizontalMajorCurves = createDefaultMajorCurves(
          grid.horizontalMajorPositions.length,
          grid.verticalMajorPositions.length + 1,
        );
        grid.verticalMajorWaves.splice(targetIndex, 0, []);
        grid.majorLineBoundaryOffsets.verticalTop.splice(targetIndex, 0, { u: 0, v: 0 });
        grid.majorLineBoundaryOffsets.verticalBottom.splice(targetIndex, 0, { u: 0, v: 0 });
        grid.horizontalMajorWaves = createDefaultMajorWaves(grid.horizontalMajorPositions.length);
        const newRow = Array.from({ length: grid.horizontalMajorPositions.length }, () => ({
          u: 0,
          v: 0,
        }));
        grid.majorLineIntersectionOffsets.splice(targetIndex, 0, newRow);
      } else {
        grid.verticalMajorCurves = createDefaultMajorCurves(
          grid.verticalMajorPositions.length,
          grid.horizontalMajorPositions.length + 1,
        );
        grid.horizontalMajorWaves.splice(targetIndex, 0, []);
        grid.majorLineBoundaryOffsets.horizontalLeft.splice(targetIndex, 0, { u: 0, v: 0 });
        grid.majorLineBoundaryOffsets.horizontalRight.splice(targetIndex, 0, { u: 0, v: 0 });
        grid.verticalMajorWaves = createDefaultMajorWaves(grid.verticalMajorPositions.length);
        grid.majorLineIntersectionOffsets.forEach((row) => {
          row.splice(targetIndex, 0, { u: 0, v: 0 });
        });
      }
      break;
    }
    case 'removeGridMajorLine': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const { positions, curves } = getMajorLineAxis(grid, action.axis);
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length
      ) {
        return;
      }
      positions.splice(action.lineIndex, 1);
      curves.splice(action.lineIndex, 1);
      syncMajorLineIndexes(grid, action.axis);
      if (action.axis === 'vertical') {
        grid.horizontalMajorCurves = createDefaultMajorCurves(
          grid.horizontalMajorPositions.length,
          grid.verticalMajorPositions.length + 1,
        );
        grid.verticalMajorWaves.splice(action.lineIndex, 1);
        grid.majorLineBoundaryOffsets.verticalTop.splice(action.lineIndex, 1);
        grid.majorLineBoundaryOffsets.verticalBottom.splice(action.lineIndex, 1);
        grid.horizontalMajorWaves = createDefaultMajorWaves(grid.horizontalMajorPositions.length);
        grid.majorLineIntersectionOffsets.splice(action.lineIndex, 1);
      } else {
        grid.verticalMajorCurves = createDefaultMajorCurves(
          grid.verticalMajorPositions.length,
          grid.horizontalMajorPositions.length + 1,
        );
        grid.horizontalMajorWaves.splice(action.lineIndex, 1);
        grid.majorLineBoundaryOffsets.horizontalLeft.splice(action.lineIndex, 1);
        grid.majorLineBoundaryOffsets.horizontalRight.splice(action.lineIndex, 1);
        grid.verticalMajorWaves = createDefaultMajorWaves(grid.verticalMajorPositions.length);
        grid.majorLineIntersectionOffsets.forEach((row) => {
          row.splice(action.lineIndex, 1);
        });
      }
      break;
    }
    case 'setGridMajorLineCurvePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const { positions, curves } = getMajorLineAxis(grid, action.axis);
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length ||
        !Number.isInteger(action.segmentIndex) ||
        action.segmentIndex < 0 ||
        !Number.isInteger(action.handleIndex) ||
        action.handleIndex < 0 ||
        action.handleIndex >= MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT ||
        !Number.isFinite(action.offset)
      ) {
        return;
      }

      const curve = curves[action.lineIndex];
      const curveIndex =
        action.segmentIndex * MAJOR_LINE_CURVE_HANDLES_PER_SEGMENT + action.handleIndex;
      const basePoint = getMajorLineSideBasePoint(
        action.axis,
        action.lineIndex,
        action.segmentIndex,
        MAJOR_LINE_CURVE_HANDLE_FRACTIONS[action.handleIndex] ?? 0.5,
        grid.verticalMajorPositions,
        grid.horizontalMajorPositions,
        grid.majorLineIntersectionOffsets,
        grid.majorLineBoundaryOffsets,
        grid.majorLineBoundaryWaves,
      );
      if (!basePoint || !curve || curveIndex >= curve.length) return;

      const axisState = getMajorLineAxis(grid, action.axis);
      const waveOffset = evaluateMajorLineWaves(
        axisState.waves[action.lineIndex] ?? [],
        action.segmentIndex,
        MAJOR_LINE_CURVE_HANDLE_FRACTIONS[action.handleIndex] ?? 0.5,
      );
      const anchor = (action.axis === 'vertical' ? basePoint.u : basePoint.v) + waveOffset;
      const offset = Math.min(1 - anchor, Math.max(-anchor, action.offset));
      if (curve[curveIndex] === offset) return;
      curve[curveIndex] = offset;
      break;
    }
    case 'addGridBoundaryWavePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      const waves = grid.majorLineBoundaryWaves[action.edge];
      if (
        !waves ||
        !Number.isFinite(action.position) ||
        action.position <= 0 ||
        action.position >= 1
      ) {
        return;
      }
      waves.push({
        segmentIndex: 0,
        position: clampBoundaryWavePosition(
          action.edge,
          action.position,
          grid.verticalMajorPositions,
          grid.horizontalMajorPositions,
        ),
        offset: 0,
      });
      break;
    }
    case 'setGridBoundaryWavePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      const waves = grid.majorLineBoundaryWaves[action.edge];
      if (
        !waves ||
        !Number.isInteger(action.waveIndex) ||
        action.waveIndex < 0 ||
        !Number.isFinite(action.offset)
      ) {
        return;
      }
      const wave = waves[action.waveIndex];
      if (!wave) return;
      const offset = Math.min(1, Math.max(-1, action.offset));
      if (wave.offset === offset) return;
      wave.offset = offset;
      break;
    }
    case 'removeGridBoundaryWavePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      const waves = grid.majorLineBoundaryWaves[action.edge];
      if (
        !waves ||
        !Number.isInteger(action.waveIndex) ||
        action.waveIndex < 0 ||
        action.waveIndex >= waves.length
      ) {
        return;
      }
      waves.splice(action.waveIndex, 1);
      break;
    }
    case 'addGridMajorLineWavePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      const { positions, waves } = getMajorLineAxis(grid, action.axis);
      const segmentCount =
        action.axis === 'vertical'
          ? grid.horizontalMajorPositions.length + 1
          : grid.verticalMajorPositions.length + 1;
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length ||
        !Number.isInteger(action.segmentIndex) ||
        action.segmentIndex < 0 ||
        action.segmentIndex >= segmentCount ||
        !Number.isFinite(action.position) ||
        action.position <= 0 ||
        action.position >= 1
      ) {
        return;
      }
      const lineWaves = waves[action.lineIndex];
      if (!lineWaves) return;
      const wave: MajorLineWavePoint = {
        segmentIndex: action.segmentIndex,
        position: action.position,
        offset: 0,
      };
      lineWaves.push(wave);
      break;
    }
    case 'setGridMajorLineWavePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      const { positions, waves } = getMajorLineAxis(grid, action.axis);
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length ||
        !Number.isInteger(action.waveIndex) ||
        action.waveIndex < 0 ||
        !Number.isFinite(action.offset)
      ) {
        return;
      }
      const lineWaves = waves[action.lineIndex];
      const wave = lineWaves?.[action.waveIndex];
      if (!lineWaves || !wave) return;
      const currentPoint = getMajorLineGridPoint(
        action.axis,
        action.lineIndex,
        wave.segmentIndex,
        wave.position,
        grid.verticalMajorPositions,
        grid.horizontalMajorPositions,
        grid.verticalMajorCurves,
        grid.horizontalMajorCurves,
        grid.verticalMajorWaves,
        grid.horizontalMajorWaves,
        grid.majorLineIntersectionOffsets,
        grid.majorLineBoundaryOffsets,
        grid.majorLineBoundaryWaves,
      );
      if (!currentPoint) return;
      const currentAxis = action.axis === 'vertical' ? currentPoint.u : currentPoint.v;
      const anchor = currentAxis - wave.offset;
      const offset = Math.min(1 - anchor, Math.max(-anchor, action.offset));
      if (wave.offset === offset) return;
      wave.offset = offset;
      break;
    }
    case 'removeGridMajorLineWavePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      const { positions, waves } = getMajorLineAxis(grid, action.axis);
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length ||
        !Number.isInteger(action.waveIndex) ||
        action.waveIndex < 0
      ) {
        return;
      }
      const lineWaves = waves[action.lineIndex];
      if (!lineWaves || action.waveIndex >= lineWaves.length) return;
      lineWaves.splice(action.waveIndex, 1);
      break;
    }
    case 'setGridMajorLineBoundaryPoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      if (
        !action.offset ||
        !Number.isFinite(action.offset.u) ||
        !Number.isFinite(action.offset.v)
      ) {
        return;
      }

      if (action.edge === 'top' || action.edge === 'bottom') {
        if (
          !Number.isInteger(action.lineIndex) ||
          action.lineIndex < 0 ||
          action.lineIndex >= grid.verticalMajorPositions.length
        ) {
          return;
        }
        const target =
          action.edge === 'top'
            ? grid.majorLineBoundaryOffsets.verticalTop
            : grid.majorLineBoundaryOffsets.verticalBottom;
        const current = target[action.lineIndex];
        if (!current) return;
        const uOffset = Math.min(1, Math.max(-1, action.offset.u));
        const vOffset = Math.min(1, Math.max(-1, action.offset.v));
        const offset = { u: uOffset, v: vOffset };
        if (current.u === offset.u && current.v === offset.v) return;
        current.u = offset.u;
        current.v = offset.v;
        break;
      }

      if (action.edge === 'left' || action.edge === 'right') {
        if (
          !Number.isInteger(action.lineIndex) ||
          action.lineIndex < 0 ||
          action.lineIndex >= grid.horizontalMajorPositions.length
        ) {
          return;
        }
        const target =
          action.edge === 'left'
            ? grid.majorLineBoundaryOffsets.horizontalLeft
            : grid.majorLineBoundaryOffsets.horizontalRight;
        const current = target[action.lineIndex];
        if (!current) return;
        const uOffset = Math.min(1, Math.max(-1, action.offset.u));
        const vOffset = Math.min(1, Math.max(-1, action.offset.v));
        const offset = { u: uOffset, v: vOffset };
        if (current.u === offset.u && current.v === offset.v) return;
        current.u = offset.u;
        current.v = offset.v;
        break;
      }
      break;
    }
    case 'setGridMajorLineIntersection': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      if (
        !Number.isInteger(action.verticalLineIndex) ||
        action.verticalLineIndex < 0 ||
        action.verticalLineIndex >= grid.verticalMajorPositions.length ||
        !Number.isInteger(action.horizontalLineIndex) ||
        action.horizontalLineIndex < 0 ||
        action.horizontalLineIndex >= grid.horizontalMajorPositions.length ||
        !action.offset ||
        !Number.isFinite(action.offset.u) ||
        !Number.isFinite(action.offset.v)
      ) {
        return;
      }

      const verticalPosition = grid.verticalMajorPositions[action.verticalLineIndex];
      const horizontalPosition = grid.horizontalMajorPositions[action.horizontalLineIndex];
      const current =
        grid.majorLineIntersectionOffsets[action.verticalLineIndex]?.[action.horizontalLineIndex];
      if (verticalPosition === undefined || horizontalPosition === undefined || !current) return;

      const u = Math.min(1 - verticalPosition, Math.max(-verticalPosition, action.offset.u));
      const v = Math.min(1 - horizontalPosition, Math.max(-horizontalPosition, action.offset.v));
      if (current.u === u && current.v === v) return;
      current.u = u;
      current.v = v;
      break;
    }
    case 'setGridWarpPoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid || !isMovableWarpPointIndex(action.pointIndex)) return;
      const current = grid.warpPoints[action.pointIndex];
      if (!current) return;

      const point = clampPoint(action.point);
      if (point.x === current.x && point.y === current.y) return;
      grid.warpPoints[action.pointIndex] = point;
      break;
    }
    case 'resetGridWarp': {
      const grid = draft.grids.find((candidate) => candidate.imageId === action.imageId);
      if (!grid) return;
      const curvesAreDefault =
        Array.isArray(grid.verticalMajorCurves) &&
        Array.isArray(grid.horizontalMajorCurves) &&
        [...grid.verticalMajorCurves, ...grid.horizontalMajorCurves].every((curve) =>
          curve.every((offset) => Math.abs(offset) < 1e-9),
        );
      const intersectionsAreDefault =
        Array.isArray(grid.majorLineIntersectionOffsets) &&
        isDefaultMajorLineIntersections(grid.majorLineIntersectionOffsets);
      const boundariesAreDefault =
        !!grid.majorLineBoundaryOffsets &&
        isDefaultMajorLineBoundaryOffsets(grid.majorLineBoundaryOffsets);
      const boundaryWavesAreDefault =
        !!grid.majorLineBoundaryWaves &&
        isDefaultMajorLineBoundaryWaves(grid.majorLineBoundaryWaves);
      const wavesAreDefault =
        Array.isArray(grid.verticalMajorWaves) &&
        Array.isArray(grid.horizontalMajorWaves) &&
        [...grid.verticalMajorWaves, ...grid.horizontalMajorWaves].every(
          (lineWaves) => lineWaves.length === 0,
        );
      if (
        isDefaultWarpPoints(grid.warpPoints) &&
        curvesAreDefault &&
        intersectionsAreDefault &&
        boundariesAreDefault &&
        boundaryWavesAreDefault &&
        wavesAreDefault
      ) {
        return;
      }
      grid.warpPoints = createDefaultWarpPoints();
      resetAllMajorCurves(grid);
      resetAllMajorWaves(grid);
      resetAllMajorLineIntersections(grid);
      break;
    }
    case 'setGridStraightening': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;
      if (grid.straighteningEnabled === action.enabled) return;
      grid.straighteningEnabled = action.enabled;
      break;
    }
  }
}

export function transitionProject(
  project: Project,
  action: ProjectAction,
  now: Date = new Date(),
): ProjectTransition {
  const dateKey = getLocalDateKey(now);
  const [nextProject, patches, inversePatches] = produceWithPatches(project, (draft) => {
    applyProjectAction(draft, action, dateKey);
  });

  return {
    project: nextProject as Project,
    patches: patches as Patch[],
    inversePatches: inversePatches as Patch[],
  };
}
