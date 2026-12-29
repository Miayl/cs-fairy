import { describe, expect, it } from 'vitest';
import {
  CELL_PARTS,
  cellPartFromCornerPoint,
  createFloss,
  createProject,
  FLOSS_BRANDS,
  flossIdentityKey,
  formatFlossStrandCount,
  formatFlossStrandCounts,
  getFlossBrandLabel,
  getFlossNumberLabel,
  getFlossSymbolLabel,
  gridCellKey,
  gridCellRefsConflict,
  isPointInCellPart,
  normalizeFlossColor,
  normalizeFlossCount,
  normalizeFlossNumber,
  normalizeKeyFlossDiscardReason,
  normalizeSymbolId,
  resolveFlossBrand,
} from './model';

const fixedDate = new Date('2026-01-02T03:04:05.000Z');

describe('cell parts', () => {
  it('maps click points to the triangle at the nearest cell corner and tests triangle containment', () => {
    expect(cellPartFromCornerPoint(0.25, 0.25)).toBe('topLeft');
    expect(cellPartFromCornerPoint(0.75, 0.25)).toBe('topRight');
    expect(cellPartFromCornerPoint(0.25, 0.75)).toBe('bottomLeft');
    expect(cellPartFromCornerPoint(0.75, 0.75)).toBe('bottomRight');

    expect(isPointInCellPart('topRight', 0.75, 0.25)).toBe(true);
    expect(isPointInCellPart('topRight', 0.25, 0.75)).toBe(false);
    expect(isPointInCellPart('bottomLeft', 0.25, 0.75)).toBe(true);
    expect(isPointInCellPart('topLeft', 0.25, 0.25)).toBe(true);
    expect(isPointInCellPart('bottomRight', 0.75, 0.75)).toBe(true);
    expect(isPointInCellPart('bottomRight', 0.25, 0.25)).toBe(false);
  });

  it('uses distinct keys for full cells and parts and detects conflicts', () => {
    const full = { row: 1, column: 2 };
    const topRight = { ...full, part: 'topRight' as const };
    const bottomLeft = { ...full, part: 'bottomLeft' as const };
    const topLeft = { ...full, part: 'topLeft' as const };
    expect(
      new Set([gridCellKey(full), ...CELL_PARTS.map((part) => gridCellKey({ ...full, part }))]),
    ).toHaveProperty('size', 5);

    expect(gridCellRefsConflict(full, topRight)).toBe(true);
    expect(gridCellRefsConflict(topRight, bottomLeft)).toBe(false);
    expect(gridCellRefsConflict(topRight, topLeft)).toBe(true);
    expect(gridCellRefsConflict(topRight, { ...full, part: 'topRight' })).toBe(true);
    expect(gridCellRefsConflict(topRight, { row: 2, column: 2, part: 'topRight' })).toBe(false);
  });
});

describe('createProject', () => {
  it('creates a project with defaults and normalized name', () => {
    const project = createProject('  My chart  ', { id: 'project-1', now: fixedDate });

    expect(project).toEqual({
      schemaVersion: 1,
      id: 'project-1',
      name: 'My chart',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
      revision: 1,
      activeStep: 'images',
      images: [],
      grids: [],
      flosses: [],
      assignments: [],
      markings: [],
      markingActivity: [],
      parkedFlosses: [],
      parkingAutoAdvance: false,
      keyFlossCandidates: [],
      keyFlossDiscards: [],
      symbolThreshold: 0.8,
      coloredCharts: false,
      coloredChartsManual: false,
      xsdImagePositions: [],
    });
  });

  it('rejects an empty name', () => {
    expect(() => createProject('   ')).toThrow('Project name must not be empty.');
  });
});

describe('normalizeKeyFlossDiscardReason', () => {
  it('keeps known reasons and falls back for invalid values', () => {
    expect(normalizeKeyFlossDiscardReason('number-area-too-small')).toBe('number-area-too-small');
    expect(normalizeKeyFlossDiscardReason('number-unreadable')).toBe('number-unreadable');
    expect(normalizeKeyFlossDiscardReason('no-number-recognized')).toBe('no-number-recognized');
    expect(normalizeKeyFlossDiscardReason('unknown')).toBe('no-number-recognized');
    expect(normalizeKeyFlossDiscardReason(undefined)).toBe('no-number-recognized');
  });
});

