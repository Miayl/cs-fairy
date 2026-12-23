import { describe, expect, it } from 'vitest';
import {
  createFloss,
  createProject,
  FLOSS_BRANDS,
  getFlossBrandLabel,
  normalizeFlossNumber,
  resolveFlossBrand,
} from './model';

const fixedDate = new Date('2026-01-02T03:04:05.000Z');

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
      symbolThreshold: 0.8,
    });
  });

  it('rejects an empty name', () => {
    expect(() => createProject('   ')).toThrow('Project name must not be empty.');
  });
});

describe('createFloss', () => {
  it('defaults to the cross stitch type and Anchor brand', () => {
    const floss = createFloss({}, { id: 'floss-1', now: fixedDate });

    expect(floss).toEqual({
      id: 'floss-1',
      stitchType: 'cross',
      brand: 'anchor',
      createdAt: '2026-01-02T03:04:05.000Z',
    });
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
