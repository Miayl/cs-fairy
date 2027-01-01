import {
  createDefaultWarpPoints,
  GRID_WARP_POINT_COUNT,
  type GridCoordinate,
  type GridCorners,
  type GridWarpPoints,
  getDefaultMajorPositions,
  type ImageGrid,
  MAX_GRID_SIZE,
  type MajorLineBoundaryOffsets,
  type MajorLineBoundaryWaves,
  type MajorLineWavePoint,
  MIN_GRID_SIZE,
  normalizeMajorCurves,
  normalizeMajorLineBoundaryOffsets,
  normalizeMajorLineBoundaryWaves,
  normalizeMajorLineIndexes,
  normalizeMajorLineIntersections,
  normalizeMajorWaves,
} from '../../domain/gridding/model';
import { isImageRotation } from '../../domain/project/image-rotation';
import {
  DEFAULT_STITCH_TYPE,
  DEFAULT_SYMBOL_THRESHOLD,
  type Floss,
  type FlossAssignment,
  type GridCellRef,
  gridCellBaseKey,
  gridCellKey,
  gridCellRefsConflict,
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
  type ParkedFloss,
  type Project,
  type ProjectImage,
  resolveFlossBrand,
} from '../../domain/project/model';
import { normalizeMarkingActivity } from '../../domain/project/statistics';
import { normalizeXsdImagePositions, sameXsdImagePositions } from '../../domain/project/xsd-layout';
import { normalizeImageMimeType } from '../images/image-mime';
import { sanitizeInlineIconDataUrl } from '../security/validation';
import { getStitchSymbolByCharacter, normalizeStitchSymbolId } from '../symbols/stitch-symbols';

type StoredProject = Project & {
  threads?: Floss[];
  assignments?: FlossAssignment[];
  keyFlossCandidates?: KeyFlossCandidate[];
  keyFlossDiscards?: KeyFlossDiscard[];
  symbolThreshold?: number;
  coloredCharts?: boolean;
  coloredChartsManual?: boolean;
};
type StoredGrid = {
  imageId: string;
  corners: GridCorners;
  rows: number;
  columns: number;
  verticalMajorPositions?: number[];
  horizontalMajorPositions?: number[];
  verticalMajorIndexes?: number[];
  horizontalMajorIndexes?: number[];
  verticalMajorLines?: number[];
  horizontalMajorLines?: number[];
  verticalMajorCurves?: number[][];
  horizontalMajorCurves?: number[][];
  verticalMajorWaves?: MajorLineWavePoint[][];
  horizontalMajorWaves?: MajorLineWavePoint[][];
  majorLineIntersectionOffsets?: GridCoordinate[][];
  majorLineBoundaryOffsets?: MajorLineBoundaryOffsets;
  majorLineBoundaryWaves?: MajorLineBoundaryWaves;
  warpPoints?: GridWarpPoints;
  straighteningEnabled?: boolean;
};

// Older versions stored integer cell indices; current versions store normalized
// positions between 0 and 1.
function normalizeMajorPositions(
  positions: number[] | undefined,
  legacyPositions: number[] | undefined,
  total: number,
): number[] {
  if (Array.isArray(positions)) return positions;
  if (Array.isArray(legacyPositions)) {
    return legacyPositions
      .filter((position) => Number.isFinite(position) && position > 0 && position < total)
      .map((position) => position / total);
  }
  return getDefaultMajorPositions(total);
}

