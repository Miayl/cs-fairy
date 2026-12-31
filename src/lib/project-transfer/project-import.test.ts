import { describe, expect, it } from 'vitest';
import { createImageGrid } from '../../domain/gridding/model';
import { createProject, type Project } from '../../domain/project/model';
import { getRectificationKey } from '../image/rectify';
import type {
  ImportProjectOptions,
  ImportProjectPayload,
  ProjectRepository,
} from '../storage/project-repository';
import type { ProjectArchiveData } from './project-archive';
import { createProjectCopy, importProjectArchive } from './project-import';

function createFixture(): Project {
  const project = createProject('Kopie-Test', {
    id: 'project-original',
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  project.images = [
    {
      id: 'image-chart',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 20,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'image-key',
      kind: 'key',
      fileName: 'key.jpg',
      mimeType: 'image/jpeg',
      size: 4,
      width: 5,
      height: 6,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  const grid = createImageGrid('image-chart');
  grid.corners = {
    topLeft: { x: 0.1, y: 0.1 },
    topRight: { x: 0.9, y: 0.1 },
    bottomRight: { x: 0.9, y: 0.9 },
    bottomLeft: { x: 0.1, y: 0.9 },
  };
  project.grids = [grid];
  project.assignments = [
    {
      imageId: 'image-chart',
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0, part: 'topRight' }],
      referenceCells: [],
      dismissedCandidates: [],
    },
  ];
  project.markings = [{ imageId: 'image-chart', cells: [{ row: 1, column: 1 }] }];
  project.markingActivity = [{ date: '2026-01-02', marked: 4, unmarked: 1 }];
  project.parkedFlosses = [
    { imageId: 'image-chart', flossId: 'floss-1', cell: { row: 0, column: 0 } },
  ];
  project.parkingAutoAdvance = true;
  project.xsdImagePositions = [{ imageId: 'image-chart', row: 0, column: 1 }];
  project.keyFlossCandidates = [
    {
      id: 'image-key:legend-row:0',
      keyImageId: 'image-key',
      brand: 'dmc',
      stitchType: 'cross',
      count: 2,
      count2: 2,
      number: '310',
    },
  ];
  project.keyFlossDiscards = [
    {
      id: 'image-key:legend-discard:0',
      keyImageId: 'image-key',
      reason: 'number-unreadable',
    },
  ];
  return project;
}

describe('project copy', () => {
  it('remaps project, image and reference ids and starts with empty history', async () => {
    const project = createFixture();
    const ids = ['project-copy', 'image-chart-copy', 'image-key-copy'];
    const copied = createProjectCopy(
      project,
      [
        { imageId: 'image-chart', blob: new Blob(['abc'], { type: 'image/png' }) },
        { imageId: 'image-key', blob: new Blob(['wxyz'], { type: 'image/jpeg' }) },
      ],
      {
        now: new Date('2026-05-06T07:08:09.000Z'),
        createId: () => {
          const id = ids.shift();
          if (!id) throw new Error('Unexpected createId call');
          return id;
        },
        rectifiedImages: [
          {
            imageId: 'image-chart',
            gridKey: 'old-grid-key',
            blob: new Blob(['rectified'], { type: 'image/png' }),
          },
        ],
      },
    );

    expect(copied.project.id).toBe('project-copy');
    expect(copied.project.createdAt).toBe('2026-05-06T07:08:09.000Z');
    expect(copied.project.updatedAt).toBe('2026-05-06T07:08:09.000Z');
    expect(copied.project.revision).toBe(1);
    expect(copied.project.images.map((image) => image.id)).toEqual([
      'image-chart-copy',
      'image-key-copy',
    ]);
    expect(copied.project.grids[0]?.imageId).toBe('image-chart-copy');
    expect(copied.project.assignments[0]?.imageId).toBe('image-chart-copy');
    expect(copied.project.assignments[0]?.cells).toEqual([{ row: 0, column: 0, part: 'topRight' }]);
    expect(copied.project.markings).toEqual([
      { imageId: 'image-chart-copy', cells: [{ row: 1, column: 1 }] },
    ]);
    expect(copied.project.parkedFlosses).toEqual([
      { imageId: 'image-chart-copy', flossId: 'floss-1', cell: { row: 0, column: 0 } },
    ]);
    expect(copied.project.parkingAutoAdvance).toBe(true);
    expect(copied.project.xsdImagePositions).toEqual([
      { imageId: 'image-chart-copy', row: 0, column: 1 },
    ]);
    expect(copied.project.markingActivity).toEqual([
      { date: '2026-01-02', marked: 4, unmarked: 1 },
    ]);
    expect(copied.project.keyFlossCandidates[0]).toMatchObject({
      id: 'image-key-copy:legend-row:0',
      keyImageId: 'image-key-copy',
    });
    expect(copied.project.keyFlossDiscards[0]).toMatchObject({
      id: 'image-key-copy:legend-discard:0',
      keyImageId: 'image-key-copy',
    });
    expect(copied.images.map((image) => image.imageId)).toEqual([
      'image-chart-copy',
      'image-key-copy',
    ]);
    expect(copied.history.projectId).toBe('project-copy');
    expect(copied.history.past).toHaveLength(0);
    expect(copied.history.future).toHaveLength(0);
    expect(copied.rectifiedImages).toHaveLength(1);
    expect(copied.rectifiedImages?.[0]?.imageId).toBe('image-chart-copy');
    const copiedGrid = copied.project.grids[0];
    expect(copiedGrid).toBeDefined();
    if (copiedGrid) {
      expect(copied.rectifiedImages?.[0]?.gridKey).toBe(getRectificationKey(copiedGrid));
    }
    expect(await copied.rectifiedImages?.[0]?.blob.text()).toBe('rectified');
    expect(ids).toHaveLength(0);

    expect(project.id).toBe('project-original');
    expect(project.images.map((image) => image.id)).toEqual(['image-chart', 'image-key']);
    expect(project.keyFlossCandidates[0]?.id).toBe('image-key:legend-row:0');
  });

  it('uses the rotated image when keying a copied rectified image', () => {
    const project = createFixture();
    project.images[0].rotation = 270;
    const copied = createProjectCopy(
      project,
      [{ imageId: 'image-chart', blob: new Blob(['abc'], { type: 'image/png' }) }],
      {
        now: new Date('2026-05-06T07:08:09.000Z'),
        createId: (() => {
          const ids = ['project-copy', 'image-chart-copy', 'image-key-copy'];
          return () => ids.shift() ?? 'extra';
        })(),
        rectifiedImages: [
          {
            imageId: 'image-chart',
            gridKey: 'old-grid-key',
            blob: new Blob(['rectified'], { type: 'image/png' }),
          },
        ],
      },
    );
    const copiedImage = copied.project.images[0];
    const copiedGrid = copied.project.grids[0];
    expect(copiedImage?.rotation).toBe(270);
    expect(copiedGrid).toBeDefined();
    if (copiedGrid) {
      expect(copied.rectifiedImages?.[0]?.gridKey).toBe(getRectificationKey(copiedGrid, 270));
    }
  });
});

describe('importProjectArchive', () => {
  function createArchive(): ProjectArchiveData {
    const project = createFixture();
    return {
      manifest: {
        format: 'cs-fairy-project',
        formatVersion: 1,
        exportedAt: '2026-01-01T00:00:00.000Z',
        appVersion: '0.1.0',
        project: {
          id: project.id,
          name: project.name,
          schemaVersion: 1,
          revision: project.revision,
        },
        entries: {
          project: 'project.json',
          images: [],
          rectifiedImages: [],
        },
      },
      project,
      images: [],
      rectifiedImages: [],
    };
  }

  it('imports with replace mode when requested', async () => {
    const calls: Array<{ payload: ImportProjectPayload; options?: ImportProjectOptions }> = [];
    const repository = {
      listProjects: async () => [],
      importProject: async (payload: ImportProjectPayload, options?: ImportProjectOptions) => {
        calls.push({ payload, options });
      },
    } as unknown as ProjectRepository;

    const archive = createArchive();
    const imported = await importProjectArchive(repository, archive, 'replace');
    expect(imported.id).toBe('project-original');
    expect(imported.name).toBe('Kopie-Test');
    expect(calls[0]?.options).toEqual({ replaceExisting: true });
    expect(calls[0]?.payload.project.id).toBe('project-original');
    expect(calls[0]?.payload.history.past).toHaveLength(0);
  });

  it('imports as a remapped copy with copy mode', async () => {
    const calls: Array<{ payload: ImportProjectPayload; options?: ImportProjectOptions }> = [];
    const repository = {
      listProjects: async () => [createFixture()],
      importProject: async (payload: ImportProjectPayload, options?: ImportProjectOptions) => {
        calls.push({ payload, options });
      },
    } as unknown as ProjectRepository;

    const archive = createArchive();
    const imported = await importProjectArchive(repository, archive, 'copy');
    expect(imported.id).not.toBe('project-original');
    expect(imported.name).toBe('Kopie-Test (2)');
    expect(calls[0]?.options).toEqual({ replaceExisting: false });
    expect(calls[0]?.payload.project.name).toBe('Kopie-Test (2)');
    expect(calls[0]?.payload.history.projectId).toBe(imported.id);
    expect(calls[0]?.payload.history.past).toHaveLength(0);
  });

  it('adjusts a colliding name for new and replace imports', async () => {
    const calls: Array<{ payload: ImportProjectPayload; options?: ImportProjectOptions }> = [];
    const existing = [
      { ...createProject('Kopie-Test (2)', { id: 'other-2' }) },
      { ...createProject('Kopie-Test', { id: 'project-original' }) },
    ];
    const repository = {
      listProjects: async () => existing,
      importProject: async (payload: ImportProjectPayload, options?: ImportProjectOptions) => {
        calls.push({ payload, options });
      },
    } as unknown as ProjectRepository;

    const archive = createArchive();
    archive.project.id = 'new-project';
    const importedNew = await importProjectArchive(repository, archive, 'new');
    expect(importedNew.name).toBe('Kopie-Test (3)');
    expect(calls[0]?.options).toEqual({ replaceExisting: false });

    archive.project.id = 'project-original';
    const importedReplace = await importProjectArchive(repository, archive, 'replace');
    expect(importedReplace.name).toBe('Kopie-Test');
    expect(calls[1]?.options).toEqual({ replaceExisting: true });
  });
});
