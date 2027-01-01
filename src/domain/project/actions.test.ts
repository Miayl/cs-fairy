import { describe, expect, it } from 'vitest';
import {
  createDefaultMajorCurves,
  createDefaultMajorLineBoundaryOffsets,
  createDefaultMajorLineBoundaryWaves,
  createDefaultMajorLineIntersections,
  createDefaultMajorWaves,
  createDefaultWarpPoints,
  createImageGrid,
  isDefaultWarpPoints,
  MAX_GRID_SIZE,
} from '../gridding/model';
import { transitionProject } from './actions';
import {
  createFloss,
  createProject,
  type GridCellRef,
  type Project,
  type ProjectImage,
} from './model';

const baseProject = createProject('Chart', {
  id: 'project-1',
  now: new Date('2026-01-01T00:00:00.000Z'),
});

const chartImage: ProjectImage = {
  id: 'image-1',
  kind: 'chart',
  fileName: 'chart.png',
  mimeType: 'image/png',
  size: 1234,
  width: 100,
  height: 200,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('transitionProject', () => {
  it('renames a project with trimmed input', () => {
    const transition = transitionProject(baseProject, {
      type: 'renameProject',
      name: '  New name  ',
    });

    expect(transition.project.name).toBe('New name');
    expect(transition.patches.length).toBeGreaterThan(0);
  });

  it('does not create a transition for an empty name', () => {
    const transition = transitionProject(baseProject, { type: 'renameProject', name: '   ' });

    expect(transition.patches).toHaveLength(0);
  });

  it('tracks automatic and manual colored chart modes', () => {
    const autoColored = transitionProject(baseProject, {
      type: 'setColoredCharts',
      colored: true,
    });
    expect(autoColored.project.coloredCharts).toBe(true);
    expect(autoColored.project.coloredChartsManual).toBe(false);

    const manualMonochrome = transitionProject(autoColored.project, {
      type: 'setColoredCharts',
      colored: false,
      manual: true,
    });
    expect(manualMonochrome.project.coloredCharts).toBe(false);
    expect(manualMonochrome.project.coloredChartsManual).toBe(true);

    const automaticAfterManual = transitionProject(manualMonochrome.project, {
      type: 'setColoredCharts',
      colored: true,
    });
    expect(automaticAfterManual.patches).toHaveLength(0);
    expect(automaticAfterManual.project.coloredCharts).toBe(false);

    const manualSameValue = transitionProject(manualMonochrome.project, {
      type: 'setColoredCharts',
      colored: false,
      manual: true,
    });
    expect(manualSameValue.patches).toHaveLength(0);

    const manualColored = transitionProject(manualMonochrome.project, {
      type: 'setColoredCharts',
      colored: true,
      manual: true,
    });
    expect(manualColored.project.coloredCharts).toBe(true);
    expect(manualColored.project.coloredChartsManual).toBe(true);

    const importedColored = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
      detectedColoredCharts: true,
    });
    expect(importedColored.project.coloredCharts).toBe(true);
    expect(importedColored.project.coloredChartsManual).toBe(false);

    const manualImportIgnored = transitionProject(manualMonochrome.project, {
      type: 'addImage',
      image: chartImage,
      detectedColoredCharts: true,
    });
    expect(manualImportIgnored.project.coloredCharts).toBe(false);
    expect(manualImportIgnored.project.coloredChartsManual).toBe(true);

    const resetToAuto = transitionProject(manualMonochrome.project, {
      type: 'resetColoredCharts',
      colored: true,
    });
    expect(resetToAuto.project.coloredCharts).toBe(true);
    expect(resetToAuto.project.coloredChartsManual).toBe(false);

    const resetUnchanged = transitionProject(resetToAuto.project, {
      type: 'resetColoredCharts',
      colored: true,
    });
    expect(resetUnchanged.patches).toHaveLength(0);
  });

  it('changes the active step', () => {
    const transition = transitionProject(baseProject, {
      type: 'setActiveStep',
      step: 'tracing',
    });

    expect(transition.project.activeStep).toBe('tracing');
  });

  it('adds and updates a floss', () => {
    const floss = {
      id: 'floss-1',
      stitchType: 'cross' as const,
      count: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const added = transitionProject(baseProject, { type: 'addFloss', floss });
    expect(added.project.flosses).toEqual([floss]);

    const updated = transitionProject(added.project, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { stitchType: 'threeQuarter', brand: 'anchor', number: ' DMC 310 ' },
    });

    expect(updated.project.flosses[0]).toMatchObject({
      stitchType: 'threeQuarter',
      brand: 'anchor',
      number: '310',
    });
  });

  it('clears a floss number when updated with an empty value', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        number: '310',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const updated = transitionProject(withFloss, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { number: '', number2: '' },
    });

    expect(updated.project.flosses[0].number).toBeUndefined();
    expect(updated.project.flosses[0].number2).toBeUndefined();
  });

  it('updates a second blend number on a floss', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'dmc',
        number: '310',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const updated = transitionProject(withFloss, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { number2: ' 379 ' },
    });
    expect(updated.project.flosses[0]).toMatchObject({ number: '310', number2: '379' });
  });

  it('updates or clears a bundled display symbol while keeping the extracted icon', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'half',
        count: 2,
        brand: 'anchor',
        symbolIcon: 'data:image/png;base64,EXTRACTED',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const updated = transitionProject(withFloss, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolId: ' u2605 ' },
    });
    expect(updated.project.flosses[0]).toMatchObject({
      symbolIcon: 'data:image/png;base64,EXTRACTED',
      symbolId: 'u2605',
    });

    const cleared = transitionProject(updated.project, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolId: null },
    });
    expect(cleared.project.flosses[0]?.symbolId).toBeUndefined();
    expect(cleared.project.flosses[0]?.symbolIcon).toBe('data:image/png;base64,EXTRACTED');
  });

  it('switches between symbol and color swatch icons while keeping the extracted icon', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        symbolIcon: 'data:image/png;base64,EXTRACTED',
        symbolId: 'u2605',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const colored = transitionProject(withFloss, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolColor: ' #D32F2F ' },
    });
    expect(colored.project.flosses[0]).toMatchObject({
      symbolColor: '#d32f2f',
      symbolIcon: 'data:image/png;base64,EXTRACTED',
    });
    expect(colored.project.flosses[0]?.symbolId).toBeUndefined();

    const symbolized = transitionProject(colored.project, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolId: 'u25a0' },
    });
    expect(symbolized.project.flosses[0]?.symbolId).toBe('u25a0');
    expect(symbolized.project.flosses[0]?.symbolColor).toBeUndefined();
    expect(symbolized.project.flosses[0]?.symbolIcon).toBe('data:image/png;base64,EXTRACTED');

    const recolored = transitionProject(symbolized.project, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolColor: '#00897B' },
    });
    const cleared = transitionProject(recolored.project, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolId: null, symbolColor: null },
    });
    expect(cleared.project.flosses[0]?.symbolId).toBeUndefined();
    expect(cleared.project.flosses[0]?.symbolColor).toBeUndefined();
    expect(cleared.project.flosses[0]?.symbolIcon).toBe('data:image/png;base64,EXTRACTED');

    const invalidClears = transitionProject(colored.project, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { symbolColor: 'not-a-color' },
    });
    expect(invalidClears.project.flosses[0]?.symbolColor).toBeUndefined();
  });

  it('updates floss count only with positive whole numbers', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const updated = transitionProject(withFloss, {
      type: 'updateFloss',
      flossId: 'floss-1',
      changes: { count: 5 },
    });
    expect(updated.project.flosses[0]?.count).toBe(5);

    for (const invalid of [0, -1, 2.5, Number.NaN]) {
      expect(
        transitionProject(updated.project, {
          type: 'updateFloss',
          flossId: 'floss-1',
          changes: { count: invalid },
        }).patches,
      ).toHaveLength(0);
      expect(updated.project.flosses[0]?.count).toBe(5);
    }
  });

  it('ignores duplicate floss IDs', () => {
    const floss = {
      id: 'floss-1',
      stitchType: 'cross' as const,
      count: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const withFloss = transitionProject(baseProject, { type: 'addFloss', floss }).project;

    expect(transitionProject(withFloss, { type: 'addFloss', floss }).patches).toHaveLength(0);
  });

  it('rejects duplicate floss identities and reuses the existing floss when assigning cells', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        number: '310',
        number2: '379',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;
    const duplicate = {
      id: 'floss-2',
      stitchType: 'cross' as const,
      count: 2,
      brand: 'anchor' as const,
      number: ' DMC 310 ',
      number2: '379',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    expect(
      transitionProject(withFloss, { type: 'addFloss', floss: duplicate }).patches,
    ).toHaveLength(0);
    const distinct = transitionProject(withFloss, {
      type: 'addFloss',
      floss: { ...duplicate, id: 'floss-3', number2: '380' },
    });
    expect(distinct.project.flosses).toHaveLength(2);

    const withImage = transitionProject(withFloss, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const assigned = transitionProject(withImage, {
      type: 'assignGridCells',
      imageId: chartImage.id,
      flossId: duplicate.id,
      cells: [{ row: 0, column: 0 }],
      newFloss: duplicate,
    });
    expect(assigned.project.flosses.map((floss) => floss.id)).toEqual(['floss-1']);
    expect(assigned.project.assignments[0]).toMatchObject({
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0 }],
    });
  });

  it('does not create duplicate flosses when accepting key legend candidates', () => {
    const keyImage: ProjectImage = { ...chartImage, id: 'key-duplicate', kind: 'key' };
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: keyImage,
    }).project;
    const withFloss = transitionProject(withImage, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        number: '310',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;
    const withCandidates = transitionProject(withFloss, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-dup',
          keyImageId: keyImage.id,
          brand: 'anchor',
          stitchType: 'cross',
          count: 2,
          number: '310',
        },
        {
          id: 'candidate-new',
          keyImageId: keyImage.id,
          brand: 'anchor',
          stitchType: 'cross',
          count: 2,
          number: '500',
        },
      ],
    }).project;
    const accepted = transitionProject(withCandidates, {
      type: 'acceptKeyFlossCandidates',
      candidateIds: ['candidate-dup', 'candidate-new'],
    }).project;
    expect(accepted.flosses).toHaveLength(2);
    expect(accepted.flosses[0]?.id).toBe('floss-1');
    expect(accepted.flosses[1]).toMatchObject({
      brand: 'anchor',
      stitchType: 'cross',
      number: '500',
    });
    expect(accepted.keyFlossCandidates).toEqual([]);
  });

  it('removes a floss', () => {
    const withFloss = transitionProject(baseProject, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const removed = transitionProject(withFloss, {
      type: 'removeFloss',
      flossId: 'floss-1',
    });

    expect(removed.project.flosses).toEqual([]);
  });

  it('adds and removes an image', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    });

    expect(withImage.project.images).toEqual([chartImage]);

    const withoutImage = transitionProject(withImage.project, {
      type: 'removeImage',
      imageId: 'image-1',
    });

    expect(withoutImage.project.images).toEqual([]);
  });

  it('ignores duplicate images', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const duplicate = transitionProject(withImage, { type: 'addImage', image: chartImage });
    expect(duplicate.patches).toHaveLength(0);
  });

  it('changes the kind of an image', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const changed = transitionProject(withImage, {
      type: 'setImageKind',
      imageId: chartImage.id,
      kind: 'key',
    });

    expect(changed.project.images[0].kind).toBe('key');
    expect(
      transitionProject(changed.project, {
        type: 'setImageKind',
        imageId: chartImage.id,
        kind: 'key',
      }).patches,
    ).toHaveLength(0);
  });

  it('updates and clears image display name and description with trimmed input', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const updated = transitionProject(withImage, {
      type: 'updateImageDetails',
      imageId: chartImage.id,
      displayName: '  Cover chart  ',
      description: '  Front page\nCheck colors  ',
    });
    expect(updated.project.images[0]).toMatchObject({
      fileName: 'chart.png',
      displayName: 'Cover chart',
      description: 'Front page\nCheck colors',
    });

    const partial = transitionProject(updated.project, {
      type: 'updateImageDetails',
      imageId: chartImage.id,
      displayName: '  ',
    });
    expect(partial.project.images[0]?.displayName).toBeUndefined();
    expect(partial.project.images[0]?.description).toBe('Front page\nCheck colors');

    const cleared = transitionProject(partial.project, {
      type: 'updateImageDetails',
      imageId: chartImage.id,
      description: '',
    });
    expect(cleared.project.images[0]?.description).toBeUndefined();
  });

  it('moves images within the project order', () => {
    const secondImage: ProjectImage = { ...chartImage, id: 'image-2', fileName: 'second.png' };
    const thirdImage: ProjectImage = { ...chartImage, id: 'image-3', fileName: 'third.png' };
    let project = transitionProject(baseProject, { type: 'addImage', image: chartImage }).project;
    project = transitionProject(project, { type: 'addImage', image: secondImage }).project;
    project = transitionProject(project, { type: 'addImage', image: thirdImage }).project;

    const movedUp = transitionProject(project, {
      type: 'moveImage',
      imageId: 'image-3',
      toIndex: 0,
    });
    expect(movedUp.project.images.map((image) => image.id)).toEqual([
      'image-3',
      'image-1',
      'image-2',
    ]);

    const movedDown = transitionProject(movedUp.project, {
      type: 'moveImage',
      imageId: 'image-3',
      toIndex: 2,
    });
    expect(movedDown.project.images.map((image) => image.id)).toEqual([
      'image-1',
      'image-2',
      'image-3',
    ]);
  });

  it('does nothing when moving an image to its current position', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    expect(
      transitionProject(withImage, { type: 'moveImage', imageId: 'image-1', toIndex: 0 }).patches,
    ).toHaveLength(0);
  });

  it('sets grid corners only for chart images and clamps coordinates', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const withCorner = transitionProject(withImage, {
      type: 'setGridCorner',
      imageId: chartImage.id,
      corner: 'topLeft',
      point: { x: -0.2, y: 1.3 },
    });

    expect(withCorner.project.grids).toEqual([
      {
        imageId: chartImage.id,
        corners: { topLeft: { x: 0, y: 1 } },
        rows: 10,
        columns: 10,
        verticalMajorPositions: [],
        horizontalMajorPositions: [],
        verticalMajorIndexes: [],
        horizontalMajorIndexes: [],
        verticalMajorCurves: [],
        horizontalMajorCurves: [],
        verticalMajorWaves: [],
        horizontalMajorWaves: [],
        majorLineIntersectionOffsets: [],
        majorLineBoundaryOffsets: createDefaultMajorLineBoundaryOffsets(0, 0),
        majorLineBoundaryWaves: createDefaultMajorLineBoundaryWaves(),
        warpPoints: createDefaultWarpPoints(),
        straighteningEnabled: false,
      },
    ]);
  });

  it('updates grid size, clamps bounds and resets corners', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const withCorner = transitionProject(withImage, {
      type: 'setGridCorner',
      imageId: chartImage.id,
      corner: 'topLeft',
      point: { x: 0.1, y: 0.2 },
    }).project;

    const resized = transitionProject(withCorner, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25.4,
      columns: 1000,
    });

    expect(resized.project.grids[0]).toMatchObject({
      rows: 25,
      columns: MAX_GRID_SIZE,
      horizontalMajorPositions: [10 / 25, 20 / 25],
    });
    expect(resized.project.grids[0].verticalMajorPositions).toHaveLength(49);
    expect(resized.project.grids[0].verticalMajorPositions[0]).toBeCloseTo(10 / MAX_GRID_SIZE);
    expect(resized.project.grids[0].verticalMajorPositions[48]).toBeCloseTo(490 / MAX_GRID_SIZE);

    const reset = transitionProject(resized.project, {
      type: 'resetGridCorners',
      imageId: chartImage.id,
    });
    expect(reset.project.grids[0].corners).toEqual({});
    expect(reset.project.grids[0].rows).toBe(25);

    expect(
      transitionProject(reset.project, {
        type: 'resetGridCorners',
        imageId: chartImage.id,
      }).patches,
    ).toHaveLength(0);
  });

  it('drops out-of-bounds markings when the grid shrinks', () => {
    const project = createProject('Markierungen', { id: 'project-1' });
    project.images = [chartImage];
    const grid = createImageGrid(chartImage.id);
    grid.rows = 10;
    grid.columns = 10;
    project.grids = [grid];
    project.markings = [
      {
        imageId: chartImage.id,
        cells: [
          { row: 1, column: 1 },
          { row: 8, column: 8 },
        ],
      },
    ];

    const resized = transitionProject(project, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 5,
      columns: 5,
    }).project;
    expect(resized.markings).toEqual([{ imageId: chartImage.id, cells: [{ row: 1, column: 1 }] }]);

    const emptied = transitionProject(
      {
        ...project,
        markings: [{ imageId: chartImage.id, cells: [{ row: 8, column: 8 }] }],
      },
      { type: 'setGridSize', imageId: chartImage.id, rows: 5 },
    ).project;
    expect(emptied.markings).toEqual([]);
  });

  it('moves major grid lines continuously within bounds and resets them on size changes', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;
    expect(resized.grids[0].verticalMajorPositions).toEqual([0.4, 0.8]);

    const moved = transitionProject(resized, {
      type: 'moveGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      position: 0.437,
    });
    expect(moved.project.grids[0].verticalMajorPositions[0]).toBe(0.437);
    expect(moved.project.grids[0].verticalMajorPositions[1]).toBe(0.8);
    expect(moved.project.grids[0].verticalMajorIndexes).toEqual([11, 20]);

    const clamped = transitionProject(moved.project, {
      type: 'moveGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      position: 0.9,
    });
    expect(clamped.project.grids[0].verticalMajorPositions[0]).toBeCloseTo(0.8 - 0.0005);

    const horizontal = transitionProject(clamped.project, {
      type: 'moveGridMajorLine',
      imageId: chartImage.id,
      axis: 'horizontal',
      lineIndex: 1,
      position: 0.873,
    });
    expect(horizontal.project.grids[0].horizontalMajorPositions[0]).toBe(0.4);
    expect(horizontal.project.grids[0].horizontalMajorPositions[1]).toBe(0.873);
    expect(horizontal.project.grids[0].horizontalMajorIndexes).toEqual([10, 22]);

    const resizedAgain = transitionProject(horizontal.project, {
      type: 'setGridSize',
      imageId: chartImage.id,
      columns: 35,
    });
    expect(resizedAgain.project.grids[0].verticalMajorPositions).toEqual([
      10 / 35,
      20 / 35,
      30 / 35,
    ]);
    expect(resizedAgain.project.grids[0].verticalMajorIndexes).toEqual([10, 20, 30]);
    expect(resizedAgain.project.grids[0].horizontalMajorPositions).toEqual([0.4, 0.873]);
    expect(resizedAgain.project.grids[0].horizontalMajorIndexes).toEqual([10, 22]);
  });

  it('adds vertical and horizontal major lines in sorted order', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;

    const vertical = transitionProject(resized, {
      type: 'addGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      position: 0.62,
    });
    expect(vertical.project.grids[0].verticalMajorPositions).toEqual([0.4, 0.62, 0.8]);
    expect(vertical.project.grids[0].verticalMajorIndexes).toEqual([10, 16, 20]);
    expect(vertical.project.grids[0].verticalMajorCurves).toEqual(createDefaultMajorCurves(3, 3));

    const horizontal = transitionProject(vertical.project, {
      type: 'addGridMajorLine',
      imageId: chartImage.id,
      axis: 'horizontal',
      position: 0.15,
    });
    expect(horizontal.project.grids[0].horizontalMajorPositions).toEqual([0.15, 0.4, 0.8]);
    expect(horizontal.project.grids[0].horizontalMajorIndexes).toEqual([4, 10, 20]);
    expect(horizontal.project.grids[0].horizontalMajorCurves).toEqual(
      createDefaultMajorCurves(3, 4),
    );

    expect(
      transitionProject(horizontal.project, {
        type: 'addGridMajorLine',
        imageId: chartImage.id,
        axis: 'vertical',
        position: 0.4001,
      }).patches,
    ).toHaveLength(0);

    const curved = transitionProject(horizontal.project, {
      type: 'setGridMajorLineCurvePoint',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 1,
      segmentIndex: 1,
      handleIndex: 1,
      offset: 0.05,
    });
    expect(curved.project.grids[0].verticalMajorCurves[1]).toEqual([0, 0, 0, 0.05, 0, 0, 0, 0]);
    const clampedCurve = transitionProject(curved.project, {
      type: 'setGridMajorLineCurvePoint',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 1,
      segmentIndex: 2,
      handleIndex: 0,
      offset: 0.9,
    });
    expect(clampedCurve.project.grids[0].verticalMajorCurves[1]?.[4]).toBeCloseTo(0.38);
    expect(
      transitionProject(clampedCurve.project, {
        type: 'setGridMajorLineCurvePoint',
        imageId: chartImage.id,
        axis: 'vertical',
        lineIndex: 1,
        segmentIndex: 0,
        handleIndex: 2,
        offset: 0.1,
      }).patches,
    ).toHaveLength(0);

    const removed = transitionProject(clampedCurve.project, {
      type: 'removeGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 1,
    });
    expect(removed.project.grids[0].verticalMajorPositions).toEqual([0.4, 0.8]);
    expect(removed.project.grids[0].verticalMajorIndexes).toEqual([10, 20]);
    expect(removed.project.grids[0].verticalMajorCurves).toEqual(createDefaultMajorCurves(2, 4));

    expect(
      transitionProject(removed.project, {
        type: 'removeGridMajorLine',
        imageId: chartImage.id,
        axis: 'horizontal',
        lineIndex: 9,
      }).patches,
    ).toHaveLength(0);
  });

  it('adds, moves and removes local major line wave points', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;

    const added = transitionProject(resized, {
      type: 'addGridMajorLineWavePoint',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      segmentIndex: 1,
      position: 0.4,
    });
    expect(added.project.grids[0].verticalMajorWaves[0]).toEqual([
      { segmentIndex: 1, position: 0.4, offset: 0 },
    ]);
    expect(added.project.grids[0].horizontalMajorWaves).toEqual(createDefaultMajorWaves(2));

    const moved = transitionProject(added.project, {
      type: 'setGridMajorLineWavePoint',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      waveIndex: 0,
      offset: 0.05,
    });
    expect(moved.project.grids[0].verticalMajorWaves[0]?.[0]?.offset).toBeCloseTo(0.05);

    const clamped = transitionProject(moved.project, {
      type: 'setGridMajorLineWavePoint',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      waveIndex: 0,
      offset: 2,
    });
    expect(clamped.project.grids[0].verticalMajorWaves[0]?.[0]?.offset).toBeCloseTo(0.6);

    const reset = transitionProject(clamped.project, {
      type: 'resetGridWarp',
      imageId: chartImage.id,
    });
    expect(reset.project.grids[0].verticalMajorWaves).toEqual(createDefaultMajorWaves(2));

    const removed = transitionProject(clamped.project, {
      type: 'removeGridMajorLineWavePoint',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      waveIndex: 0,
    });
    expect(removed.project.grids[0].verticalMajorWaves[0]).toEqual([]);
  });

  it('adds, moves and removes wave points on grid boundary edges', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;

    const added = transitionProject(resized, {
      type: 'addGridBoundaryWavePoint',
      imageId: chartImage.id,
      edge: 'bottom',
      position: 0.42,
    });
    expect(added.project.grids[0].majorLineBoundaryWaves.bottom).toEqual([
      { segmentIndex: 0, position: 0.42, offset: 0 },
    ]);
    expect(added.project.grids[0].majorLineBoundaryWaves.top).toEqual([]);

    const clampedPosition = transitionProject(resized, {
      type: 'addGridBoundaryWavePoint',
      imageId: chartImage.id,
      edge: 'top',
      position: 0.405,
    });
    expect(clampedPosition.project.grids[0].majorLineBoundaryWaves.top[0]?.position).toBeCloseTo(
      0.42,
    );

    const moved = transitionProject(added.project, {
      type: 'setGridBoundaryWavePoint',
      imageId: chartImage.id,
      edge: 'bottom',
      waveIndex: 0,
      offset: 0.08,
    });
    expect(moved.project.grids[0].majorLineBoundaryWaves.bottom[0]?.offset).toBeCloseTo(0.08);

    const clamped = transitionProject(moved.project, {
      type: 'setGridBoundaryWavePoint',
      imageId: chartImage.id,
      edge: 'bottom',
      waveIndex: 0,
      offset: -4,
    });
    expect(clamped.project.grids[0].majorLineBoundaryWaves.bottom[0]?.offset).toBe(-1);

    expect(
      transitionProject(clamped.project, {
        type: 'addGridBoundaryWavePoint',
        imageId: chartImage.id,
        edge: 'top',
        position: 1,
      }).patches,
    ).toHaveLength(0);
    expect(
      transitionProject(clamped.project, {
        type: 'setGridBoundaryWavePoint',
        imageId: chartImage.id,
        edge: 'bottom',
        waveIndex: 3,
        offset: 0.1,
      }).patches,
    ).toHaveLength(0);

    const removed = transitionProject(clamped.project, {
      type: 'removeGridBoundaryWavePoint',
      imageId: chartImage.id,
      edge: 'bottom',
      waveIndex: 0,
    });
    expect(removed.project.grids[0].majorLineBoundaryWaves.bottom).toEqual([]);

    const reset = transitionProject(clamped.project, {
      type: 'resetGridWarp',
      imageId: chartImage.id,
    });
    expect(reset.project.grids[0].majorLineBoundaryWaves).toEqual(
      createDefaultMajorLineBoundaryWaves(),
    );
  });

  it('moves thick line endpoints along the grid boundary edges', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;

    const top = transitionProject(resized, {
      type: 'setGridMajorLineBoundaryPoint',
      imageId: chartImage.id,
      edge: 'top',
      lineIndex: 0,
      offset: { u: 0.05, v: 0.02 },
    });
    expect(top.project.grids[0].majorLineBoundaryOffsets.verticalTop[0]).toEqual({
      u: 0.05,
      v: 0.02,
    });

    const clamped = transitionProject(top.project, {
      type: 'setGridMajorLineBoundaryPoint',
      imageId: chartImage.id,
      edge: 'left',
      lineIndex: 1,
      offset: { u: 0.03, v: -0.9 },
    });
    expect(clamped.project.grids[0].majorLineBoundaryOffsets.horizontalLeft[1]?.u).toBeCloseTo(
      0.03,
    );
    expect(clamped.project.grids[0].majorLineBoundaryOffsets.horizontalLeft[1]?.v).toBeCloseTo(
      -0.9,
    );

    const boundaryClamped = transitionProject(clamped.project, {
      type: 'setGridMajorLineBoundaryPoint',
      imageId: chartImage.id,
      edge: 'bottom',
      lineIndex: 0,
      offset: { u: 2, v: -2 },
    });
    expect(boundaryClamped.project.grids[0].majorLineBoundaryOffsets.verticalBottom[0]).toEqual({
      u: 1,
      v: -1,
    });

    expect(
      transitionProject(clamped.project, {
        type: 'setGridMajorLineBoundaryPoint',
        imageId: chartImage.id,
        edge: 'right',
        lineIndex: 9,
        offset: { u: 0.1, v: 0.1 },
      }).patches,
    ).toHaveLength(0);

    const reset = transitionProject(clamped.project, {
      type: 'resetGridWarp',
      imageId: chartImage.id,
    });
    expect(reset.project.grids[0].majorLineBoundaryOffsets).toEqual(
      createDefaultMajorLineBoundaryOffsets(2, 2),
    );
  });

  it('moves shared major line intersections and resets them with the warp mesh', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;
    expect(resized.grids[0].majorLineIntersectionOffsets).toEqual(
      createDefaultMajorLineIntersections(2, 2),
    );

    const moved = transitionProject(resized, {
      type: 'setGridMajorLineIntersection',
      imageId: chartImage.id,
      verticalLineIndex: 1,
      horizontalLineIndex: 0,
      offset: { u: 0.05, v: -0.03 },
    });
    expect(moved.project.grids[0].majorLineIntersectionOffsets[1]?.[0]).toEqual({
      u: 0.05,
      v: -0.03,
    });

    const clamped = transitionProject(moved.project, {
      type: 'setGridMajorLineIntersection',
      imageId: chartImage.id,
      verticalLineIndex: 1,
      horizontalLineIndex: 1,
      offset: { u: 0.9, v: -0.9 },
    });
    expect(clamped.project.grids[0].majorLineIntersectionOffsets[1]?.[1]?.u).toBeCloseTo(0.2);
    expect(clamped.project.grids[0].majorLineIntersectionOffsets[1]?.[1]?.v).toBeCloseTo(-0.8);

    const reset = transitionProject(clamped.project, {
      type: 'resetGridWarp',
      imageId: chartImage.id,
    });
    expect(reset.project.grids[0].majorLineIntersectionOffsets).toEqual(
      createDefaultMajorLineIntersections(2, 2),
    );
  });

  it('resets only affected curves and intersections when major lines change', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 25,
      columns: 25,
    }).project;

    const curved = [
      {
        type: 'setGridMajorLineCurvePoint' as const,
        axis: 'vertical' as const,
        lineIndex: 0,
        segmentIndex: 0,
        handleIndex: 0,
        offset: 0.01,
      },
      {
        type: 'setGridMajorLineCurvePoint' as const,
        axis: 'vertical' as const,
        lineIndex: 1,
        segmentIndex: 0,
        handleIndex: 0,
        offset: 0.02,
      },
      {
        type: 'setGridMajorLineCurvePoint' as const,
        axis: 'horizontal' as const,
        lineIndex: 0,
        segmentIndex: 0,
        handleIndex: 0,
        offset: 0.03,
      },
      {
        type: 'setGridMajorLineCurvePoint' as const,
        axis: 'horizontal' as const,
        lineIndex: 1,
        segmentIndex: 0,
        handleIndex: 0,
        offset: 0.04,
      },
    ].reduce(
      (project, action) =>
        transitionProject(project, {
          ...action,
          imageId: chartImage.id,
        }).project,
      resized,
    );

    const intersections = [
      { verticalLineIndex: 0, horizontalLineIndex: 0, offset: { u: 0.01, v: 0.02 } },
      { verticalLineIndex: 1, horizontalLineIndex: 0, offset: { u: 0.03, v: 0.04 } },
      { verticalLineIndex: 0, horizontalLineIndex: 1, offset: { u: 0.05, v: 0.06 } },
      { verticalLineIndex: 1, horizontalLineIndex: 1, offset: { u: 0.07, v: 0.08 } },
    ];
    const state = intersections.reduce(
      (project, entry) =>
        transitionProject(project, {
          type: 'setGridMajorLineIntersection',
          imageId: chartImage.id,
          ...entry,
        }).project,
      curved,
    );

    const movedVertical = transitionProject(state, {
      type: 'moveGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
      position: 0.35,
    });
    expect(movedVertical.project.grids[0].verticalMajorCurves[0]?.[0]).toBeCloseTo(0.01);
    expect(movedVertical.project.grids[0].verticalMajorCurves[1]?.[0]).toBeCloseTo(0.02);
    expect(movedVertical.project.grids[0].horizontalMajorCurves).toEqual(
      createDefaultMajorCurves(2, 3),
    );
    expect(movedVertical.project.grids[0].majorLineIntersectionOffsets).toEqual([
      [
        { u: 0, v: 0 },
        { u: 0, v: 0 },
      ],
      [
        { u: 0.03, v: 0.04 },
        { u: 0.07, v: 0.08 },
      ],
    ]);

    const movedHorizontal = transitionProject(state, {
      type: 'moveGridMajorLine',
      imageId: chartImage.id,
      axis: 'horizontal',
      lineIndex: 1,
      position: 0.75,
    });
    expect(movedHorizontal.project.grids[0].horizontalMajorCurves[0]?.[0]).toBeCloseTo(0.03);
    expect(movedHorizontal.project.grids[0].horizontalMajorCurves[1]?.[0]).toBeCloseTo(0.04);
    expect(movedHorizontal.project.grids[0].verticalMajorCurves).toEqual(
      createDefaultMajorCurves(2, 3),
    );
    expect(movedHorizontal.project.grids[0].majorLineIntersectionOffsets).toEqual([
      [
        { u: 0.01, v: 0.02 },
        { u: 0, v: 0 },
      ],
      [
        { u: 0.03, v: 0.04 },
        { u: 0, v: 0 },
      ],
    ]);

    const addedVertical = transitionProject(state, {
      type: 'addGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      position: 0.62,
    });
    expect(addedVertical.project.grids[0].verticalMajorCurves[0]?.[0]).toBeCloseTo(0.01);
    expect(addedVertical.project.grids[0].verticalMajorCurves[1]).toEqual(
      createDefaultMajorCurves(1, 3)[0],
    );
    expect(addedVertical.project.grids[0].verticalMajorCurves[2]?.[0]).toBeCloseTo(0.02);
    expect(addedVertical.project.grids[0].horizontalMajorCurves).toEqual(
      createDefaultMajorCurves(2, 4),
    );
    expect(addedVertical.project.grids[0].majorLineIntersectionOffsets).toEqual([
      [
        { u: 0.01, v: 0.02 },
        { u: 0.05, v: 0.06 },
      ],
      [
        { u: 0, v: 0 },
        { u: 0, v: 0 },
      ],
      [
        { u: 0.03, v: 0.04 },
        { u: 0.07, v: 0.08 },
      ],
    ]);

    const addedHorizontal = transitionProject(state, {
      type: 'addGridMajorLine',
      imageId: chartImage.id,
      axis: 'horizontal',
      position: 0.15,
    });
    expect(addedHorizontal.project.grids[0].horizontalMajorCurves[0]).toEqual(
      createDefaultMajorCurves(1, 3)[0],
    );
    expect(addedHorizontal.project.grids[0].horizontalMajorCurves[1]?.[0]).toBeCloseTo(0.03);
    expect(addedHorizontal.project.grids[0].horizontalMajorCurves[2]?.[0]).toBeCloseTo(0.04);
    expect(addedHorizontal.project.grids[0].verticalMajorCurves).toEqual(
      createDefaultMajorCurves(2, 4),
    );
    expect(addedHorizontal.project.grids[0].majorLineIntersectionOffsets).toEqual([
      [
        { u: 0, v: 0 },
        { u: 0.01, v: 0.02 },
        { u: 0.05, v: 0.06 },
      ],
      [
        { u: 0, v: 0 },
        { u: 0.03, v: 0.04 },
        { u: 0.07, v: 0.08 },
      ],
    ]);

    const removedVertical = transitionProject(state, {
      type: 'removeGridMajorLine',
      imageId: chartImage.id,
      axis: 'vertical',
      lineIndex: 0,
    });
    expect(removedVertical.project.grids[0].verticalMajorCurves).toHaveLength(1);
    expect(removedVertical.project.grids[0].verticalMajorCurves[0]?.[0]).toBeCloseTo(0.02);
    expect(removedVertical.project.grids[0].horizontalMajorCurves).toEqual(
      createDefaultMajorCurves(2, 2),
    );
    expect(removedVertical.project.grids[0].majorLineIntersectionOffsets).toEqual([
      [
        { u: 0.03, v: 0.04 },
        { u: 0.07, v: 0.08 },
      ],
    ]);

    const removedHorizontal = transitionProject(state, {
      type: 'removeGridMajorLine',
      imageId: chartImage.id,
      axis: 'horizontal',
      lineIndex: 0,
    });
    expect(removedHorizontal.project.grids[0].horizontalMajorCurves).toHaveLength(1);
    expect(removedHorizontal.project.grids[0].horizontalMajorCurves[0]?.[0]).toBeCloseTo(0.04);
    expect(removedHorizontal.project.grids[0].verticalMajorCurves).toEqual(
      createDefaultMajorCurves(2, 2),
    );
    expect(removedHorizontal.project.grids[0].majorLineIntersectionOffsets).toEqual([
      [{ u: 0.05, v: 0.06 }],
      [{ u: 0.07, v: 0.08 }],
    ]);
  });

  it('moves and resets warp points and keeps fixed corner nodes', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;

    const moved = transitionProject(withImage, {
      type: 'setGridWarpPoint',
      imageId: chartImage.id,
      pointIndex: 1,
      point: { x: 0.55, y: 0.2 },
    });
    expect(moved.project.grids[0].warpPoints[1]).toEqual({ x: 0.55, y: 0.2 });

    const clamped = transitionProject(moved.project, {
      type: 'setGridWarpPoint',
      imageId: chartImage.id,
      pointIndex: 4,
      point: { x: -0.2, y: 1.4 },
    });
    expect(clamped.project.grids[0].warpPoints[4]).toEqual({ x: 0, y: 1 });

    expect(
      transitionProject(clamped.project, {
        type: 'setGridWarpPoint',
        imageId: chartImage.id,
        pointIndex: 0,
        point: { x: 0.1, y: 0.1 },
      }).patches,
    ).toHaveLength(0);

    const reset = transitionProject(clamped.project, {
      type: 'resetGridWarp',
      imageId: chartImage.id,
    });
    expect(isDefaultWarpPoints(reset.project.grids[0].warpPoints)).toBe(true);
    expect(
      transitionProject(reset.project, {
        type: 'resetGridWarp',
        imageId: chartImage.id,
      }).patches,
    ).toHaveLength(0);
  });

  it('toggles straightening, keeps it through warp reset and clears it with corners', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const withCorner = transitionProject(withImage, {
      type: 'setGridCorner',
      imageId: chartImage.id,
      corner: 'topLeft',
      point: { x: 0.1, y: 0.2 },
    }).project;

    const enabled = transitionProject(withCorner, {
      type: 'setGridStraightening',
      imageId: chartImage.id,
      enabled: true,
    });
    expect(enabled.project.grids[0].straighteningEnabled).toBe(true);
    expect(
      transitionProject(enabled.project, {
        type: 'setGridStraightening',
        imageId: chartImage.id,
        enabled: true,
      }).patches,
    ).toHaveLength(0);

    const resetWarp = transitionProject(enabled.project, {
      type: 'resetGridWarp',
      imageId: chartImage.id,
    });
    expect(resetWarp.project.grids[0].straighteningEnabled).toBe(true);

    const resetCorners = transitionProject(resetWarp.project, {
      type: 'resetGridCorners',
      imageId: chartImage.id,
    });
    expect(resetCorners.project.grids[0].straighteningEnabled).toBe(false);
  });

  it('assigns cells to flosses, keeps icons, candidates and threshold, and cleans up', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 10,
      columns: 12,
    }).project;
    const withFloss = transitionProject(resized, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;

    const assigned = transitionProject(withFloss, {
      type: 'assignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 0, column: 0 },
        { row: 1, column: 1 },
        { row: 20, column: 0 },
      ],
      symbolIcon: 'data:image/png;base64,AAA',
    });
    expect(assigned.project.flosses[0].symbolIcon).toBe('data:image/png;base64,AAA');
    expect(assigned.project.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [
          { row: 0, column: 0 },
          { row: 1, column: 1 },
        ],
        referenceCells: [
          { row: 0, column: 0 },
          { row: 1, column: 1 },
        ],
        dismissedCandidates: [],
      },
    ]);

    const dismissed = transitionProject(assigned.project, {
      type: 'dismissSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 2, column: 2 },
        { row: 2, column: 2 },
        { row: 0, column: 0 },
      ],
    });
    expect(dismissed.project.assignments[0]?.dismissedCandidates).toEqual([{ row: 2, column: 2 }]);

    const newFloss = {
      id: 'floss-2',
      stitchType: 'half' as const,
      count: 2,
      brand: 'dmc' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const reassigned = transitionProject(dismissed.project, {
      type: 'assignGridCells',
      imageId: chartImage.id,
      flossId: newFloss.id,
      cells: [{ row: 0, column: 0 }],
      newFloss,
    });
    expect(reassigned.project.flosses.map((floss) => floss.id)).toEqual(['floss-1', 'floss-2']);
    expect(reassigned.project.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [{ row: 1, column: 1 }],
        referenceCells: [{ row: 1, column: 1 }],
        dismissedCandidates: [{ row: 2, column: 2 }],
      },
      {
        imageId: chartImage.id,
        flossId: 'floss-2',
        cells: [{ row: 0, column: 0 }],
        referenceCells: [{ row: 0, column: 0 }],
        dismissedCandidates: [],
      },
    ]);

    const threshold = transitionProject(reassigned.project, {
      type: 'setSymbolThreshold',
      threshold: 0.65,
    });
    expect(threshold.project.symbolThreshold).toBe(0.65);
    expect(
      transitionProject(threshold.project, {
        type: 'setSymbolThreshold',
        threshold: 0.65,
      }).patches,
    ).toHaveLength(0);
    expect(
      transitionProject(threshold.project, {
        type: 'setSymbolThreshold',
        threshold: 2,
      }).project.symbolThreshold,
    ).toBe(1);

    const removedFloss = transitionProject(threshold.project, {
      type: 'removeFloss',
      flossId: 'floss-1',
    });
    expect(removedFloss.project.assignments).toHaveLength(1);
    expect(removedFloss.project.assignments[0]?.flossId).toBe('floss-2');

    const removedImage = transitionProject(removedFloss.project, {
      type: 'removeImage',
      imageId: chartImage.id,
    });
    expect(removedImage.project.assignments).toEqual([]);
  });

  it('supports diagonal partial cell assignments and resolves conflicts per cell', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 10,
      columns: 12,
    }).project;
    const withFlosses = transitionProject(
      transitionProject(resized, {
        type: 'addFloss',
        floss: {
          id: 'floss-1',
          stitchType: 'cross',
          count: 2,
          brand: 'anchor',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      }).project,
      {
        type: 'addFloss',
        floss: {
          id: 'floss-2',
          stitchType: 'cross',
          count: 2,
          brand: 'dmc',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ).project;
    const assign = (project: Project, flossId: string, cells: GridCellRef[]): Project =>
      transitionProject(project, {
        type: 'assignGridCells',
        imageId: chartImage.id,
        flossId,
        cells,
      }).project;
    const assignmentOf = (project: Project, flossId: string) =>
      project.assignments.find((assignment) => assignment.flossId === flossId);

    let project = assign(withFlosses, 'floss-1', [{ row: 0, column: 0, part: 'topRight' }]);
    project = assign(project, 'floss-2', [{ row: 0, column: 0, part: 'bottomLeft' }]);
    expect(assignmentOf(project, 'floss-1')).toMatchObject({
      cells: [{ row: 0, column: 0, part: 'topRight' }],
      referenceCells: [{ row: 0, column: 0, part: 'topRight' }],
    });
    expect(assignmentOf(project, 'floss-2')).toMatchObject({
      cells: [{ row: 0, column: 0, part: 'bottomLeft' }],
      referenceCells: [{ row: 0, column: 0, part: 'bottomLeft' }],
    });

    const removedHalf = transitionProject(project, {
      type: 'unassignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0, part: 'topRight' }],
    }).project;
    expect(assignmentOf(removedHalf, 'floss-1')).toEqual({
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [],
      referenceCells: [],
      dismissedCandidates: [{ row: 0, column: 0, part: 'topRight' }],
    });
    expect(assignmentOf(removedHalf, 'floss-2')?.cells).toEqual([
      { row: 0, column: 0, part: 'bottomLeft' },
    ]);

    project = assign(removedHalf, 'floss-1', [{ row: 0, column: 0, part: 'topRight' }]);
    project = assign(project, 'floss-2', [{ row: 0, column: 0, part: 'topLeft' }]);
    expect(assignmentOf(project, 'floss-1')?.cells).toEqual([]);
    expect(assignmentOf(project, 'floss-1')?.referenceCells).toEqual([]);
    expect(assignmentOf(project, 'floss-2')?.cells).toEqual([
      { row: 0, column: 0, part: 'topLeft' },
    ]);

    const fullAssignment = assign(project, 'floss-1', [{ row: 0, column: 0 }]);
    expect(assignmentOf(fullAssignment, 'floss-1')).toMatchObject({
      cells: [{ row: 0, column: 0 }],
      referenceCells: [{ row: 0, column: 0 }],
    });
    expect(assignmentOf(fullAssignment, 'floss-2')?.cells).toEqual([]);

    const dismissedPart = transitionProject(fullAssignment, {
      type: 'dismissSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 0, column: 2, part: 'topRight' },
        { row: 0, column: 2, part: 'topRight' },
        { row: 0, column: 0, part: 'topLeft' },
      ],
    }).project;
    expect(assignmentOf(dismissedPart, 'floss-1')?.dismissedCandidates).toEqual([
      { row: 0, column: 2, part: 'topRight' },
    ]);

    const resolved = transitionProject(dismissedPart, {
      type: 'resolveSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      acceptedCells: [{ row: 1, column: 1, part: 'topRight' }],
      dismissedCells: [
        { row: 1, column: 2, part: 'bottomLeft' },
        { row: 1, column: 1, part: 'topRight' },
      ],
    }).project;
    expect(assignmentOf(resolved, 'floss-1')?.cells).toEqual([
      { row: 0, column: 0 },
      { row: 1, column: 1, part: 'topRight' },
    ]);
    expect(assignmentOf(resolved, 'floss-1')?.dismissedCandidates).toEqual([
      { row: 0, column: 2, part: 'topRight' },
      { row: 1, column: 2, part: 'bottomLeft' },
    ]);
  });

  it('applies conflicting incoming cells in order within one assignment action', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 10,
      columns: 12,
    }).project;
    const withFlosses = transitionProject(
      transitionProject(resized, {
        type: 'addFloss',
        floss: {
          id: 'floss-1',
          stitchType: 'cross',
          count: 2,
          brand: 'anchor',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      }).project,
      {
        type: 'addFloss',
        floss: {
          id: 'floss-2',
          stitchType: 'cross',
          count: 2,
          brand: 'dmc',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ).project;
    const initial = transitionProject(
      transitionProject(withFlosses, {
        type: 'assignGridCells',
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [{ row: 0, column: 0, part: 'topRight' }],
      }).project,
      {
        type: 'assignGridCells',
        imageId: chartImage.id,
        flossId: 'floss-2',
        cells: [{ row: 0, column: 1 }],
      },
    ).project;

    const assigned = transitionProject(initial, {
      type: 'assignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 0, column: 0, part: 'bottomLeft' },
        { row: 0, column: 0 },
        { row: 0, column: 0, part: 'topLeft' },
        { row: 0, column: 1, part: 'topRight' },
      ],
    }).project;

    expect(assigned.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [
          { row: 0, column: 0, part: 'topLeft' },
          { row: 0, column: 1, part: 'topRight' },
        ],
        referenceCells: [
          { row: 0, column: 0, part: 'topLeft' },
          { row: 0, column: 1, part: 'topRight' },
        ],
        dismissedCandidates: [],
      },
      {
        imageId: chartImage.id,
        flossId: 'floss-2',
        cells: [],
        referenceCells: [],
        dismissedCandidates: [],
      },
    ]);

    const resolved = transitionProject(initial, {
      type: 'resolveSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      acceptedCells: [{ row: 0, column: 0, part: 'topRight' }],
      dismissedCells: [
        { row: 0, column: 0, part: 'topRight' },
        { row: 0, column: 2 },
      ],
    }).project;
    expect(resolved.assignments[0]).toEqual({
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0, part: 'topRight' }],
      referenceCells: [],
      dismissedCandidates: [{ row: 0, column: 2 }],
    });
  });

  it('resolves accepted and dismissed candidates in one action', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 10,
      columns: 12,
    }).project;
    const withFlosses = transitionProject(
      transitionProject(resized, {
        type: 'addFloss',
        floss: {
          id: 'floss-1',
          stitchType: 'cross',
          count: 2,
          brand: 'anchor',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      }).project,
      {
        type: 'addFloss',
        floss: {
          id: 'floss-2',
          stitchType: 'half',
          count: 2,
          brand: 'dmc',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      },
    ).project;
    const assigned = transitionProject(
      transitionProject(withFlosses, {
        type: 'assignGridCells',
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [{ row: 0, column: 0 }],
      }).project,
      {
        type: 'assignGridCells',
        imageId: chartImage.id,
        flossId: 'floss-2',
        cells: [{ row: 3, column: 4 }],
      },
    ).project;

    const resolved = transitionProject(assigned, {
      type: 'resolveSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      acceptedCells: [
        { row: 1, column: 1 },
        { row: 3, column: 4 },
      ],
      dismissedCells: [
        { row: 2, column: 2 },
        { row: 2, column: 2 },
        { row: 1, column: 1 },
      ],
    });
    expect(resolved.project.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [
          { row: 0, column: 0 },
          { row: 1, column: 1 },
          { row: 3, column: 4 },
        ],
        referenceCells: [{ row: 0, column: 0 }],
        dismissedCandidates: [{ row: 2, column: 2 }],
      },
      {
        imageId: chartImage.id,
        flossId: 'floss-2',
        cells: [],
        referenceCells: [],
        dismissedCandidates: [],
      },
    ]);
  });

  it('removes assigned cells from a floss and dismisses them as candidates', () => {
    const withImage = transitionProject(baseProject, {
      type: 'addImage',
      image: chartImage,
    }).project;
    const resized = transitionProject(withImage, {
      type: 'setGridSize',
      imageId: chartImage.id,
      rows: 10,
      columns: 12,
    }).project;
    const withFloss = transitionProject(resized, {
      type: 'addFloss',
      floss: {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;
    const assigned = transitionProject(withFloss, {
      type: 'assignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 0, column: 0 },
        { row: 1, column: 1 },
        { row: 3, column: 3 },
      ],
    }).project;
    const dismissed = transitionProject(assigned, {
      type: 'dismissSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [{ row: 2, column: 2 }],
    }).project;
    const accepted = transitionProject(dismissed, {
      type: 'resolveSymbolCandidates',
      imageId: chartImage.id,
      flossId: 'floss-1',
      acceptedCells: [{ row: 4, column: 4 }],
      dismissedCells: [],
    }).project;

    const removed = transitionProject(accepted, {
      type: 'unassignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 0, column: 0 },
        { row: 4, column: 4 },
      ],
    });
    expect(removed.project.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [
          { row: 1, column: 1 },
          { row: 3, column: 3 },
        ],
        referenceCells: [
          { row: 1, column: 1 },
          { row: 3, column: 3 },
        ],
        dismissedCandidates: [
          { row: 2, column: 2 },
          { row: 0, column: 0 },
          { row: 4, column: 4 },
        ],
      },
    ]);

    const dismissedCell = transitionProject(removed.project, {
      type: 'unassignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [{ row: 2, column: 2 }],
    });
    expect(dismissedCell.patches).toHaveLength(0);

    const emptied = transitionProject(removed.project, {
      type: 'unassignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [
        { row: 1, column: 1 },
        { row: 3, column: 3 },
      ],
    });
    expect(emptied.project.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [],
        referenceCells: [],
        dismissedCandidates: [
          { row: 2, column: 2 },
          { row: 0, column: 0 },
          { row: 4, column: 4 },
          { row: 1, column: 1 },
          { row: 3, column: 3 },
        ],
      },
    ]);

    const single = transitionProject(withFloss, {
      type: 'assignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0 }],
    }).project;
    const removedSingle = transitionProject(single, {
      type: 'unassignGridCells',
      imageId: chartImage.id,
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0 }],
    });
    expect(removedSingle.project.assignments).toEqual([
      {
        imageId: chartImage.id,
        flossId: 'floss-1',
        cells: [],
        referenceCells: [],
        dismissedCandidates: [{ row: 0, column: 0 }],
      },
    ]);
  });

  it('removes the grid together with its image', () => {
    const withCorner = transitionProject(
      transitionProject(baseProject, { type: 'addImage', image: chartImage }).project,
      {
        type: 'setGridCorner',
        imageId: chartImage.id,
        corner: 'topLeft',
        point: { x: 0.1, y: 0.2 },
      },
    ).project;

    const removed = transitionProject(withCorner, {
      type: 'removeImage',
      imageId: chartImage.id,
    });

    expect(removed.project.grids).toEqual([]);
  });

  it('stores, edits, dismisses and accepts key legend floss candidates', () => {
    const keyImage: ProjectImage = {
      ...chartImage,
      id: 'key-image-1',
      kind: 'key',
      fileName: 'key.png',
    };
    const withKeyImage = transitionProject(baseProject, {
      type: 'addImage',
      image: keyImage,
    }).project;

    const stored = transitionProject(withKeyImage, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-1',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '310',
          symbolIcon: 'data:image/png;base64,ONE',
          ocrConfidence: 0.93,
        },
        {
          id: 'candidate-2',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '379',
          number2: '5200',
          symbolIcon: 'data:image/png;base64,TWO',
        },
        {
          id: 'candidate-3',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'half',
          count: 2,
          number: ' 999 ',
          number2: '',
          ocrConfidence: 2,
        },
      ],
      discards: [
        {
          id: 'discard-1',
          keyImageId: keyImage.id,
          reason: 'no-number-recognized',
          symbolIcon: 'data:image/png;base64,DISCARD',
          previewImage: 'data:image/png;base64,PREVIEW',
        },
      ],
    });
    expect(stored.project.keyFlossDiscards).toEqual([
      {
        id: 'discard-1',
        keyImageId: keyImage.id,
        reason: 'no-number-recognized',
        symbolIcon: 'data:image/png;base64,DISCARD',
        previewImage: 'data:image/png;base64,PREVIEW',
      },
    ]);
    expect(stored.project.keyFlossCandidates).toHaveLength(3);
    expect(stored.project.keyFlossCandidates[0]).toMatchObject({
      id: 'candidate-1',
      count: 2,
      number: '310',
      ocrConfidence: 0.93,
      dismissed: false,
    });
    expect(stored.project.keyFlossCandidates[1]).toMatchObject({
      count: 2,
      number: '379',
      number2: '5200',
    });
    expect(stored.project.keyFlossCandidates[2]).toMatchObject({
      count: 2,
      number: '999',
      ocrConfidence: 1,
    });
    expect(stored.project.keyFlossCandidates[2]?.number2).toBeUndefined();

    const dismissed = transitionProject(stored.project, {
      type: 'dismissKeyFlossCandidates',
      candidateIds: ['candidate-1'],
    });
    expect(dismissed.project.keyFlossCandidates[0]?.dismissed).toBe(true);

    const rescanned = transitionProject(dismissed.project, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-1',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '310',
        },
        {
          id: 'candidate-4',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 4,
          number: '310',
          number2: '379',
          symbolIcon: 'data:image/png;base64,FOUR',
        },
      ],
    });
    expect(rescanned.project.keyFlossCandidates.map((candidate) => candidate.id)).toEqual([
      'candidate-1',
      'candidate-4',
    ]);
    expect(rescanned.project.keyFlossCandidates[0]?.dismissed).toBe(true);
    expect(rescanned.project.keyFlossCandidates[1]?.number2).toBe('379');
    expect(rescanned.project.keyFlossCandidates[1]?.count).toBe(4);

    const edited = transitionProject(rescanned.project, {
      type: 'updateKeyFlossCandidate',
      candidateId: 'candidate-4',
      changes: {
        brand: 'anchor',
        stitchType: 'backstitch',
        count: 3,
        count2: 1,
        number: ' 111 ',
        number2: '',
      },
    });
    expect(edited.project.keyFlossCandidates[1]).toMatchObject({
      brand: 'anchor',
      stitchType: 'backstitch',
      count: 3,
      count2: 1,
      number: '111',
    });
    expect(edited.project.keyFlossCandidates[1]?.number2).toBeUndefined();

    const accepted = transitionProject(edited.project, {
      type: 'acceptKeyFlossCandidates',
      candidateIds: ['candidate-4'],
    });
    expect(accepted.project.keyFlossCandidates.map((candidate) => candidate.id)).toEqual([
      'candidate-1',
    ]);
    expect(accepted.project.flosses[0]).toMatchObject({
      brand: 'anchor',
      stitchType: 'backstitch',
      count: 3,
      count2: 1,
      number: '111',
      symbolIcon: 'data:image/png;base64,FOUR',
    });

    const withMergeFloss = transitionProject(accepted.project, {
      type: 'addFloss',
      floss: {
        id: 'floss-merge',
        stitchType: 'cross',
        count: 2,
        brand: 'dmc',
        number: '310',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    }).project;
    const withMergeCandidate = transitionProject(withMergeFloss, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-5',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '310',
          number2: '379',
          symbolIcon: 'data:image/png;base64,FIVE',
        },
      ],
    }).project;

    const mergedFields = transitionProject(withMergeCandidate, {
      type: 'mergeKeyFlossCandidate',
      candidateId: 'candidate-5',
      flossId: 'floss-merge',
      includeSymbolIcon: false,
    });
    expect(mergedFields.project.flosses.find((floss) => floss.id === 'floss-1')).toBeUndefined();
    expect(mergedFields.project.flosses.find((floss) => floss.id === 'floss-merge')).toMatchObject({
      number: '310',
      number2: '379',
    });
    expect(
      mergedFields.project.flosses.find((floss) => floss.id === 'floss-merge')?.symbolIcon,
    ).toBeUndefined();
    expect(mergedFields.project.keyFlossCandidates.some((c) => c.id === 'candidate-5')).toBe(false);

    const withIconCandidate = transitionProject(mergedFields.project, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-6',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '310',
          number2: '379',
          symbolIcon: 'data:image/png;base64,SIX',
        },
      ],
    }).project;
    const noUnconfirmedIcon = transitionProject(withIconCandidate, {
      type: 'mergeKeyFlossCandidate',
      candidateId: 'candidate-6',
      flossId: 'floss-merge',
      includeSymbolIcon: false,
    });
    expect(noUnconfirmedIcon.patches).toHaveLength(0);
    expect(noUnconfirmedIcon.project.keyFlossCandidates.some((c) => c.id === 'candidate-6')).toBe(
      true,
    );

    const mergedIcon = transitionProject(withIconCandidate, {
      type: 'mergeKeyFlossCandidate',
      candidateId: 'candidate-6',
      flossId: 'floss-merge',
      includeSymbolIcon: true,
    });
    expect(mergedIcon.project.flosses.find((floss) => floss.id === 'floss-merge')?.symbolIcon).toBe(
      'data:image/png;base64,SIX',
    );
    expect(mergedIcon.project.keyFlossCandidates.some((c) => c.id === 'candidate-6')).toBe(false);
  });

  it('removes dismissed key candidates so a rescan can offer them again', () => {
    const keyImage: ProjectImage = {
      ...chartImage,
      id: 'key-remove-dismissed',
      kind: 'key',
    };
    const withKeyImage = transitionProject(baseProject, {
      type: 'addImage',
      image: keyImage,
    }).project;
    const stored = transitionProject(withKeyImage, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-1',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '5200',
        },
        {
          id: 'candidate-2',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '310',
        },
      ],
    }).project;
    const dismissed = transitionProject(stored, {
      type: 'dismissKeyFlossCandidates',
      candidateIds: ['candidate-1'],
    }).project;
    expect(dismissed.keyFlossCandidates[0]?.dismissed).toBe(true);

    const removed = transitionProject(dismissed, {
      type: 'removeDismissedKeyFlossCandidates',
      candidateIds: ['candidate-1', 'candidate-2'],
    });
    expect(removed.project.keyFlossCandidates.map((candidate) => candidate.id)).toEqual([
      'candidate-2',
    ]);
    expect(removed.project.keyFlossCandidates[0]?.dismissed).toBe(false);

    const rescanned = transitionProject(removed.project, {
      type: 'setKeyFlossCandidates',
      keyImageId: keyImage.id,
      candidates: [
        {
          id: 'candidate-1',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '5200',
        },
        {
          id: 'candidate-2',
          keyImageId: keyImage.id,
          brand: 'dmc',
          stitchType: 'cross',
          count: 2,
          number: '310',
        },
      ],
    });
    expect(
      rescanned.project.keyFlossCandidates.find((candidate) => candidate.id === 'candidate-1'),
    ).toMatchObject({ number: '5200', dismissed: false });
  });

  it('cleans key candidates when the key image is removed or changed to a chart', () => {
    const keyImage: ProjectImage = {
      ...chartImage,
      id: 'key-cleanup',
      kind: 'key',
    };
    const withKeyCandidates = transitionProject(
      transitionProject(baseProject, { type: 'addImage', image: keyImage }).project,
      {
        type: 'setKeyFlossCandidates',
        keyImageId: keyImage.id,
        candidates: [
          {
            id: 'cleanup-candidate',
            keyImageId: keyImage.id,
            brand: 'anchor',
            stitchType: 'cross',
            count: 2,
            number: '18',
          },
        ],
        discards: [
          {
            id: 'cleanup-discard',
            keyImageId: keyImage.id,
            reason: 'number-unreadable',
          },
        ],
      },
    ).project;

    const changedKind = transitionProject(withKeyCandidates, {
      type: 'setImageKind',
      imageId: keyImage.id,
      kind: 'chart',
    });
    expect(changedKind.project.keyFlossCandidates).toEqual([]);
    expect(changedKind.project.keyFlossDiscards).toEqual([]);

    const removed = transitionProject(withKeyCandidates, {
      type: 'removeImage',
      imageId: keyImage.id,
    });
    expect(removed.project.keyFlossCandidates).toEqual([]);
    expect(removed.project.keyFlossDiscards).toEqual([]);
  });

  it('toggles, adds and clears markings per image', () => {
    const grid = createImageGrid('image-1');
    grid.rows = 2;
    grid.columns = 3;
    const project: Project = {
      ...baseProject,
      images: [chartImage],
      grids: [grid],
    };

    const toggled = transitionProject(project, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 2, part: 'topRight' },
    });
    expect(toggled.project.markings).toEqual([
      { imageId: 'image-1', cells: [{ row: 1, column: 2, part: 'topRight' }] },
    ]);

    const splitPair = transitionProject(toggled.project, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 2, part: 'bottomLeft' },
    });
    expect(splitPair.project.markings).toEqual([
      {
        imageId: 'image-1',
        cells: [
          { row: 1, column: 2, part: 'topRight' },
          { row: 1, column: 2, part: 'bottomLeft' },
        ],
      },
    ]);

    const splitConflict = transitionProject(splitPair.project, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 2, part: 'topLeft' },
    });
    expect(splitConflict.project.markings).toEqual([
      { imageId: 'image-1', cells: [{ row: 1, column: 2, part: 'topLeft' }] },
    ]);

    const unmarked = transitionProject(toggled.project, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 2, part: 'topRight' },
    });
    expect(unmarked.project.markings).toEqual([]);
    expect(unmarked.patches.length).toBeGreaterThan(0);

    const fullReplacement = transitionProject(splitPair.project, {
      type: 'markGridCells',
      imageId: 'image-1',
      cells: [{ row: 1, column: 2 }],
    });
    expect(fullReplacement.project.markings).toEqual([
      { imageId: 'image-1', cells: [{ row: 1, column: 2 }] },
    ]);

    const swept = transitionProject(project, {
      type: 'markGridCells',
      imageId: 'image-1',
      cells: [
        { row: 1, column: 2 },
        { row: 0, column: 0 },
        { row: 1, column: 2 },
        { row: 9, column: 9 },
      ],
    });
    expect(swept.project.markings).toEqual([
      {
        imageId: 'image-1',
        cells: [
          { row: 1, column: 2 },
          { row: 0, column: 0 },
        ],
      },
    ]);

    const secondSweep = transitionProject(swept.project, {
      type: 'markGridCells',
      imageId: 'image-1',
      cells: [
        { row: 1, column: 2 },
        { row: 0, column: 1 },
      ],
    });
    expect(secondSweep.project.markings[0]?.cells).toEqual([
      { row: 1, column: 2 },
      { row: 0, column: 0 },
      { row: 0, column: 1 },
    ]);

    const repeatedSweep = transitionProject(swept.project, {
      type: 'markGridCells',
      imageId: 'image-1',
      cells: [{ row: 1, column: 2 }],
    });
    expect(repeatedSweep.patches).toHaveLength(0);

    const partiallyUnmarked = transitionProject(swept.project, {
      type: 'unmarkGridCells',
      imageId: 'image-1',
      cells: [
        { row: 1, column: 2 },
        { row: 1, column: 2 },
      ],
    });
    expect(partiallyUnmarked.project.markings).toEqual([
      { imageId: 'image-1', cells: [{ row: 0, column: 0 }] },
    ]);

    const fullyUnmarked = transitionProject(partiallyUnmarked.project, {
      type: 'unmarkGridCells',
      imageId: 'image-1',
      cells: [{ row: 0, column: 0 }],
    });
    expect(fullyUnmarked.project.markings).toEqual([]);
    expect(fullyUnmarked.patches.length).toBeGreaterThan(0);

    const missingUnmarked = transitionProject(swept.project, {
      type: 'unmarkGridCells',
      imageId: 'image-1',
      cells: [{ row: 9, column: 9 }],
    });
    expect(missingUnmarked.patches).toHaveLength(0);

    const removed = transitionProject(swept.project, {
      type: 'removeImage',
      imageId: 'image-1',
    });
    expect(removed.project.markings).toEqual([]);

    const changedKind = transitionProject(swept.project, {
      type: 'setImageKind',
      imageId: 'image-1',
      kind: 'key',
    });
    expect(changedKind.project.markings).toEqual([]);
  });

  it('parks flosses on unmarked assigned or unassigned cells and cleans stale entries', () => {
    const grid = createImageGrid('image-1');
    grid.rows = 4;
    grid.columns = 4;
    const floss1 = createFloss({}, { id: 'floss-1' });
    const floss2 = createFloss({}, { id: 'floss-2' });
    const project: Project = {
      ...baseProject,
      images: [chartImage],
      grids: [grid],
      flosses: [floss1, floss2],
      assignments: [
        {
          imageId: 'image-1',
          flossId: 'floss-1',
          cells: [
            { row: 1, column: 0 },
            { row: 0, column: 1 },
            { row: 0, column: 2 },
          ],
          referenceCells: [],
          dismissedCandidates: [],
        },
        {
          imageId: 'image-1',
          flossId: 'floss-2',
          cells: [{ row: 0, column: 0 }],
          referenceCells: [],
          dismissedCandidates: [],
        },
      ],
    };

    const parked = transitionProject(project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 1, column: 0 },
    });
    expect(parked.project.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 1, column: 0 } },
    ]);

    const moved = transitionProject(parked.project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 0, column: 1 },
    });
    expect(moved.project.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 0, column: 1 } },
    ]);

    const repeated = transitionProject(moved.project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 0, column: 1 },
    });
    expect(repeated.patches).toHaveLength(0);

    const otherFlossCell = transitionProject(moved.project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 0, column: 0 },
    });
    expect(otherFlossCell.patches).toHaveLength(0);

    const parkedUnassigned = transitionProject(moved.project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 3, column: 3 },
    });
    expect(parkedUnassigned.project.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 3, column: 3 } },
    ]);

    const marked = transitionProject(moved.project, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 0, column: 0 },
    });
    const parkedMarked = transitionProject(marked.project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-2',
      cell: { row: 0, column: 0 },
    });
    expect(parkedMarked.patches).toHaveLength(0);

    const unparked = transitionProject(moved.project, {
      type: 'unparkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
    });
    expect(unparked.project.parkedFlosses).toEqual([]);

    const unassignedCell = transitionProject(moved.project, {
      type: 'unassignGridCells',
      imageId: 'image-1',
      flossId: 'floss-1',
      cells: [{ row: 0, column: 1 }],
    });
    expect(unassignedCell.project.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 0, column: 1 } },
    ]);

    const reassignedCell = transitionProject(moved.project, {
      type: 'assignGridCells',
      imageId: 'image-1',
      flossId: 'floss-2',
      cells: [{ row: 0, column: 1 }],
    });
    expect(reassignedCell.project.parkedFlosses).toEqual([]);

    const removedFloss = transitionProject(parked.project, {
      type: 'removeFloss',
      flossId: 'floss-1',
    });
    expect(removedFloss.project.parkedFlosses).toEqual([]);

    const removedImage = transitionProject(parked.project, {
      type: 'removeImage',
      imageId: 'image-1',
    });
    expect(removedImage.project.parkedFlosses).toEqual([]);

    const resized = transitionProject(parked.project, {
      type: 'setGridSize',
      imageId: 'image-1',
      rows: 1,
    });
    expect(resized.project.parkedFlosses).toEqual([]);
  });

  it('advances parked flosses after marking when enabled', () => {
    const grid = createImageGrid('image-1');
    grid.rows = 4;
    grid.columns = 4;
    const floss = createFloss({}, { id: 'floss-1' });
    const project: Project = {
      ...baseProject,
      images: [chartImage],
      grids: [grid],
      flosses: [floss],
      assignments: [
        {
          imageId: 'image-1',
          flossId: 'floss-1',
          cells: [
            { row: 1, column: 0 },
            { row: 1, column: 1 },
            { row: 1, column: 2 },
            { row: 2, column: 0 },
          ],
          referenceCells: [],
          dismissedCandidates: [],
        },
      ],
    };
    const parked = transitionProject(project, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 1, column: 0 },
    }).project;
    const markedWithoutAdvance = transitionProject(parked, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 0 },
    }).project;
    expect(markedWithoutAdvance.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 1, column: 0 } },
    ]);

    const enabled = transitionProject(project, {
      type: 'setParkingAutoAdvance',
      enabled: true,
    }).project;
    const parkedWithAdvance = transitionProject(enabled, {
      type: 'parkFloss',
      imageId: 'image-1',
      flossId: 'floss-1',
      cell: { row: 1, column: 0 },
    }).project;
    const afterFirst = transitionProject(parkedWithAdvance, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 0 },
    }).project;
    expect(afterFirst.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 1, column: 1 } },
    ]);
    const afterSecond = transitionProject(afterFirst, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 1, column: 1 },
    }).project;
    expect(afterSecond.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 1, column: 2 } },
    ]);
    const afterThird = transitionProject(afterSecond, {
      type: 'markGridCells',
      imageId: 'image-1',
      cells: [{ row: 1, column: 2 }],
    }).project;
    expect(afterThird.parkedFlosses).toEqual([
      { imageId: 'image-1', flossId: 'floss-1', cell: { row: 2, column: 0 } },
    ]);
    const afterLast = transitionProject(afterThird, {
      type: 'toggleMarkedCell',
      imageId: 'image-1',
      cell: { row: 2, column: 0 },
    }).project;
    expect(afterLast.parkedFlosses).toEqual([]);
  });

  it('records daily marking activity with unique-cell deltas', () => {
    const grid = createImageGrid('image-1');
    grid.rows = 2;
    grid.columns = 3;
    const project: Project = {
      ...baseProject,
      images: [chartImage],
      grids: [grid],
    };
    const dayOne = new Date(2026, 0, 2, 12, 0, 0);
    const dayTwo = new Date(2026, 0, 3, 12, 0, 0);

    const marked = transitionProject(
      project,
      {
        type: 'markGridCells',
        imageId: 'image-1',
        cells: [
          { row: 0, column: 0 },
          { row: 0, column: 1 },
        ],
      },
      dayOne,
    );
    expect(marked.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 2, unmarked: 0 },
    ]);

    const repeated = transitionProject(
      marked.project,
      {
        type: 'markGridCells',
        imageId: 'image-1',
        cells: [
          { row: 0, column: 0 },
          { row: 0, column: 1 },
        ],
      },
      dayOne,
    );
    expect(repeated.patches).toHaveLength(0);
    expect(repeated.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 2, unmarked: 0 },
    ]);

    const removed = transitionProject(
      marked.project,
      {
        type: 'toggleMarkedCell',
        imageId: 'image-1',
        cell: { row: 0, column: 0 },
      },
      dayTwo,
    );
    expect(removed.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 2, unmarked: 0 },
      { date: '2026-01-03', marked: 0, unmarked: 1 },
    ]);

    const firstPart = transitionProject(
      project,
      {
        type: 'toggleMarkedCell',
        imageId: 'image-1',
        cell: { row: 0, column: 0, part: 'topRight' },
      },
      dayOne,
    );
    expect(firstPart.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 1, unmarked: 0 },
    ]);

    const complementaryPart = transitionProject(
      firstPart.project,
      {
        type: 'toggleMarkedCell',
        imageId: 'image-1',
        cell: { row: 0, column: 0, part: 'bottomLeft' },
      },
      dayTwo,
    );
    expect(complementaryPart.project.markings[0]?.cells).toHaveLength(2);
    expect(complementaryPart.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 1, unmarked: 0 },
    ]);

    const clearedCell = transitionProject(
      complementaryPart.project,
      {
        type: 'unmarkGridCells',
        imageId: 'image-1',
        cells: [{ row: 0, column: 0 }],
      },
      dayTwo,
    );
    expect(clearedCell.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 1, unmarked: 0 },
      { date: '2026-01-03', marked: 0, unmarked: 1 },
    ]);
  });
});