function sameNumberArray(left: readonly number[] | undefined, right: readonly number[]): boolean {
  return (
    Array.isArray(left) &&
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function normalizeGrid(grid: StoredGrid): ImageGrid {
  const verticalMajorPositions = normalizeMajorPositions(
    grid.verticalMajorPositions,
    grid.verticalMajorLines,
    grid.columns,
  );
  const horizontalMajorPositions = normalizeMajorPositions(
    grid.horizontalMajorPositions,
    grid.horizontalMajorLines,
    grid.rows,
  );

  const normalizedVerticalMajorIndexes = normalizeMajorLineIndexes(
    grid.verticalMajorIndexes,
    verticalMajorPositions,
    grid.columns,
  );
  const normalizedHorizontalMajorIndexes = normalizeMajorLineIndexes(
    grid.horizontalMajorIndexes,
    horizontalMajorPositions,
    grid.rows,
  );
  const verticalMajorIndexes = sameNumberArray(
    grid.verticalMajorIndexes,
    normalizedVerticalMajorIndexes,
  )
    ? (grid.verticalMajorIndexes as number[])
    : normalizedVerticalMajorIndexes;
  const horizontalMajorIndexes = sameNumberArray(
    grid.horizontalMajorIndexes,
    normalizedHorizontalMajorIndexes,
  )
    ? (grid.horizontalMajorIndexes as number[])
    : normalizedHorizontalMajorIndexes;
  const warpPoints =
    Array.isArray(grid.warpPoints) && grid.warpPoints.length === GRID_WARP_POINT_COUNT
      ? grid.warpPoints
      : createDefaultWarpPoints();
  const verticalMajorCurves = normalizeMajorCurves(
    grid.verticalMajorCurves,
    verticalMajorPositions.length,
    horizontalMajorPositions.length + 1,
  );
  const horizontalMajorCurves = normalizeMajorCurves(
    grid.horizontalMajorCurves,
    horizontalMajorPositions.length,
    verticalMajorPositions.length + 1,
  );
  const verticalMajorWaves = normalizeMajorWaves(
    grid.verticalMajorWaves,
    verticalMajorPositions.length,
    horizontalMajorPositions.length + 1,
  );
  const horizontalMajorWaves = normalizeMajorWaves(
    grid.horizontalMajorWaves,
    horizontalMajorPositions.length,
    verticalMajorPositions.length + 1,
  );
  const majorLineIntersectionOffsets = normalizeMajorLineIntersections(
    grid.majorLineIntersectionOffsets,
    verticalMajorPositions.length,
    horizontalMajorPositions.length,
  );
  const majorLineBoundaryOffsets = normalizeMajorLineBoundaryOffsets(
    grid.majorLineBoundaryOffsets,
    verticalMajorPositions.length,
    horizontalMajorPositions.length,
  );
  const majorLineBoundaryWaves = normalizeMajorLineBoundaryWaves(grid.majorLineBoundaryWaves);
  const straighteningEnabled = grid.straighteningEnabled === true;

  const normalized: ImageGrid = {
    imageId: grid.imageId,
    corners: grid.corners,
    rows: grid.rows,
    columns: grid.columns,
    verticalMajorPositions,
    horizontalMajorPositions,
    verticalMajorIndexes,
    horizontalMajorIndexes,
    verticalMajorCurves,
    horizontalMajorCurves,
    verticalMajorWaves,
    horizontalMajorWaves,
    majorLineIntersectionOffsets,
    majorLineBoundaryOffsets,
    majorLineBoundaryWaves,
    warpPoints,
    straighteningEnabled,
  };
  if (
    !('verticalMajorLines' in grid) &&
    !('horizontalMajorLines' in grid) &&
    normalized.imageId === grid.imageId &&
    normalized.corners === grid.corners &&
    normalized.rows === grid.rows &&
    normalized.columns === grid.columns &&
    normalized.verticalMajorPositions === grid.verticalMajorPositions &&
    normalized.horizontalMajorPositions === grid.horizontalMajorPositions &&
    normalized.verticalMajorIndexes === grid.verticalMajorIndexes &&
    normalized.horizontalMajorIndexes === grid.horizontalMajorIndexes &&
    normalized.verticalMajorCurves === grid.verticalMajorCurves &&
    normalized.horizontalMajorCurves === grid.horizontalMajorCurves &&
    normalized.verticalMajorWaves === grid.verticalMajorWaves &&
    normalized.horizontalMajorWaves === grid.horizontalMajorWaves &&
    normalized.majorLineIntersectionOffsets === grid.majorLineIntersectionOffsets &&
    normalized.majorLineBoundaryOffsets === grid.majorLineBoundaryOffsets &&
    normalized.majorLineBoundaryWaves === grid.majorLineBoundaryWaves &&
    normalized.warpPoints === grid.warpPoints &&
    normalized.straighteningEnabled === grid.straighteningEnabled
  ) {
    return grid as ImageGrid;
  }
  return normalized;
}

function isValidGridCell(value: unknown): value is GridCellRef {
  if (typeof value !== 'object' || value === null) return false;
  const cell = value as Partial<GridCellRef>;
  return (
    Number.isInteger(cell.row) &&
    Number.isInteger(cell.column) &&
    (cell.row ?? -1) >= 0 &&
    (cell.column ?? -1) >= 0 &&
    (cell.part === undefined || isCellPart(cell.part))
  );
}

function normalizeCellList(value: unknown): GridCellRef[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: GridCellRef[] = [];
  for (const candidate of value) {
    if (!isValidGridCell(candidate)) continue;
    const cell: GridCellRef = candidate.part
      ? { row: candidate.row, column: candidate.column, part: candidate.part }
      : { row: candidate.row, column: candidate.column };
    const key = gridCellKey(cell);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cell);
  }
  return result;
}

function normalizeAssignments(value: unknown): FlossAssignment[] {
  if (!Array.isArray(value)) return [];
  const valid = value.every((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) return false;
    const assignment = candidate as Partial<FlossAssignment>;
    return (
      typeof assignment.imageId === 'string' &&
      assignment.imageId.length > 0 &&
      typeof assignment.flossId === 'string' &&
      assignment.flossId.length > 0 &&
      Array.isArray(assignment.cells) &&
      assignment.cells.every(isValidGridCell) &&
      Array.isArray(assignment.referenceCells) &&
      assignment.referenceCells.every(isValidGridCell) &&
      Array.isArray(assignment.dismissedCandidates) &&
      assignment.dismissedCandidates.every(isValidGridCell)
    );
  });
  if (valid) return value as FlossAssignment[];
  const result: FlossAssignment[] = [];
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const assignment = candidate as Partial<FlossAssignment>;
    if (
      typeof assignment.imageId !== 'string' ||
      assignment.imageId.length === 0 ||
      typeof assignment.flossId !== 'string' ||
      assignment.flossId.length === 0
    ) {
      continue;
    }
    const cells = normalizeCellList(assignment.cells);
    const firstCell = cells[0];
    // Projects from before per-cell recognition have no referenceCells; the
    // first assigned cell was their recognition reference.
    const referenceCells = Array.isArray(assignment.referenceCells)
      ? normalizeCellList(assignment.referenceCells)
      : firstCell
        ? [
            firstCell.part
              ? { row: firstCell.row, column: firstCell.column, part: firstCell.part }
              : { row: firstCell.row, column: firstCell.column },
          ]
        : [];
    result.push({
      imageId: assignment.imageId,
      flossId: assignment.flossId,
      cells,
      referenceCells,
      dismissedCandidates: normalizeCellList(assignment.dismissedCandidates),
    });
  }
  return result;
}

