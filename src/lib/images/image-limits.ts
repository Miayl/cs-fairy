export interface ImageDimensions {
  width: number;
  height: number;
}

export const MAX_IMAGE_FILE_BYTES = 128 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 20000;
export const MAX_IMAGE_PIXELS = 160_000_000;

export function exceedsImageLimits(width: number, height: number): boolean {
  return (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_PIXELS
  );
}
