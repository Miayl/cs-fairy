import { t } from '../../lib/i18n.svelte';
import { getStitchSymbolById, normalizeStitchSymbolId } from '../../lib/symbols/stitch-symbols';
import type { ImageGrid } from '../gridding/model';
import { createId } from '../id';
import type { ImageRotation } from './image-rotation';

export type { ImageRotation, ImageRotationDirection } from './image-rotation';

export const PROJECT_STEPS = [
  'images',
  'gridding',
  'tracing',
  'marking',
  'statistics',
  'export',
] as const;

export type ProjectStep = (typeof PROJECT_STEPS)[number];

const PROJECT_STEP_LABEL_KEYS: Record<ProjectStep, string> = {
  images: 'Bilder',
  gridding: 'Raster',
  tracing: 'Zuordnung',
  marking: 'Markieren',
  statistics: 'Statistiken',
  export: 'Exportieren',
};

export function getProjectStepLabel(step: ProjectStep): string {
  return t(PROJECT_STEP_LABEL_KEYS[step]);
}

export const MAX_PROJECT_IMAGES = 50;

export const IMAGE_KINDS = ['chart', 'key'] as const;

export type ImageKind = (typeof IMAGE_KINDS)[number];

export const STITCH_TYPES = [
  { id: 'cross', label: 'Kreuz' },
  { id: 'half', label: 'Halb' },
  { id: 'threeQuarter', label: '3/4' },
  { id: 'quarter', label: '1/4' },
  { id: 'backstitch', label: 'Rückstich' },
  { id: 'frenchKnot', label: 'Französischer Knoten' },
] as const;

export type StitchTypeId = (typeof STITCH_TYPES)[number]['id'];

export const DEFAULT_STITCH_TYPE: StitchTypeId = 'cross';

const STITCH_TYPE_IDS = new Set<string>(STITCH_TYPES.map((stitchType) => stitchType.id));

export function isStitchTypeId(value: string): value is StitchTypeId {
  return STITCH_TYPE_IDS.has(value);
}

export function getStitchTypeLabel(stitchType: StitchTypeId): string {
  const label = STITCH_TYPES.find((candidate) => candidate.id === stitchType)?.label;
  return label ? t(label) : stitchType;
}

export const FLOSS_BRANDS = [
  { id: 'anchor', label: 'Anchor' },
  { id: 'dmc', label: 'DMC' },
  { id: 'riolis', label: 'RIOLIS' },
  { id: 'other', label: 'Sonstige' },
] as const;

export type FlossBrandId = (typeof FLOSS_BRANDS)[number]['id'];

export const DEFAULT_FLOSS_BRAND: FlossBrandId = 'anchor';

const FLOSS_BRAND_IDS = new Set<string>(FLOSS_BRANDS.map((brand) => brand.id));

export function isFlossBrandId(value: string): value is FlossBrandId {
  return FLOSS_BRAND_IDS.has(value);
}

// Legacy floss entries have no brand (default to Anchor) or may reference
// brands that were removed from the list (map to "Sonstige").
export function resolveFlossBrand(brand: string | undefined): FlossBrandId {
  if (brand === undefined) return DEFAULT_FLOSS_BRAND;
  return isFlossBrandId(brand) ? brand : 'other';
}

export function getFlossBrandLabel(brand: string | undefined): string {
  const brandId = resolveFlossBrand(brand);
  return t(FLOSS_BRANDS.find((candidate) => candidate.id === brandId)?.label ?? 'Sonstige');
}

export interface ProjectImage {
  id: string;
  kind: ImageKind;
  fileName: string;
  displayName?: string;
  description?: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  /** Optional non-destructive clockwise rotation of the original image. */
  rotation?: ImageRotation;
  createdAt: string;
}

export function getImageDisplayName(image: Pick<ProjectImage, 'displayName' | 'fileName'>): string {
  const displayName = image.displayName?.trim();
  return displayName ? displayName : image.fileName;
}

export const DEFAULT_SYMBOL_THRESHOLD = 0.8;

