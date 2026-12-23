import { describe, expect, it } from 'vitest';
import { createImageGrid } from '../../domain/gridding/model';
import { createProject, type Project } from '../../domain/project/model';
import { createEmptyHistory, createHistoryEntry } from '../history/project-history';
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
  project.keyFlossCandidates = [
    {
      id: 'image-key:legend-row:0',
      keyImageId: 'image-key',
      brand: 'dmc',
      stitchType: 'cross',
      count: 2,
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
  it('remaps project, image, reference and history ids', async () => {
    const project = createFixture();
    const history = createEmptyHistory(project.id);
    history.past.push(
      createHistoryEntry(
        'Replace key candidate',
        [
          {
            op: 'replace',
            path: ['keyFlossCandidates', 0, 'id'],
            value: 'image-key:legend-row:0',
          },
        ],
        [{ op: 'replace', path: ['keyFlossCandidates', 0, 'id'], value: 'image-key:legend-row:0' }],
      ),
    );
    history.future.push(
      createHistoryEntry(
        'Add assignment',
        [{ op: 'add', path: ['assignments', 0, 'imageId'], value: 'image-chart' }],
        [{ op: 'remove', path: ['assignments', 0] }],
      ),
    );
    const ids = ['project-copy', 'image-chart-copy', 'image-key-copy'];
    const copied = createProjectCopy(
      project,
      history,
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
    expect(copied.history.past[0]?.patches[0]?.value).toBe('image-key-copy:legend-row:0');
    expect(copied.history.past[0]?.inversePatches[0]?.value).toBe('image-key-copy:legend-row:0');
    expect(copied.history.future[0]?.patches[0]?.value).toBe('image-chart-copy');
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
    expect(history.projectId).toBe('project-original');
  });

  it('creates an empty history when the source history is missing', () => {
    const project = createFixture();
    const copied = createProjectCopy(project, null, [
      { imageId: 'image-chart', blob: new Blob(['abc'], { type: 'image/png' }) },
      { imageId: 'image-key', blob: new Blob(['wxyz'], { type: 'image/jpeg' }) },
    ]);
    expect(copied.history.projectId).toBe(copied.project.id);
    expect(copied.history.past).toHaveLength(0);
    expect(copied.history.future).toHaveLength(0);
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
          history: 'history.json',
          images: [],
          rectifiedImages: [],
        },
      },
      project,
      history: createEmptyHistory(project.id),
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
