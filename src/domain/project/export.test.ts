import { describe, expect, it } from 'vitest';
import { createImageGrid } from '../gridding/model';
import {
  buildProjectPdfFileName,
  buildProjectXsdFileName,
  getChartExportSummaries,
  groupFlossesForLegend,
  resolveChartExportMode,
  sortFlossesForLegend,
} from './export';
import { createProject, type Floss, type ProjectImage } from './model';

function createFloss(id: string, overrides: Partial<Floss> = {}): Floss {
  return {
    id,
    stitchType: 'cross',
    count: 2,
    brand: 'anchor',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function completeGrid(imageId: string, rows = 2, columns = 2) {
  const grid = createImageGrid(imageId);
  grid.rows = rows;
  grid.columns = columns;
  grid.corners = {
    topLeft: { x: 0, y: 0 },
    topRight: { x: 1, y: 0 },
    bottomRight: { x: 1, y: 1 },
    bottomLeft: { x: 0, y: 1 },
  };
  return grid;
}

function createImage(id: string, kind: ProjectImage['kind'] = 'chart'): ProjectImage {
  return {
    id,
    kind,
    fileName: `${id}.png`,
    mimeType: 'image/png',
    size: 100,
    width: 100,
    height: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('legend floss sorting', () => {
  it('sorts by stitch type first and then numerically by number', () => {
    const flosses = [
      createFloss('french', { stitchType: 'frenchKnot', number: '1' }),
      createFloss('cross-missing'),
      createFloss('cross-379', { number: '379' }),
      createFloss('half-2', { stitchType: 'half', number: '2' }),
      createFloss('cross-3', { number: '3' }),
      createFloss('cross-10', { number: '10' }),
      createFloss('cross-310-blend', { number: '310', number2: '379' }),
      createFloss('half-10', { stitchType: 'half', number: '10' }),
      createFloss('backstitch', { stitchType: 'backstitch', number: '310' }),
    ];

    expect(sortFlossesForLegend(flosses).map((floss) => floss.id)).toEqual([
      'cross-3',
      'cross-10',
      'cross-310-blend',
      'cross-379',
      'cross-missing',
      'half-2',
      'half-10',
      'backstitch',
      'french',
    ]);
  });

  it('groups flosses into separate stitch-type categories in legend order', () => {
    const flosses = [
      createFloss('french', { stitchType: 'frenchKnot', number: '1' }),
      createFloss('cross-10', { number: '10' }),
      createFloss('half-2', { stitchType: 'half', number: '2' }),
      createFloss('cross-3', { number: '3' }),
      createFloss('quarter-1', { stitchType: 'quarter', number: '1' }),
    ];
    expect(
      groupFlossesForLegend(flosses).map((group) => ({
        stitchType: group.stitchType,
        ids: group.flosses.map((floss) => floss.id),
      })),
    ).toEqual([
      { stitchType: 'cross', ids: ['cross-3', 'cross-10'] },
      { stitchType: 'half', ids: ['half-2'] },
      { stitchType: 'quarter', ids: ['quarter-1'] },
      { stitchType: 'frenchKnot', ids: ['french'] },
    ]);
  });
});

describe('getChartExportSummaries', () => {
  it('reports incomplete grids, partial assignment and complete assignment', () => {
    const project = createProject('Export');
    project.images = [
      createImage('chart-a'),
      createImage('chart-b'),
      createImage('chart-incomplete'),
      createImage('legend', 'key'),
    ];
    const gridA = completeGrid('chart-a');
    const gridB = completeGrid('chart-b');
    const incompleteGrid = createImageGrid('chart-incomplete');
    project.grids = [gridA, gridB, incompleteGrid];
    project.assignments = [
      {
        imageId: 'chart-a',
        flossId: 'floss-1',
        cells: [{ row: 0, column: 0, part: 'topRight' }],
        referenceCells: [],
        dismissedCandidates: [],
      },
      {
        imageId: 'chart-a',
        flossId: 'floss-2',
        cells: [
          { row: 0, column: 0, part: 'bottomLeft' },
          { row: 0, column: 1 },
          { row: 1, column: 0 },
          { row: 1, column: 1 },
        ],
        referenceCells: [],
        dismissedCandidates: [],
      },
      {
        imageId: 'chart-b',
        flossId: 'floss-1',
        cells: [
          { row: 0, column: 0 },
          { row: 0, column: 1 },
          { row: 1, column: 0 },
        ],
        referenceCells: [],
        dismissedCandidates: [],
      },
    ];

    const summaries = getChartExportSummaries(project);
    expect(summaries.map((summary) => summary.image.id)).toEqual([
      'chart-a',
      'chart-b',
      'chart-incomplete',
    ]);
    expect(summaries[0]).toMatchObject({
      completeGrid: true,
      totalCells: 4,
      unassignedCells: 0,
      fullyAssigned: true,
    });
    expect(summaries[1]).toMatchObject({
      completeGrid: true,
      totalCells: 4,
      unassignedCells: 1,
      fullyAssigned: false,
    });
    expect(summaries[2]).toMatchObject({
      completeGrid: false,
      fullyAssigned: false,
    });
  });
});

describe('resolveChartExportMode', () => {
  const fullyAssigned = { completeGrid: true, fullyAssigned: true };
  const partial = { completeGrid: true, fullyAssigned: false };
  const incomplete = { completeGrid: false, fullyAssigned: false };

  it('uses the generated grid by default for fully assigned charts and allows choosing the straightened image', () => {
    expect(resolveChartExportMode(fullyAssigned)).toBe('grid');
    expect(resolveChartExportMode(fullyAssigned, 'grid')).toBe('grid');
    expect(resolveChartExportMode(fullyAssigned, 'image')).toBe('image');
  });

  it('always uses the straightened image when assignment or grid is incomplete', () => {
    expect(resolveChartExportMode(partial)).toBe('image');
    expect(resolveChartExportMode(partial, 'grid')).toBe('image');
    expect(resolveChartExportMode(incomplete, 'grid')).toBe('image');
  });
});

describe('buildProjectPdfFileName', () => {
  it('sanitizes the project name', () => {
    expect(buildProjectPdfFileName('Mein Projekt')).toBe('Mein Projekt.pdf');
    expect(buildProjectPdfFileName('A/B: C?')).toBe('A_B_ C_.pdf');
    expect(buildProjectPdfFileName('   ')).toBe('chart.pdf');
  });
});

describe('buildProjectXsdFileName', () => {
  it('sanitizes project and optional chart names', () => {
    expect(buildProjectXsdFileName('Mein Projekt')).toBe('Mein Projekt.xsd');
    expect(buildProjectXsdFileName('A/B: C?', 'Chart 1/2')).toBe('A_B_ C_ - Chart 1_2.xsd');
    expect(buildProjectXsdFileName('   ')).toBe('chart.xsd');
  });
});
