import { describe, expect, it } from 'vitest';
import { filterAndSortFlosses, getFlossCountOptions } from './floss-list';
import { createFloss } from './model';

const flosses = [
  createFloss({ stitchType: 'half', count: 3, brand: 'dmc', number: '500' }, { id: 'half-500' }),
  createFloss(
    {
      stitchType: 'cross',
      count: 2,
      brand: 'anchor',
      number: '310',
      number2: '379',
      symbolId: 'u2605',
    },
    { id: 'cross-310' },
  ),
  createFloss({ stitchType: 'backstitch', count: 1, brand: 'anchor' }, { id: 'back-no-number' }),
  createFloss(
    { stitchType: 'cross', count: 3, brand: 'anchor', number: '120' },
    { id: 'cross-120' },
  ),
  createFloss({ stitchType: 'cross', count: 2, brand: 'anchor', number: '90' }, { id: 'cross-90' }),
];

function ids(list: readonly { id: string }[]): string[] {
  return list.map((floss) => floss.id);
}

describe('getFlossCountOptions', () => {
  it('returns unique strand counts in ascending order', () => {
    expect(getFlossCountOptions(flosses)).toEqual([1, 2, 3]);
    expect(getFlossCountOptions([])).toEqual([]);
  });
});

describe('filterAndSortFlosses', () => {
  it('preserves the original order without options', () => {
    expect(ids(filterAndSortFlosses(flosses))).toEqual(ids(flosses));
  });

  it('filters by stitch type', () => {
    expect(ids(filterAndSortFlosses(flosses, { stitchType: 'cross' }))).toEqual([
      'cross-310',
      'cross-120',
      'cross-90',
    ]);
    expect(ids(filterAndSortFlosses(flosses, { stitchType: 'backstitch' }))).toEqual([
      'back-no-number',
    ]);
  });

  it('filters by strand count and combines both filters', () => {
    expect(ids(filterAndSortFlosses(flosses, { count: 2 }))).toEqual(['cross-310', 'cross-90']);
    expect(ids(filterAndSortFlosses(flosses, { stitchType: 'cross', count: 3 }))).toEqual([
      'cross-120',
    ]);
    expect(filterAndSortFlosses(flosses, { stitchType: 'half', count: 2 })).toEqual([]);
  });

  it('searches stitch type, brand, number and blend number case-insensitively', () => {
    expect(ids(filterAndSortFlosses(flosses, { search: 'HALB' }))).toEqual(['half-500']);
    expect(ids(filterAndSortFlosses(flosses, { search: '379' }))).toEqual(['cross-310']);
    expect(ids(filterAndSortFlosses(flosses, { search: 'dmc 500' }))).toEqual(['half-500']);
    expect(ids(filterAndSortFlosses(flosses, { search: 'KREUZ 120' }))).toEqual(['cross-120']);
    expect(ids(filterAndSortFlosses(flosses, { search: 'Gefüllter Stern' }))).toEqual([
      'cross-310',
    ]);
    expect(ids(filterAndSortFlosses(flosses, { search: 'gefüllter stern 310' }))).toEqual([
      'cross-310',
    ]);
    expect(ids(filterAndSortFlosses(flosses, { search: '  ' }))).toEqual(ids(flosses));
    expect(filterAndSortFlosses(flosses, { search: 'french' })).toEqual([]);
  });

  it('combines filters and search', () => {
    expect(ids(filterAndSortFlosses(flosses, { stitchType: 'cross', search: '31' }))).toEqual([
      'cross-310',
    ]);
    expect(filterAndSortFlosses(flosses, { stitchType: 'cross', search: '500' })).toEqual([]);
  });

  it('sorts by stitch type order and stays stable within a stitch type', () => {
    expect(ids(filterAndSortFlosses(flosses, { sort: 'stitchType' }))).toEqual([
      'cross-310',
      'cross-120',
      'cross-90',
      'half-500',
      'back-no-number',
    ]);
  });

  it('sorts numbers numerically with entries without a number last', () => {
    expect(ids(filterAndSortFlosses(flosses, { sort: 'number' }))).toEqual([
      'cross-90',
      'cross-120',
      'cross-310',
      'half-500',
      'back-no-number',
    ]);
  });

  it('uses the blend number as a numeric tie breaker', () => {
    const sameNumber = [
      createFloss({ number: '310', number2: '379' }, { id: 'blend-379' }),
      createFloss({ number: '310', number2: '12' }, { id: 'blend-12' }),
      createFloss({ number: '310' }, { id: 'no-blend' }),
      createFloss({ number2: '50' }, { id: 'blend-only' }),
    ];
    expect(ids(filterAndSortFlosses(sameNumber, { sort: 'number' }))).toEqual([
      'blend-only',
      'blend-12',
      'blend-379',
      'no-blend',
    ]);
  });

  it('sorts by stitch type and then by number', () => {
    expect(ids(filterAndSortFlosses(flosses, { sort: 'stitchTypeNumber' }))).toEqual([
      'cross-90',
      'cross-120',
      'cross-310',
      'half-500',
      'back-no-number',
    ]);
  });

  it('filters flosses without assigned cells and combines with other options', () => {
    const assignedCellCounts = { 'half-500': 3, 'cross-120': 1 };
    expect(
      ids(filterAndSortFlosses(flosses, { unassignedOnly: true, assignedCellCounts })),
    ).toEqual(['cross-310', 'back-no-number', 'cross-90']);
    expect(
      ids(
        filterAndSortFlosses(flosses, {
          unassignedOnly: true,
          assignedCellCounts,
          stitchType: 'cross',
          sort: 'number',
        }),
      ),
    ).toEqual(['cross-90', 'cross-310']);
    expect(
      filterAndSortFlosses(flosses, {
        unassignedOnly: true,
        assignedCellCounts,
        search: '120',
      }),
    ).toEqual([]);
    expect(ids(filterAndSortFlosses(flosses, { unassignedOnly: true }))).toEqual(ids(flosses));
  });

  it('does not mutate the input list', () => {
    const input = [...flosses];
    const sorted = filterAndSortFlosses(input, { sort: 'number' });
    expect(input).toEqual(flosses);
    expect(sorted).not.toBe(input);
  });
});
