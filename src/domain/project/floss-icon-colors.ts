export interface FlossColorPreset {
  color: string;
  label: string;
}

// Initial palette: sixteen clearly distinguishable thread colours. Extend this
// list to offer more presets; free colour picking is always available in the
// icon editor.
export const FLOSS_COLOR_PRESETS: readonly FlossColorPreset[] = [
  { color: '#1f1f1f', label: 'Schwarz' },
  { color: '#6b7280', label: 'Grau' },
  { color: '#f8fafc', label: 'Weiß' },
  { color: '#8b5e3c', label: 'Braun' },
  { color: '#d9a066', label: 'Beige' },
  { color: '#d32f2f', label: 'Rot' },
  { color: '#f28b82', label: 'Lachs' },
  { color: '#e65100', label: 'Orange' },
  { color: '#fbc02d', label: 'Gelb' },
  { color: '#9ca83a', label: 'Oliv' },
  { color: '#388e3c', label: 'Grün' },
  { color: '#00897b', label: 'Türkis' },
  { color: '#4fa3d1', label: 'Hellblau' },
  { color: '#1976d2', label: 'Blau' },
  { color: '#7b1fa2', label: 'Violett' },
  { color: '#d81b60', label: 'Pink' },
];

export const DEFAULT_FLOSS_COLOR = FLOSS_COLOR_PRESETS[0]?.color ?? '#1f1f1f';
