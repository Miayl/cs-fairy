import { describe, expect, it } from 'vitest';
import {
  evaluateFlossMatch,
  findBestFlossMatch,
  flossNumberSetsEqual,
  getFlossMergePlan,
  getNormalizedFlossNumbers,
  KEY_FLOSS_ICON_THRESHOLD,
} from './floss-matching';

describe('floss matching', () => {
  it('normalizes and compares number sets independently of order', () => {
    expect(getNormalizedFlossNumbers({ number: '310', number2: '379' })).toEqual(['310', '379']);
    expect(getNormalizedFlossNumbers({ number: ' 0310 ', number2: 'DMC 379' })).toEqual([
      '0310',
      '379',
    ]);
    expect(
      flossNumberSetsEqual({ number: '310', number2: '379' }, { number: '379', number2: '310' }),
    ).toBe(true);
    expect(flossNumberSetsEqual({ number: '310' }, { number: '310', number2: '379' })).toBe(false);
  });

  it('matches by number within the same brand even when icons differ', () => {
    const evaluation = evaluateFlossMatch(
      { brand: 'dmc', number: '310', number2: '379' },
      { brand: 'dmc', number: '379', number2: '310' },
      0.2,
    );
    expect(evaluation.numberMatch).toBe(true);
    expect(evaluation.isMatch).toBe(true);
    expect(evaluation.iconConflict).toBe(true);
  });

  it('does not match the same number across different brands', () => {
    const evaluation = evaluateFlossMatch(
      { brand: 'anchor', number: '310' },
      { brand: 'dmc', number: '310' },
      null,
    );
    expect(evaluation.isMatch).toBe(false);
  });

  it('matches by similar symbol icon when the existing floss has no number yet', () => {
    const evaluation = evaluateFlossMatch(
      { brand: 'anchor' },
      { brand: 'dmc', number: '310' },
      KEY_FLOSS_ICON_THRESHOLD + 0.1,
    );
    expect(evaluation.numberMatch).toBe(false);
    expect(evaluation.iconMatch).toBe(true);
    expect(evaluation.isMatch).toBe(true);
  });

  it('requires a matching symbol icon to complete a partial blend', () => {
    const withoutIcon = evaluateFlossMatch(
      { brand: 'dmc', number: '310' },
      { brand: 'dmc', number: '310', number2: '379' },
      null,
    );
    expect(withoutIcon.numberPartialMatch).toBe(true);
    expect(withoutIcon.isMatch).toBe(false);

    const withIcon = evaluateFlossMatch(
      { brand: 'dmc', number: '310' },
      { brand: 'dmc', number: '310', number2: '379' },
      0.85,
    );
    expect(withIcon.numberPartialMatch).toBe(true);
    expect(withIcon.isMatch).toBe(true);
  });

  it('does not match different existing numbers even with a similar icon', () => {
    const evaluation = evaluateFlossMatch(
      { brand: 'dmc', number: '310' },
      { brand: 'dmc', number: '379' },
      0.95,
    );
    expect(evaluation.isMatch).toBe(false);
  });

  it('picks the best existing floss preferring exact numbers then icon similarity', () => {
    const flosses = [
      { id: 'icon', brand: 'dmc' as const, number: '999' },
      { id: 'number', brand: 'dmc' as const, number: '310' },
      { id: 'icon-2', brand: 'dmc' as const, number: '998' },
    ];
    const candidate = { brand: 'dmc' as const, number: '310' };
    const best = findBestFlossMatch(flosses, candidate, (floss) => {
      if (floss.id === 'number') return 0.2;
      if (floss.id === 'icon') return 0.9;
      return floss.id === 'icon-2' ? 0.8 : null;
    });
    expect(best?.floss.id).toBe('number');
  });
});

describe('floss merge plan', () => {
  it('fills missing numbers and brand while leaving existing values untouched', () => {
    expect(
      getFlossMergePlan({ brand: 'anchor' }, { brand: 'dmc', number: '310', number2: '379' }),
    ).toEqual({ number: '310', number2: '379', brand: 'dmc' });

    expect(
      getFlossMergePlan(
        { brand: 'dmc', number: '379' },
        { brand: 'dmc', number: '310', number2: '379' },
      ),
    ).toEqual({ number2: '310' });

    expect(
      getFlossMergePlan({ brand: 'anchor', number: '310' }, { brand: 'dmc', number: '310' }),
    ).toEqual({});
  });

  it('treats swapped blend numbers as already present', () => {
    expect(
      getFlossMergePlan(
        { brand: 'dmc', number: '310', number2: '379' },
        { brand: 'dmc', number: '379', number2: '310' },
      ),
    ).toEqual({});
  });
});
