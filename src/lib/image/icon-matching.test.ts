import { describe, expect, it } from 'vitest';
import {
  extractIconFeatureFromDarkness,
  extractIconFeaturesFromDarkness,
  ICON_FEATURE_SIZE,
  ICON_ROTATION_ANGLES,
  iconFeatureCosineSimilarity,
  rotateIconFeature,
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

  it('normalizes background level and contrast', () => {
    const base = createArrow();
    const lowContrast = new Float32Array(WIDTH * HEIGHT);
    for (let index = 0; index < lowContrast.length; index += 1) {
      lowContrast[index] = (base[index] ?? 0) > 0.5 ? 0.55 : 0.25;
    }
    expect(cosine(base, lowContrast)).toBeGreaterThan(0.95);
  });

  it('normalizes white padding around a noisy paper crop', () => {
    const base = createArrow();
    const paper = new Float32Array(WIDTH * HEIGHT);
    for (let y = 4; y < HEIGHT - 4; y += 1) {
      for (let x = 4; x < WIDTH - 4; x += 1) {
        paper[y * WIDTH + x] = 0.32 + ((x * 13 + y * 7) % 11) * 0.004;
      }
    }
    const thickness = 4;
    drawSegment(paper, 40, 20, 22, 38, thickness);
    drawSegment(paper, 22, 38, 22, 25, thickness);
    drawSegment(paper, 22, 38, 35, 38, thickness);
    expect(cosine(base, paper)).toBeGreaterThan(0.8);
  });

  it('normalizes a large filled glyph on noisy paper with white padding', () => {
    const clean = createDarkness(0);
    const paper = new Float32Array(WIDTH * HEIGHT);
    for (let y = 4; y < HEIGHT - 4; y += 1) {
      for (let x = 4; x < WIDTH - 4; x += 1) {
        paper[y * WIDTH + x] = 0.3 + ((x * 17 + y * 11) % 13) * 0.012;
      }
    }
    for (let y = 16; y < 48; y += 1) {
      for (let x = 16; x < 48; x += 1) {
        clean[y * WIDTH + x] = 0.92;
        paper[y * WIDTH + x] = 0.92;
      }
    }
    expect(cosine(clean, paper)).toBeGreaterThan(0.9);
  });

  it('keeps horizontal and vertical bars distinct while tolerating mild stretching', () => {
    const horizontal = new Float32Array(WIDTH * HEIGHT);
    const vertical = new Float32Array(WIDTH * HEIGHT);
    for (let y = 28; y < 36; y += 1) {
      for (let x = 10; x < 54; x += 1) horizontal[y * WIDTH + x] = 0.9;
    }
    for (let y = 10; y < 54; y += 1) {
      for (let x = 28; x < 36; x += 1) vertical[y * WIDTH + x] = 0.9;
    }
    const horizontalFeature = extractIconFeatureFromDarkness(horizontal, WIDTH, HEIGHT);
    const verticalFeature = extractIconFeatureFromDarkness(vertical, WIDTH, HEIGHT);
    expect(iconFeatureCosineSimilarity(horizontalFeature, verticalFeature)).toBeLessThan(0.7);

    const stretchedHorizontal = new Float32Array(WIDTH * HEIGHT);
    for (let y = 26; y < 38; y += 1) {
      for (let x = 12; x < 52; x += 1) stretchedHorizontal[y * WIDTH + x] = 0.9;
    }
    const stretchedFeature = extractIconFeatureFromDarkness(stretchedHorizontal, WIDTH, HEIGHT);
    expect(iconFeatureCosineSimilarity(horizontalFeature, stretchedFeature)).toBeGreaterThan(0.8);
  });

  it('provides rotation variants extracted from the raw glyph mask', () => {
    const base = extractIconFeatureFromDarkness(createArrow(), WIDTH, HEIGHT);
    const variants = extractIconFeaturesFromDarkness(createArrow(), WIDTH, HEIGHT);
    expect(variants).toHaveLength(ICON_ROTATION_ANGLES.length);
    expect(variants.every((variant) => variant.length === base.length)).toBe(true);
    expect(
      Math.max(...variants.map((variant) => iconFeatureCosineSimilarity(base, variant))),
    ).toBeCloseTo(1, 4);
  });

  it('rotates normalized features and keeps small rotations similar', () => {
    const base = extractIconFeatureFromDarkness(createArrow(), WIDTH, HEIGHT);
    const same = rotateIconFeature(base, 0);
    expect(iconFeatureCosineSimilarity(base, same)).toBeCloseTo(1, 5);

    const rotated = rotateIconFeature(base, 15);
    expect(embeddingNorm(rotated)).toBeCloseTo(1, 4);
    const similarity = iconFeatureCosineSimilarity(base, rotated);
    expect(similarity).toBeGreaterThan(0.6);
    expect(similarity).toBeLessThan(0.99);
  });
});

function embeddingNorm(feature: Float32Array): number {
  let sum = 0;
  for (const value of feature) sum += value * value;
  return Math.sqrt(sum);
}
