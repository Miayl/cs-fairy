import type { ImageRotation } from '../../domain/project/image-rotation';
import { getOrientedImageSize } from '../../domain/project/image-rotation';

export interface ImageElementSize {
  width: number;
  height: number;
}

export interface OrientedImageSlice {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OrientedImageCanvas {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
}

export function getImageElementSize(image: HTMLImageElement): ImageElementSize {
  return {
    width: image.naturalWidth || image.width,
    height: image.naturalHeight || image.height,
  };
}

/**
 * Draws the requested slice of the rotated source image into the context.
 * `slice` coordinates are in the displayed (oriented) image space. The target
 * canvas size determines the output scale.
 */
export function drawOrientedImageRegion(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  rotation: ImageRotation,
  slice: OrientedImageSlice,
): void {
  const width = Math.max(1, slice.width);
  const height = Math.max(1, slice.height);
  context.save();
  context.scale(context.canvas.width / width, context.canvas.height / height);
  context.translate(-slice.x, -slice.y);
  switch (rotation) {
    case 90:
      context.translate(sourceHeight, 0);
      context.rotate(Math.PI / 2);
      break;
    case 180:
      context.translate(sourceWidth, sourceHeight);
      context.rotate(Math.PI);
      break;
    case 270:
      context.translate(0, sourceWidth);
      context.rotate(-Math.PI / 2);
      break;
    default:
      break;
  }
  context.drawImage(image, 0, 0, sourceWidth, sourceHeight);
  context.restore();
}

export function drawOrientedImage(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  rotation: ImageRotation,
): void {
  const oriented = getOrientedImageSize(sourceWidth, sourceHeight, rotation);
  drawOrientedImageRegion(context, image, sourceWidth, sourceHeight, rotation, {
    x: 0,
    y: 0,
    width: oriented.width,
    height: oriented.height,
  });
}

export function createOrientedImageCanvas(
  image: HTMLImageElement,
  rotation: ImageRotation,
): OrientedImageCanvas {
  const source = getImageElementSize(image);
  const oriented = getOrientedImageSize(source.width, source.height, rotation);
  if (oriented.width <= 0 || oriented.height <= 0) {
    throw new Error('Image has no valid dimensions.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = oriented.width;
  canvas.height = oriented.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is not available.');
  drawOrientedImage(context, image, source.width, source.height, rotation);
  return { canvas, context, width: oriented.width, height: oriented.height };
}
