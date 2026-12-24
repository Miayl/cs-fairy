import { describe, expect, it } from 'vitest';
import type { ProjectImage } from './model';
import {
  getEffectiveXsdImagePositions,
  normalizeXsdImagePositions,
  sameXsdImagePositions,
} from './xsd-layout';

function image(id: string, kind: ProjectImage['kind'] = 'chart'): ProjectImage {
  return {
    id,
    kind,
    fileName: `${id}.png`,
    mimeType: 'image/png',
    size: 1,
    width: 10,
    height: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('XSD image layout positions', () => {
  it('normalizes stored positions and rejects invalid, duplicate or non-chart entries', () => {
    const images = [image('chart-1'), image('chart-2'), image('chart-3'), image('legend', 'key')];
    const normalized = normalizeXsdImagePositions(
      [
        { imageId: 'chart-1', row: 0, column: 1 },
        { imageId: 'chart-1', row: 1, column: 0 },
        { imageId: 'chart-2', row: 2, column: 1 },
        { imageId: 'chart-2', row: 0, column: 1 },
        { imageId: 'chart-3', row: 0, column: 1 },
        { imageId: 'legend', row: 0, column: 0 },
        { imageId: 'missing', row: 0, column: 2 },
        { imageId: 'chart-bad', row: -1, column: 0 },
        null,
      ],
      images,
    );
    expect(normalized).toEqual([
      { imageId: 'chart-1', row: 0, column: 1 },
      { imageId: 'chart-2', row: 2, column: 1 },
    ]);
  });

  it('compares positions independent of array identity', () => {
    const positions = [{ imageId: 'chart-1', row: 0, column: 0 }];
    expect(sameXsdImagePositions(positions, [{ imageId: 'chart-1', row: 0, column: 0 }])).toBe(
      true,
    );
    expect(sameXsdImagePositions(positions, [{ imageId: 'chart-1', row: 0, column: 1 }])).toBe(
      false,
    );
    expect(sameXsdImagePositions(positions, [])).toBe(false);
  });

  it('defaults to a vertical stack and appends newly added chart images below', () => {
    const images = [image('chart-1'), image('legend', 'key'), image('chart-2')];
    expect(getEffectiveXsdImagePositions(images, [])).toEqual([
      { imageId: 'chart-1', row: 0, column: 0 },
      { imageId: 'chart-2', row: 1, column: 0 },
    ]);

    const withNewImage = [...images, image('chart-3')];
    expect(
      getEffectiveXsdImagePositions(withNewImage, [
        { imageId: 'chart-1', row: 1, column: 1 },
        { imageId: 'chart-2', row: 0, column: 2 },
      ]),
    ).toEqual([
      { imageId: 'chart-1', row: 1, column: 1 },
      { imageId: 'chart-2', row: 0, column: 2 },
      { imageId: 'chart-3', row: 2, column: 0 },
    ]);
  });
});
