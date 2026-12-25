import {
  buildProjectXsdFileName,
  getChartExportSummaries,
  sortFlossesForLegend,
} from '../../domain/project/export';
import {
  type CellPart,
  type Floss,
  type FlossAssignment,
  type FlossBrandId,
  getFlossIconText,
  getStitchTypeLabel,
  isCellPart,
  type Project,
  resolveFlossBrand,
  type XsdImagePosition,
} from '../../domain/project/model';
import { getEffectiveXsdImagePositions } from '../../domain/project/xsd-layout';
import { getStitchSymbolById, type StitchSymbol } from '../symbols/stitch-symbols';
import { getFlossColor } from './floss-colors';
import { encodeXsdPattern, type XsdCell, type XsdColor, type XsdPaletteEntry } from './xsd-writer';

const XSD_BRAND_IDS: Record<FlossBrandId, number> = {
  anchor: 1,
  dmc: 0,
  riolis: 11,
  other: 253,
};

export interface BuildProjectXsdInput {
  project: Project;
}

export interface BuiltProjectXsd {
  bytes: Uint8Array;
  fileName: string;
  width: number;
  height: number;
  imageCount: number;
  paletteSize: number;
}

function hslToRgb(hue: number, saturation: number, lightness: number): XsdColor {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hueSection = hue / 60;
  const x = chroma * (1 - Math.abs((hueSection % 2) - 1));
  let red = 0;
  let green = 0;
  let blue = 0;
  if (hueSection < 1) [red, green, blue] = [chroma, x, 0];
  else if (hueSection < 2) [red, green, blue] = [x, chroma, 0];
  else if (hueSection < 3) [red, green, blue] = [0, chroma, x];
  else if (hueSection < 4) [red, green, blue] = [0, x, chroma];
  else if (hueSection < 5) [red, green, blue] = [x, 0, chroma];
  else [red, green, blue] = [chroma, 0, x];
  const match = lightness - chroma / 2;
  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
  };
}

function flossColor(index: number): XsdColor {
  return hslToRgb((index * 137.508) % 360, 0.58, 0.46);
}

function flossSymbolCode(floss: Floss, symbol: StitchSymbol | undefined): number {
  for (const source of [symbol?.character, getFlossIconText(floss)]) {
    const code = source?.codePointAt(0);
    if (code !== undefined && code > 0 && code <= 0xffff) return code;
  }
  return 0x3f;
}

function buildPalette(flosses: readonly Floss[]): {
  palette: XsdPaletteEntry[];
  indices: Map<string, number>;
} {
  const sorted = sortFlossesForLegend(flosses);
  const indices = new Map<string, number>();
  const palette = sorted.map((floss, index) => {
    indices.set(floss.id, index);
    const brand = resolveFlossBrand(floss.brand);
    const brandId = XSD_BRAND_IDS[brand] ?? 253;
    const strands = Math.max(1, Math.min(255, Math.floor(floss.count)));
    const blendStrands = Math.max(1, Math.min(255, Math.floor(floss.count2 ?? floss.count)));
    const symbol = getStitchSymbolById(floss.symbolId);
    const color = getFlossColor(brand, floss.number ?? floss.number2);
    const entry: XsdPaletteEntry = {
      brandId,
      number: floss.number ?? '',
      name: color?.name ?? symbol?.name ?? getStitchTypeLabel(floss.stitchType),
      color: color ? { r: color.r, g: color.g, b: color.b } : flossColor(index),
      strands,
      symbol: flossSymbolCode(floss, symbol),
    };
    if (floss.number2) {
      entry.blend = { brandId, number: floss.number2, strands: blendStrands };
    }
    return entry;
  });
  return { palette, indices };
}

interface ChartGridItem {
  imageId: string;
  rows: number;
  columns: number;
}

interface ChartGridLayout extends ChartGridItem {
  rowOffset: number;
  columnOffset: number;
}

