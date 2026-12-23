import type { ImageGrid } from '../gridding/model';
import { createId } from '../id';

export const PROJECT_STEPS = ['images', 'gridding', 'tracing', 'marking'] as const;

export type ProjectStep = (typeof PROJECT_STEPS)[number];

export const PROJECT_STEP_LABELS: Record<ProjectStep, string> = {
  images: 'Bilder',
  gridding: 'Raster',
  tracing: 'Zuordnung',
  marking: 'Markieren',
};

export const IMAGE_KINDS = ['chart', 'key'] as const;

export type ImageKind = (typeof IMAGE_KINDS)[number];

export const STITCH_TYPES = [
  { id: 'cross', label: 'Cross' },
  { id: 'half', label: 'Half' },
  { id: 'threeQuarter', label: '3/4' },
  { id: 'quarter', label: '1/4' },
  { id: 'backstitch', label: 'Backstitch' },
  { id: 'frenchKnot', label: 'French Knot' },
] as const;

export type StitchTypeId = (typeof STITCH_TYPES)[number]['id'];

export const DEFAULT_STITCH_TYPE: StitchTypeId = 'cross';

const STITCH_TYPE_IDS = new Set<string>(STITCH_TYPES.map((stitchType) => stitchType.id));

export function isStitchTypeId(value: string): value is StitchTypeId {
  return STITCH_TYPE_IDS.has(value);
}

export function getStitchTypeLabel(stitchType: StitchTypeId): string {
  return STITCH_TYPES.find((candidate) => candidate.id === stitchType)?.label ?? stitchType;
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
  return FLOSS_BRANDS.find((candidate) => candidate.id === brandId)?.label ?? 'Sonstige';
}

export interface ProjectImage {
  id: string;
  kind: ImageKind;
  fileName: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  createdAt: string;
}

export const DEFAULT_SYMBOL_THRESHOLD = 0.8;

export interface GridCellRef {
  row: number;
  column: number;
}

export interface FlossAssignment {
  imageId: string;
  flossId: string;
  cells: GridCellRef[];
  // Cells the user clicked manually; each one seeds its own recognition pass.
  referenceCells: GridCellRef[];
  dismissedCandidates: GridCellRef[];
}

export function gridCellKey(cell: GridCellRef): string {
  return `${cell.row}:${cell.column}`;
}

export interface Floss {
  id: string;
  stitchType: StitchTypeId;
  brand?: FlossBrandId;
  number?: string;
  symbolIcon?: string;
  createdAt: string;
}

export function getFlossIconText(floss: Floss): string {
  if (floss.number) return floss.number.slice(0, 4);
  return getStitchTypeLabel(floss.stitchType).slice(0, 2);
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
  symbolThreshold: number;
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
    symbolThreshold: DEFAULT_SYMBOL_THRESHOLD,
  };
}

export interface FlossInput {
  stitchType?: StitchTypeId;
  brand?: FlossBrandId;
  number?: string;
}

export interface CreateFlossOptions {
  id?: string;
  now?: Date;
}

export function createFloss(input: FlossInput = {}, options: CreateFlossOptions = {}): Floss {
  const floss: Floss = {
    id: options.id ?? createId(),
    stitchType: input.stitchType ?? DEFAULT_STITCH_TYPE,
    brand: input.brand ?? DEFAULT_FLOSS_BRAND,
    createdAt: (options.now ?? new Date()).toISOString(),
  };

  const number = normalizeFlossNumber(input.number);
  if (number !== undefined) {
    floss.number = number;
  }

  return floss;
}
