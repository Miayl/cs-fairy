import { describe, expect, it } from 'vitest';
import { createImageGrid, type ImageGrid } from '../../domain/gridding/model';
import { createFloss, createProject } from '../../domain/project/model';
import { normalizeProject } from './project-normalization';

const VALID_ICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3G1QAAAABJRU5ErkJggg==';

describe('project normalization security', () => {
  it('returns the same project and grid references when nothing needs normalization', () => {
    const project = createProject('Unverändert', { id: 'project-1' });
    project.grids = [createImageGrid('image-1')];

    const normalized = normalizeProject(project);

    expect(normalized).toBe(project);
    expect(normalized.grids[0]).toBe(project.grids[0]);
  });

  it('strips external or non-raster image URLs and malformed entries', () => {
    const project = createProject('Sicherheit', { id: 'project-1' });
    project.images = [
      {
        id: 'image-1',
        kind: 'chart',
        fileName: 'chart.png',
        mimeType: 'image/png',
        size: 1,
        width: 10,
        height: 10,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const evilFloss = createFloss(
      { symbolIcon: 'https://tracker.example/icon.png' },
      { id: 'floss-evil' },
    );
    const safeFloss = createFloss({ symbolIcon: VALID_ICON }, { id: 'floss-safe' });
    project.flosses = [evilFloss, safeFloss, null as unknown as (typeof project.flosses)[number]];
    project.grids = [null as unknown as ImageGrid];
    project.keyFlossCandidates = [
      {
        id: 'candidate-1',
        keyImageId: 'image-1',
        brand: 'anchor',
        stitchType: 'cross',
        count: 2,
        symbolIcon: 'javascript:alert(1)',
      },
    ];
    project.keyFlossDiscards = [
      {
        id: 'discard-1',
        keyImageId: 'image-1',
        reason: 'number-unreadable',
        symbolIcon: 'https://tracker.example/symbol.png',
        previewImage: 'data:image/svg+xml;base64,AAAA',
      },
    ];

    const normalized = normalizeProject(project);

    expect(normalized.flosses).toHaveLength(2);
    expect(normalized.flosses[0]?.symbolIcon).toBeUndefined();
    expect(normalized.flosses[1]?.symbolIcon).toBe(VALID_ICON);
    expect(normalized.grids).toEqual([]);
    expect(normalized.keyFlossCandidates[0]?.symbolIcon).toBeUndefined();
    expect(normalized.keyFlossDiscards[0]?.symbolIcon).toBeUndefined();
    expect(normalized.keyFlossDiscards[0]?.previewImage).toBeUndefined();
  });

  it('keeps blend strand counts optional for existing projects and preserves explicit values', () => {
    const project = createProject('Blend counts', { id: 'project-1' });
    const legacyFloss = createFloss(
      { count: 3, number: '310', number2: '379' },
      { id: 'floss-legacy' },
    );
    delete legacyFloss.count2;
    const explicitFloss = createFloss(
      { count: 3, count2: 1, number: '310', number2: '379' },
      { id: 'floss-explicit' },
    );
    const invalidFloss = {
      ...createFloss({ count: 3, number2: '379' }, { id: 'floss-invalid' }),
      count2: 0,
    };
    project.flosses = [legacyFloss, explicitFloss, invalidFloss];
    project.keyFlossCandidates = [
      {
        id: 'candidate-legacy',
        keyImageId: 'image-1',
        brand: 'anchor',
        stitchType: 'cross',
        count: 2,
        number: '110',
        number2: '379',
      },
    ];

    const normalized = normalizeProject(project);

    expect(normalized.flosses[0]).not.toHaveProperty('count2');
    expect(normalized.flosses[1]?.count2).toBe(1);
    expect(normalized.flosses[2]).not.toHaveProperty('count2');
    expect(normalized.keyFlossCandidates[0]).not.toHaveProperty('count2');
  });

  it('normalizes parking entries and drops invalid, duplicate or out-of-bounds data', () => {
    const project = createProject('Parken', { id: 'project-parking' });
    project.images = [
      {
        id: 'image-chart',
        kind: 'chart',
        fileName: 'chart.png',
        mimeType: 'image/png',
        size: 1,
        width: 10,
        height: 10,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'image-key',
        kind: 'key',
        fileName: 'key.png',
        mimeType: 'image/png',
        size: 1,
        width: 10,
        height: 10,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const grid = createImageGrid('image-chart');
    grid.rows = 4;
    grid.columns = 4;
    project.grids = [grid];
    project.flosses = [createFloss({}, { id: 'floss-1' })];
    project.assignments = [
      {
        imageId: 'image-chart',
        flossId: 'floss-1',
        cells: [
          { row: 0, column: 0, part: 'topRight' },
          { row: 1, column: 1 },
        ],
        referenceCells: [],
        dismissedCandidates: [],
      },
    ];
    project.parkedFlosses = [
      { imageId: 'image-chart', flossId: 'floss-1', cell: { row: 0, column: 0 } },
      { imageId: 'image-chart', flossId: 'floss-1', cell: { row: 1, column: 1 } },
      { imageId: 'image-chart', flossId: 'floss-1', cell: { row: 2, column: 2 } },
      { imageId: 'image-chart', flossId: 'floss-1', cell: { row: 9, column: 9 } },
      { imageId: 'image-key', flossId: 'floss-1', cell: { row: 0, column: 0 } },
      { imageId: 'image-chart', flossId: 'missing', cell: { row: 0, column: 0 } },
    ] as typeof project.parkedFlosses;
    project.parkingAutoAdvance = true;

    const normalized = normalizeProject(project);
    expect(normalized.parkedFlosses).toEqual([
      { imageId: 'image-chart', flossId: 'floss-1', cell: { row: 0, column: 0 } },
    ]);
    expect(normalized.parkingAutoAdvance).toBe(true);

    const legacy = { ...createProject('Alt', { id: 'project-legacy' }) } as Partial<typeof project>;
    delete legacy.parkedFlosses;
    delete legacy.parkingAutoAdvance;
    const normalizedLegacy = normalizeProject(legacy as typeof project);
    expect(normalizedLegacy.parkedFlosses).toEqual([]);
    expect(normalizedLegacy.parkingAutoAdvance).toBe(false);

    const invalid = {
      ...createProject('Ungültig', { id: 'project-invalid' }),
      parkingAutoAdvance: 'yes' as unknown as boolean,
    };
    expect(normalizeProject(invalid).parkingAutoAdvance).toBe(false);
  });

  it('normalizes colored chart settings for existing and invalid projects', () => {
    const project = createProject('Chartfarben', { id: 'project-1' });
    const legacy = { ...project } as Partial<typeof project>;
    delete legacy.coloredCharts;
    delete legacy.coloredChartsManual;
    const normalizedLegacy = normalizeProject(legacy as typeof project);
    expect(normalizedLegacy.coloredCharts).toBe(false);
    expect(normalizedLegacy.coloredChartsManual).toBe(false);

    const manualColored = {
      ...createProject('Chartfarben', { id: 'project-2' }),
      coloredCharts: true,
      coloredChartsManual: true,
    };
    const normalizedManual = normalizeProject(manualColored);
    expect(normalizedManual.coloredCharts).toBe(true);
    expect(normalizedManual.coloredChartsManual).toBe(true);

    const invalid = {
      ...createProject('Chartfarben', { id: 'project-3' }),
      coloredCharts: 'yes' as unknown as boolean,
      coloredChartsManual: 1 as unknown as boolean,
    };
    const normalizedInvalid = normalizeProject(invalid);
    expect(normalizedInvalid.coloredCharts).toBe(false);
    expect(normalizedInvalid.coloredChartsManual).toBe(false);
  });

  it('normalizes valid icon colors and strips invalid values', () => {
    const project = createProject('Farben', { id: 'project-1' });
    project.flosses = [
      createFloss({ symbolColor: '#00897B' }, { id: 'color-safe' }),
      {
        ...createFloss({}, { id: 'color-invalid' }),
        symbolColor: 'https://tracker.example/color.png',
      },
      {
        ...createFloss({}, { id: 'color-normalize' }),
        symbolColor: ' #D32F2F ',
      },
    ];

    const normalized = normalizeProject(project);

    expect(normalized.flosses[0]?.symbolColor).toBe('#00897b');
    expect(normalized.flosses[1]?.symbolColor).toBeUndefined();
    expect(normalized.flosses[2]?.symbolColor).toBe('#d32f2f');
  });

  it('deduplicates key floss candidates and discards on the fast path', () => {
    const project = createProject('Duplikate', { id: 'project-1' });
    const candidate = {
      id: 'candidate-1',
      keyImageId: 'image-1',
      brand: 'anchor' as const,
      stitchType: 'cross' as const,
      count: 2,
    };
    const discard = {
      id: 'discard-1',
      keyImageId: 'image-1',
      reason: 'number-unreadable' as const,
    };
    project.keyFlossCandidates = [candidate, { ...candidate }];
    project.keyFlossDiscards = [discard, { ...discard }];

    const normalized = normalizeProject(project);

    expect(normalized.keyFlossCandidates).toEqual([candidate]);
    expect(normalized.keyFlossDiscards).toEqual([discard]);
  });

  it('normalizes image MIME types through the shared allowlist and drops invalid ones', () => {
    const project = createProject('MIME', { id: 'project-1' });
    const baseImage = {
      id: 'image-1',
      kind: 'chart' as const,
      fileName: 'chart.jpg',
      mimeType: 'image/png',
      size: 1,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [
      { ...baseImage, mimeType: 'image/jpg' },
      { ...baseImage, id: 'image-invalid', mimeType: 'text/html' },
    ];

    const normalized = normalizeProject(project);

    expect(normalized.images).toHaveLength(1);
    expect(normalized.images[0]?.mimeType).toBe('image/jpeg');
  });

  it('keeps valid image rotations and rejects invalid ones', () => {
    const project = createProject('Rotation', { id: 'project-1' });
    const baseImage = {
      id: 'image-1',
      kind: 'chart' as const,
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 1,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [
      { ...baseImage, rotation: 270 },
      { ...baseImage, id: 'image-invalid', rotation: 45 as never },
    ];

    const normalized = normalizeProject(project);

    expect(normalized.images).toHaveLength(1);
    expect(normalized.images[0]).toMatchObject({ id: 'image-1', rotation: 270 });
  });
});
