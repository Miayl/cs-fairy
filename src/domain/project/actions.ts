import { type Draft, enablePatches, type Patch, produceWithPatches } from 'immer';
import {
  clampMajorLinePosition,
  clampPoint,
  createDefaultMajorCurve,
  createDefaultMajorCurves,
  createDefaultWarpPoints,
  createImageGrid,
  GRID_WARP_POINT_COUNT,
  type GridAxis,
  type GridCornerId,
  getDefaultMajorPositions,
  getInsertableMajorLinePosition,
  type ImageGrid,
  isDefaultWarpPoints,
  isMovableWarpPointIndex,
  type NormalizedPoint,
  normalizeGridSize,
} from '../gridding/model';
import {
  type Floss,
  type FlossBrandId,
  type ImageKind,
  normalizeFlossNumber,
  normalizeProjectName,
  type Project,
  type ProjectImage,
  type ProjectStep,
  type StitchTypeId,
} from './model';

enablePatches();

function normalizeMajorCurves(
  curves: readonly number[][] | undefined,
  lineCount: number,
  segmentCount: number,
): number[][] {
  if (
    Array.isArray(curves) &&
    curves.length === lineCount &&
    curves.every((curve) => Array.isArray(curve) && curve.length === segmentCount)
  ) {
    return curves as number[][];
  }

  if (lineCount === 0) return [];
  return Array.from({ length: lineCount }, (_, index) => {
    const existing = Array.isArray(curves) ? curves[index] : undefined;
    return Array.from({ length: segmentCount }, (_, segmentIndex) => {
      const value = Array.isArray(existing) ? existing[segmentIndex] : undefined;
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    });
  });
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
  if (!Array.isArray(grid.warpPoints) || grid.warpPoints.length !== GRID_WARP_POINT_COUNT) {
    grid.warpPoints = createDefaultWarpPoints();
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
  return grid;
}

export interface FlossChanges {
  stitchType?: StitchTypeId;
  brand?: FlossBrandId;
  number?: string;
}

export type ProjectAction =
  | { type: 'renameProject'; name: string }
  | { type: 'setActiveStep'; step: ProjectStep }
  | { type: 'addFloss'; floss: Floss }
  | { type: 'updateFloss'; flossId: string; changes: FlossChanges }
  | { type: 'removeFloss'; flossId: string }
  | { type: 'addImage'; image: ProjectImage }
  | { type: 'removeImage'; imageId: string }
  | { type: 'setImageKind'; imageId: string; kind: ImageKind }
  | { type: 'moveImage'; imageId: string; toIndex: number }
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
      offset: number;
    }
  | {
      type: 'setGridWarpPoint';
      imageId: string;
      pointIndex: number;
      point: NormalizedPoint;
    }
  | { type: 'resetGridWarp'; imageId: string };

export interface ProjectTransition {
  project: Project;
  patches: Patch[];
  inversePatches: Patch[];
}