function normalizeMarkedCellList(value: unknown): GridCellRef[] | null {
  if (!Array.isArray(value)) return null;
  const result: GridCellRef[] = [];
  const byBase = new Map<string, GridCellRef | GridCellRef[]>();
  let changed = false;
  for (const candidate of value) {
    if (!isValidGridCell(candidate)) {
      changed = true;
      continue;
    }
    const baseKey = gridCellBaseKey(candidate);
    const existing = byBase.get(baseKey);
    if (existing) {
      if (Array.isArray(existing)) {
        if (existing.some((cell) => gridCellRefsConflict(cell, candidate))) {
          changed = true;
          continue;
        }
        existing.push(candidate);
      } else {
        if (gridCellRefsConflict(existing, candidate)) {
          changed = true;
          continue;
        }
        byBase.set(baseKey, [existing, candidate]);
      }
    } else {
      byBase.set(baseKey, candidate);
    }
    result.push(candidate);
  }
  if (!changed) return value as GridCellRef[];
  return result.map((cell) =>
    cell.part
      ? { row: cell.row, column: cell.column, part: cell.part }
      : { row: cell.row, column: cell.column },
  );
}

function normalizeMarkings(value: unknown): ImageMarking[] {
  if (!Array.isArray(value)) return [];
  const seenImages = new Set<string>();
  const result: ImageMarking[] = [];
  let changed = false;
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null) {
      changed = true;
      continue;
    }
    const entry = candidate as Partial<ImageMarking>;
    if (typeof entry.imageId !== 'string' || entry.imageId.length === 0) {
      changed = true;
      continue;
    }
    const cells = normalizeMarkedCellList(entry.cells);
    if (!cells || cells.length === 0 || seenImages.has(entry.imageId)) {
      changed = true;
      continue;
    }
    seenImages.add(entry.imageId);
    if (cells !== entry.cells) {
      changed = true;
      result.push({ imageId: entry.imageId, cells });
    } else {
      result.push(candidate as ImageMarking);
    }
  }
  return changed ? result : (value as ImageMarking[]);
}

