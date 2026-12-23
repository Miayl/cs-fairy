import { describe, expect, it } from 'vitest';
import {
  getStitchSymbolByCharacter,
  getStitchSymbolById,
  normalizeStitchSymbolId,
  STITCH_SYMBOLS,
} from './stitch-symbols';

describe('bundled stitch symbol library', () => {
  it('contains curated symbols plus digits and letters with unique vector paths', () => {
    expect(STITCH_SYMBOLS.length).toBeGreaterThanOrEqual(200);
    expect(STITCH_SYMBOLS.length).toBeLessThanOrEqual(300);
    const ids = STITCH_SYMBOLS.map((symbol) => symbol.id);
    const characters = STITCH_SYMBOLS.map((symbol) => symbol.character).filter(
      (character): character is string => typeof character === 'string',
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(characters).size).toBe(characters.length);
    for (const symbol of STITCH_SYMBOLS) {
      expect(symbol.id).toMatch(/^(u[0-9a-f]{4}|x-[0-9a-f]{8})$/);
      if (symbol.character !== undefined) {
        expect(Array.from(symbol.character)).toHaveLength(1);
      }
      expect(symbol.name.length).toBeGreaterThan(0);
      expect(symbol.category.length).toBeGreaterThan(0);
      expect(symbol.path.startsWith('M')).toBe(true);
      expect(symbol.path.endsWith('Z')).toBe(true);
    }
  });

  it('offers digits and uppercase letters as chart symbols', () => {
    for (const character of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      expect(getStitchSymbolByCharacter(character)?.path.length).toBeGreaterThan(0);
    }
    expect(getStitchSymbolByCharacter('4')).toMatchObject({
      id: 'u0034',
      name: 'Ziffer 4',
      category: 'Zahlen',
    });
    expect(getStitchSymbolByCharacter('6')).toMatchObject({
      id: 'u0036',
      name: 'Ziffer 6',
    });
    expect(getStitchSymbolByCharacter('N')).toMatchObject({
      id: 'u004e',
      name: 'Buchstabe N',
      category: 'Buchstaben',
    });
    expect(getStitchSymbolByCharacter('S')).toMatchObject({
      id: 'u0053',
      name: 'Buchstabe S',
    });
  });

  it('resolves symbols by id and legacy unicode character', () => {
    const star = getStitchSymbolById('u2605');
    expect(star).toMatchObject({ character: '★', name: 'Gefüllter Stern' });
    expect(getStitchSymbolByCharacter('★')?.id).toBe('u2605');
    expect(normalizeStitchSymbolId(' u2605 ')).toBe('u2605');
    expect(normalizeStitchSymbolId('u2605\uFE0E')).toBeUndefined();
    expect(normalizeStitchSymbolId('unknown')).toBeUndefined();
  });
});
