import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLocalStorage, writeLocalStorage } from './local-storage';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('local storage helpers', () => {
  it('reads and writes string values', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => values.set(key, value)),
    });
    expect(readLocalStorage('missing')).toBeNull();
    writeLocalStorage('key', 'value');
    expect(readLocalStorage('key')).toBe('value');
  });

  it('returns null and ignores writes when storage is missing or throws', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readLocalStorage('key')).toBeNull();
    expect(() => writeLocalStorage('key', 'value')).not.toThrow();

    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => {
        throw new Error('read failed');
      }),
      setItem: vi.fn(() => {
        throw new Error('write failed');
      }),
    });
    expect(readLocalStorage('key')).toBeNull();
    expect(() => writeLocalStorage('key', 'value')).not.toThrow();
  });
});
