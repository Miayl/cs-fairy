import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chartSelectionStorageKey,
  readChartSelection,
  writeChartSelection,
} from './chart-selection-storage';

afterEach(() => {
  vi.unstubAllGlobals();
});

function installStorage(options: { failRead?: boolean; failWrite?: boolean } = {}) {
  const values = new Map<string, string>();
  const storage = {
    getItem: vi.fn((key: string) => {
      if (options.failRead) throw new Error('read failed');
      return values.get(key) ?? null;
    }),
    setItem: vi.fn((key: string, value: string) => {
      if (options.failWrite) throw new Error('write failed');
      values.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
  vi.stubGlobal('localStorage', storage);
  return { values, storage };
}

describe('chart selection storage', () => {
  it('uses separate project and step keys', () => {
    expect(chartSelectionStorageKey('project-a', 'images')).toBe(
      'cs-fairy.selected-chart:project-a:images',
    );
    expect(chartSelectionStorageKey('project-a', 'gridding')).toBe(
      'cs-fairy.selected-chart:project-a:gridding',
    );
    expect(chartSelectionStorageKey('project-b', 'marking')).not.toBe(
      chartSelectionStorageKey('project-a', 'marking'),
    );
  });

  it('stores and restores a selected chart image', () => {
    const { storage } = installStorage();
    const key = chartSelectionStorageKey('project-a', 'tracing');
    expect(readChartSelection(key)).toBeNull();
    writeChartSelection(key, 'chart-2');
    expect(readChartSelection(key)).toBe('chart-2');
    expect(storage.setItem).toHaveBeenCalledWith(key, 'chart-2');
  });

  it('trims stored values and ignores empty values', () => {
    const { values } = installStorage();
    const key = chartSelectionStorageKey('project-a', 'gridding');
    values.set(key, '  chart-3  ');
    expect(readChartSelection(key)).toBe('chart-3');
    values.set(key, '   ');
    expect(readChartSelection(key)).toBeNull();
    writeChartSelection(key, '');
    expect(readChartSelection(key)).toBeNull();
    expect(readChartSelection('')).toBeNull();
  });

  it('handles missing or unavailable storage without throwing', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readChartSelection('key')).toBeNull();
    expect(() => writeChartSelection('key', 'chart-1')).not.toThrow();

    installStorage({ failRead: true, failWrite: true });
    expect(readChartSelection('key')).toBeNull();
    expect(() => writeChartSelection('key', 'chart-1')).not.toThrow();
  });
});
