import { createId } from '../id';

export const PROJECT_STEPS = ['images', 'gridding', 'tracing', 'marking'] as const;

export type ProjectStep = (typeof PROJECT_STEPS)[number];

export const PROJECT_STEP_LABELS: Record<ProjectStep, string> = {
  images: 'Bilder',
  gridding: 'Gridding',
  tracing: 'Tracing',
  marking: 'Marking',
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

export interface Thread {
  id: string;
  stitchType: StitchTypeId;
  number?: string;
  createdAt: string;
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
  threads: Thread[];
}

export function normalizeProjectName(name: string): string {
  return name.trim();
}

export function normalizeThreadNumber(number: string | undefined): string | undefined {
  if (number === undefined) return undefined;
  const trimmed = number.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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
    threads: [],
  };
}

export interface ThreadInput {
  stitchType?: StitchTypeId;
  number?: string;
}

export interface CreateThreadOptions {
  id?: string;
  now?: Date;
}

export function createThread(input: ThreadInput = {}, options: CreateThreadOptions = {}): Thread {
  const thread: Thread = {
    id: options.id ?? createId(),
    stitchType: input.stitchType ?? DEFAULT_STITCH_TYPE,
    createdAt: (options.now ?? new Date()).toISOString(),
  };

  const number = normalizeThreadNumber(input.number);
  if (number !== undefined) {
    thread.number = number;
  }

  return thread;
}
