import { describe, expect, it } from 'vitest';
import { createFloss } from '../../domain/project/model';
import { buildExtractedIconsExport, EXTRACTED_ICONS_EXPORT_FORMAT } from './extracted-icons-export';

describe('extracted icons export', () => {
  it('exports only flosses with extracted symbol icons including metadata', () => {
    const extracted = createFloss(
      {
        stitchType: 'cross',
        brand: 'anchor',
        count: 2,
        number: '110',
        symbolIcon: 'data:image/png;base64,ONE',
        symbolId: 'u004e',
      },
      { id: 'floss-one', now: new Date('2026-01-01T00:00:00.000Z') },
    );
    const withoutIcon = createFloss(
      { stitchType: 'half', brand: 'anchor', symbolId: 'u2605' },
      { id: 'floss-two' },
    );
    const exportData = buildExtractedIconsExport(
      [extracted, withoutIcon],
      new Date('2026-02-03T04:05:06.000Z'),
    );
    expect(exportData.format).toBe(EXTRACTED_ICONS_EXPORT_FORMAT);
    expect(exportData.exportedAt).toBe('2026-02-03T04:05:06.000Z');
    expect(exportData.icons).toEqual([
      {
        flossId: 'floss-one',
        name: 'Cross Anchor 110',
        stitchType: 'cross',
        brand: 'anchor',
        number: '110',
        dataUrl: 'data:image/png;base64,ONE',
      },
    ]);
  });

  it('uses a short floss id suffix when no number exists', () => {
    const floss = createFloss(
      { symbolIcon: 'data:image/png;base64,TWO' },
      { id: 'floss-abcdef123456' },
    );
    expect(buildExtractedIconsExport([floss]).icons[0]?.name).toBe('Cross Anchor 123456');
  });
});
