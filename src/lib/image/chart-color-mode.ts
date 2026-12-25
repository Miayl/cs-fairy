import { loadImageFromBlob } from './image-loading';

export type ChartColorMode = 'monochrome' | 'colored';

const MAX_DETECTION_DIMENSION = 256;
const MIN_COLOR_CHROMA = 48;
const MIN_COLORED_PIXEL_FRACTION = 0.03;

/**
 * Classifies a chart image by how much clearly saturated color it contains.
 * Paper tint, gray/beige backgrounds and dark symbols count as monochrome.
 */
export function classifyChartColorMode(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): ChartColorMode {
  if (width <= 0 || height <= 0) return 'monochrome';
  const pixelCount = Math.min(Math.floor(data.length / 4), width * height);
  let sampled = 0;
  let colored = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    if ((data[offset + 3] ?? 255) < 128) continue;
    const red = data[offset] ?? 0;
    const green = data[offset + 1] ?? 0;
    const blue = data[offset + 2] ?? 0;
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    sampled += 1;
    if (maximum >= 80 && maximum - minimum >= MIN_COLOR_CHROMA) colored += 1;
  }
  return sampled > 0 && colored / sampled >= MIN_COLORED_PIXEL_FRACTION ? 'colored' : 'monochrome';
}

export async function detectChartColorMode(blob: Blob): Promise<ChartColorMode> {
  const image = await loadImageFromBlob(blob, 'Chart image could not be loaded.');
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) return 'monochrome';
  const scale = Math.min(1, MAX_DETECTION_DIMENSION / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return 'monochrome';
  context.drawImage(image, 0, 0, width, height);
  const imageData = context.getImageData(0, 0, width, height);
  return classifyChartColorMode(imageData.data, width, height);
}