function normalizeParkedFlosses(
  value: unknown,
  images: readonly ProjectImage[],
  flosses: readonly Floss[],
  grids: readonly ImageGrid[],
  assignments: readonly FlossAssignment[],
): ParkedFloss[] {
  if (!Array.isArray(value)) return [];
  const chartImages = new Set(
    images.filter((image) => image.kind === 'chart').map((image) => image.id),
  );
  const flossIds = new Set(flosses.map((floss) => floss.id));
  const gridsByImage = new Map(grids.map((grid) => [grid.imageId, grid]));
  const result: ParkedFloss[] = [];
  const seen = new Set<string>();
  let changed = false;
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null) {
      changed = true;
      continue;
    }
    const entry = candidate as Partial<ParkedFloss>;
    if (
      typeof entry.imageId !== 'string' ||
      entry.imageId.length === 0 ||
      typeof entry.flossId !== 'string' ||
      entry.flossId.length === 0 ||
      typeof entry.cell !== 'object' ||
      entry.cell === null ||
      !Number.isInteger(entry.cell.row) ||
      !Number.isInteger(entry.cell.column) ||
      entry.cell.row < 0 ||
      entry.cell.column < 0
    ) {
      changed = true;
      continue;
    }
    if (!chartImages.has(entry.imageId) || !flossIds.has(entry.flossId)) {
      changed = true;
      continue;
    }
    const cell: GridCellRef = { row: entry.cell.row, column: entry.cell.column };
    if (entry.cell.part !== undefined) changed = true;
    const grid = gridsByImage.get(entry.imageId);
    if (grid && (cell.row >= grid.rows || cell.column >= grid.columns)) {
      changed = true;
      continue;
    }
    const baseKey = gridCellBaseKey(cell);
    const assignment = assignments.find(
      (candidateAssignment) =>
        candidateAssignment.imageId === entry.imageId &&
        candidateAssignment.flossId === entry.flossId,
    );
    if (!assignment?.cells.some((assigned) => gridCellBaseKey(assigned) === baseKey)) {
      changed = true;
      continue;
    }
    const key = `${entry.imageId}:${entry.flossId}`;
    if (seen.has(key)) {
      changed = true;
      continue;
    }
    seen.add(key);
    result.push({ imageId: entry.imageId, flossId: entry.flossId, cell });
  }
  return changed ? result : (value as ParkedFloss[]);
}

