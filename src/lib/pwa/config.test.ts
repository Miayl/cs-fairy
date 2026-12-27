import { describe, expect, it } from 'vitest';
import { createPwaManifest, PWA_VARIANTS, resolvePwaVariant } from './config';

describe('PWA configuration', () => {
  it('uses the local variant without valid Supabase configuration', () => {
    expect(resolvePwaVariant({})).toEqual(PWA_VARIANTS.local);
    expect(resolvePwaVariant({ VITE_SUPABASE_URL: 'https://demo.supabase.co' })).toEqual(
      PWA_VARIANTS.local,
    );
    expect(resolvePwaVariant({ VITE_SUPABASE_ANON_KEY: 'anon-key' })).toEqual(PWA_VARIANTS.local);
    expect(
      resolvePwaVariant({
        VITE_SUPABASE_URL: 'not-a-url',
        VITE_SUPABASE_ANON_KEY: 'anon-key',
      }),
    ).toEqual(PWA_VARIANTS.local);
    expect(
      resolvePwaVariant({
        VITE_SUPABASE_URL: 'http://example.com',
        VITE_SUPABASE_ANON_KEY: 'anon-key',
      }),
    ).toEqual(PWA_VARIANTS.local);
    expect(
      resolvePwaVariant({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'sb_secret_do-not-ship',
      }),
    ).toEqual(PWA_VARIANTS.local);
  });

  it('uses the cloud variant with Supabase configuration', () => {
    expect(
      resolvePwaVariant({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon-key',
      }),
    ).toEqual(PWA_VARIANTS.cloud);
  });

  it('creates a standalone manifest with variant name, color, and icons', () => {
    const local = createPwaManifest(PWA_VARIANTS.local);
    expect(local).toMatchObject({
      name: 'Cross Stitch Fairy Local',
      short_name: 'Cross Stitch Fairy Local',
      theme_color: '#b59cf5',
      display: 'standalone',
      start_url: './',
      scope: './',
    });
    expect(local.icons.map((icon) => icon.src)).toEqual([
      'icons/local/icon-192.png',
      'icons/local/icon-512.png',
      'icons/local/icon-maskable-512.png',
    ]);
    expect(local.icons.at(-1)?.purpose).toBe('maskable');

    const cloud = createPwaManifest(PWA_VARIANTS.cloud);
    expect(cloud.name).toBe('Cross Stitch Fairy Cloud');
    expect(cloud.short_name).toBe(cloud.name);
    expect(cloud.theme_color).toBe('#56b4e9');
    expect(cloud.icons[0]?.src).toBe('icons/cloud/icon-192.png');
  });
});