describe('createFloss', () => {
  it('defaults to the cross stitch type and Anchor brand', () => {
    const floss = createFloss({}, { id: 'floss-1', now: fixedDate });

    expect(floss).toEqual({
      id: 'floss-1',
      stitchType: 'cross',
      count: 2,
      brand: 'anchor',
      createdAt: '2026-01-02T03:04:05.000Z',
    });
    expect(floss.count2).toBeUndefined();
  });

  it('stores a whole-number count (default 2, zero and invalid values fall back)', () => {
    expect(createFloss({ count: 4 }).count).toBe(4);
    expect(createFloss({ count: 0 }).count).toBe(2);
    expect(createFloss({ count: -1 }).count).toBe(2);
    expect(createFloss({ count: 2.5 }).count).toBe(2);
    expect(createFloss({ count: Number.NaN }).count).toBe(2);
    expect(createFloss({ count: 4 }).count2).toBeUndefined();
    expect(createFloss({ count: 4, number2: '379' }).count2).toBe(4);
    expect(createFloss({ count: 4, number2: '379', count2: null }).count2).toBeUndefined();
    expect(createFloss({ count: 4, count2: 1 })).toMatchObject({ count: 4, count2: 1 });
    expect(createFloss({ count: 4, number2: '379', count2: 0 }).count2).toBe(4);
    expect(createFloss({ count: 4, count2: 2.5 }).count2).toBeUndefined();
    expect(normalizeFlossCount(3)).toBe(3);
    expect(normalizeFlossCount(1)).toBe(1);
    expect(normalizeFlossCount(0)).toBe(2);
    expect(normalizeFlossCount(undefined)).toBe(2);
  });

  it('stores the selected brand and a numeric floss number', () => {
    const floss = createFloss(
      { stitchType: 'half', brand: 'anchor', number: ' 310 ' },
      { id: 'floss-2', now: fixedDate },
    );

    expect(floss.stitchType).toBe('half');
    expect(floss.brand).toBe('anchor');
    expect(floss.number).toBe('310');
  });

  it('keeps leading zeros and strips non-digits from numbers', () => {
    const floss = createFloss({ number: ' DMC 0310 ' });

    expect(floss.number).toBe('0310');
  });

  it('omits blank or non-numeric floss numbers', () => {
    expect(createFloss({ number: '   ' }).number).toBeUndefined();
    expect(createFloss({ number: 'ABC' }).number).toBeUndefined();
  });

  it('stores an optional bundled display symbol without replacing the extracted icon', () => {
    const floss = createFloss({
      symbolIcon: 'data:image/png;base64,AAA',
      symbolId: ' u2605 ',
    });
    expect(floss.symbolIcon).toBe('data:image/png;base64,AAA');
    expect(floss.symbolId).toBe('u2605');
    expect(normalizeSymbolId('u25b6')).toBe('u25b6');
    expect(normalizeSymbolId('unknown-symbol')).toBeUndefined();
    expect(normalizeSymbolId(42)).toBeUndefined();
  });

  it('normalizes a color swatch icon and ignores invalid colors', () => {
    expect(normalizeFlossColor(' #D32F2F ')).toBe('#d32f2f');
    expect(normalizeFlossColor('00897B')).toBe('#00897b');
    expect(normalizeFlossColor('#fff')).toBeUndefined();
    expect(normalizeFlossColor('red')).toBeUndefined();
    expect(normalizeFlossColor('url(javascript:alert(1))')).toBeUndefined();
    expect(normalizeFlossColor(42)).toBeUndefined();
    expect(
      createFloss({ symbolColor: ' #D32F2F ', symbolIcon: 'data:image/png;base64,AAA' }),
    ).toMatchObject({ symbolColor: '#d32f2f', symbolIcon: 'data:image/png;base64,AAA' });
    expect(createFloss({ symbolColor: 'orange' }).symbolColor).toBeUndefined();
  });

  it('stores a second blend number and displays both numbers', () => {
    const floss = createFloss(
      { number: ' 310 ', number2: ' 379 ', symbolIcon: 'data:image/png;base64,AAA' },
      { id: 'floss-3', now: fixedDate },
    );

    expect(floss.number).toBe('310');
    expect(floss.number2).toBe('379');
    expect(floss.count2).toBe(2);
    expect(createFloss({ count: 3, count2: 1, number: '310', number2: '379' })).toMatchObject({
      count: 3,
      count2: 1,
    });
    expect(floss.symbolIcon).toBe('data:image/png;base64,AAA');
    expect(getFlossNumberLabel(floss)).toBe('310 + 379');
    expect(getFlossNumberLabel({ number: '310' })).toBe('310');
    expect(getFlossNumberLabel({ number2: '379' })).toBe('379');
    expect(getFlossNumberLabel({})).toBe('');
  });
});