function normalizeKeyFlossCandidates(value: unknown): KeyFlossCandidate[] {
  if (!Array.isArray(value)) return [];
  const fastIds = new Set<string>();
  const valid = value.every((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) return false;
    const entry = candidate as Partial<KeyFlossCandidate>;
    if (typeof entry.id !== 'string' || entry.id.length === 0 || fastIds.has(entry.id)) {
      return false;
    }
    fastIds.add(entry.id);
    const normalizedNumber =
      entry.number === undefined ? undefined : normalizeFlossNumber(entry.number);
    const normalizedNumber2 =
      entry.number2 === undefined ? undefined : normalizeFlossNumber(entry.number2);
    return (
      typeof entry.keyImageId === 'string' &&
      entry.keyImageId.length > 0 &&
      typeof entry.brand === 'string' &&
      isStitchTypeId(entry.stitchType ?? '') &&
      typeof entry.count === 'number' &&
      Number.isInteger(entry.count) &&
      entry.count >= 1 &&
      (entry.count2 === undefined ||
        (typeof entry.count2 === 'number' &&
          Number.isInteger(entry.count2) &&
          entry.count2 >= 1)) &&
      (entry.number === undefined || normalizedNumber === entry.number) &&
      (entry.number2 === undefined || normalizedNumber2 === entry.number2) &&
      (entry.symbolIcon === undefined ||
        sanitizeInlineIconDataUrl(entry.symbolIcon) === entry.symbolIcon) &&
      (entry.ocrConfidence === undefined ||
        (typeof entry.ocrConfidence === 'number' &&
          Number.isFinite(entry.ocrConfidence) &&
          entry.ocrConfidence >= 0 &&
          entry.ocrConfidence <= 1)) &&
      (entry.dismissed === undefined || typeof entry.dismissed === 'boolean')
    );
  });
  if (valid) return value as KeyFlossCandidate[];

  const result: KeyFlossCandidate[] = [];
  const seenIds = new Set<string>();
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const entry = candidate as Partial<KeyFlossCandidate>;
    if (
      typeof entry.id !== 'string' ||
      entry.id.length === 0 ||
      typeof entry.keyImageId !== 'string' ||
      entry.keyImageId.length === 0 ||
      seenIds.has(entry.id)
    ) {
      continue;
    }
    seenIds.add(entry.id);
    const normalized: KeyFlossCandidate = {
      id: entry.id,
      keyImageId: entry.keyImageId,
      brand: resolveFlossBrand(entry.brand),
      stitchType: isStitchTypeId(entry.stitchType ?? '')
        ? (entry.stitchType as KeyFlossCandidate['stitchType'])
        : DEFAULT_STITCH_TYPE,
      count: normalizeFlossCount(entry.count),
    };
    const count2 = normalizeOptionalFlossCount(entry.count2);
    if (count2 !== undefined) normalized.count2 = count2;
    const number = normalizeFlossNumber(entry.number);
    if (number !== undefined) normalized.number = number;
    const number2 = normalizeFlossNumber(entry.number2);
    if (number2 !== undefined) normalized.number2 = number2;
    const safeSymbolIcon = sanitizeInlineIconDataUrl(entry.symbolIcon);
    if (safeSymbolIcon !== undefined) {
      normalized.symbolIcon = safeSymbolIcon;
    }
    if (typeof entry.ocrConfidence === 'number' && Number.isFinite(entry.ocrConfidence)) {
      normalized.ocrConfidence = Math.min(1, Math.max(0, entry.ocrConfidence));
    }
    if (entry.dismissed === true) normalized.dismissed = true;
    result.push(normalized);
  }
  return result;
}