function arrangeChartGrids(
  items: readonly ChartGridItem[],
  positions: readonly XsdImagePosition[],
): { layouts: ChartGridLayout[]; width: number; height: number } {
  const positionByImage = new Map(positions.map((position) => [position.imageId, position]));
  const resolved = items.map((item) => ({
    item,
    position: positionByImage.get(item.imageId) ?? { row: 0, column: 0 },
  }));
  const columnCount = resolved.reduce((max, entry) => Math.max(max, entry.position.column + 1), 0);
  const rowCount = resolved.reduce((max, entry) => Math.max(max, entry.position.row + 1), 0);
  const columnWidths = new Array<number>(columnCount).fill(0);
  const rowHeights = new Array<number>(rowCount).fill(0);
  for (const { item, position } of resolved) {
    columnWidths[position.column] = Math.max(columnWidths[position.column] ?? 0, item.columns);
    rowHeights[position.row] = Math.max(rowHeights[position.row] ?? 0, item.rows);
  }
  const columnOffsets: number[] = [];
  let width = 0;
  for (const columnWidth of columnWidths) {
    columnOffsets.push(width);
    width += columnWidth;
  }
  const rowOffsets: number[] = [];
  let height = 0;
  for (const rowHeight of rowHeights) {
    rowOffsets.push(height);
    height += rowHeight;
  }
  const layouts = resolved.map(({ item, position }) => ({
    ...item,
    columnOffset: columnOffsets[position.column] ?? 0,
    rowOffset: rowOffsets[position.row] ?? 0,
  }));
  return { layouts, width, height };
}

function buildCells(
  width: number,
  height: number,
  layouts: readonly ChartGridLayout[],
  assignments: readonly FlossAssignment[],
  flossIndices: ReadonlyMap<string, number>,
): XsdCell[] {
  const assignmentsByImage = new Map<string, FlossAssignment[]>();
  for (const assignment of assignments) {
    const list = assignmentsByImage.get(assignment.imageId);
    if (list) list.push(assignment);
    else assignmentsByImage.set(assignment.imageId, [assignment]);
  }
  const fullCells = new Map<number, number>();
  const partCells = new Map<number, Partial<Record<CellPart, number>>>();

  for (const layout of layouts) {
    for (const assignment of assignmentsByImage.get(layout.imageId) ?? []) {
      const paletteIndex = flossIndices.get(assignment.flossId);
      if (paletteIndex === undefined) continue;
      for (const cell of assignment.cells) {
        if (
          !Number.isInteger(cell.row) ||
          !Number.isInteger(cell.column) ||
          cell.row < 0 ||
          cell.row >= layout.rows ||
          cell.column < 0 ||
          cell.column >= layout.columns
        ) {
          continue;
        }
        const cellIndex = (layout.rowOffset + cell.row) * width + layout.columnOffset + cell.column;
        if (!cell.part) {
          fullCells.set(cellIndex, paletteIndex);
          continue;
        }
        if (!isCellPart(cell.part)) continue;
        const parts = partCells.get(cellIndex) ?? {};
        parts[cell.part] = paletteIndex;
        partCells.set(cellIndex, parts);
      }
    }
  }

  const cells: XsdCell[] = new Array(width * height);
  for (let cellIndex = 0; cellIndex < cells.length; cellIndex += 1) {
    const full = fullCells.get(cellIndex);
    if (full !== undefined) {
      cells[cellIndex] = { full };
      continue;
    }
    const parts = partCells.get(cellIndex);
    cells[cellIndex] = parts ? { parts } : {};
  }
  return cells;
}

export function buildProjectXsd(input: BuildProjectXsdInput): BuiltProjectXsd {
  const summaries = getChartExportSummaries(input.project);
  const items: ChartGridItem[] = [];

  for (const summary of summaries) {
    if (!summary.grid) continue;
    const columns = Math.floor(summary.grid.columns);
    const rows = Math.floor(summary.grid.rows);
    if (
      !Number.isSafeInteger(columns) ||
      !Number.isSafeInteger(rows) ||
      columns <= 0 ||
      rows <= 0
    ) {
      throw new Error('Für den XSD-Export wird ein gültiges Raster benötigt.');
    }
    items.push({ imageId: summary.image.id, rows, columns });
  }
  if (items.length === 0) {
    throw new Error('Für den XSD-Export wird mindestens ein Raster benötigt.');
  }

  const effectivePositions = getEffectiveXsdImagePositions(
    input.project.images,
    input.project.xsdImagePositions ?? [],
  );
  const { layouts, width, height } = arrangeChartGrids(items, effectivePositions);
  const { palette, indices } = buildPalette(input.project.flosses);
  const cells = buildCells(width, height, layouts, input.project.assignments, indices);
  const notes = summaries
    .map((summary) => summary.image.description?.trim())
    .filter((description): description is string => Boolean(description))
    .join('\n');
  const bytes = encodeXsdPattern({
    width,
    height,
    title: input.project.name,
    notes,
    palette,
    cells,
  });
  return {
    bytes,
    fileName: buildProjectXsdFileName(input.project.name),
    width,
    height,
    imageCount: layouts.length,
    paletteSize: palette.length,
  };
}

export function downloadProjectXsd(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
