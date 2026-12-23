import {
  extractIconFeatureFromSource,
  ICON_FEATURE_SIZE,
  iconFeatureCosineSimilarity,
  loadIconFeature,
} from './icon-matching';
import { formatUnicodeSymbol, UNICODE_SYMBOLS, type UnicodeSymbol } from './unicode-symbols';

export interface UnicodeSymbolSuggestion {
  symbol: UnicodeSymbol;
  similarity: number;
}

const GLYPH_WORK_SIZE = 64;
const GLYPH_FONT =
  'bold 46px "Segoe UI Symbol", "Noto Sans Symbols 2", "Noto Sans Symbols", "DejaVu Sans", "Apple Symbols", "FreeSerif", sans-serif';
const glyphFeatureCache = new Map<string, Float32Array>();

export function extractUnicodeGlyphFeature(
  character: string,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  const cacheKey = `${size}:${character}`;
  const cached = glyphFeatureCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = GLYPH_WORK_SIZE;
  canvas.height = GLYPH_WORK_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    const empty = new Float32Array(size * size);
    glyphFeatureCache.set(cacheKey, empty);
    return empty;
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, GLYPH_WORK_SIZE, GLYPH_WORK_SIZE);
  context.fillStyle = '#111111';
  context.font = GLYPH_FONT;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(formatUnicodeSymbol(character), GLYPH_WORK_SIZE / 2, GLYPH_WORK_SIZE / 2 + 2);
  const feature = extractIconFeatureFromSource(canvas, GLYPH_WORK_SIZE, GLYPH_WORK_SIZE, size);
  glyphFeatureCache.set(cacheKey, feature);
  return feature;
}

export function findSimilarUnicodeSymbolsToFeature(
  referenceFeature: Float32Array | null,
  limit = 5,
  excludeCharacter?: string,
): UnicodeSymbolSuggestion[] {
  if (!referenceFeature || limit <= 0) return [];
  const suggestions: UnicodeSymbolSuggestion[] = [];
  for (const symbol of UNICODE_SYMBOLS) {
    if (symbol.character === excludeCharacter) continue;
    const feature = extractUnicodeGlyphFeature(symbol.character);
    const similarity = Math.max(
      -1,
      Math.min(1, iconFeatureCosineSimilarity(referenceFeature, feature)),
    );
    suggestions.push({ symbol, similarity });
  }
  suggestions.sort(
    (left, right) =>
      right.similarity - left.similarity || left.symbol.name.localeCompare(right.symbol.name, 'de'),
  );
  return suggestions.slice(0, limit);
}

export async function findSimilarUnicodeSymbols(
  extractedIconDataUrl: string | undefined,
  limit = 5,
  excludeCharacter?: string,
): Promise<UnicodeSymbolSuggestion[]> {
  if (!extractedIconDataUrl) return [];
  const reference = await loadIconFeature(extractedIconDataUrl);
  return findSimilarUnicodeSymbolsToFeature(reference, limit, excludeCharacter);
}
