import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOSS_COLOR, FLOSS_COLOR_PRESETS } from './floss-icon-colors';
import { normalizeFlossColor } from './model';

describe('floss icon color presets', () => {
  it('contains 16 unique, valid colors and a matching default', () => {
    expect(FLOSS_COLOR_PRESETS).toHaveLength(16);
    expect(new Set(FLOSS_COLOR_PRESETS.map((preset) => preset.color)).size).toBe(16);
    expect(new Set(FLOSS_COLOR_PRESETS.map((preset) => preset.label)).size).toBe(16);
    for (const preset of FLOSS_COLOR_PRESETS) {
      expect(normalizeFlossColor(preset.color)).toBe(preset.color);
      expect(preset.label.length).toBeGreaterThan(0);
    }
    expect(DEFAULT_FLOSS_COLOR).toBe(FLOSS_COLOR_PRESETS[0]?.color);
  });
});
