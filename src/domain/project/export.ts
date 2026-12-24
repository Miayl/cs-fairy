import { type ImageGrid, isGridComplete } from '../gridding/model';
import { getUnassignedCells } from './assignment';
import {
  type Floss,
  type Project,
  type ProjectImage,
  STITCH_TYPES,
  type StitchTypeId,
} from './model';

export interface ChartExportSummary {
  image: ProjectImage;
  grid: ImageGrid | undefined;
  completeGrid: boolean;
  totalCells: number;
  unassignedCells: number;
  fullyAssigned: boolean;
}

export type ChartExportMode = 'grid' | 'image';

export function resolveChartExportMode(
  summary: Pick<ChartExportSummary, 'completeGrid' | 'fullyAssigned'>,
  requested?: ChartExportMode,
): ChartExportMode {
  if (!summary.completeGrid || !summary.fullyAssigned) return 'image';
  return requested === 'image' ? 'image' : 'grid';
}

export function getChartExportSummaries(project: Project): ChartExportSummary[] {
  const gridsByImage = new Map(project.grids.map((grid) => [grid.imageId, grid]));
  const assignmentsByImage = new Map<string, typeof project.assignments>();
  for (const assignment of project.assignments) {
    const list = assignmentsByImage.get(assignment.imageId) ?? [];
    list.push(assignment);
    assignmentsByImage.set(assignment.imageId, list);
  }

  return project.images
    .filter((image) => image.kind === 'chart')
    .map((image) => {
      const grid = gridsByImage.get(image.id);
      const completeGrid = Boolean(grid && isGridComplete(grid.corners));
      const totalCells = grid ? grid.rows * grid.columns : 0;
      const unassignedCells =
        completeGrid && grid
          ? getUnassignedCells(assignmentsByImage.get(image.id) ?? [], grid.rows, grid.columns)
              .length
          : totalCells;
      return {
        image,
        grid,
        completeGrid,
        totalCells,
        unassignedCells,
        fullyAssigned: completeGrid && unassignedCells === 0,
      };
    });
}

const STITCH_TYPE_ORDER = new Map(STITCH_TYPES.map((stitchType, index) => [stitchType.id, index]));

function compareOptionalNumbers(left: string | undefined, right: string | undefined): number {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }
  return left.localeCompare(right, undefined, { numeric: true });
}

export function compareFlossesForLegend(left: Floss, right: Floss): number {
  const typeDifference =
    (STITCH_TYPE_ORDER.get(left.stitchType) ?? Number.MAX_SAFE_INTEGER) -
    (STITCH_TYPE_ORDER.get(right.stitchType) ?? Number.MAX_SAFE_INTEGER);
  if (typeDifference !== 0) return typeDifference;

  const primaryNumberDifference = compareOptionalNumbers(
    left.number ?? left.number2,
    right.number ?? right.number2,
  );
  if (primaryNumberDifference !== 0) return primaryNumberDifference;

  const secondaryNumberDifference = compareOptionalNumbers(left.number2, right.number2);
  if (secondaryNumberDifference !== 0) return secondaryNumberDifference;

  const brandDifference = (left.brand ?? '').localeCompare(right.brand ?? '');
  if (brandDifference !== 0) return brandDifference;

  return left.id.localeCompare(right.id);
}

export function sortFlossesForLegend(flosses: readonly Floss[]): Floss[] {
  return [...flosses].sort(compareFlossesForLegend);
}

export interface LegendFlossGroup {
  stitchType: StitchTypeId;
  flosses: Floss[];
}

export function groupFlossesForLegend(flosses: readonly Floss[]): LegendFlossGroup[] {
  const groups = new Map<StitchTypeId, Floss[]>();
  for (const floss of sortFlossesForLegend(flosses)) {
    const group = groups.get(floss.stitchType);
    if (group) group.push(floss);
    else groups.set(floss.stitchType, [floss]);
  }
  return [...groups.entries()].map(([stitchType, groupedFlosses]) => ({
    stitchType,
    flosses: groupedFlosses,
  }));
}

function sanitizeFileNamePart(value: string): string {
  const printable = [...value.trim()]
    .map((character) => (character.charCodeAt(0) < 32 ? '_' : character))
    .join('');
  return (
    printable
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .slice(0, 80) || 'chart'
  );
}

export function buildProjectPdfFileName(projectName: string): string {
  return `${sanitizeFileNamePart(projectName)}.pdf`;
}

export function buildProjectXsdFileName(projectName: string, imageName?: string): string {
  const project = sanitizeFileNamePart(projectName);
  if (!imageName) return `${project}.xsd`;
  return `${project} - ${sanitizeFileNamePart(imageName)}.xsd`;
}