function normalizeKeyFlossDiscards(value: unknown): KeyFlossDiscard[] {
  if (!Array.isArray(value)) return [];
  const fastIds = new Set<string>();
  const valid = value.every((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) return false;
    const entry = candidate as Partial<KeyFlossDiscard>;
    if (typeof entry.id !== 'string' || entry.id.length === 0 || fastIds.has(entry.id)) {
      return false;
    }
    fastIds.add(entry.id);
    return (
      typeof entry.keyImageId === 'string' &&
      entry.keyImageId.length > 0 &&
      (entry.reason === 'number-area-too-small' ||
        entry.reason === 'number-unreadable' ||
        entry.reason === 'no-number-recognized') &&
      (entry.symbolIcon === undefined ||
        sanitizeInlineIconDataUrl(entry.symbolIcon) === entry.symbolIcon) &&
      (entry.previewImage === undefined ||
        sanitizeInlineIconDataUrl(entry.previewImage) === entry.previewImage)
    );
  });
  if (valid) return value as KeyFlossDiscard[];

  const result: KeyFlossDiscard[] = [];
  const seenIds = new Set<string>();
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const entry = candidate as Partial<KeyFlossDiscard>;
    if (
      typeof entry.id !== 'string' ||
      entry.id.length === 0 ||
      typeof entry.keyImageId !== 'string' ||
      entry.keyImageId.length === 0 ||
      seenIds.has(entry.id)
    ) {
      continue;
    }
    seenIds.add(entry.id);
    const normalized: KeyFlossDiscard = {
      id: entry.id,
      keyImageId: entry.keyImageId,
      reason: normalizeKeyFlossDiscardReason(entry.reason),
    };
    const safeSymbolIcon = sanitizeInlineIconDataUrl(entry.symbolIcon);
    if (safeSymbolIcon !== undefined) {
      normalized.symbolIcon = safeSymbolIcon;
    }
    const safePreviewImage = sanitizeInlineIconDataUrl(entry.previewImage);
    if (safePreviewImage !== undefined) {
      normalized.previewImage = safePreviewImage;
    }
    result.push(normalized);
  }
  return result;
}

function normalizeSymbolThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SYMBOL_THRESHOLD;
  }
  return Math.min(1, Math.max(0, value));
}

function normalizeFlosses(value: unknown): Floss[] {
  if (!Array.isArray(value)) return [];
  let changed = false;
  const normalized: Floss[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) {
      changed = true;
      continue;
    }
    const floss = entry as Partial<Floss> & Record<string, unknown>;
    if (typeof floss.id !== 'string' || floss.id.length === 0) {
      changed = true;
      continue;
    }
    const validCount =
      typeof floss.count === 'number' && Number.isInteger(floss.count) && floss.count >= 1;
    const validCount2 =
      floss.count2 === undefined ||
      (typeof floss.count2 === 'number' && Number.isInteger(floss.count2) && floss.count2 >= 1);
    const normalizedCount = normalizeFlossCount(floss.count);
    const normalizedCount2 = normalizeOptionalFlossCount(floss.count2);
    const normalizedSymbolId = normalizeStitchSymbolId(floss.symbolId);
    const legacyUnicode = floss.unicodeSymbol;
    const legacyCharacter =
      typeof legacyUnicode === 'string'
        ? legacyUnicode.replace(/[\uFE0E\uFE0F]/g, '').trim()
        : undefined;
    const migratedSymbolId =
      normalizedSymbolId ??
      (legacyCharacter ? getStitchSymbolByCharacter(legacyCharacter)?.id : undefined);
    const hasLegacyUnicode = 'unicodeSymbol' in floss;
    const safeSymbolIcon = sanitizeInlineIconDataUrl(floss.symbolIcon);
    const hasInvalidSymbolIcon = floss.symbolIcon !== undefined && safeSymbolIcon === undefined;
    const safeSymbolColor = normalizeFlossColor(floss.symbolColor);
    const hasInvalidSymbolColor = floss.symbolColor !== undefined && safeSymbolColor === undefined;
    if (
      validCount &&
      validCount2 &&
      floss.symbolId === migratedSymbolId &&
      !hasLegacyUnicode &&
      !hasInvalidSymbolIcon &&
      !hasInvalidSymbolColor &&
      floss.symbolColor === safeSymbolColor
    ) {
      normalized.push(entry as Floss);
      continue;
    }
    changed = true;
    const next = {
      ...floss,
      count: normalizedCount,
    } as Partial<Floss> & Record<string, unknown>;
    if (normalizedCount2 === undefined) {
      delete next.count2;
    } else {
      next.count2 = normalizedCount2;
    }
    delete next.unicodeSymbol;
    if (safeSymbolIcon === undefined) {
      delete next.symbolIcon;
    } else {
      next.symbolIcon = safeSymbolIcon;
    }
    if (migratedSymbolId === undefined) {
      delete next.symbolId;
    } else {
      next.symbolId = migratedSymbolId;
    }
    if (safeSymbolColor === undefined) {
      delete next.symbolColor;
    } else {
      next.symbolColor = safeSymbolColor;
    }
    normalized.push(next as Floss);
  }
  return changed ? normalized : (value as Floss[]);
}

