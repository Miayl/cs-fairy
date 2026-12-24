import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDefaultMajorCurves,
  createDefaultMajorLineBoundaryOffsets,
  createDefaultMajorLineBoundaryWaves,
  createDefaultMajorLineIntersections,
  createDefaultMajorWaves,
  createDefaultWarpPoints,
} from '../../domain/gridding/model';
import { createProject, type Project, type ProjectImage } from '../../domain/project/model';
import { createEmptyHistory, createHistoryEntry } from '../history/project-history';
import { IndexedDbProjectRepository } from './indexed-db-project-repository';
import { ProjectAlreadyExistsError } from './project-repository';

const repositories: IndexedDbProjectRepository[] = [];

function createRepository(): IndexedDbProjectRepository {
  const repository = new IndexedDbProjectRepository(`cs-fairy-test-${crypto.randomUUID()}`);
  repositories.push(repository);
  return repository;
}

afterEach(async () => {
  await Promise.all(repositories.splice(0).map((repository) => repository.close()));
});

describe('IndexedDbProjectRepository', () => {
  it('saves and loads project state and history', async () => {
    const repository = createRepository();
    const project = createProject('Chart', { id: 'project-1' });
    const history = createEmptyHistory(project.id);
    history.past.push(createHistoryEntry('Rename', [], []));

    await repository.saveEditorState(project, history);

    expect(await repository.getProject(project.id)).toEqual(project);
    expect(await repository.getHistory(project.id)).toEqual(history);
  });

  it('lists projects sorted by most recent update', async () => {
    const repository = createRepository();
    const older = createProject('Older', { id: 'older' });
    const newer = createProject('Newer', { id: 'newer' });
    newer.updatedAt = '2026-02-01T00:00:00.000Z';
    older.updatedAt = '2026-01-01T00:00:00.000Z';

    await repository.saveEditorState(older, createEmptyHistory(older.id));
    await repository.saveEditorState(newer, createEmptyHistory(newer.id));

    const projects = await repository.listProjects();
    expect(projects.map((project) => project.id)).toEqual(['newer', 'older']);
  });

  it('deletes a project together with history and image blobs', async () => {
    const repository = createRepository();
    const project = createProject('Chart', { id: 'project-1' });
    const chartImage: ProjectImage = {
      id: 'image-chart',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const keyImage: ProjectImage = {
      ...chartImage,
      id: 'image-key',
      kind: 'key',
      fileName: 'key.png',
    };
    project.images = [chartImage, keyImage];

    await repository.saveEditorState(project, createEmptyHistory(project.id));
    await repository.putImageBlob(
      chartImage.id,
      project.id,
      new Blob(['abc'], { type: 'image/png' }),
    );
    await repository.putImageBlob(
      keyImage.id,
      project.id,
      new Blob(['def'], { type: 'image/png' }),
    );
    // Simulate an orphaned blob (e.g. from an undone import) of the same project.
    await repository.putImageBlob(
      'orphan',
      project.id,
      new Blob(['orphan'], { type: 'image/png' }),
    );
    await repository.putImageBlob(
      'unrelated',
      'other-project',
      new Blob(['ghi'], { type: 'image/png' }),
    );

    await repository.deleteProject(project.id);

    expect(await repository.getProject(project.id)).toBeUndefined();
    expect(await repository.getHistory(project.id)).toBeUndefined();
    expect(await repository.getImageBlob(chartImage.id)).toBeUndefined();
    expect(await repository.getImageBlob(keyImage.id)).toBeUndefined();
    expect(await repository.getImageBlob('orphan')).toBeUndefined();
    expect(await repository.getImageBlob('unrelated')).toBeDefined();
  });

  it('keeps the last three deleted projects in trash and restores state, history and images', async () => {
    const repository = createRepository();
    const deletedProjects: Project[] = [];

    const createAndDelete = async (id: string, name: string, source: 'local' | 'remote') => {
      const project = createProject(name, { id });
      project.images = [
        {
          id: `image-${id}`,
          kind: 'chart',
          fileName: `${id}.png`,
          mimeType: 'image/png',
          size: 4,
          width: 10,
          height: 10,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ];
      const history = createEmptyHistory(id);
      history.past.push(createHistoryEntry('Rename', [], []));
      await repository.saveEditorState(project, history);
      await repository.putImageBlob(
        project.images[0]?.id ?? '',
        id,
        new Blob([`blob-${id}`], { type: 'image/png' }),
      );
      await new Promise((resolve) => setTimeout(resolve, 4));
      await repository.deleteProject(id, { source });
      deletedProjects.push(project);
    };

    await createAndDelete('trash-1', 'Projekt 1', 'local');
    await createAndDelete('trash-2', 'Projekt 2', 'remote');
    await createAndDelete('trash-3', 'Projekt 3', 'local');
    await createAndDelete('trash-4', 'Projekt 4', 'local');

    const trash = await repository.listTrash();
    expect(trash.map((entry) => entry.id)).toEqual(['trash-4', 'trash-3', 'trash-2']);
    expect(trash.find((entry) => entry.id === 'trash-2')?.source).toBe('remote');
    const storedP2 = trash.find((entry) => entry.id === 'trash-2');
    expect(storedP2?.project.name).toBe('Projekt 2');
    expect(storedP2?.history.past).toHaveLength(1);
    expect(await storedP2?.images[0]?.blob.text()).toBe('blob-trash-2');

    const restored = await repository.restoreTrashProject('trash-2');
    expect(restored).toMatchObject({ id: 'trash-2', name: 'Projekt 2', revision: 2 });
    expect(await repository.getProject('trash-2')).toEqual(restored);
    expect((await repository.getHistory('trash-2'))?.past).toHaveLength(1);
    expect(await (await repository.getImageBlob('image-trash-2'))?.text()).toBe('blob-trash-2');
    expect((await repository.listTrash()).map((entry) => entry.id)).toEqual(['trash-4', 'trash-3']);

    await repository.saveEditorState(
      createProject('Neu', { id: 'trash-4' }),
      createEmptyHistory('trash-4'),
    );
    await expect(repository.restoreTrashProject('trash-4')).rejects.toBeInstanceOf(
      ProjectAlreadyExistsError,
    );
  });

  it('does not archive a project when archive is disabled', async () => {
    const repository = createRepository();
    const project = createProject('Ohne Papierkorb', { id: 'no-trash' });
    await repository.saveEditorState(project, createEmptyHistory(project.id));
    await repository.deleteProject(project.id, { archive: false });
    expect(await repository.listTrash()).toEqual([]);
  });

  it('imports a project with history and image blobs', async () => {
    const repository = createRepository();
    const project = createProject('Imported', { id: 'imported-project' });
    const image: ProjectImage = {
      id: 'imported-image',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [image];
    const history = createEmptyHistory(project.id);
    history.past.push(createHistoryEntry('Imported action', [], []));

    await repository.importProject({
      project,
      history,
      images: [{ imageId: image.id, blob: new Blob(['abc'], { type: 'image/png' }) }],
    });

    expect(await repository.getProject(project.id)).toEqual(project);
    expect(await repository.getHistory(project.id)).toEqual(history);
    const blob = await repository.getImageBlob(image.id);
    expect(blob?.type).toBe('image/png');
    expect(await blob?.text()).toBe('abc');
  });

  it('refuses to overwrite an existing project unless replacing is requested', async () => {
    const repository = createRepository();
    const existing = createProject('Existing', { id: 'existing-project' });
    await repository.saveEditorState(existing, createEmptyHistory(existing.id));
    await repository.putImageBlob(
      'existing-image',
      existing.id,
      new Blob(['old'], { type: 'image/png' }),
    );

    const replacement = createProject('Replacement', { id: existing.id });
    await expect(
      repository.importProject({
        project: replacement,
        history: createEmptyHistory(replacement.id),
        images: [],
      }),
    ).rejects.toBeInstanceOf(ProjectAlreadyExistsError);

    expect((await repository.getProject(existing.id))?.name).toBe('Existing');
    expect(await repository.getImageBlob('existing-image')).toBeDefined();
  });

  it('replaces an existing project together with its old image blobs', async () => {
    const repository = createRepository();
    const existing = createProject('Existing', { id: 'replace-project' });
    await repository.saveEditorState(existing, createEmptyHistory(existing.id));
    await repository.putImageBlob(
      'old-image',
      existing.id,
      new Blob(['old'], { type: 'image/png' }),
    );
    await repository.putImageBlob(
      'orphan-image',
      existing.id,
      new Blob(['orphan'], { type: 'image/png' }),
    );
    await repository.putImageBlob(
      'unrelated-image',
      'other-project',
      new Blob(['other'], { type: 'image/png' }),
    );

    const replacement = createProject('Replacement', { id: existing.id });
    const newImage: ProjectImage = {
      id: 'new-image',
      kind: 'chart',
      fileName: 'new.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    replacement.images = [newImage];
    const history = createEmptyHistory(replacement.id);
    history.past.push(createHistoryEntry('New history', [], []));

    await repository.importProject(
      {
        project: replacement,
        history,
        images: [{ imageId: newImage.id, blob: new Blob(['new'], { type: 'image/png' }) }],
      },
      { replaceExisting: true },
    );

    expect((await repository.getProject(existing.id))?.name).toBe('Replacement');
    expect(await repository.getHistory(existing.id)).toEqual(history);
    expect(await repository.getImageBlob('old-image')).toBeUndefined();
    expect(await repository.getImageBlob('orphan-image')).toBeUndefined();
    expect(await repository.getImageBlob('unrelated-image')).toBeDefined();
    expect(await (await repository.getImageBlob('new-image'))?.text()).toBe('new');
  });

  it('rejects imported image ids that belong to another project', async () => {
    const repository = createRepository();
    await repository.putImageBlob(
      'shared-image',
      'other-project',
      new Blob(['owned'], { type: 'image/png' }),
    );
    const project = createProject('Conflict', { id: 'new-project' });

    await expect(
      repository.importProject({
        project,
        history: createEmptyHistory(project.id),
        images: [
          {
            imageId: 'shared-image',
            blob: new Blob(['stolen'], { type: 'image/png' }),
          },
        ],
      }),
    ).rejects.toThrow('already belongs to another project');

    expect(await repository.getProject(project.id)).toBeUndefined();
    expect(await (await repository.getImageBlob('shared-image'))?.text()).toBe('owned');
  });

  it('limits saved history to the latest 30 entries', async () => {
    const repository = createRepository();
    const project = createProject('History limit', { id: 'history-limit' });
    const history = createEmptyHistory(project.id);
    for (let index = 0; index < 35; index += 1) {
      history.past.push(createHistoryEntry(`Entry ${index}`, [], []));
    }

    await repository.saveEditorState(project, history);
    const stored = await repository.getHistory(project.id);
    expect(stored?.past).toHaveLength(30);
    expect(stored?.past[0]?.label).toBe('Entry 5');
    expect(stored?.past.at(-1)?.label).toBe('Entry 34');
  });

  it('normalizes legacy projects without grids and with legacy floss entries', async () => {
    const repository = createRepository();
    const legacy = createProject('Legacy', { id: 'legacy' }) as Project & {
      threads?: unknown[];
    };
    const legacyFloss = {
      id: 'floss-1',
      stitchType: 'cross',
      brand: 'dmc',
      number: '310',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    delete (legacy as Partial<Project>).grids;
    delete (legacy as Partial<Project>).flosses;
    delete (legacy as Partial<Project>).markingActivity;
    legacy.threads = [legacyFloss];

    await repository.saveEditorState(legacy, createEmptyHistory(legacy.id));

    const loaded = await repository.getProject(legacy.id);
    expect(loaded?.grids).toEqual([]);
    expect(loaded?.flosses).toEqual([{ ...legacyFloss, count: 2 }]);
    expect(loaded?.assignments).toEqual([]);
    expect(loaded?.markings).toEqual([]);
    expect(loaded?.markingActivity).toEqual([]);
    expect(loaded?.keyFlossCandidates).toEqual([]);
    expect(loaded?.keyFlossDiscards).toEqual([]);
    expect(loaded?.symbolThreshold).toBe(0.8);
    expect(loaded?.xsdImagePositions).toEqual([]);
    expect(loaded && 'threads' in loaded).toBe(false);
  });

  it('preserves full-cell markings and normalizes legacy or invalid entries', async () => {
    const repository = createRepository();
    const project = createProject('Markings', { id: 'markings-test' });
    project.markings = [
      {
        imageId: 'image-chart',
        cells: [
          { row: 1, column: 2 },
          { row: 1, column: 2, part: 'topRight' },
          { row: 2, column: 3, part: 'topRight' },
          { row: 2, column: 3, part: 'bottomLeft' },
          { row: 3, column: 4 },
        ],
      },
      { imageId: 'image-empty', cells: [] },
      { imageId: 'image-invalid', cells: [{ row: -1, column: 0 }] } as never,
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));
    const loaded = await repository.getProject(project.id);
    expect(loaded?.markings).toEqual([
      {
        imageId: 'image-chart',
        cells: [
          { row: 1, column: 2 },
          { row: 2, column: 3, part: 'topRight' },
          { row: 2, column: 3, part: 'bottomLeft' },
          { row: 3, column: 4 },
        ],
      },
    ]);
  });

  it('normalizes marking activity days sorted by date', async () => {
    const repository = createRepository();
    const project = createProject('Activity', { id: 'activity-test' });
    project.markingActivity = [
      { date: '2026-01-03', marked: 2, unmarked: 1 },
      { date: '2026-01-02', marked: 1, unmarked: 0 },
      { date: 'invalid', marked: 1, unmarked: 0 },
      { date: '2026-01-02', marked: 2, unmarked: 1 },
      { date: '2026-01-04', marked: -1, unmarked: 0 },
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));
    const loaded = await repository.getProject(project.id);
    expect(loaded?.markingActivity).toEqual([
      { date: '2026-01-02', marked: 3, unmarked: 1 },
      { date: '2026-01-03', marked: 2, unmarked: 1 },
    ]);
  });

  it('preserves floss symbol assignments, icons and recognition threshold', async () => {
    const repository = createRepository();
    const project = createProject('Assignments', { id: 'assignments' });
    project.flosses = [
      {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        number: '310',
        symbolIcon: 'data:image/png;base64,AAA',
        symbolId: 'u2605',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    project.assignments = [
      {
        imageId: 'image-1',
        flossId: 'floss-1',
        cells: [
          { row: 2, column: 3 },
          { row: 5, column: 6 },
        ],
        referenceCells: [
          { row: 2, column: 3 },
          { row: 5, column: 6 },
        ],
        dismissedCandidates: [{ row: 4, column: 5 }],
      },
    ];
    project.symbolThreshold = 0.72;

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.flosses[0]?.symbolIcon).toBe('data:image/png;base64,AAA');
    expect(loaded?.flosses[0]?.symbolId).toBe('u2605');
    expect(loaded?.assignments).toEqual(project.assignments);
    expect(loaded?.keyFlossCandidates).toEqual([]);
    expect(loaded?.symbolThreshold).toBe(0.72);
  });

  it('preserves partial cell assignments and drops invalid cell parts', async () => {
    const repository = createRepository();
    const project = createProject('Partial cells', { id: 'partial-cells' });
    project.assignments = [
      {
        imageId: 'image-1',
        flossId: 'floss-1',
        cells: [
          { row: 2, column: 3, part: 'topRight' },
          { row: 2, column: 3, part: 'bottomLeft' },
          { row: 1, column: 1, part: 'sideways' as never },
        ],
        referenceCells: [{ row: 2, column: 3, part: 'topRight' }],
        dismissedCandidates: [{ row: 4, column: 5, part: 'bottomRight' }],
      },
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.assignments).toEqual([
      {
        imageId: 'image-1',
        flossId: 'floss-1',
        cells: [
          { row: 2, column: 3, part: 'topRight' },
          { row: 2, column: 3, part: 'bottomLeft' },
        ],
        referenceCells: [{ row: 2, column: 3, part: 'topRight' }],
        dismissedCandidates: [{ row: 4, column: 5, part: 'bottomRight' }],
      },
    ]);
  });

  it('migrates legacy unicodeSymbol values to bundled vector symbol ids', async () => {
    const repository = createRepository();
    const project = createProject('Legacy symbol', { id: 'legacy-symbol' });
    project.flosses = [
      {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        symbolIcon: 'data:image/png;base64,EXTRACTED',
        unicodeSymbol: '★\uFE0E',
        createdAt: '2026-01-01T00:00:00.000Z',
      } as (typeof project.flosses)[number],
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.flosses[0]).toMatchObject({
      symbolIcon: 'data:image/png;base64,EXTRACTED',
      symbolId: 'u2605',
    });
    expect(loaded?.flosses[0] && 'unicodeSymbol' in loaded.flosses[0]).toBe(false);
  });

  it('normalizes and preserves key legend candidates and blend numbers', async () => {
    const repository = createRepository();
    const project = createProject('Key legend candidates', { id: 'key-candidates' });
    project.flosses = [
      {
        id: 'floss-blend',
        stitchType: 'cross',
        count: 4,
        brand: 'dmc',
        number: '310',
        number2: '379',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    project.keyFlossCandidates = [
      {
        id: 'candidate-1',
        keyImageId: 'key-image-1',
        brand: 'dmc',
        stitchType: 'half',
        count: 3,
        number: '0310',
        number2: '379',
        symbolIcon: 'data:image/png;base64,KEY',
        ocrConfidence: 0.92,
        dismissed: true,
      },
      {
        id: 'candidate-2',
        keyImageId: 'key-image-1',
        brand: 'unknown-brand' as 'dmc',
        stitchType: 'invalid' as 'cross',
        count: 2,
        number: 'DMC 5200',
        ocrConfidence: 3,
      },
    ];
    project.keyFlossDiscards = [
      {
        id: 'discard-1',
        keyImageId: 'key-image-1',
        reason: 'number-unreadable',
        symbolIcon: 'data:image/png;base64,DISCARD',
        previewImage: 'data:image/png;base64,PREVIEW',
      },
      {
        id: 'discard-1',
        keyImageId: 'key-image-1',
        reason: 'no-number-recognized',
      },
      {
        id: 'discard-2',
        keyImageId: 'key-image-1',
        reason: 'invalid' as 'number-unreadable',
      },
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.flosses[0]).toMatchObject({ count: 4, number: '310', number2: '379' });
    expect(loaded?.keyFlossCandidates).toEqual([
      {
        id: 'candidate-1',
        keyImageId: 'key-image-1',
        brand: 'dmc',
        stitchType: 'half',
        count: 3,
        number: '0310',
        number2: '379',
        symbolIcon: 'data:image/png;base64,KEY',
        ocrConfidence: 0.92,
        dismissed: true,
      },
      {
        id: 'candidate-2',
        keyImageId: 'key-image-1',
        brand: 'other',
        stitchType: 'cross',
        count: 2,
        number: '5200',
        ocrConfidence: 1,
      },
    ]);
    expect(loaded?.keyFlossDiscards).toEqual([
      {
        id: 'discard-1',
        keyImageId: 'key-image-1',
        reason: 'number-unreadable',
        symbolIcon: 'data:image/png;base64,DISCARD',
        previewImage: 'data:image/png;base64,PREVIEW',
      },
      {
        id: 'discard-2',
        keyImageId: 'key-image-1',
        reason: 'no-number-recognized',
      },
    ]);
  });

  it('migrates assignments without reference cells using the first assigned cell', async () => {
    const repository = createRepository();
    const project = createProject('Legacy assignments', { id: 'legacy-assignments' });
    project.flosses = [
      {
        id: 'floss-1',
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    project.assignments = [
      {
        imageId: 'image-1',
        flossId: 'floss-1',
        cells: [
          { row: 2, column: 3 },
          { row: 5, column: 6 },
        ],
        dismissedCandidates: [{ row: 4, column: 5 }],
      } as unknown as (typeof project.assignments)[number],
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.assignments).toEqual([
      {
        imageId: 'image-1',
        flossId: 'floss-1',
        cells: [
          { row: 2, column: 3 },
          { row: 5, column: 6 },
        ],
        referenceCells: [{ row: 2, column: 3 }],
        dismissedCandidates: [{ row: 4, column: 5 }],
      },
    ]);
  });

  it('normalizes legacy grids with integer major line indices', async () => {
    const repository = createRepository();
    const project = createProject('Legacy grid', { id: 'legacy-grid' });
    project.grids = [
      {
        imageId: 'image-1',
        corners: {},
        rows: 25,
        columns: 12,
        verticalMajorLines: [5, 10],
        horizontalMajorLines: [10, 20],
      } as unknown as (typeof project.grids)[number],
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.grids[0]).toEqual({
      imageId: 'image-1',
      corners: {},
      rows: 25,
      columns: 12,
      verticalMajorPositions: [5 / 12, 10 / 12],
      horizontalMajorPositions: [10 / 25, 20 / 25],
      verticalMajorIndexes: [5, 10],
      horizontalMajorIndexes: [10, 20],
      verticalMajorCurves: createDefaultMajorCurves(2, 3),
      horizontalMajorCurves: createDefaultMajorCurves(2, 3),
      verticalMajorWaves: createDefaultMajorWaves(2),
      horizontalMajorWaves: createDefaultMajorWaves(2),
      majorLineIntersectionOffsets: createDefaultMajorLineIntersections(2, 2),
      majorLineBoundaryOffsets: createDefaultMajorLineBoundaryOffsets(2, 2),
      majorLineBoundaryWaves: createDefaultMajorLineBoundaryWaves(),
      warpPoints: createDefaultWarpPoints(),
      straighteningEnabled: false,
    });
  });

  it('expands legacy single-handle line curves to two handles per thick side', async () => {
    const repository = createRepository();
    const project = createProject('Legacy curves', { id: 'legacy-curves' });
    project.grids = [
      {
        imageId: 'image-1',
        corners: {},
        rows: 25,
        columns: 25,
        verticalMajorPositions: [0.4, 0.8],
        horizontalMajorPositions: [0.4, 0.8],
        verticalMajorCurves: [
          [0.1, -0.2, 0],
          [0, 0, 0],
        ],
        horizontalMajorCurves: [
          [0, 0, 0],
          [0, 0, 0],
        ],
        warpPoints: createDefaultWarpPoints(),
      } as unknown as (typeof project.grids)[number],
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.grids[0].verticalMajorCurves).toEqual([
      [0.1, 0.1, -0.2, -0.2, 0, 0],
      [0, 0, 0, 0, 0, 0],
    ]);
    expect(loaded?.grids[0].horizontalMajorCurves).toEqual(createDefaultMajorCurves(2, 3));
    expect(loaded?.grids[0].verticalMajorWaves).toEqual(createDefaultMajorWaves(2));
    expect(loaded?.grids[0].horizontalMajorWaves).toEqual(createDefaultMajorWaves(2));
    expect(loaded?.grids[0].majorLineIntersectionOffsets).toEqual(
      createDefaultMajorLineIntersections(2, 2),
    );
    expect(loaded?.grids[0].majorLineBoundaryOffsets).toEqual(
      createDefaultMajorLineBoundaryOffsets(2, 2),
    );
    expect(loaded?.grids[0].majorLineBoundaryWaves).toEqual(createDefaultMajorLineBoundaryWaves());
  });

  it('preserves stored major line intersection offsets', async () => {
    const repository = createRepository();
    const project = createProject('Moved intersections', { id: 'moved-intersections' });
    project.grids = [
      {
        imageId: 'image-1',
        corners: {},
        rows: 25,
        columns: 25,
        verticalMajorPositions: [0.4],
        horizontalMajorPositions: [0.5],
        verticalMajorIndexes: [12],
        horizontalMajorIndexes: [15],
        verticalMajorCurves: createDefaultMajorCurves(1, 2),
        horizontalMajorCurves: createDefaultMajorCurves(1, 2),
        verticalMajorWaves: [[{ segmentIndex: 0, position: 0.5, offset: 0.03 }]],
        horizontalMajorWaves: createDefaultMajorWaves(1),
        majorLineIntersectionOffsets: [[{ u: 0.1, v: -0.05 }]],
        majorLineBoundaryOffsets: {
          verticalTop: [{ u: 0.02, v: -0.01 }],
          verticalBottom: [{ u: 0, v: 0 }],
          horizontalLeft: [{ u: 0, v: 0 }],
          horizontalRight: [{ u: 0.01, v: -0.03 }],
        },
        majorLineBoundaryWaves: {
          top: [{ segmentIndex: 0, position: 0.5, offset: 0.04 }],
          bottom: [],
          left: [{ segmentIndex: 0, position: 0.4, offset: -0.02 }],
          right: [],
        },
        warpPoints: createDefaultWarpPoints(),
        straighteningEnabled: true,
      },
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.grids[0].majorLineIntersectionOffsets).toEqual([[{ u: 0.1, v: -0.05 }]]);
    expect(loaded?.grids[0].majorLineBoundaryOffsets).toEqual({
      verticalTop: [{ u: 0.02, v: -0.01 }],
      verticalBottom: [{ u: 0, v: 0 }],
      horizontalLeft: [{ u: 0, v: 0 }],
      horizontalRight: [{ u: 0.01, v: -0.03 }],
    });
    expect(loaded?.grids[0].verticalMajorWaves).toEqual([
      [{ segmentIndex: 0, position: 0.5, offset: 0.03 }],
    ]);
    expect(loaded?.grids[0].majorLineBoundaryWaves).toEqual({
      top: [{ segmentIndex: 0, position: 0.5, offset: 0.04 }],
      bottom: [],
      left: [{ segmentIndex: 0, position: 0.4, offset: -0.02 }],
      right: [],
    });
    expect(loaded?.grids[0].verticalMajorIndexes).toEqual([10]);
    expect(loaded?.grids[0].horizontalMajorIndexes).toEqual([13]);
    expect(loaded?.grids[0].straighteningEnabled).toBe(true);
  });

  it('derives 10-step cell indexes for legacy moved thick lines', async () => {
    const repository = createRepository();
    const project = createProject('Moved legacy lines', { id: 'moved-legacy-lines' });
    project.grids = [
      {
        imageId: 'image-1',
        corners: {},
        rows: 25,
        columns: 25,
        verticalMajorPositions: [0.31, 0.84],
        horizontalMajorPositions: [0.33, 0.78],
        verticalMajorCurves: createDefaultMajorCurves(2, 3),
        horizontalMajorCurves: createDefaultMajorCurves(2, 3),
        verticalMajorWaves: createDefaultMajorWaves(2),
        horizontalMajorWaves: createDefaultMajorWaves(2),
        majorLineIntersectionOffsets: createDefaultMajorLineIntersections(2, 2),
        majorLineBoundaryOffsets: createDefaultMajorLineBoundaryOffsets(2, 2),
        warpPoints: createDefaultWarpPoints(),
      } as unknown as (typeof project.grids)[number],
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.grids[0].verticalMajorPositions).toEqual([0.31, 0.84]);
    expect(loaded?.grids[0].verticalMajorIndexes).toEqual([8, 21]);
    expect(loaded?.grids[0].horizontalMajorIndexes).toEqual([8, 20]);
  });

  it('normalizes grids without major line positions', async () => {
    const repository = createRepository();
    const project = createProject('Legacy grid defaults', { id: 'legacy-grid-defaults' });
    project.grids = [
      {
        imageId: 'image-1',
        corners: {},
        rows: 25,
        columns: 12,
      } as unknown as (typeof project.grids)[number],
    ];

    await repository.saveEditorState(project, createEmptyHistory(project.id));

    const loaded = await repository.getProject(project.id);
    expect(loaded?.grids[0]).toMatchObject({
      rows: 25,
      columns: 12,
      verticalMajorPositions: [10 / 12],
      horizontalMajorPositions: [10 / 25, 20 / 25],
      majorLineBoundaryWaves: createDefaultMajorLineBoundaryWaves(),
      warpPoints: createDefaultWarpPoints(),
    });
  });

  it('migrates a version 1 database without losing projects', async () => {
    const databaseName = `cs-fairy-test-${crypto.randomUUID()}`;
    const legacyProject = createProject('Legacy', { id: 'legacy' });
    const legacyDatabase = await openDB<{
      projects: { key: string; value: Project };
      projectHistory: { key: string; value: unknown };
    }>(databaseName, 1, {
      upgrade(database) {
        database.createObjectStore('projects', { keyPath: 'id' });
        database.createObjectStore('projectHistory', { keyPath: 'projectId' });
      },
    });
    await legacyDatabase.put('projects', legacyProject);
    legacyDatabase.close();

    const repository = new IndexedDbProjectRepository(databaseName);
    repositories.push(repository);

    expect(await repository.getProject(legacyProject.id)).toEqual(legacyProject);

    await repository.putImageBlob('image-1', legacyProject.id, new Blob(['image-data']));
    expect(await repository.getImageBlob('image-1')).toBeDefined();
  });

  it('stores, loads and deletes image blobs', async () => {
    const repository = createRepository();
    const blob = new Blob(['image-data'], { type: 'image/png' });

    await repository.putImageBlob('image-1', 'project-1', blob);
    const stored = await repository.getImageBlob('image-1');

    expect(stored).toBeDefined();
    expect(stored?.type).toBe('image/png');
    expect(await stored?.text()).toBe('image-data');

    await repository.deleteImageBlob('image-1');
    expect(await repository.getImageBlob('image-1')).toBeUndefined();
  });

  it('caches rectified images per image and cleans them up on deletion', async () => {
    const repository = createRepository();
    const project = createProject('Rectified', { id: 'rectified-project' });
    const image: ProjectImage = {
      id: 'rectified-image',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [image];
    await repository.saveEditorState(project, createEmptyHistory(project.id));
    await repository.putImageBlob(image.id, project.id, new Blob(['abc'], { type: 'image/png' }));

    await repository.putRectifiedImage({
      imageId: image.id,
      gridKey: 'grid-key-1',
      blob: new Blob(['rectified'], { type: 'image/png' }),
    });
    expect(await repository.getRectifiedImage(image.id)).toMatchObject({
      imageId: image.id,
      gridKey: 'grid-key-1',
    });
    expect(await (await repository.getRectifiedImage(image.id))?.blob.text()).toBe('rectified');

    await repository.putRectifiedImage({
      imageId: image.id,
      gridKey: 'grid-key-2',
      blob: new Blob(['new-rectified'], { type: 'image/png' }),
    });
    expect((await repository.getRectifiedImage(image.id))?.gridKey).toBe('grid-key-2');

    await repository.deleteProject(project.id);
    expect(await repository.getRectifiedImage(image.id)).toBeUndefined();
  });
});