describe('flossIdentityKey', () => {
  it('normalizes stitch type, count, brand and both numbers', () => {
    expect(
      flossIdentityKey({
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        number: ' 310 ',
        number2: '379',
      }),
    ).toBe(
      flossIdentityKey({
        stitchType: 'cross',
        count: 2,
        brand: 'anchor',
        number: '310',
        number2: 'DMC 379',
      }),
    );
    expect(flossIdentityKey({ stitchType: 'cross', count: 2 })).toBe(
      flossIdentityKey({ stitchType: 'cross', count: 2, brand: 'anchor' }),
    );
    expect(
      flossIdentityKey({ stitchType: 'cross', count: 2, brand: 'anchor', number: '310' }),
    ).not.toBe(flossIdentityKey({ stitchType: 'cross', count: 2, brand: 'dmc', number: '310' }));
    expect(flossIdentityKey({ stitchType: 'cross', count: 2 })).not.toBe(
      flossIdentityKey({ stitchType: 'half', count: 2 }),
    );
    expect(flossIdentityKey({ stitchType: 'cross', count: 2 })).not.toBe(
      flossIdentityKey({ stitchType: 'cross', count: 3 }),
    );
    expect(flossIdentityKey({ stitchType: 'cross', count: 2 })).toBe(
      flossIdentityKey({ stitchType: 'cross', count: 2, count2: 2 }),
    );
    expect(flossIdentityKey({ stitchType: 'cross', count: 2, count2: 2, number2: '379' })).not.toBe(
      flossIdentityKey({ stitchType: 'cross', count: 2, count2: 1, number2: '379' }),
    );
  });
});

describe('formatFlossStrandCount', () => {
  it('uses singular for one strand and plural otherwise', () => {
    expect(formatFlossStrandCount(1)).toBe('1 Faden');
    expect(formatFlossStrandCount(2)).toBe('2 Fäden');
  });

  it('formats separate strand counts for primary and blend numbers', () => {
    expect(formatFlossStrandCounts({ count: 3 })).toBe('3 Fäden');
    expect(formatFlossStrandCounts({ count: 3, count2: 1, number2: '379' })).toBe(
      '3 Fäden + 1 Faden',
    );
    expect(formatFlossStrandCounts({ count: 2, count2: 2, number2: '379' })).toBe(
      '2 Fäden + 2 Fäden',
    );
    expect(formatFlossStrandCounts({ count: 3, number2: '379' })).toBe('3 Fäden');
  });
});

describe('normalizeFlossNumber', () => {
  it('normalizes empty values to undefined', () => {
    expect(normalizeFlossNumber(undefined)).toBeUndefined();
    expect(normalizeFlossNumber('')).toBeUndefined();
    expect(normalizeFlossNumber(' 42 ')).toBe('42');
    expect(normalizeFlossNumber('007')).toBe('007');
    expect(normalizeFlossNumber('DMC 310')).toBe('310');
    expect(normalizeFlossNumber('abc')).toBeUndefined();
  });
});

describe('floss brands', () => {
  it('offers Anchor, DMC, RIOLIS and a fallback', () => {
    expect(FLOSS_BRANDS.map((brand) => brand.label)).toEqual([
      'Anchor',
      'DMC',
      'RIOLIS',
      'Sonstige',
    ]);
  });

  it('resolves brand labels and falls back to Anchor for legacy floss without a brand', () => {
    expect(getFlossBrandLabel('anchor')).toBe('Anchor');
    expect(getFlossBrandLabel('dmc')).toBe('DMC');
    expect(getFlossBrandLabel('riolis')).toBe('RIOLIS');
    expect(getFlossBrandLabel('other')).toBe('Sonstige');
    expect(getFlossBrandLabel(undefined)).toBe('Anchor');
  });

  it('maps removed legacy brands to Sonstige', () => {
    expect(getFlossBrandLabel('ariadna')).toBe('Sonstige');
    expect(resolveFlossBrand('ariadna')).toBe('other');
    expect(resolveFlossBrand(undefined)).toBe('anchor');
  });
});

describe('floss symbol labels', () => {
  it('uses translated vector symbol names and meaningful fallbacks', () => {
    expect(getFlossSymbolLabel({ symbolId: 'u2605' })).toBe('Gefüllter Stern');
    expect(getFlossSymbolLabel({ symbolColor: '#123456' })).toBe('Farbe');
    expect(getFlossSymbolLabel({ symbolIcon: 'data:image/png;base64,abc' })).toBe(
      'Extrahiertes Symbol-Icon',
    );
    expect(getFlossSymbolLabel({})).toBe('Kein Symbol');
  });
});