function isStoredGrid(grid: unknown): grid is StoredGrid {
  if (typeof grid !== 'object' || grid === null) return false;
  const candidate = grid as Partial<StoredGrid>;
  return (
    typeof candidate.imageId === 'string' &&
    candidate.imageId.length > 0 &&
    typeof candidate.rows === 'number' &&
    Number.isInteger(candidate.rows) &&
    candidate.rows >= MIN_GRID_SIZE &&
    candidate.rows <= MAX_GRID_SIZE &&
    typeof candidate.columns === 'number' &&
    Number.isInteger(candidate.columns) &&
    candidate.columns >= MIN_GRID_SIZE &&
    candidate.columns <= MAX_GRID_SIZE &&
    typeof candidate.corners === 'object' &&
    candidate.corners !== null &&
    !Array.isArray(candidate.corners)
  );
}

function normalizeProjectImages(value: unknown): ProjectImage[] {
  if (!Array.isArray(value)) return [];
  const images: ProjectImage[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const image = entry as Partial<ProjectImage>;
    const mimeType = normalizeImageMimeType(image.mimeType);
    if (
      typeof image.id !== 'string' ||
      image.id.length === 0 ||
      (image.kind !== 'chart' && image.kind !== 'key') ||
      typeof image.fileName !== 'string' ||
      !mimeType ||
      typeof image.size !== 'number' ||
      !Number.isFinite(image.size) ||
      image.size < 0 ||
      typeof image.width !== 'number' ||
      !Number.isFinite(image.width) ||
      image.width <= 0 ||
      typeof image.height !== 'number' ||
      !Number.isFinite(image.height) ||
      image.height <= 0 ||
      typeof image.createdAt !== 'string' ||
      (image.displayName !== undefined && typeof image.displayName !== 'string') ||
      (image.description !== undefined && typeof image.description !== 'string') ||
      (image.rotation !== undefined && !isImageRotation(image.rotation))
    ) {
      continue;
    }
    images.push(
      image.mimeType === mimeType
        ? (entry as ProjectImage)
        : { ...(entry as ProjectImage), mimeType },
    );
  }
  return images;
}

