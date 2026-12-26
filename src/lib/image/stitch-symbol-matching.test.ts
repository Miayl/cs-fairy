import { describe, expect, it } from 'vitest';
import { hasRecognizedSymbolSuggestion } from './stitch-symbol-matching';

describe('hasRecognizedSymbolSuggestion', () => {
  it('requires at least one of the top suggestions to reach 50 percent', () => {
    expect(hasRecognizedSymbolSuggestion([])).toBe(false);
    expect(
      hasRecognizedSymbolSuggestion([
        { similarity: 0.49 },
        { similarity: 0.31 },
        { similarity: 0.12 },
      ]),
    ).toBe(false);
    expect(hasRecognizedSymbolSuggestion([{ similarity: 0.5 }, { similarity: 0.41 }])).toBe(true);
  });
});
