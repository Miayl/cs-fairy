import {
  CELL_SPLIT_PARTS,
  type CellPart,
  type FlossAssignment,
  type GridCellRef,
  getCellPartSplit,
  gridCellBaseKey,
} from './model';

/**
 * Returns every grid cell that is not fully assigned across all flosses.
 * Completely empty cells are returned as full cells; split cells missing one
 * half return only that missing triangle.
 */
function scanUnassignedCells(
  assignments: readonly Pick<FlossAssignment, 'cells'>[],
  rows: number,
  columns: number,
  collect: boolean,
): GridCellRef[] | number {
  const rowCount = Math.max(0, Math.floor(rows));
  const columnCount = Math.max(0, Math.floor(columns));
  if (rowCount === 0 || columnCount === 0) return collect ? [] : 0;

  const byBase = new Map<string, { hasFull: boolean; parts: Set<CellPart> }>();
  for (const assignment of assignments) {
    for (const cell of assignment.cells) {
      if (cell.row < 0 || cell.row >= rowCount || cell.column < 0 || cell.column >= columnCount) {
        continue;
      }
      const key = gridCellBaseKey(cell);
      const entry = byBase.get(key) ?? { hasFull: false, parts: new Set<CellPart>() };
      if (cell.part) entry.parts.add(cell.part);
      else entry.hasFull = true;
      byBase.set(key, entry);
    }
  }

  const missing: GridCellRef[] = [];
  let missingCount = 0;
  const addMissing = (cell: GridCellRef): void => {
    if (collect) missing.push(cell);
    else missingCount += 1;
  };
  const isSplitComplete = (parts: ReadonlySet<CellPart>, split: readonly [CellPart, CellPart]) =>
    parts.has(split[0]) && parts.has(split[1]);
  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < columnCount; column += 1) {
      const entry = byBase.get(`${row}:${column}`);
      if (!entry) {
        addMissing({ row, column });
        continue;
      }
      if (entry.hasFull) continue;
      if (
        isSplitComplete(entry.parts, CELL_SPLIT_PARTS.backslash) ||
        isSplitComplete(entry.parts, CELL_SPLIT_PARTS.slash)
      ) {
        continue;
      }
      if (entry.parts.size === 1) {
        const [present] = entry.parts;
        if (present) {
          const split = CELL_SPLIT_PARTS[getCellPartSplit(present)];
          const missingPart = split[0] === present ? split[1] : split[0];
          addMissing({ row, column, part: missingPart });
          continue;
        }
      }
      addMissing({ row, column });
    }
  }
  return collect ? missing : missingCount;
}

export function getUnassignedCells(
  assignments: readonly Pick<FlossAssignment, 'cells'>[],
  rows: number,
  columns: number,
): GridCellRef[] {
  return scanUnassignedCells(assignments, rows, columns, true) as GridCellRef[];
}

export function countUnassignedCells(
  assignments: readonly Pick<FlossAssignment, 'cells'>[],
  rows: number,
  columns: number,
): number {
  return scanUnassignedCells(assignments, rows, columns, false) as number;
}
