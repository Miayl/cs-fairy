import { describe, expect, it } from 'vitest';
import { countUnassignedCells, getUnassignedCells } from './assignment';
import type { FlossAssignment, GridCellRef } from './model';

function assignments(...cellsPerAssignment: GridCellRef[][]): FlossAssignment[] {
  return cellsPerAssignment.map((cells) => ({
    imageId: 'image-1',
    flossId: 'floss',
    cells,
    referenceCells: [],
    dismissedCandidates: [],
  }));
}

describe('getUnassignedCells', () => {
  it('returns all cells for an empty grid and none for an empty size', () => {
    expect(getUnassignedCells([], 2, 3)).toEqual([
      { row: 0, column: 0 },
      { row: 0, column: 1 },
      { row: 0, column: 2 },
      { row: 1, column: 0 },
      { row: 1, column: 1 },
      { row: 1, column: 2 },
    ]);
    expect(getUnassignedCells([], 0, 5)).toEqual([]);
  });

  it('excludes fully assigned cells and ignores out-of-bounds cells', () => {
    const result = getUnassignedCells(
      assignments(
        [
          { row: 0, column: 0 },
          { row: 5, column: 5 },
        ],
        [{ row: 1, column: 1 }],
      ),
      2,
      2,
    );
    expect(result).toEqual([
      { row: 0, column: 1 },
      { row: 1, column: 0 },
    ]);
  });

  it('tracks partially assigned split cells and highlights the missing half', () => {
    expect(
      getUnassignedCells(assignments([{ row: 0, column: 0, part: 'topRight' }]), 1, 1),
    ).toEqual([{ row: 0, column: 0, part: 'bottomLeft' }]);
    expect(
      getUnassignedCells(
        assignments(
          [{ row: 0, column: 0, part: 'topRight' }],
          [{ row: 0, column: 0, part: 'bottomLeft' }],
        ),
        1,
        1,
      ),
    ).toEqual([]);
    expect(getUnassignedCells(assignments([{ row: 0, column: 0, part: 'topLeft' }]), 1, 1)).toEqual(
      [{ row: 0, column: 0, part: 'bottomRight' }],
    );
  });

  it('counts missing cells without allocating the full result list', () => {
    expect(countUnassignedCells([], 2, 3)).toBe(6);
    expect(countUnassignedCells([], 0, 5)).toBe(0);
    const assignmentList = assignments(
      [
        { row: 0, column: 0 },
        { row: 1, column: 1, part: 'topLeft' },
      ],
      [{ row: 0, column: 0, part: 'topLeft' }],
    );
    expect(countUnassignedCells(assignmentList, 2, 2)).toBe(
      getUnassignedCells(assignmentList, 2, 2).length,
    );
  });

  it('treats a full cell assignment as covering split halves and falls back safely', () => {
    expect(
      getUnassignedCells(
        assignments([{ row: 0, column: 0 }], [{ row: 0, column: 0, part: 'topLeft' }]),
        1,
        1,
      ),
    ).toEqual([]);
    expect(
      getUnassignedCells(
        assignments([
          { row: 0, column: 0, part: 'topLeft' },
          { row: 0, column: 0, part: 'topRight' },
        ]),
        1,
        1,
      ),
    ).toEqual([{ row: 0, column: 0 }]);
  });
});