export function applyProjectAction(draft: Draft<Project>, action: ProjectAction): void {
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
      draft.flosses.push(action.floss);
      break;
    }
    case 'updateFloss': {
      const floss = draft.flosses.find((candidate) => candidate.id === action.flossId);
      if (!floss) return;

      if (action.changes.stitchType !== undefined) {
        floss.stitchType = action.changes.stitchType;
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
      break;
    }
    case 'removeFloss': {
      const index = draft.flosses.findIndex((floss) => floss.id === action.flossId);
      if (index >= 0) {
        draft.flosses.splice(index, 1);
      }
      break;
    }
    case 'addImage': {
      if (draft.images.some((image) => image.id === action.image.id)) return;
      draft.images.push(action.image);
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
      break;
    }
    case 'setImageKind': {
      const image = draft.images.find((candidate) => candidate.id === action.imageId);
      if (!image || image.kind === action.kind) return;
      image.kind = action.kind;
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
        sizeChanged = true;
      }
      if (columns !== undefined && columns !== grid.columns) {
        grid.columns = columns;
        grid.verticalMajorPositions = getDefaultMajorPositions(columns);
        sizeChanged = true;
      }
      if (sizeChanged) resetAllMajorCurves(grid);
      break;
    }
    case 'moveGridMajorLine': {
      if (!Number.isFinite(action.position)) return;
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const positions =
        action.axis === 'vertical' ? grid.verticalMajorPositions : grid.horizontalMajorPositions;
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
      if (action.axis === 'vertical') {
        grid.horizontalMajorCurves = createDefaultMajorCurves(
          grid.horizontalMajorPositions.length,
          grid.verticalMajorPositions.length + 1,
        );
      } else {
        grid.verticalMajorCurves = createDefaultMajorCurves(
          grid.verticalMajorPositions.length,
          grid.horizontalMajorPositions.length + 1,
        );
      }
      break;
    }
    case 'addGridMajorLine': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const positions =
        action.axis === 'vertical' ? grid.verticalMajorPositions : grid.horizontalMajorPositions;
      const position = getInsertableMajorLinePosition(positions, action.position);
      if (position === null) return;

      const curves =
        action.axis === 'vertical' ? grid.verticalMajorCurves : grid.horizontalMajorCurves;
      const segmentCount =
        action.axis === 'vertical'
          ? grid.horizontalMajorPositions.length + 1
          : grid.verticalMajorPositions.length + 1;
      const newCurve = createDefaultMajorCurve(segmentCount);
      const insertIndex = positions.findIndex((existing) => existing > position);
      if (insertIndex === -1) {
        positions.push(position);
        curves.push(newCurve);
      } else {
        positions.splice(insertIndex, 0, position);
        curves.splice(insertIndex, 0, newCurve);
      }
      if (action.axis === 'vertical') {
        grid.horizontalMajorCurves = createDefaultMajorCurves(
          grid.horizontalMajorPositions.length,
          grid.verticalMajorPositions.length + 1,
        );
      } else {
        grid.verticalMajorCurves = createDefaultMajorCurves(
          grid.verticalMajorPositions.length,
          grid.horizontalMajorPositions.length + 1,
        );
      }
      break;
    }
    case 'removeGridMajorLine': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const positions =
        action.axis === 'vertical' ? grid.verticalMajorPositions : grid.horizontalMajorPositions;
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length
      ) {
        return;
      }
      const curves =
        action.axis === 'vertical' ? grid.verticalMajorCurves : grid.horizontalMajorCurves;
      positions.splice(action.lineIndex, 1);
      curves.splice(action.lineIndex, 1);
      if (action.axis === 'vertical') {
        grid.horizontalMajorCurves = createDefaultMajorCurves(
          grid.horizontalMajorPositions.length,
          grid.verticalMajorPositions.length + 1,
        );
      } else {
        grid.verticalMajorCurves = createDefaultMajorCurves(
          grid.verticalMajorPositions.length,
          grid.horizontalMajorPositions.length + 1,
        );
      }
      break;
    }
    case 'setGridMajorLineCurvePoint': {
      const grid = ensureGrid(draft, action.imageId);
      if (!grid) return;

      const positions =
        action.axis === 'vertical' ? grid.verticalMajorPositions : grid.horizontalMajorPositions;
      const curves =
        action.axis === 'vertical' ? grid.verticalMajorCurves : grid.horizontalMajorCurves;
      if (
        !Number.isInteger(action.lineIndex) ||
        action.lineIndex < 0 ||
        action.lineIndex >= positions.length ||
        !Number.isInteger(action.segmentIndex) ||
        action.segmentIndex < 0 ||
        !Number.isFinite(action.offset)
      ) {
        return;
      }

      const position = positions[action.lineIndex];
      const curve = curves[action.lineIndex];
      if (position === undefined || !curve || action.segmentIndex >= curve.length) return;

      const offset = Math.min(1 - position, Math.max(-position, action.offset));
      if (curve[action.segmentIndex] === offset) return;
      curve[action.segmentIndex] = offset;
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
      if (isDefaultWarpPoints(grid.warpPoints) && curvesAreDefault) return;
      grid.warpPoints = createDefaultWarpPoints();
      resetAllMajorCurves(grid);
      break;
    }
  }
}

export function transitionProject(project: Project, action: ProjectAction): ProjectTransition {
  const [nextProject, patches, inversePatches] = produceWithPatches(project, (draft) => {
    applyProjectAction(draft, action);
  });

  return {
    project: nextProject as Project,
    patches: patches as Patch[],
    inversePatches: inversePatches as Patch[],
  };
}
