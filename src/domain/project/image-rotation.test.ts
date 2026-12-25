import { describe, expect, it } from 'vitest';
import {
  createDefaultWarpPoints,
  createImageGrid,
  DEFAULT_GRID_WARP_POINTS,
  isDefaultWarpPoints,
} from '../gridding/model';
import { transitionProject } from './actions';
import {
  getImageRotation,
  getOrientedImageSize,
  isImageRotation,
  isQuarterTurnRotation,
  rotateImageRotation,
  rotateNormalizedPoint,
} from './image-rotation';
import { createProject, type ProjectImage } from './model';

const chartImage: ProjectImage = {
  id: 'image-1',
  kind: 'chart',
  fileName: 'chart.png',
  mimeType: 'image/png',
  size: 100,
  width: 100,
  height: 200,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('image rotation helpers', () => {
  it('accepts only quarter turns and wraps directions', () => {
    expect([0, 90, 180, 270].every(isImageRotation)).toBe(true);
    expect([-90, 45, 360, '90', undefined].some(isImageRotation)).toBe(false);
    expect([0, 90, 180, 270].map(isQuarterTurnRotation)).toEqual([false, true, false, true]);
    expect(getImageRotation(undefined)).toBe(0);
    expect(getImageRotation({ rotation: 180 })).toBe(180);
    expect(rotateImageRotation(270, 'right')).toBe(0);
    expect(rotateImageRotation(0, 'left')).toBe(270);
    expect(rotateImageRotation(90, 'left')).toBe(0);
  });

  it('swaps dimensions for quarter turns', () => {
    expect(getOrientedImageSize(100, 200, 0)).toEqual({ width: 100, height: 200 });
    expect(getOrientedImageSize(100, 200, 90)).toEqual({ width: 200, height: 100 });
    expect(getOrientedImageSize(100, 200, 180)).toEqual({ width: 100, height: 200 });
    expect(getOrientedImageSize(100, 200, 270)).toEqual({ width: 200, height: 100 });
  });

  it('maps normalized corners clockwise around the displayed image', () => {
    const point = { x: 0.1, y: 0.2 };
    expect(rotateNormalizedPoint(point, 0)).toEqual(point);
    expect(rotateNormalizedPoint(point, 90)).toEqual({ x: 0.8, y: 0.1 });
    expect(rotateNormalizedPoint(point, 180)).toEqual({ x: 0.9, y: 0.8 });
    expect(rotateNormalizedPoint(point, 270)).toEqual({ x: 0.2, y: 0.9 });
  });
});

describe('rotateImage action', () => {
  it('rotates an image non-destructively and clears the field at 0 degrees', () => {
    let project = transitionProject(createProject('Rotation', { id: 'project-1' }), {
      type: 'addImage',
      image: chartImage,
    }).project;

    const right = transitionProject(project, {
      type: 'rotateImage',
      imageId: chartImage.id,
      direction: 'right',
    });
    project = right.project;
    expect(project.images[0]?.rotation).toBe(90);
    expect(project.images[0]).toMatchObject({ width: 100, height: 200 });

    for (const expected of [180, 270, undefined]) {
      project = transitionProject(project, {
        type: 'rotateImage',
        imageId: chartImage.id,
        direction: 'right',
      }).project;
      expect(project.images[0]?.rotation).toBe(expected);
    }

    const left = transitionProject(project, {
      type: 'rotateImage',
      imageId: chartImage.id,
      direction: 'left',
    }).project;
    expect(left.images[0]?.rotation).toBe(270);
    expect(
      transitionProject(left, {
        type: 'rotateImage',
        imageId: 'missing',
        direction: 'right',
      }).patches,
    ).toHaveLength(0);
  });

  it('keeps grid corners and custom warp points attached to rotated content', () => {
    const keyImage: ProjectImage = { ...chartImage, id: 'image-key', kind: 'key' };
    const grid = createImageGrid(chartImage.id);
    grid.corners = {
      topLeft: { x: 0.1, y: 0.2 },
      topRight: { x: 0.7, y: 0.25 },
      bottomRight: { x: 0.8, y: 0.9 },
    };
    grid.warpPoints = createDefaultWarpPoints();
    grid.warpPoints[4] = { x: 0.4, y: 0.6 };

    let project = transitionProject(createProject('Rotation grid', { id: 'project-1' }), {
      type: 'addImage',
      image: chartImage,
    }).project;
    project = transitionProject(project, { type: 'addImage', image: keyImage }).project;
    project = { ...project, grids: [grid] };

    const rotated = transitionProject(project, {
      type: 'rotateImage',
      imageId: chartImage.id,
      direction: 'right',
    }).project;
    const rotatedGrid = rotated.grids[0];
    expect(rotatedGrid?.corners).toEqual({
      topLeft: { x: 1 - 0.2, y: 0.1 },
      topRight: { x: 1 - 0.25, y: 0.7 },
      bottomRight: { x: 1 - 0.9, y: 0.8 },
    });
    expect(rotatedGrid?.warpPoints[4]).toEqual({ x: 0.4, y: 0.4 });
    expect(rotated.images[1]?.rotation).toBeUndefined();
  });

  it('keeps the default warp mesh recognizable after rotation', () => {
    const grid = createImageGrid(chartImage.id);
    grid.corners = {
      topLeft: { x: 0.1, y: 0.1 },
      topRight: { x: 0.9, y: 0.1 },
      bottomRight: { x: 0.9, y: 0.9 },
      bottomLeft: { x: 0.1, y: 0.9 },
    };
    grid.warpPoints = createDefaultWarpPoints();
    expect(isDefaultWarpPoints(grid.warpPoints)).toBe(true);
    expect(grid.warpPoints).toEqual([...DEFAULT_GRID_WARP_POINTS]);

    let project = transitionProject(createProject('Default warp', { id: 'project-1' }), {
      type: 'addImage',
      image: chartImage,
    }).project;
    project = { ...project, grids: [grid] };
    const rotated = transitionProject(project, {
      type: 'rotateImage',
      imageId: chartImage.id,
      direction: 'left',
    }).project;
    expect(isDefaultWarpPoints(rotated.grids[0]?.warpPoints ?? [])).toBe(true);
    expect(rotated.grids[0]?.corners.topLeft).toEqual({ x: 0.1, y: 0.9 });
  });
});