// Projects stored by older versions may miss newer collections or fields and
// may still use the legacy "threads" field for floss entries.
export function normalizeProject(project: Project): Project {
  const stored = project as StoredProject;
  const rawImages = Array.isArray(stored.images) ? stored.images : [];
  const images = normalizeProjectImages(rawImages);
  const imagesChanged =
    images.length !== rawImages.length || images.some((image, index) => image !== rawImages[index]);
  const rawFlosses = Array.isArray(stored.flosses)
    ? stored.flosses
    : Array.isArray(stored.threads)
      ? stored.threads
      : [];
  const flosses = normalizeFlosses(rawFlosses);
  const rawGrids = Array.isArray(stored.grids) ? stored.grids : [];
  const grids: StoredGrid[] = [];
  let gridsFiltered = false;
  for (const grid of rawGrids) {
    if (isStoredGrid(grid)) grids.push(grid);
    else gridsFiltered = true;
  }
  const normalizedGrids = grids.map(normalizeGrid);
  const gridsChanged =
    gridsFiltered || normalizedGrids.some((grid, index) => grid !== grids[index]);

  const storedAssignments = (stored as Partial<Project>).assignments;
  const assignments = normalizeAssignments(storedAssignments);
  const assignmentsChanged = assignments !== storedAssignments;
  const storedMarkings = (stored as Partial<Project>).markings;
  const markings = normalizeMarkings(storedMarkings);
  const markingsChanged = markings !== storedMarkings;
  const storedMarkingActivity = (stored as Partial<Project>).markingActivity;
  const markingActivity = normalizeMarkingActivity(storedMarkingActivity);
  const markingActivityChanged = markingActivity !== storedMarkingActivity;
  const storedParkedFlosses = (stored as Partial<Project>).parkedFlosses;
  const parkedFlosses = normalizeParkedFlosses(
    storedParkedFlosses,
    images,
    flosses,
    normalizedGrids,
    assignments,
  );
  const parkedFlossesChanged = parkedFlosses !== storedParkedFlosses;
  const storedParkingAutoAdvance = (stored as Partial<Project>).parkingAutoAdvance;
  const parkingAutoAdvance = storedParkingAutoAdvance === true;
  const parkingAutoAdvanceChanged = parkingAutoAdvance !== storedParkingAutoAdvance;
  const storedKeyFlossCandidates = (stored as Partial<Project>).keyFlossCandidates;
  const keyFlossCandidates = normalizeKeyFlossCandidates(storedKeyFlossCandidates);
  const keyFlossCandidatesChanged = keyFlossCandidates !== storedKeyFlossCandidates;
  const storedKeyFlossDiscards = (stored as Partial<Project>).keyFlossDiscards;
  const keyFlossDiscards = normalizeKeyFlossDiscards(storedKeyFlossDiscards);
  const keyFlossDiscardsChanged = keyFlossDiscards !== storedKeyFlossDiscards;
  const storedThreshold = (stored as Partial<Project>).symbolThreshold;
  const symbolThreshold = normalizeSymbolThreshold(storedThreshold);
  const thresholdChanged = symbolThreshold !== storedThreshold;
  const storedColoredCharts = (stored as Partial<Project>).coloredCharts;
  const coloredCharts = storedColoredCharts === true;
  const coloredChartsChanged = coloredCharts !== storedColoredCharts;
  const storedColoredChartsManual = (stored as Partial<Project>).coloredChartsManual;
  const coloredChartsManual = storedColoredChartsManual === true;
  const coloredChartsManualChanged = coloredChartsManual !== storedColoredChartsManual;
  const storedXsdImagePositions = (stored as Partial<Project>).xsdImagePositions;
  const xsdImagePositions = normalizeXsdImagePositions(storedXsdImagePositions, images);
  const xsdImagePositionsChanged =
    !Array.isArray(storedXsdImagePositions) ||
    !sameXsdImagePositions(storedXsdImagePositions, xsdImagePositions);

  if (
    !imagesChanged &&
    stored.flosses === flosses &&
    !gridsChanged &&
    !('threads' in stored) &&
    !assignmentsChanged &&
    !markingsChanged &&
    !markingActivityChanged &&
    !parkedFlossesChanged &&
    !parkingAutoAdvanceChanged &&
    !keyFlossCandidatesChanged &&
    !keyFlossDiscardsChanged &&
    !thresholdChanged &&
    !coloredChartsChanged &&
    !coloredChartsManualChanged &&
    !xsdImagePositionsChanged
  ) {
    return project;
  }

  const normalized: StoredProject = {
    ...stored,
    images,
    grids: normalizedGrids,
    flosses,
    assignments,
    markings,
    markingActivity,
    parkedFlosses,
    parkingAutoAdvance,
    keyFlossCandidates,
    keyFlossDiscards,
    symbolThreshold,
    coloredCharts,
    coloredChartsManual,
    xsdImagePositions,
  };
  delete normalized.threads;
  return normalized;
}
