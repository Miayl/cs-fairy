export type ChartSelectionStep = 'images' | 'gridding' | 'tracing' | 'marking';

const STORAGE_PREFIX = 'cs-fairy.selected-chart:';

export function chartSelectionStorageKey(projectId: string, step: ChartSelectionStep): string {
  return `${STORAGE_PREFIX}${projectId}:${step}`;
}

export function readChartSelection(storageKey: string): string | null {
  if (!storageKey || typeof localStorage === 'undefined') return null;
  try {
    const value = localStorage.getItem(storageKey)?.trim();
    return value ? value : null;
  } catch {
    return null;
  }
}

export function writeChartSelection(storageKey: string, imageId: string): void {
  if (!storageKey || !imageId) return;
  try {
    localStorage.setItem(storageKey, imageId);
  } catch {
    // Local storage may be unavailable; the in-memory selection still works.
  }
}
