import type { IDBPDatabase } from 'idb';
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
import {
  DEFAULT_STITCH_TYPE,
  DEFAULT_SYMBOL_THRESHOLD,
  type Floss,
  type FlossAssignment,
  type GridCellRef,
  gridCellKey,
  gridCellRefsConflict,
  type ImageMarking,
  isCellPart,
  isStitchTypeId,
  type KeyFlossCandidate,
  type KeyFlossDiscard,
  normalizeFlossCount,
  normalizeFlossNumber,
  normalizeKeyFlossDiscardReason,
  type Project,
  resolveFlossBrand,
} from '../../domain/project/model';
import { makeUniqueProjectName } from '../../domain/project/project-name';
import { normalizeMarkingActivity } from '../../domain/project/statistics';
import {
  getStitchSymbolByCharacter,
  normalizeStitchSymbolId,
} from '../../lib/symbols/stitch-symbols';
import type { ProjectHistory } from '../history/project-history';
import { createEmptyHistory, limitHistory } from '../history/project-history';
import { sanitizeInlineIconDataUrl } from '../security/validation';
import { APP_DATABASE_NAME, type CsFairyDatabase, openAppDatabase } from './database';
import {
  type DeleteProjectOptions,
  type ImportProjectOptions,
  type ImportProjectPayload,
  ProjectAlreadyExistsError,
  type ProjectRepository,
  type RectifiedImageBlobInput,
  type RectifiedImageRecord,
  type TrashProjectRecord,
} from './project-repository';

const MAX_TRASH_ENTRIES = 3;