/** A right-angled triangular half of a cell, named by its corner. */
export const CELL_PARTS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const;

export type CellPart = (typeof CELL_PARTS)[number];

/** Diagonal split direction: '\' (top-left to bottom-right) or '/' (bottom-left to top-right). */
export type CellSplit = 'backslash' | 'slash';

export const CELL_SPLIT_PARTS: Record<CellSplit, readonly [CellPart, CellPart]> = {
  backslash: ['topRight', 'bottomLeft'],
  slash: ['topLeft', 'bottomRight'],
};

export const CELL_PART_CORNERS: Record<
  CellPart,
  readonly [readonly [number, number], readonly [number, number], readonly [number, number]]
> = {
  topLeft: [
    [0, 0],
    [1, 0],
    [0, 1],
  ],
  topRight: [
    [0, 0],
    [1, 0],
    [1, 1],
  ],
  bottomLeft: [
    [0, 0],
    [0, 1],
    [1, 1],
  ],
  bottomRight: [
    [1, 0],
    [0, 1],
    [1, 1],
  ],
};

const CELL_PART_SET = new Set<string>(CELL_PARTS);

export function isCellPart(value: unknown): value is CellPart {
  return typeof value === 'string' && CELL_PART_SET.has(value);
}

export function getCellPartSplit(part: CellPart): CellSplit {
  return part === 'topLeft' || part === 'bottomRight' ? 'slash' : 'backslash';
}

/** Chooses the triangle anchored at the nearest cell corner for a click point. */
export function cellPartFromCornerPoint(x: number, y: number): CellPart {
  const left = x < 0.5;
  const top = y < 0.5;
  if (top) return left ? 'topLeft' : 'topRight';
  return left ? 'bottomLeft' : 'bottomRight';
}

export function isPointInCellPart(part: CellPart, x: number, y: number): boolean {
  switch (part) {
    case 'topLeft':
      return x + y <= 1;
    case 'topRight':
      return y <= x;
    case 'bottomLeft':
      return y >= x;
    case 'bottomRight':
      return x + y >= 1;
  }
}

export interface GridCellRef {
  row: number;
  column: number;
  part?: CellPart;
}

export interface FlossAssignment {
  imageId: string;
  flossId: string;
  cells: GridCellRef[];
  // Cells the user clicked manually; each one seeds its own recognition pass.
  referenceCells: GridCellRef[];
  dismissedCandidates: GridCellRef[];
}

export interface ImageMarking {
  imageId: string;
  cells: GridCellRef[];
}

export interface ParkedFloss {
  imageId: string;
  flossId: string;
  cell: GridCellRef;
}

/** Net marking activity recorded for one local calendar date. */
export interface MarkingActivityDay {
  date: string;
  marked: number;
  unmarked: number;
}

export function gridCellBaseKeyFromCoordinates(row: number, column: number): string {
  return `${row}:${column}`;
}

export function gridCellBaseKey(cell: Pick<GridCellRef, 'row' | 'column'>): string {
  return gridCellBaseKeyFromCoordinates(cell.row, cell.column);
}

export function gridCellKey(cell: GridCellRef): string {
  const base = gridCellBaseKey(cell);
  return cell.part ? `${base}:${cell.part}` : base;
}

/**
 * True when two cell references cannot coexist in the same cell: a full cell
 * conflicts with any part, the same part conflicts, and the two split
 * directions conflict. Complementary halves of the same diagonal coexist.
 */
export function gridCellRefsConflict(left: GridCellRef, right: GridCellRef): boolean {
  if (left.row !== right.row || left.column !== right.column) return false;
  if (!left.part || !right.part) return true;
  return left.part === right.part || getCellPartSplit(left.part) !== getCellPartSplit(right.part);
}

export const DEFAULT_FLOSS_COUNT = 2;

export interface Floss {
  id: string;
  stitchType: StitchTypeId;
  count: number;
  count2?: number;
  brand?: FlossBrandId;
  number?: string;
  number2?: string;
  symbolIcon?: string;
  symbolId?: string;
  /** Optional colour swatch icon (#rrggbb) chosen instead of a symbol. */
  symbolColor?: string;
  createdAt: string;
}

