import { readLocalStorage, writeLocalStorage } from '../../lib/storage/local-storage';

export type ChartSelectionStep = 'images' | 'gridding' | 'tracing' | 'marking';

const STORAGE_PREFIX = 'cs-fairy.selected-chart:';

export function chartSelectionStorageKey(projectId: string, step: ChartSelectionStep): string {
  return `${STORAGE_PREFIX}${projectId}:${step}`;
}

export function readChartSelection(storageKey: string): string | null {
  if (!storageKey) return null;
  const value = readLocalStorage(storageKey)?.trim();
  return value ? value : null;
}

export function writeChartSelection(storageKey: string, imageId: string): void {
  if (!storageKey || !imageId) return;
  writeLocalStorage(storageKey, imageId);
}
