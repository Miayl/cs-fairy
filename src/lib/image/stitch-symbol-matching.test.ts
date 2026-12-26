import { describe, expect, it } from 'vitest';
import { hasRecognizedSymbolSuggestion } from './stitch-symbol-matching';

describe('hasRecognizedSymbolSuggestion', () => {
  it('requires at least one of the top suggestions to reach 30 percent', () => {
    expect(hasRecognizedSymbolSuggestion([])).toBe(false);
    expect(
      hasRecognizedSymbolSuggestion([
        { similarity: 0.29 },
        { similarity: 0.21 },
        { similarity: 0.12 },
      ]),
    ).toBe(false);
    expect(hasRecognizedSymbolSuggestion([{ similarity: 0.3 }, { similarity: 0.21 }])).toBe(true);
  });
});
