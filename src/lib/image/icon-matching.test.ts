import { describe, expect, it } from 'vitest';
import {
  extractIconFeatureFromDarkness,
  ICON_FEATURE_SIZE,
  iconFeatureCosineSimilarity,
} from './icon-matching';

const WIDTH = 64;
const HEIGHT = 64;

function createDarkness(background = 0.08): Float32Array {
  return new Float32Array(WIDTH * HEIGHT).fill(background);
}

function drawSegment(
  darkness: Float32Array,
  leftX: number,
  leftY: number,
  rightX: number,
  rightY: number,
  thickness: number,
  value = 0.9,
): void {
  const deltaX = rightX - leftX;
  const deltaY = rightY - leftY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY || 1;
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const pixelX = x + 0.5;
      const pixelY = y + 0.5;
      const ratio = Math.max(
        0,
        Math.min(1, ((pixelX - leftX) * deltaX + (pixelY - leftY) * deltaY) / lengthSquared),
      );
      const closestX = leftX + ratio * deltaX;
      const closestY = leftY + ratio * deltaY;
      if (Math.hypot(pixelX - closestX, pixelY - closestY) <= thickness / 2) {
        darkness[y * WIDTH + x] = value;
      }
    }
  }
}

function createArrow(scale = 1, offsetX = 0, offsetY = 0): Float32Array {
  const darkness = createDarkness();
  const transform = (x: number, y: number): [number, number] => [
    32 + (x - 32) * scale + offsetX,
    32 + (y - 32) * scale + offsetY,
  ];
  const thickness = 4 * scale;
  const shaftStart = transform(40, 20);
  const tip = transform(22, 38);
  const headA = transform(22, 25);
  const headB = transform(35, 38);
  drawSegment(darkness, ...shaftStart, ...tip, thickness);
  drawSegment(darkness, ...tip, ...headA, thickness);
  drawSegment(darkness, ...tip, ...headB, thickness);
  return darkness;
}

function createCircle(): Float32Array {
  const darkness = createDarkness();
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const distance = Math.hypot(x + 0.5 - 32, y + 0.5 - 32);
      if (Math.abs(distance - 16) <= 2) darkness[y * WIDTH + x] = 0.9;
    }
  }
  return darkness;
}

function cosine(left: Float32Array, right: Float32Array): number {
  return iconFeatureCosineSimilarity(
    extractIconFeatureFromDarkness(left, WIDTH, HEIGHT),
    extractIconFeatureFromDarkness(right, WIDTH, HEIGHT),
  );
}

describe('icon matching features', () => {
  it('normalizes translation and scale differences of the same symbol', () => {
    const base = createArrow();
    expect(cosine(base, createArrow())).toBeCloseTo(1, 5);
    expect(cosine(base, createArrow(0.85))).toBeGreaterThan(0.85);
    expect(cosine(base, createArrow(1.1))).toBeGreaterThan(0.85);
    expect(cosine(base, createArrow(1, 4, 3))).toBeGreaterThan(0.9);
  });

  it('separates different symbols and handles empty images', () => {
    const base = createArrow();
    expect(cosine(base, createCircle())).toBeLessThan(0.6);
    const empty = createDarkness(0.1);
    const emptyFeature = extractIconFeatureFromDarkness(empty, WIDTH, HEIGHT);
    expect(emptyFeature).toHaveLength(ICON_FEATURE_SIZE * ICON_FEATURE_SIZE);
    expect(embeddingNorm(emptyFeature)).toBe(0);
  });
});

function embeddingNorm(feature: Float32Array): number {
  let sum = 0;
  for (const value of feature) sum += value * value;
  return Math.sqrt(sum);
}
