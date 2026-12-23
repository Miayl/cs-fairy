import { getStitchSymbolById, STITCH_SYMBOLS, type StitchSymbol } from '../symbols/stitch-symbols';
import {
  extractIconFeatureFromSource,
  ICON_FEATURE_SIZE,
  iconFeatureCosineSimilarity,
  loadIconFeature,
} from './icon-matching';

export interface StitchSymbolSuggestion {
  symbol: StitchSymbol;
  similarity: number;
}

const SYMBOL_CANVAS_SIZE = 64;
const symbolFeatureCache = new Map<string, Float32Array>();

export function extractStitchSymbolFeature(
  symbolId: string,
  size: number = ICON_FEATURE_SIZE,
): Float32Array {
  const symbol = getStitchSymbolById(symbolId);
  if (!symbol) return new Float32Array(size * size);
  const cacheKey = `${size}:${symbol.id}`;
  const cached = symbolFeatureCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = SYMBOL_CANVAS_SIZE;
  canvas.height = SYMBOL_CANVAS_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    const empty = new Float32Array(size * size);
    symbolFeatureCache.set(cacheKey, empty);
    return empty;
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, SYMBOL_CANVAS_SIZE, SYMBOL_CANVAS_SIZE);
  context.fillStyle = '#111111';
  context.fill(new Path2D(symbol.path), 'evenodd');
  const feature = extractIconFeatureFromSource(
    canvas,
    SYMBOL_CANVAS_SIZE,
    SYMBOL_CANVAS_SIZE,
    size,
  );
  symbolFeatureCache.set(cacheKey, feature);
  return feature;
}

export function findSimilarStitchSymbolsToFeature(
  referenceFeature: Float32Array | null,
  limit = 5,
  excludeId?: string,
): StitchSymbolSuggestion[] {
  if (!referenceFeature || limit <= 0) return [];
  const suggestions: StitchSymbolSuggestion[] = [];
  for (const symbol of STITCH_SYMBOLS) {
    if (symbol.id === excludeId) continue;
    const feature = extractStitchSymbolFeature(symbol.id);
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

export async function findSimilarStitchSymbols(
  extractedIconDataUrl: string | undefined,
  limit = 5,
  excludeId?: string,
): Promise<StitchSymbolSuggestion[]> {
  if (!extractedIconDataUrl) return [];
  const reference = await loadIconFeature(extractedIconDataUrl);
  return findSimilarStitchSymbolsToFeature(reference, limit, excludeId);
}
