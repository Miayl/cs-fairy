import { describe, expect, it } from 'vitest';
import {
  getStitchSymbolByCharacter,
  getStitchSymbolById,
  normalizeStitchSymbolId,
  STITCH_SYMBOLS,
} from './stitch-symbols';

describe('bundled stitch symbol library', () => {
  it('contains 100-200 unique normalized symbols with vector paths', () => {
    expect(STITCH_SYMBOLS.length).toBeGreaterThanOrEqual(100);
    expect(STITCH_SYMBOLS.length).toBeLessThanOrEqual(200);
    const ids = STITCH_SYMBOLS.map((symbol) => symbol.id);
    const characters = STITCH_SYMBOLS.map((symbol) => symbol.character);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(characters).size).toBe(characters.length);
    for (const symbol of STITCH_SYMBOLS) {
      expect(symbol.id).toMatch(/^u[0-9a-f]{4}$/);
      expect(symbol.name.length).toBeGreaterThan(0);
      expect(symbol.category.length).toBeGreaterThan(0);
      expect(symbol.path.startsWith('M')).toBe(true);
      expect(symbol.path.endsWith('Z')).toBe(true);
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
