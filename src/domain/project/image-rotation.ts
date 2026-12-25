export const IMAGE_ROTATIONS = [0, 90, 180, 270] as const;

export type ImageRotation = (typeof IMAGE_ROTATIONS)[number];

/** Visual direction for a 90° image rotation. */
export type ImageRotationDirection = 'left' | 'right';

export function isImageRotation(value: unknown): value is ImageRotation {
  return value === 0 || value === 90 || value === 180 || value === 270;
}

export function getImageRotation(
  image: { rotation?: ImageRotation } | null | undefined,
): ImageRotation {
  return image?.rotation ?? 0;
}

export function isQuarterTurnRotation(rotation: ImageRotation): boolean {
  return rotation === 90 || rotation === 270;
}

export function rotateImageRotation(
  rotation: ImageRotation,
  direction: ImageRotationDirection,
): ImageRotation {
  const delta = direction === 'right' ? 90 : -90;
  return ((rotation + delta + 360) % 360) as ImageRotation;
}

export function getOrientedImageSize(
  width: number,
  height: number,
  rotation: ImageRotation,
): { width: number; height: number } {
  return isQuarterTurnRotation(rotation) ? { width: height, height: width } : { width, height };
}

/**
 * Maps a normalized point of the original image into the displayed image
 * after rotating it clockwise by the given quarter turn.
 */
export function rotateNormalizedPoint(
  point: { x: number; y: number },
  rotation: ImageRotation,
): { x: number; y: number } {
  switch (rotation) {
    case 90:
      return { x: 1 - point.y, y: point.x };
    case 180:
      return { x: 1 - point.x, y: 1 - point.y };
    case 270:
      return { x: point.y, y: 1 - point.x };
    default:
      return { x: point.x, y: point.y };
  }
}