export interface KeyFlossCandidate {
  id: string;
  keyImageId: string;
  brand: FlossBrandId;
  stitchType: StitchTypeId;
  count: number;
  count2?: number;
  number?: string;
  number2?: string;
  symbolIcon?: string;
  ocrConfidence?: number;
  dismissed?: boolean;
}

export function keyFlossCandidateId(keyImageId: string, rowIndex: number): string {
  return `${keyImageId}:legend-row:${rowIndex}`;
}

export type KeyFlossDiscardReason =
  'number-area-too-small' | 'number-unreadable' | 'no-number-recognized';

export interface KeyFlossDiscard {
  id: string;
  keyImageId: string;
  reason: KeyFlossDiscardReason;
  symbolIcon?: string;
  previewImage?: string;
}

export function keyFlossDiscardId(keyImageId: string, index: number): string {
  return `${keyImageId}:legend-discard:${index}`;
}

export function normalizeKeyFlossDiscardReason(reason: unknown): KeyFlossDiscardReason {
  if (reason === 'number-unreadable' || reason === 'number-area-too-small') return reason;
  return 'no-number-recognized';
}

export function getFlossIconText(floss: Floss): string {
  const number = floss.number ?? floss.number2;
  if (number) return number.slice(0, 4);
  return getStitchTypeLabel(floss.stitchType).slice(0, 2);
}

export function getFlossSymbolLabel(
  floss: Pick<Floss, 'symbolId' | 'symbolIcon' | 'symbolColor'>,
): string {
  const symbolName = getStitchSymbolById(floss.symbolId)?.name;
  if (symbolName) return t(symbolName);
  if (floss.symbolColor) return t('Farbe');
  if (floss.symbolIcon) return t('Extrahiertes Symbol-Icon');
  return t('Kein Symbol');
}

export function getFlossNumberLabel(floss: { number?: string; number2?: string }): string {
  const numbers = [floss.number, floss.number2].filter(
    (value): value is string => value !== undefined && value.length > 0,
  );
  return numbers.join(' + ');
}

export function formatFlossStrandCount(count: number): string {
  return `${count} ${count === 1 ? t('Faden') : t('Fäden')}`;
}

export function formatFlossStrandCounts(floss: {
  count: number;
  count2?: number;
  number2?: string;
}): string {
  const primary = formatFlossStrandCount(floss.count);
  if (floss.number2 && floss.count2 !== undefined) {
    return `${primary} + ${formatFlossStrandCount(floss.count2)}`;
  }
  return primary;
}

export interface XsdImagePosition {
  imageId: string;
  row: number;
  column: number;
}

export interface Project {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  activeStep: ProjectStep;
  images: ProjectImage[];
  grids: ImageGrid[];
  flosses: Floss[];
  assignments: FlossAssignment[];
  markings: ImageMarking[];
  markingActivity: MarkingActivityDay[];
  parkedFlosses: ParkedFloss[];
  parkingAutoAdvance: boolean;
  keyFlossCandidates: KeyFlossCandidate[];
  keyFlossDiscards: KeyFlossDiscard[];
  symbolThreshold: number;
  /** Whether chart images use colored cell backgrounds. */
  coloredCharts: boolean;
  /** Whether the user explicitly chose the chart color mode. */
  coloredChartsManual: boolean;
  xsdImagePositions: XsdImagePosition[];
}

export function normalizeProjectName(name: string): string {
  return name.trim();
}

export function normalizeFlossNumber(number: string | undefined): string | undefined {
  if (number === undefined) return undefined;
  // Floss numbers are numeric codes; keep leading zeros and drop non-digits.
  const digits = number.replace(/\D/g, '');
  return digits.length > 0 ? digits : undefined;
}

export function normalizeOptionalFlossCount(count: unknown): number | undefined {
  return typeof count === 'number' && Number.isInteger(count) && count >= 1 ? count : undefined;
}

