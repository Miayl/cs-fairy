import { describe, expect, it } from 'vitest';
import { formatUnicodeSymbol, getUnicodeSymbolName, UNICODE_SYMBOLS } from './unicode-symbols';

describe('curated unicode symbols', () => {
  it('contains 100-200 unique common cross-stitch symbols with names', () => {
    expect(UNICODE_SYMBOLS.length).toBeGreaterThanOrEqual(100);
    expect(UNICODE_SYMBOLS.length).toBeLessThanOrEqual(200);
    const characters = UNICODE_SYMBOLS.map((symbol) => symbol.character);
    expect(new Set(characters).size).toBe(characters.length);
    for (const symbol of UNICODE_SYMBOLS) {
      expect(Array.from(symbol.character)).toHaveLength(1);
      expect(symbol.name.length).toBeGreaterThan(0);
      expect(symbol.category.length).toBeGreaterThan(0);
    }
  });

  it('formats symbols with text variation and resolves names', () => {
    expect(formatUnicodeSymbol('★')).toBe('★\uFE0E');
    expect(getUnicodeSymbolName('★')).toBe('Gefüllter Stern');
    expect(getUnicodeSymbolName('nope')).toBeUndefined();
  });
});
