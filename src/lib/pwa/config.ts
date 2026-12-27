import { normalizeSupabaseSyncConfig } from '../sync/supabase-config.ts';

export type PwaVariantId = 'local' | 'cloud';

export interface PwaVariant {
  id: PwaVariantId;
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
}

export interface PwaManifestIcon {
  src: string;
  sizes: string;
  type: 'image/png';
  purpose?: 'any' | 'maskable' | 'monochrome';
}

export interface PwaManifest {
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: 'standalone';
  start_url: string;
  scope: string;
  id: string;
  lang: string;
  icons: PwaManifestIcon[];
}

export const PWA_VARIANTS: Record<PwaVariantId, PwaVariant> = {
  local: {
    id: 'local',
    name: 'Cross Stitch Fairy Local',
    shortName: 'Fairy Local',
    themeColor: '#b59cf5',
    backgroundColor: '#191817',
  },
  cloud: {
    id: 'cloud',
    name: 'Cross Stitch Fairy Cloud',
    shortName: 'Fairy Cloud',
    themeColor: '#56b4e9',
    backgroundColor: '#191817',
  },
};

export function resolvePwaVariant(env: Record<string, string | undefined>): PwaVariant {
  const url = env.VITE_SUPABASE_URL?.trim();
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return PWA_VARIANTS.local;
  try {
    normalizeSupabaseSyncConfig({ url, anonKey });
    return PWA_VARIANTS.cloud;
  } catch {
    // Invalid Supabase settings leave the app local-only at runtime.
    return PWA_VARIANTS.local;
  }
}

export function createPwaManifest(variant: PwaVariant): PwaManifest {
  const iconBase = `icons/${variant.id}`;
  return {
    name: variant.name,
    short_name: variant.shortName,
    description: 'Local-first cross-stitch chart digitizing app.',
    theme_color: variant.themeColor,
    background_color: variant.backgroundColor,
    display: 'standalone',
    start_url: './',
    scope: './',
    id: './',
    lang: 'en',
    icons: [
      { src: `${iconBase}/icon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${iconBase}/icon-512.png`, sizes: '512x512', type: 'image/png' },
      {
        src: `${iconBase}/icon-maskable-512.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