// Whole numbers only; 0 and negative values are not allowed.
export function normalizeFlossCount(count: unknown): number {
  return normalizeOptionalFlossCount(count) ?? DEFAULT_FLOSS_COUNT;
}

export interface FlossIdentityInput {
  stitchType?: StitchTypeId;
  count?: number;
  count2?: number | null;
  brand?: FlossBrandId;
  number?: string;
  number2?: string;
}

export function flossIdentityKey(floss: FlossIdentityInput): string {
  const count = normalizeFlossCount(floss.count);
  return [
    floss.stitchType ?? DEFAULT_STITCH_TYPE,
    String(count),
    String(normalizeOptionalFlossCount(floss.count2) ?? count),
    resolveFlossBrand(floss.brand),
    normalizeFlossNumber(floss.number) ?? '',
    normalizeFlossNumber(floss.number2) ?? '',
  ].join('|');
}

// Optional display symbol from the bundled vector library; the extracted
// symbolIcon is kept separately for matching flosses during key extraction.
export function normalizeSymbolId(value: unknown): string | undefined {
  return normalizeStitchSymbolId(value);
}

export function normalizeFlossColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  const prefixed = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return /^#[0-9a-f]{6}$/i.test(prefixed) ? prefixed.toLowerCase() : undefined;
}

export interface CreateProjectOptions {
  id?: string;
  now?: Date;
}

export function createProject(name: string, options: CreateProjectOptions = {}): Project {
  const normalizedName = normalizeProjectName(name);
  if (!normalizedName) {
    throw new Error('Project name must not be empty.');
  }

  const timestamp = (options.now ?? new Date()).toISOString();

  return {
    schemaVersion: 1,
    id: options.id ?? createId(),
    name: normalizedName,
    createdAt: timestamp,
    updatedAt: timestamp,
    revision: 1,
    activeStep: 'images',
    images: [],
    grids: [],
    flosses: [],
    assignments: [],
    markings: [],
    markingActivity: [],
    parkedFlosses: [],
    parkingAutoAdvance: false,
    keyFlossCandidates: [],
    keyFlossDiscards: [],
    symbolThreshold: DEFAULT_SYMBOL_THRESHOLD,
    coloredCharts: false,
    coloredChartsManual: false,
    xsdImagePositions: [],
  };
}

export interface FlossInput {
  stitchType?: StitchTypeId;
  count?: number;
  count2?: number | null;
  brand?: FlossBrandId;
  number?: string;
  number2?: string;
  symbolIcon?: string;
  symbolId?: string;
  symbolColor?: string;
}

export interface CreateFlossOptions {
  id?: string;
  now?: Date;
}

export function createFloss(input: FlossInput = {}, options: CreateFlossOptions = {}): Floss {
  const count = normalizeFlossCount(input.count);
  const floss: Floss = {
    id: options.id ?? createId(),
    stitchType: input.stitchType ?? DEFAULT_STITCH_TYPE,
    count,
    brand: input.brand ?? DEFAULT_FLOSS_BRAND,
    createdAt: (options.now ?? new Date()).toISOString(),
  };

  const number = normalizeFlossNumber(input.number);
  if (number !== undefined) {
    floss.number = number;
  }
  const number2 = normalizeFlossNumber(input.number2);
  if (number2 !== undefined) {
    floss.number2 = number2;
  }
  if (input.count2 !== null) {
    const explicitCount2 = normalizeOptionalFlossCount(input.count2);
    if (explicitCount2 !== undefined) {
      floss.count2 = explicitCount2;
    } else if (number2 !== undefined) {
      // Default: a blend number uses the primary strand count unless overridden.
      floss.count2 = count;
    }
  }
  if (input.symbolIcon) {
    floss.symbolIcon = input.symbolIcon;
  }
  const symbolId = normalizeSymbolId(input.symbolId);
  if (symbolId !== undefined) {
    floss.symbolId = symbolId;
  }
  const symbolColor = normalizeFlossColor(input.symbolColor);
  if (symbolColor !== undefined) {
    floss.symbolColor = symbolColor;
  }

  return floss;
}
