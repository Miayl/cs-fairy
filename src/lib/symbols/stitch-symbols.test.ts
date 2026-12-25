import { describe, expect, it } from 'vitest';
import {
  getStitchSymbolByCharacter,
  getStitchSymbolById,
  normalizeStitchSymbolId,
  STITCH_SYMBOLS,
} from './stitch-symbols';

describe('bundled stitch symbol library', () => {
  it('contains curated symbols with unique ids, characters and vector paths', () => {
    expect(STITCH_SYMBOLS.length).toBeGreaterThan(0);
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
      expect(getStitchSymbolById(symbol.id)?.id).toBe(symbol.id);
      if (symbol.character !== undefined) {
        expect(getStitchSymbolByCharacter(symbol.character)?.id).toBe(symbol.id);
      }
    }
  });

  it('offers digits and uppercase letters as chart symbols', () => {
    for (const character of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      expect(getStitchSymbolByCharacter(character)?.path.length).toBeGreaterThan(0);
    }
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