type StoredProject = Project & {
  threads?: Floss[];
  assignments?: FlossAssignment[];
  keyFlossCandidates?: KeyFlossCandidate[];
  keyFlossDiscards?: KeyFlossDiscard[];
  symbolThreshold?: number;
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

  const verticalMajorIndexes = normalizeMajorLineIndexes(
    grid.verticalMajorIndexes,
    verticalMajorPositions,
    grid.columns,
  );
  const horizontalMajorIndexes = normalizeMajorLineIndexes(
    grid.horizontalMajorIndexes,
    horizontalMajorPositions,
    grid.rows,
  );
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

  return {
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
  let changed = false;
  for (const candidate of value) {
    if (!isValidGridCell(candidate)) {
      changed = true;
      continue;
    }
    const cell: GridCellRef = candidate.part
      ? { row: candidate.row, column: candidate.column, part: candidate.part }
      : { row: candidate.row, column: candidate.column };
    if (result.some((existing) => gridCellRefsConflict(existing, cell))) {
      changed = true;
      continue;
    }
    result.push(cell);
  }
  return changed ? result : (value as GridCellRef[]);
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

function normalizeKeyFlossCandidates(value: unknown): KeyFlossCandidate[] {
  if (!Array.isArray(value)) return [];
  const valid = value.every((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) return false;
    const entry = candidate as Partial<KeyFlossCandidate>;
    const normalizedNumber =
      entry.number === undefined ? undefined : normalizeFlossNumber(entry.number);
    const normalizedNumber2 =
      entry.number2 === undefined ? undefined : normalizeFlossNumber(entry.number2);
    return (
      typeof entry.id === 'string' &&
      entry.id.length > 0 &&
      typeof entry.keyImageId === 'string' &&
      entry.keyImageId.length > 0 &&
      typeof entry.brand === 'string' &&
      isStitchTypeId(entry.stitchType ?? '') &&
      typeof entry.count === 'number' &&
      Number.isInteger(entry.count) &&
      entry.count >= 1 &&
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
  const valid = value.every((candidate) => {
    if (typeof candidate !== 'object' || candidate === null) return false;
    const entry = candidate as Partial<KeyFlossDiscard>;
    return (
      typeof entry.id === 'string' &&
      entry.id.length > 0 &&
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
    if (
      validCount &&
      floss.symbolId === migratedSymbolId &&
      !hasLegacyUnicode &&
      !hasInvalidSymbolIcon
    ) {
      normalized.push(entry as Floss);
      continue;
    }
    changed = true;
    const next = {
      ...floss,
      count: normalizeFlossCount(floss.count),
    } as Partial<Floss> & Record<string, unknown>;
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
    if (
      typeof image.id !== 'string' ||
      image.id.length === 0 ||
      (image.kind !== 'chart' && image.kind !== 'key') ||
      typeof image.fileName !== 'string' ||
      typeof image.mimeType !== 'string' ||
      image.mimeType.length === 0 ||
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
      (image.description !== undefined && typeof image.description !== 'string')
    ) {
      continue;
    }
    images.push(entry as ProjectImage);
  }
  return images;
}

// Projects stored by older versions may miss newer collections or fields and
// may still use the legacy "threads" field for floss entries.
export function normalizeProject(project: Project): Project {
  const stored = project as StoredProject;
  const rawImages = Array.isArray(stored.images) ? stored.images : [];
  const images = normalizeProjectImages(rawImages);
  const imagesChanged = images.length !== rawImages.length;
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
    gridsFiltered ||
    normalizedGrids.some(
      (grid, index) =>
        grid !== grids[index] ||
        'verticalMajorLines' in (grids[index] as object) ||
        'horizontalMajorLines' in (grids[index] as object) ||
        !Array.isArray((grids[index] as StoredGrid).verticalMajorPositions) ||
        !Array.isArray((grids[index] as StoredGrid).horizontalMajorPositions) ||
        !Array.isArray((grids[index] as StoredGrid).verticalMajorIndexes) ||
        !Array.isArray((grids[index] as StoredGrid).horizontalMajorIndexes) ||
        !Array.isArray((grids[index] as StoredGrid).verticalMajorCurves) ||
        !Array.isArray((grids[index] as StoredGrid).horizontalMajorCurves) ||
        !Array.isArray((grids[index] as StoredGrid).verticalMajorWaves) ||
        !Array.isArray((grids[index] as StoredGrid).horizontalMajorWaves) ||
        !Array.isArray((grids[index] as StoredGrid).majorLineIntersectionOffsets) ||
        !(grids[index] as StoredGrid).majorLineBoundaryOffsets ||
        !(grids[index] as StoredGrid).majorLineBoundaryWaves ||
        !Array.isArray((grids[index] as StoredGrid).warpPoints) ||
        typeof (grids[index] as StoredGrid).straighteningEnabled !== 'boolean',
    );

  const storedAssignments = (stored as Partial<Project>).assignments;
  const assignments = normalizeAssignments(storedAssignments);
  const assignmentsChanged = assignments !== storedAssignments;
  const storedMarkings = (stored as Partial<Project>).markings;
  const markings = normalizeMarkings(storedMarkings);
  const markingsChanged = markings !== storedMarkings;
  const storedMarkingActivity = (stored as Partial<Project>).markingActivity;
  const markingActivity = normalizeMarkingActivity(storedMarkingActivity);
  const markingActivityChanged = markingActivity !== storedMarkingActivity;
  const storedKeyFlossCandidates = (stored as Partial<Project>).keyFlossCandidates;
  const keyFlossCandidates = normalizeKeyFlossCandidates(storedKeyFlossCandidates);
  const keyFlossCandidatesChanged = keyFlossCandidates !== storedKeyFlossCandidates;
  const storedKeyFlossDiscards = (stored as Partial<Project>).keyFlossDiscards;
  const keyFlossDiscards = normalizeKeyFlossDiscards(storedKeyFlossDiscards);
  const keyFlossDiscardsChanged = keyFlossDiscards !== storedKeyFlossDiscards;
  const storedThreshold = (stored as Partial<Project>).symbolThreshold;
  const symbolThreshold = normalizeSymbolThreshold(storedThreshold);
  const thresholdChanged = symbolThreshold !== storedThreshold;

  if (
    !imagesChanged &&
    stored.flosses === flosses &&
    !gridsChanged &&
    !('threads' in stored) &&
    !assignmentsChanged &&
    !markingsChanged &&
    !markingActivityChanged &&
    !keyFlossCandidatesChanged &&
    !keyFlossDiscardsChanged &&
    !thresholdChanged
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
    keyFlossCandidates,
    keyFlossDiscards,
    symbolThreshold,
  };
  delete normalized.threads;
  return normalized;
}

export class IndexedDbProjectRepository implements ProjectRepository {
  private readonly databaseName: string;
  private databasePromise: Promise<IDBPDatabase<CsFairyDatabase>> | null = null;

  constructor(databaseName: string = APP_DATABASE_NAME) {
    this.databaseName = databaseName;
  }

  async listProjects(): Promise<Project[]> {
    const database = await this.getDatabase();
    const projects = await database.getAll('projects');
    return projects
      .map(normalizeProject)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async getProject(projectId: string): Promise<Project | undefined> {
    const database = await this.getDatabase();
    const project = await database.get('projects', projectId);
    return project ? normalizeProject(project) : undefined;
  }

  async getHistory(projectId: string): Promise<ProjectHistory | undefined> {
    const database = await this.getDatabase();
    const history = await database.get('projectHistory', projectId);
    return history ? limitHistory(history) : undefined;
  }

  async saveEditorState(project: Project, history: ProjectHistory): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(['projects', 'projectHistory'], 'readwrite');
    transaction.objectStore('projects').put(project);
    transaction.objectStore('projectHistory').put(limitHistory(history));
    await transaction.done;
  }

  async importProject(
    payload: ImportProjectPayload,
    options: ImportProjectOptions = {},
  ): Promise<void> {
    const database = await this.getDatabase();
    const { history, images, rectifiedImages = [] } = payload;
    const project = normalizeProject(payload.project);
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs', 'rectifiedImages', 'projectTrash'],
      'readwrite',
    );
    const projects = transaction.objectStore('projects');
    const histories = transaction.objectStore('projectHistory');
    const blobs = transaction.objectStore('imageBlobs');
    const rectified = transaction.objectStore('rectifiedImages');
    const trash = transaction.objectStore('projectTrash');

    const existingProject = await projects.get(project.id);
    if (existingProject && !options.replaceExisting) {
      throw new ProjectAlreadyExistsError(project.id);
    }
    const projectImageIds = new Set(project.images.map((image) => image.id));
    for (const image of images) {
      const existingBlob = await blobs.get(image.imageId);
      if (existingBlob && existingBlob.projectId !== project.id) {
        throw new Error(`Image id ${image.imageId} already belongs to another project.`);
      }
    }
    for (const rectifiedImage of rectifiedImages) {
      if (!projectImageIds.has(rectifiedImage.imageId)) {
        throw new Error(`Rectified image id ${rectifiedImage.imageId} is not part of the project.`);
      }
    }

    if (existingProject) {
      const oldImageIds = (await blobs.index('by-projectId').getAllKeys(project.id)) as string[];
      for (const imageId of oldImageIds) {
        await blobs.delete(imageId);
        await rectified.delete(imageId);
      }
      await histories.delete(project.id);
      await projects.delete(project.id);
    }

    await projects.put(project);
    await histories.put(limitHistory(history));
    const createdAt = new Date().toISOString();
    for (const image of images) {
      await blobs.put({
        imageId: image.imageId,
        projectId: project.id,
        blob: image.blob,
        createdAt,
      });
    }
    for (const rectifiedImage of rectifiedImages) {
      await rectified.put({
        imageId: rectifiedImage.imageId,
        gridKey: rectifiedImage.gridKey,
        blob: rectifiedImage.blob,
        createdAt,
      });
    }
    await trash.delete(project.id);
    await transaction.done;
  }

  async deleteProject(projectId: string, options: DeleteProjectOptions = {}): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs', 'rectifiedImages', 'projectTrash'],
      'readwrite',
    );
    const projects = transaction.objectStore('projects');
    const histories = transaction.objectStore('projectHistory');
    const blobs = transaction.objectStore('imageBlobs');
    const rectified = transaction.objectStore('rectifiedImages');
    const trash = transaction.objectStore('projectTrash');

    if (options.archive !== false) {
      const storedProject = await projects.get(projectId);
      if (storedProject) {
        const history = (await histories.get(projectId)) ?? createEmptyHistory(projectId);
        const imageRecords = await blobs.index('by-projectId').getAll(projectId);
        const deletedAt = new Date().toISOString();
        await trash.put({
          id: projectId,
          project: normalizeProject(storedProject),
          history: limitHistory(history),
          images: imageRecords.map((record) => ({
            imageId: record.imageId,
            blob: record.blob,
          })),
          deletedAt,
          source: options.source ?? 'local',
        });
        const entries = await trash.getAll();
        entries.sort(
          (left, right) =>
            right.deletedAt.localeCompare(left.deletedAt) || left.id.localeCompare(right.id),
        );
        for (const expired of entries.slice(MAX_TRASH_ENTRIES)) {
          await trash.delete(expired.id);
        }
      }
    }

    const imageIds = (await blobs.index('by-projectId').getAllKeys(projectId)) as string[];
    projects.delete(projectId);
    histories.delete(projectId);
    for (const imageId of imageIds) {
      blobs.delete(imageId);
      rectified.delete(imageId);
    }

    await transaction.done;
  }

  async listTrash(): Promise<TrashProjectRecord[]> {
    const database = await this.getDatabase();
    const entries = await database.getAll('projectTrash');
    return entries.sort(
      (left, right) =>
        right.deletedAt.localeCompare(left.deletedAt) || left.id.localeCompare(right.id),
    );
  }

  async restoreTrashProject(trashId: string): Promise<Project> {
    const database = await this.getDatabase();
    const transaction = database.transaction(
      ['projects', 'projectHistory', 'imageBlobs', 'projectTrash'],
      'readwrite',
    );
    const projects = transaction.objectStore('projects');
    const histories = transaction.objectStore('projectHistory');
    const blobs = transaction.objectStore('imageBlobs');
    const trash = transaction.objectStore('projectTrash');

    const entry = await trash.get(trashId);
    if (!entry) throw new Error(`Deleted project ${trashId} was not found.`);
    if (await projects.get(entry.project.id)) {
      throw new ProjectAlreadyExistsError(entry.project.id);
    }
    const existingNames = (await projects.getAll()).map((candidate) => candidate.name);
    const restoredAt = new Date().toISOString();
    const restored: Project = {
      ...entry.project,
      name: makeUniqueProjectName(entry.project.name, existingNames),
      updatedAt: restoredAt,
      revision: entry.project.revision + 1,
    };

    await projects.put(restored);
    await histories.put(limitHistory(entry.history ?? createEmptyHistory(restored.id)));
    for (const image of entry.images) {
      await blobs.put({
        imageId: image.imageId,
        projectId: restored.id,
        blob: image.blob,
        createdAt: restoredAt,
      });
    }
    await trash.delete(trashId);
    await transaction.done;
    return restored;
  }

  async removeTrashEntry(trashId: string): Promise<void> {
    const database = await this.getDatabase();
    await database.delete('projectTrash', trashId);
  }

  async putImageBlob(imageId: string, projectId: string, blob: Blob): Promise<void> {
    const database = await this.getDatabase();
    await database.put('imageBlobs', {
      imageId,
      projectId,
      blob,
      createdAt: new Date().toISOString(),
    });
  }

  async getImageBlob(imageId: string): Promise<Blob | undefined> {
    const database = await this.getDatabase();
    const record = await database.get('imageBlobs', imageId);
    return record?.blob;
  }

  async deleteImageBlob(imageId: string): Promise<void> {
    const database = await this.getDatabase();
    const transaction = database.transaction(['imageBlobs', 'rectifiedImages'], 'readwrite');
    transaction.objectStore('imageBlobs').delete(imageId);
    transaction.objectStore('rectifiedImages').delete(imageId);
    await transaction.done;
  }

  async putRectifiedImage(input: RectifiedImageBlobInput): Promise<void> {
    const database = await this.getDatabase();
    await database.put('rectifiedImages', {
      imageId: input.imageId,
      gridKey: input.gridKey,
      blob: input.blob,
      createdAt: new Date().toISOString(),
    });
  }

  async getRectifiedImage(imageId: string): Promise<RectifiedImageRecord | undefined> {
    const database = await this.getDatabase();
    return database.get('rectifiedImages', imageId);
  }

  async close(): Promise<void> {
    if (!this.databasePromise) return;
    const database = await this.databasePromise;
    database.close();
    this.databasePromise = null;
  }

  private getDatabase(): Promise<IDBPDatabase<CsFairyDatabase>> {
    this.databasePromise ??= openAppDatabase(this.databaseName);
    return this.databasePromise;
  }
}
