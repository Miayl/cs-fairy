import { describe, expect, it } from 'vitest';
import {
  getPwaPlatform,
  isIosDevice,
  isStandaloneDisplayMode,
  requestPersistentStorage,
} from './environment';

describe('PWA environment helpers', () => {
  it('detects standalone display mode and iOS standalone', () => {
    expect(isStandaloneDisplayMode(() => ({ matches: true }), false)).toBe(true);
    expect(isStandaloneDisplayMode(() => ({ matches: false }), true)).toBe(true);
    expect(isStandaloneDisplayMode(() => ({ matches: false }), false)).toBe(false);
  });

  it('detects iOS, Android, Firefox, and desktop platforms', () => {
    expect(isIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true);
    expect(isIosDevice('Mozilla/5.0 (Macintosh)', 5, 'MacIntel')).toBe(true);
    expect(isIosDevice('Mozilla/5.0 (Macintosh)', 0, 'MacIntel')).toBe(false);
    expect(getPwaPlatform('Mozilla/5.0 (iPad)', 5)).toBe('ios');
    expect(getPwaPlatform('Mozilla/5.0 (Linux; Android 15)', 5)).toBe('android');
    expect(
      getPwaPlatform('Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0', 0),
    ).toBe('firefox');
    expect(
      getPwaPlatform('Mozilla/5.0 (Linux; Android 15; Mobile; rv:128.0) Firefox/128.0', 5),
    ).toBe('android');
    expect(getPwaPlatform('Mozilla/5.0 (X11; Linux x86_64)', 0)).toBe('desktop');
  });

  it('requests persistent storage and handles unavailable or rejected storage', async () => {
    expect(await requestPersistentStorage(undefined)).toBe(false);
    expect(await requestPersistentStorage({ persisted: async () => true })).toBe(true);
    expect(await requestPersistentStorage({ persist: async () => true })).toBe(true);
    expect(await requestPersistentStorage({ persist: async () => false })).toBe(false);
    expect(
      await requestPersistentStorage({
        persist: async () => {
          throw new Error('denied');
        },
      }),
    ).toBe(false);
  });
});
