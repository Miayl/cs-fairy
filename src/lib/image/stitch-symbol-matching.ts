import { getStitchSymbolById, STITCH_SYMBOLS, type StitchSymbol } from '../symbols/stitch-symbols';
import {
  extractIconFeatureFromSource,
  ICON_FEATURE_SIZE,
  ICON_ROTATION_ANGLES,
  iconFeatureCosineSimilarity,
  loadIconFeatures,
  rotateIconFeature,
} from './icon-matching';

export interface StitchSymbolSuggestion {
  symbol: StitchSymbol;
  similarity: number;
}

export const RECOGNIZED_SYMBOL_SIMILARITY_THRESHOLD = 0.5;

export function hasRecognizedSymbolSuggestion(
  suggestions: readonly Pick<StitchSymbolSuggestion, 'similarity'>[],
): boolean {
  return suggestions.some(
    (suggestion) => suggestion.similarity >= RECOGNIZED_SYMBOL_SIMILARITY_THRESHOLD,
  );
}

const SYMBOL_CANVAS_SIZE = 64;
const symbolFeatureCache = new Map<string, Float32Array>();

function createRotatedReferences(referenceFeature: Float32Array): Float32Array[] {
  const references = [referenceFeature];
  for (const angle of ICON_ROTATION_ANGLES) {
    if (angle === 0) continue;
    references.push(rotateIconFeature(referenceFeature, angle));
  }
  return references;
}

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

function findSimilarSymbolsToReferences(
  references: Float32Array[],
  limit: number,
  excludeId?: string,
): StitchSymbolSuggestion[] {
  if (references.length === 0 || limit <= 0) return [];
  const featureSize =
    references[0] && references[0].length > 0
      ? Math.round(Math.sqrt(references[0].length))
      : ICON_FEATURE_SIZE;
  const suggestions: StitchSymbolSuggestion[] = [];
  for (const symbol of STITCH_SYMBOLS) {
    if (symbol.id === excludeId) continue;
    const feature = extractStitchSymbolFeature(symbol.id, featureSize);
    let similarity = -1;
    for (const reference of references) {
      const candidate = iconFeatureCosineSimilarity(reference, feature);
      if (candidate > similarity) similarity = candidate;
    }
    suggestions.push({
      symbol,
      similarity: Math.max(-1, Math.min(1, similarity)),
    });
  }
  suggestions.sort(
    (left, right) =>
      right.similarity - left.similarity || left.symbol.name.localeCompare(right.symbol.name, 'de'),
  );
  return suggestions.slice(0, limit);
}

export function findSimilarStitchSymbolsToFeature(
  referenceFeature: Float32Array | null,
  limit = 5,
  excludeId?: string,
): StitchSymbolSuggestion[] {
  if (!referenceFeature || limit <= 0) return [];
  return findSimilarSymbolsToReferences(
    createRotatedReferences(referenceFeature),
    limit,
    excludeId,
  );
}

export async function findSimilarStitchSymbols(
  extractedIconDataUrl: string | undefined,
  limit = 5,
  excludeId?: string,
): Promise<StitchSymbolSuggestion[]> {
  if (!extractedIconDataUrl || limit <= 0) return [];
  const references = await loadIconFeatures(extractedIconDataUrl);
  if (!references) return [];
  return findSimilarSymbolsToReferences(references, limit, excludeId);
}
