import type { ImageRotation } from '../../domain/project/image-rotation';
import { getOrientedImageSize } from '../../domain/project/image-rotation';
import { normalizeFlossNumber } from '../../domain/project/model';
import { loadImageFromUrl } from './image-loading';
import { drawOrientedImageRegion } from './image-orientation';

export interface NormalizedRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type KeyLegendSymbolSide = 'left' | 'right' | 'above';

export interface ScanKeyLegendOptions {
  symbolSide: KeyLegendSymbolSide;
  rotation?: ImageRotation;
  onProgress?: (progress: number, status: string) => void;
}

export interface ScannedKeyLegendEntry {
  number?: string;
  number2?: string;
  count?: number;
  count2?: number;
  symbolIcon?: string;
  ocrConfidence?: number;
}

export type DiscardedKeyLegendReason =
  'number-area-too-small' | 'number-unreadable' | 'no-number-recognized';

export interface DiscardedKeyLegendEntry {
  reason: DiscardedKeyLegendReason;
  symbolIcon?: string;
  previewImage?: string;
}

export interface KeyLegendScanResult {
  entries: ScannedKeyLegendEntry[];
  discarded: DiscardedKeyLegendEntry[];
}

export interface OcrBoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface KeyLegendOcrWord {
  text: string;
  confidence?: number;
  bbox: OcrBoundingBox;
}

export interface KeyLegendRowGeometry {
  number?: string;
  number2?: string;
  confidence?: number;
  bandTop: number;
  bandBottom: number;
  numberBox: OcrBoundingBox;
}

const OCR_SIDE_FILTER_LEFT = 0.35;
const OCR_SIDE_FILTER_RIGHT = 0.65;

// Numbers are printed as digits; only normalize common lookalike characters
// when the whole OCR token is otherwise made of digit-confusable glyphs.
function sanitizeOcrNumberWord(text: string): string {
  const trimmed = text.trim();
  if (/^[0-9OoIl|]+$/.test(trimmed)) {
    return trimmed.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
  }
  return trimmed;
}

export function extractNumbersFromOcrText(text: string): string[] {
  const sanitized = sanitizeOcrNumberWord(text);
  const matches = sanitized.match(/\d+/g) ?? [];
  const numbers: string[] = [];
  for (const match of matches) {
    const normalized = normalizeFlossNumber(match);
    if (normalized && !numbers.includes(normalized)) numbers.push(normalized);
  }
  return numbers;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  }
  return sorted[middle] ?? 0;
}

function unionBoxes(words: readonly KeyLegendOcrWord[]): OcrBoundingBox {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const word of words) {
    x0 = Math.min(x0, word.bbox.x0);
    y0 = Math.min(y0, word.bbox.y0);
    x1 = Math.max(x1, word.bbox.x1);
    y1 = Math.max(y1, word.bbox.y1);
  }
  return { x0, y0, x1, y1 };
}

interface DigitWordCluster {
  words: KeyLegendOcrWord[];
  centerY: number;
}

export function parseKeyLegendRows(
  words: readonly KeyLegendOcrWord[],
  imageWidth: number,
  imageHeight: number,
  symbolSide: KeyLegendSymbolSide,
): KeyLegendRowGeometry[] {
  const digitWords: KeyLegendOcrWord[] = [];
  for (const word of words) {
    if (!word.text.trim()) continue;
    const centerX = (word.bbox.x0 + word.bbox.x1) / 2;
    if (symbolSide === 'left' && centerX < imageWidth * OCR_SIDE_FILTER_LEFT) continue;
    if (symbolSide === 'right' && centerX > imageWidth * OCR_SIDE_FILTER_RIGHT) continue;
    if (extractNumbersFromOcrText(word.text).length === 0) continue;
    digitWords.push(word);
  }
  if (digitWords.length === 0) return [];

  const averageHeight = average(digitWords.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)));
  const tolerance = Math.max(5, averageHeight * 0.65);
  const sortedWords = [...digitWords].sort(
    (left, right) =>
      (left.bbox.y0 + left.bbox.y1) / 2 - (right.bbox.y0 + right.bbox.y1) / 2 ||
      left.bbox.x0 - right.bbox.x0,
  );

  const clusters: DigitWordCluster[] = [];
  for (const word of sortedWords) {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    const lastCluster = clusters[clusters.length - 1];
    if (lastCluster && Math.abs(centerY - lastCluster.centerY) <= tolerance) {
      lastCluster.words.push(word);
      lastCluster.centerY = average(
        lastCluster.words.map((entry) => (entry.bbox.y0 + entry.bbox.y1) / 2),
      );
    } else {
      clusters.push({ words: [word], centerY });
    }
  }
  clusters.sort((left, right) => left.centerY - right.centerY);

  const gaps: number[] = [];
  for (let index = 1; index < clusters.length; index += 1) {
    gaps.push((clusters[index]?.centerY ?? 0) - (clusters[index - 1]?.centerY ?? 0));
  }
  const typicalGap = gaps.length > 0 ? median(gaps) : Math.max(averageHeight * 2.2, 32);

  const rows: KeyLegendRowGeometry[] = [];
  for (let index = 0; index < clusters.length; index += 1) {
    const cluster = clusters[index];
    if (!cluster) continue;
    const clusterWords = [...cluster.words].sort((left, right) => left.bbox.x0 - right.bbox.x0);
    const numbers: string[] = [];
    for (const word of clusterWords) {
      for (const number of extractNumbersFromOcrText(word.text)) {
        if (!numbers.includes(number)) numbers.push(number);
      }
    }
    if (numbers.length === 0) continue;

    const previousCenter = clusters[index - 1]?.centerY;
    const nextCenter = clusters[index + 1]?.centerY;
    const topBoundary =
      previousCenter === undefined
        ? cluster.centerY - typicalGap / 2
        : (previousCenter + cluster.centerY) / 2;
    const bottomBoundary =
      nextCenter === undefined
        ? cluster.centerY + typicalGap / 2
        : (cluster.centerY + nextCenter) / 2;
    const confidences = clusterWords
      .map((word) => word.confidence)
      .filter((value): value is number => value !== undefined && Number.isFinite(value));

    rows.push({
      number: numbers[0],
      number2: numbers[1],
      confidence:
        confidences.length > 0 ? Math.max(0, Math.min(1, average(confidences) / 100)) : undefined,
      bandTop: Math.max(0, Math.min(imageHeight, topBoundary)),
      bandBottom: Math.max(0, Math.min(imageHeight, bottomBoundary)),
      numberBox: unionBoxes(clusterWords),
    });
  }
  return rows;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return loadImageFromUrl(url, 'Legende konnte nicht geladen werden.');
}

interface TesseractWordLike {
  text: string;
  confidence?: number;
  bbox: OcrBoundingBox;
}

interface TesseractPageLike {
  blocks?: Array<{
    paragraphs?: Array<{
      lines?: Array<{ words?: TesseractWordLike[] }>;
    }>;
  }> | null;
}

interface TesseractWorkerLike {
  recognize: (
    image: HTMLCanvasElement | string,
    options?: Record<string, unknown>,
    output?: Record<string, boolean>,
  ) => Promise<{ data: TesseractPageLike }>;
  setParameters: (parameters: Record<string, string | number | boolean>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
}

type OcrWorkerKind = 'default' | 'numeric';

const ocrWorkerPromises: Partial<Record<OcrWorkerKind, Promise<TesseractWorkerLike>>> = {};
let activeProgressHandler: ((progress: number, status: string) => void) | null = null;

async function getOcrWorker(kind: OcrWorkerKind): Promise<TesseractWorkerLike> {
  const existing = ocrWorkerPromises[kind];
  if (existing) return existing;
  const promise = (async () => {
    const module = await import('tesseract.js');
    const createWorker = module.createWorker ?? module.default?.createWorker;
    const oem = module.OEM ?? module.default?.OEM;
    if (!createWorker) throw new Error('OCR-Bibliothek konnte nicht geladen werden.');
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const ocrBase = `${base}ocr`;
    const worker = (await createWorker('eng', oem?.LSTM_ONLY ?? 1, {
      workerPath: `${ocrBase}/worker.min.js`,
      corePath: `${ocrBase}/core`,
      langPath: ocrBase,
      workerBlobURL: false,
      logger: (message: { progress?: number; status?: string }) => {
        if (typeof message.progress === 'number') {
          activeProgressHandler?.(message.progress, message.status ?? '');
        }
      },
    })) as TesseractWorkerLike;
    if (kind === 'numeric') {
      await worker.setParameters({
        tessedit_pageseg_mode: '6',
        tessedit_char_whitelist: '0123456789+',
      });
    }
    return worker;
  })();
  ocrWorkerPromises[kind] = promise;
  promise.catch(() => {
    if (ocrWorkerPromises[kind] === promise) delete ocrWorkerPromises[kind];
  });
  return promise;
}

async function resetOcrWorkers(): Promise<void> {
  const pending = Object.entries(ocrWorkerPromises) as Array<
    [OcrWorkerKind, Promise<TesseractWorkerLike>]
  >;
  for (const [kind] of pending) delete ocrWorkerPromises[kind];
  for (const [, promise] of pending) {
    try {
      const worker = await promise;
      await worker.terminate();
    } catch {
      // The failed worker is already unusable.
    }
  }
}

function flattenOcrWords(page: TesseractPageLike): KeyLegendOcrWord[] {
  const words: KeyLegendOcrWord[] = [];
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          const bbox = word.bbox;
          if (!bbox) continue;
          words.push({
            text: word.text ?? '',
            confidence: word.confidence,
            bbox: {
              x0: bbox.x0,
              y0: bbox.y0,
              x1: bbox.x1,
              y1: bbox.y1,
            },
          });
        }
      }
    }
  }
  return words;
}

function cropToSquareIconDataUrl(
  canvas: HTMLCanvasElement,
  box: OcrBoundingBox,
): string | undefined {
  const size = 64;
  const sourceWidth = Math.max(1, Math.round(box.x1 - box.x0));
  const sourceHeight = Math.max(1, Math.round(box.y1 - box.y0));
  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = size;
  iconCanvas.height = size;
  const context = iconCanvas.getContext('2d');
  if (!context) return undefined;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.imageSmoothingEnabled = true;
  const available = size - 8;
  const scale = Math.min(available / sourceWidth, available / sourceHeight);
  const drawWidth = Math.max(1, sourceWidth * scale);
  const drawHeight = Math.max(1, sourceHeight * scale);
  context.drawImage(
    canvas,
    box.x0,
    box.y0,
    sourceWidth,
    sourceHeight,
    (size - drawWidth) / 2,
    (size - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
  return iconCanvas.toDataURL('image/png');
}

function cropRowPreviewDataUrl(
  canvas: HTMLCanvasElement,
  box: OcrBoundingBox,
  maxWidth: number = 420,
  maxHeight: number = 180,
): string | undefined {
  const sourceX = Math.max(0, Math.floor(box.x0));
  const sourceY = Math.max(0, Math.floor(box.y0));
  const sourceX1 = Math.min(canvas.width, Math.ceil(box.x1));
  const sourceY1 = Math.min(canvas.height, Math.ceil(box.y1));
  const sourceWidth = sourceX1 - sourceX;
  const sourceHeight = sourceY1 - sourceY;
  if (sourceWidth < 2 || sourceHeight < 2) return undefined;
  const scale = Math.min(3, maxWidth / sourceWidth, maxHeight / sourceHeight);
  const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
  const targetHeight = Math.max(1, Math.round(sourceHeight * scale));
  const preview = document.createElement('canvas');
  preview.width = targetWidth;
  preview.height = targetHeight;
  const context = preview.getContext('2d');
  if (!context) return undefined;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, targetWidth, targetHeight);
  context.imageSmoothingEnabled = true;
  context.drawImage(
    canvas,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    targetWidth,
    targetHeight,
  );
  return preview.toDataURL('image/png');
}

function compositeLuminance(data: Uint8ClampedArray, offset: number): number {
  const alpha = (data[offset + 3] ?? 255) / 255;
  const red = (data[offset] ?? 255) * alpha + 255 * (1 - alpha);
  const green = (data[offset + 1] ?? 255) * alpha + 255 * (1 - alpha);
  const blue = (data[offset + 2] ?? 255) * alpha + 255 * (1 - alpha);
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const luminance = Math.round(compositeLuminance(data, offset));
    histogram[luminance] = (histogram[luminance] ?? 0) + 1;
    total += 1;
  }
  if (total === 0) return 160;
  let sum = 0;
  for (let value = 0; value < 256; value += 1) {
    sum += value * (histogram[value] ?? 0);
  }
  let sumBackground = 0;
  let weightBackground = 0;
  let bestVariance = -1;
  let bestThreshold = 160;
  for (let value = 0; value < 256; value += 1) {
    weightBackground += histogram[value] ?? 0;
    if (weightBackground === 0) continue;
    const weightForeground = total - weightBackground;
    if (weightForeground === 0) break;
    sumBackground += value * (histogram[value] ?? 0);
    const meanBackground = sumBackground / weightBackground;
    const meanForeground = (sum - sumBackground) / weightForeground;
    const variance =
      weightBackground *
      weightForeground *
      (meanBackground - meanForeground) *
      (meanBackground - meanForeground);
    if (variance > bestVariance) {
      bestVariance = variance;
      bestThreshold = value;
    }
  }
  return Math.min(230, Math.max(40, bestThreshold));
}

function buildDarkMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  threshold: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    if (compositeLuminance(data, index * 4) < threshold) mask[index] = 1;
  }
  return mask;
}

export function estimateSkewAngleDegrees(
  mask: Uint8Array,
  width: number,
  height: number,
  maxAngle: number = 8,
  step: number = 0.1,
): number {
  const stride = Math.max(1, Math.round(Math.sqrt((width * height) / 120_000)));
  const pointsX: number[] = [];
  const pointsY: number[] = [];
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      if (mask[y * width + x] !== 1) continue;
      pointsX.push(x);
      pointsY.push(y);
    }
  }
  if (pointsX.length < 30) return 0;
  const binSize = 2;
  let bestAngle = 0;
  let bestScore = -1;
  for (let angle = -maxAngle; angle <= maxAngle + 1e-6; angle += step) {
    const radians = (angle * Math.PI) / 180;
    const sin = Math.sin(radians);
    const cos = Math.cos(radians);
    const minProjected = -width * Math.abs(sin);
    const maxProjected = height * Math.abs(cos) + width * Math.abs(sin);
    const binCount = Math.ceil((maxProjected - minProjected) / binSize) + 1;
    const bins = new Uint32Array(binCount);
    for (let index = 0; index < pointsX.length; index += 1) {
      const projected = (pointsY[index] ?? 0) * cos - (pointsX[index] ?? 0) * sin;
      const bin = Math.floor((projected - minProjected) / binSize);
      if (bin >= 0 && bin < binCount) bins[bin] = (bins[bin] ?? 0) + 1;
    }
    let score = 0;
    for (let index = 0; index < binCount; index += 1) {
      const count = bins[index] ?? 0;
      score += count * count;
    }
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  return Math.abs(bestAngle) < step ? 0 : bestAngle;
}

function removeTableLines(mask: Uint8Array, width: number, height: number): Uint8Array {
  const lineMask = new Uint8Array(width * height);
  const minHorizontalRun = Math.max(24, Math.floor(width * 0.32));
  const minVerticalRun = Math.max(24, Math.floor(height * 0.22));
  for (let y = 0; y < height; y += 1) {
    let runStart = -1;
    for (let x = 0; x <= width; x += 1) {
      const dark = x < width && mask[y * width + x] === 1;
      if (dark) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        if (x - runStart >= minHorizontalRun) {
          for (let clearX = runStart; clearX < x; clearX += 1) {
            lineMask[y * width + clearX] = 1;
          }
        }
        runStart = -1;
      }
    }
  }
  for (let x = 0; x < width; x += 1) {
    let runStart = -1;
    for (let y = 0; y <= height; y += 1) {
      const dark = y < height && mask[y * width + x] === 1;
      if (dark) {
        if (runStart < 0) runStart = y;
      } else if (runStart >= 0) {
        if (y - runStart >= minVerticalRun) {
          for (let clearY = runStart; clearY < y; clearY += 1) {
            lineMask[clearY * width + x] = 1;
          }
        }
        runStart = -1;
      }
    }
  }
  const cleaned = new Uint8Array(width * height);
  for (let index = 0; index < cleaned.length; index += 1) {
    cleaned[index] = mask[index] === 1 && lineMask[index] !== 1 ? 1 : 0;
  }
  return cleaned;
}

function maskToCanvas(mask: Uint8Array, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const imageData = context.createImageData(width, height);
  for (let index = 0; index < width * height; index += 1) {
    const value = mask[index] === 1 ? 0 : 255;
    const offset = index * 4;
    imageData.data[offset] = value;
    imageData.data[offset + 1] = value;
    imageData.data[offset + 2] = value;
    imageData.data[offset + 3] = 255;
  }
  context.putImageData(imageData, 0, 0);
  return canvas;
}

function rotateCanvas(source: HTMLCanvasElement, angleDegrees: number): HTMLCanvasElement {
  const radians = (-angleDegrees * Math.PI) / 180;
  const sin = Math.abs(Math.sin(radians));
  const cos = Math.abs(Math.cos(radians));
  const width = Math.ceil(source.width * cos + source.height * sin);
  const height = Math.ceil(source.width * sin + source.height * cos);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return source;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.translate(width / 2, height / 2);
  context.rotate(radians);
  context.imageSmoothingEnabled = true;
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

export interface SymbolBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface RawLineSegment {
  a0: number;
  a1: number;
  pos: number;
}

interface ClusteredLine {
  a0: number;
  a1: number;
  pos: number;
  p0: number;
  p1: number;
}

function dilateMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const dilated = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x] !== 1) continue;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          dilated[ny * width + nx] = 1;
        }
      }
    }
  }
  return dilated;
}

function erodeMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const eroded = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let dark = 1;
      for (let dy = -1; dy <= 1 && dark === 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          if (mask[ny * width + nx] !== 1) {
            dark = 0;
            break;
          }
        }
      }
      eroded[y * width + x] = dark;
    }
  }
  return eroded;
}

function closeMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  return erodeMask(dilateMask(mask, width, height), width, height);
}

function extractLineSegments(
  mask: Uint8Array,
  width: number,
  height: number,
  horizontal: boolean,
  minLength: number,
  maxLength: number,
  maxGap: number,
): RawLineSegment[] {
  const segments: RawLineSegment[] = [];
  const outerSize = horizontal ? height : width;
  const innerSize = horizontal ? width : height;
  for (let pos = 0; pos < outerSize; pos += 1) {
    let start = -1;
    let previous = -1;
    for (let inner = 0; inner <= innerSize; inner += 1) {
      const index = horizontal ? pos * width + inner : inner * width + pos;
      const dark = inner < innerSize && mask[index] === 1;
      if (dark) {
        if (start < 0) {
          start = inner;
          previous = inner;
        } else if (inner - previous - 1 <= maxGap) {
          previous = inner;
        } else {
          const length = previous - start + 1;
          if (length >= minLength && length <= maxLength) {
            segments.push({ a0: start, a1: previous, pos });
          }
          start = inner;
          previous = inner;
        }
      } else if (start >= 0) {
        if (inner - previous - 1 > maxGap) {
          const length = previous - start + 1;
          if (length >= minLength && length <= maxLength) {
            segments.push({ a0: start, a1: previous, pos });
          }
          start = -1;
          previous = -1;
        }
      }
    }
    if (start >= 0) {
      const length = previous - start + 1;
      if (length >= minLength && length <= maxLength) {
        segments.push({ a0: start, a1: previous, pos });
      }
    }
  }
  return segments;
}

function clusterLineSegments(segments: RawLineSegment[]): ClusteredLine[] {
  const sorted = [...segments].sort((left, right) => left.pos - right.pos || left.a0 - right.a0);
  const lines: Array<{
    a0: number;
    a1: number;
    pos: number;
    p0: number;
    p1: number;
    a0s: number[];
    a1s: number[];
    positions: number[];
  }> = [];
  for (const segment of sorted) {
    let merged = false;
    const searchStart = Math.max(0, lines.length - 120);
    for (let index = lines.length - 1; index >= searchStart; index -= 1) {
      const line = lines[index];
      if (!line) continue;
      const overlap = Math.min(line.a1, segment.a1) - Math.max(line.a0, segment.a0);
      const minLength = Math.min(line.a1 - line.a0, segment.a1 - segment.a0);
      if (Math.abs(line.p1 - segment.pos) <= 2 && overlap > 0.35 * minLength) {
        line.a0s.push(segment.a0);
        line.a1s.push(segment.a1);
        line.positions.push(segment.pos);
        line.a0 = Math.min(...line.a0s);
        line.a1 = Math.max(...line.a1s);
        line.p0 = Math.min(...line.positions);
        line.p1 = Math.max(...line.positions);
        line.pos = line.positions.reduce((sum, value) => sum + value, 0) / line.positions.length;
        merged = true;
        break;
      }
    }
    if (!merged) {
      lines.push({
        a0: segment.a0,
        a1: segment.a1,
        pos: segment.pos,
        p0: segment.pos,
        p1: segment.pos,
        a0s: [segment.a0],
        a1s: [segment.a1],
        positions: [segment.pos],
      });
    }
  }
  return lines.map(({ a0, a1, pos, p0, p1 }) => ({ a0, a1, pos, p0, p1 }));
}

export function detectSymbolBoxes(
  darkMask: Uint8Array,
  width: number,
  height: number,
): SymbolBox[] {
  if (width < 20 || height < 20) return [];
  const closed = closeMask(darkMask, width, height);
  const minimumDimension = Math.min(width, height);
  const minSide = Math.max(14, Math.round(minimumDimension * 0.018));
  const maxSide = Math.max(80, Math.round(minimumDimension * 0.11));
  const minSegment = Math.max(10, Math.round(minSide * 0.75));
  const maxSegment = Math.round(maxSide * 1.35);
  const maxGap = Math.max(2, Math.round(minimumDimension * 0.002));
  const horizontalLines = clusterLineSegments(
    extractLineSegments(closed, width, height, true, minSegment, maxSegment, maxGap),
  );
  const verticalLines = clusterLineSegments(
    extractLineSegments(closed, width, height, false, minSegment, maxSegment, maxGap),
  );

  const verticalBuckets = new Map<number, ClusteredLine[]>();
  for (const line of verticalLines) {
    const bucket = Math.round(line.pos);
    const existing = verticalBuckets.get(bucket);
    if (existing) existing.push(line);
    else verticalBuckets.set(bucket, [line]);
  }

  const hasVerticalCover = (x: number, top: number, bottom: number, tolerance: number): boolean => {
    const span = bottom - top;
    if (span <= 0) return false;
    for (let xx = Math.floor(x - tolerance); xx <= Math.ceil(x + tolerance); xx += 1) {
      for (const line of verticalBuckets.get(xx) ?? []) {
        const overlap = Math.min(line.a1, bottom) - Math.max(line.a0, top);
        if (overlap > 0.62 * span) return true;
      }
    }
    return false;
  };

  const rawRectangles: SymbolBox[] = [];
  for (const topLine of horizontalLines) {
    for (const bottomLine of horizontalLines) {
      const topY = (topLine.p0 + topLine.p1) / 2;
      const bottomY = (bottomLine.p0 + bottomLine.p1) / 2;
      const rectangleHeight = bottomY - topY;
      if (rectangleHeight < minSide * 0.75 || rectangleHeight > maxSide * 1.15) continue;
      const left = Math.max(topLine.a0, bottomLine.a0);
      const right = Math.min(topLine.a1, bottomLine.a1);
      const overlap = right - left + 1;
      const topLength = topLine.a1 - topLine.a0 + 1;
      const bottomLength = bottomLine.a1 - bottomLine.a0 + 1;
      if (overlap < Math.max(12, minSide * 0.9)) continue;
      if (Math.abs(topLength - bottomLength) > 0.35 * Math.max(topLength, bottomLength)) continue;
      const topCenter = (topLine.a0 + topLine.a1) / 2;
      const bottomCenter = (bottomLine.a0 + bottomLine.a1) / 2;
      if (Math.abs(topCenter - bottomCenter) > Math.max(6, topLength * 0.22)) continue;
      const tolerance = Math.max(4, minSide * 0.25);
      if (
        hasVerticalCover(left, topY, bottomY, tolerance) &&
        hasVerticalCover(right, topY, bottomY, tolerance)
      ) {
        rawRectangles.push({
          x: Math.round(left),
          y: Math.round(topY),
          width: Math.round(right - left + 1),
          height: Math.round(rectangleHeight),
        });
      }
    }
  }

  const deduped: SymbolBox[] = [];
  for (const rectangle of [...rawRectangles].sort(
    (left, right) => left.y - right.y || left.x - right.x,
  )) {
    const centerX = rectangle.x + rectangle.width / 2;
    const centerY = rectangle.y + rectangle.height / 2;
    const duplicate = deduped.some((existing) => {
      const existingCenterX = existing.x + existing.width / 2;
      const existingCenterY = existing.y + existing.height / 2;
      return (
        Math.abs(centerX - existingCenterX) < Math.min(rectangle.width, existing.width) * 0.5 &&
        Math.abs(centerY - existingCenterY) < Math.min(rectangle.height, existing.height) * 0.5
      );
    });
    if (!duplicate) deduped.push(rectangle);
  }
  if (deduped.length === 0) return [];

  // Detected rectangles also include loops inside digits or letters, which
  // are usually smaller than the actual square symbol boxes. Group similar
  // near-square rectangles and choose the group with the largest total area,
  // instead of taking a median over all rectangles, otherwise text-heavy
  // legends can filter out the real boxes.
  const candidates = deduped.filter((box) => {
    const ratio = box.width / box.height;
    return ratio >= 0.8 && ratio <= 1.25;
  });
  if (candidates.length === 0) return [];
  const sortedByArea = [...candidates].sort(
    (left, right) => right.width * right.height - left.width * left.height,
  );
  let chosen: SymbolBox[] = [];
  let bestScore = -1;
  let fallback: SymbolBox[] = [];
  for (const reference of sortedByArea) {
    const group = candidates.filter((box) => {
      const widthRatio = box.width / reference.width;
      const heightRatio = box.height / reference.height;
      return widthRatio >= 0.72 && widthRatio <= 1.28 && heightRatio >= 0.72 && heightRatio <= 1.28;
    });
    if (fallback.length === 0) fallback = group;
    if (group.length < 2) continue;
    const totalArea = group.reduce((sum, box) => sum + box.width * box.height, 0);
    if (totalArea > bestScore) {
      bestScore = totalArea;
      chosen = group;
    }
  }
  return (chosen.length > 0 ? chosen : fallback).sort(
    (left, right) => left.y + left.height / 2 - (right.y + right.height / 2),
  );
}

function extractSymbolIcon(
  canvas: HTMLCanvasElement,
  row: KeyLegendRowGeometry,
  symbolSide: KeyLegendSymbolSide,
  darkThreshold: number,
): string | undefined {
  const width = canvas.width;
  const height = canvas.height;
  const bandHeight = Math.max(1, row.bandBottom - row.bandTop);
  const pad = Math.max(3, bandHeight * 0.12);
  let regionX0 = 0;
  let regionX1 = width;
  if (symbolSide === 'left') {
    regionX1 = Math.floor(row.numberBox.x0 - pad);
  } else {
    regionX0 = Math.ceil(row.numberBox.x1 + pad);
  }
  const insetY = Math.max(2, bandHeight * 0.08);
  let regionY0 = Math.ceil(row.bandTop + insetY);
  let regionY1 = Math.floor(row.bandBottom - insetY);
  const insetX = Math.max(1, Math.round(width * 0.01));
  if (symbolSide === 'left') regionX0 = Math.max(regionX0, insetX);
  else regionX1 = Math.min(regionX1, width - insetX);
  regionY0 = Math.max(0, regionY0);
  regionY1 = Math.min(height, regionY1);
  if (regionX1 - regionX0 < 3 || regionY1 - regionY0 < 3) return undefined;

  const regionWidth = regionX1 - regionX0;
  const regionHeight = regionY1 - regionY0;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  let pixels: Uint8ClampedArray;
  try {
    pixels = context.getImageData(regionX0, regionY0, regionWidth, regionHeight).data;
  } catch {
    return undefined;
  }

  const dark = new Uint8Array(regionWidth * regionHeight);
  const rowCounts = new Uint32Array(regionHeight);
  const columnCounts = new Uint32Array(regionWidth);
  for (let y = 0; y < regionHeight; y += 1) {
    for (let x = 0; x < regionWidth; x += 1) {
      const index = y * regionWidth + x;
      const offset = index * 4;
      const alpha = (pixels[offset + 3] ?? 0) / 255;
      const red = (pixels[offset] ?? 255) * alpha + 255 * (1 - alpha);
      const green = (pixels[offset + 1] ?? 255) * alpha + 255 * (1 - alpha);
      const blue = (pixels[offset + 2] ?? 255) * alpha + 255 * (1 - alpha);
      const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
      if (luminance < darkThreshold) {
        dark[index] = 1;
        rowCounts[y] = (rowCounts[y] ?? 0) + 1;
        columnCounts[x] = (columnCounts[x] ?? 0) + 1;
      }
    }
  }
  const ignoredRows = new Set<number>();
  const ignoredColumns = new Set<number>();
  for (let y = 0; y < regionHeight; y += 1) {
    if ((rowCounts[y] ?? 0) > regionWidth * 0.65) ignoredRows.add(y);
  }
  for (let x = 0; x < regionWidth; x += 1) {
    if ((columnCounts[x] ?? 0) > regionHeight * 0.65) ignoredColumns.add(x);
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let darkCount = 0;
  for (let y = 0; y < regionHeight; y += 1) {
    if (ignoredRows.has(y)) continue;
    for (let x = 0; x < regionWidth; x += 1) {
      if (ignoredColumns.has(x)) continue;
      if (dark[y * regionWidth + x] !== 1) continue;
      darkCount += 1;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (darkCount < 4 || !Number.isFinite(minX)) return undefined;

  const contentWidth = maxX - minX + 1;
  const contentHeight = maxY - minY + 1;
  const contentPadding = Math.max(3, Math.max(contentWidth, contentHeight) * 0.12);
  const box: OcrBoundingBox = {
    x0: Math.max(regionX0, regionX0 + minX - contentPadding),
    y0: Math.max(regionY0, regionY0 + minY - contentPadding),
    x1: Math.min(regionX1, regionX0 + maxX + 1 + contentPadding),
    y1: Math.min(regionY1, regionY0 + maxY + 1 + contentPadding),
  };
  return cropToSquareIconDataUrl(canvas, box);
}

interface NumberCropSource {
  box: SymbolBox;
  canvas: HTMLCanvasElement;
  height: number;
}

function createNumberCropCanvas(
  workingData: Uint8ClampedArray,
  sourceWidth: number,
  regionX0: number,
  regionY0: number,
  regionX1: number,
  regionY1: number,
  threshold: number,
): NumberCropSource['canvas'] | null {
  const width = regionX1 - regionX0;
  const height = regionY1 - regionY0;
  if (width < 3 || height < 3) return null;

  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const sourceY = regionY0 + y;
    for (let x = 0; x < width; x += 1) {
      const offset = (sourceY * sourceWidth + regionX0 + x) * 4;
      const alpha = (workingData[offset + 3] ?? 255) / 255;
      const red = (workingData[offset] ?? 255) * alpha + 255 * (1 - alpha);
      const green = (workingData[offset + 1] ?? 255) * alpha + 255 * (1 - alpha);
      const blue = (workingData[offset + 2] ?? 255) * alpha + 255 * (1 - alpha);
      const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
      if (luminance < threshold) mask[y * width + x] = 1;
    }
  }

  const visited = new Uint8Array(width * height);
  const keep = new Uint8Array(width * height);
  const queue: number[] = [];
  const pixels: number[] = [];
  const minInkHeight = Math.max(6, Math.round(height * 0.12));
  for (let startIndex = 0; startIndex < mask.length; startIndex += 1) {
    if (mask[startIndex] !== 1 || visited[startIndex] === 1) continue;
    queue.length = 0;
    pixels.length = 0;
    queue.push(startIndex);
    visited[startIndex] = 1;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;
    for (let queueIndex = 0; queueIndex < queue.length; queueIndex += 1) {
      const index = queue[queueIndex] ?? 0;
      const y = Math.floor(index / width);
      const x = index - y * width;
      pixels.push(index);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const neighbor = ny * width + nx;
          if (mask[neighbor] === 1 && visited[neighbor] !== 1) {
            visited[neighbor] = 1;
            queue.push(neighbor);
          }
        }
      }
    }
    const componentWidth = maxX - minX + 1;
    const componentHeight = maxY - minY + 1;
    const area = pixels.length;
    const lineLike = componentHeight > height * 0.72 && componentWidth < componentHeight * 0.4;
    const touchesEdge = maxX >= width - 2 || minX <= 1;
    if (
      area >= 8 &&
      componentHeight >= minInkHeight &&
      !lineLike &&
      !touchesEdge &&
      componentWidth < width * 0.75
    ) {
      for (const pixel of pixels) keep[pixel] = 1;
    }
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (keep[y * width + x] !== 1) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0 || maxY < 0) return null;

  const tightWidth = maxX - minX + 1;
  const tightHeight = maxY - minY + 1;
  const padding = Math.max(4, Math.round(Math.max(tightWidth, tightHeight) * 0.12));
  const canvas = document.createElement('canvas');
  canvas.width = tightWidth + padding * 2;
  canvas.height = tightHeight + padding * 2;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const imageData = context.createImageData(tightWidth, tightHeight);
  for (let y = 0; y < tightHeight; y += 1) {
    for (let x = 0; x < tightWidth; x += 1) {
      const dark = keep[(y + minY) * width + (x + minX)] === 1;
      const offset = (y * tightWidth + x) * 4;
      const value = dark ? 0 : 255;
      imageData.data[offset] = value;
      imageData.data[offset + 1] = value;
      imageData.data[offset + 2] = value;
      imageData.data[offset + 3] = 255;
    }
  }
  context.putImageData(imageData, padding, padding);
  return canvas;
}

function sortBoxesInReadingOrder(boxes: readonly SymbolBox[]): SymbolBox[] {
  if (boxes.length === 0) return [];
  const averageHeight = boxes.reduce((sum, box) => sum + box.height, 0) / Math.max(1, boxes.length);
  const rowTolerance = Math.max(4, averageHeight * 0.55);
  const sortedByY = [...boxes].sort(
    (left, right) => left.y + left.height / 2 - (right.y + right.height / 2) || left.x - right.x,
  );
  const rows: Array<{ centerY: number; boxes: SymbolBox[] }> = [];
  for (const box of sortedByY) {
    const centerY = box.y + box.height / 2;
    const row = rows[rows.length - 1];
    if (row && Math.abs(centerY - row.centerY) <= rowTolerance) {
      row.boxes.push(box);
      row.centerY =
        row.boxes.reduce((sum, entry) => sum + entry.y + entry.height / 2, 0) / row.boxes.length;
    } else {
      rows.push({ centerY, boxes: [box] });
    }
  }
  return rows.flatMap((row) =>
    row.boxes.sort((left, right) => left.x - right.x || left.y - right.y),
  );
}

async function scanBoxedSymbols(
  worker: TesseractWorkerLike,
  workingCanvas: HTMLCanvasElement,
  workingData: Uint8ClampedArray,
  darkThreshold: number,
  boxes: SymbolBox[],
  symbolSide: KeyLegendSymbolSide,
): Promise<KeyLegendScanResult> {
  const sourceWidth = workingCanvas.width;
  const sourceHeight = workingCanvas.height;
  const sortedByPosition = sortBoxesInReadingOrder(boxes);
  const averageBoxWidth =
    sortedByPosition.reduce((sum, box) => sum + box.width, 0) /
    Math.max(1, sortedByPosition.length);
  const averageBoxHeight =
    sortedByPosition.reduce((sum, box) => sum + box.height, 0) /
    Math.max(1, sortedByPosition.length);
  const numberThreshold = Math.max(35, Math.round(darkThreshold * 0.82));
  const edgeGap = Math.max(7, Math.round(averageBoxWidth * 0.17));
  const maxNumberWidth = Math.max(80, Math.round(averageBoxHeight * 4.6));

  const createBoxSymbolIcon = (box: SymbolBox): string | undefined => {
    const inset = Math.max(2, Math.round(Math.min(box.width, box.height) * 0.12));
    return cropToSquareIconDataUrl(workingCanvas, {
      x0: box.x + inset,
      y0: box.y + inset,
      x1: box.x + box.width - inset,
      y1: box.y + box.height - inset,
    });
  };

  const crops: Array<{
    box: SymbolBox;
    canvas: HTMLCanvasElement;
    sheetY0: number;
    sheetY1: number;
    symbolIcon?: string;
    previewBox: OcrBoundingBox;
  }> = [];
  const orderedItems: Array<
    | { kind: 'crop'; cropIndex: number }
    | {
        kind: 'discard';
        reason: DiscardedKeyLegendReason;
        symbolIcon?: string;
        previewImage?: string;
      }
  > = [];

  for (const box of sortedByPosition) {
    const centerY = box.y + box.height / 2;
    const symbolIcon = createBoxSymbolIcon(box);
    let numberX0 = 0;
    let numberX1 = sourceWidth;
    if (symbolSide === 'left') {
      let nextBoxX: number | null = null;
      for (const other of sortedByPosition) {
        if (other === box) continue;
        const otherCenterY = other.y + other.height / 2;
        if (Math.abs(otherCenterY - centerY) > Math.abs(box.height) * 0.55) continue;
        if (other.x <= box.x + box.width) continue;
        if (nextBoxX === null || other.x < nextBoxX) nextBoxX = other.x;
      }
      numberX0 = Math.floor(box.x + box.width + edgeGap);
      numberX1 = Math.floor(
        Math.min(
          nextBoxX !== null ? nextBoxX - edgeGap : Number.POSITIVE_INFINITY,
          box.x + box.width + maxNumberWidth,
          sourceWidth,
        ),
      );
    } else {
      let previousBoxRight: number | null = null;
      for (const other of sortedByPosition) {
        if (other === box) continue;
        const otherCenterY = other.y + other.height / 2;
        if (Math.abs(otherCenterY - centerY) > Math.abs(box.height) * 0.55) continue;
        if (other.x + other.width >= box.x) continue;
        const otherRight = other.x + other.width;
        if (previousBoxRight === null || otherRight > previousBoxRight) {
          previousBoxRight = otherRight;
        }
      }
      numberX1 = Math.ceil(box.x - edgeGap);
      numberX0 = Math.ceil(
        Math.max(
          previousBoxRight !== null ? previousBoxRight + edgeGap : Number.NEGATIVE_INFINITY,
          box.x - maxNumberWidth,
          0,
        ),
      );
    }
    const regionY0 = Math.max(0, Math.floor(box.y - box.height * 0.25));
    const regionY1 = Math.min(sourceHeight, Math.ceil(box.y + box.height * 1.25));
    const previewPadding = Math.max(4, Math.round(box.height * 0.12));
    const previewBox: OcrBoundingBox = {
      x0: Math.max(0, Math.min(box.x, numberX0) - previewPadding),
      y0: Math.max(0, Math.min(box.y, regionY0) - previewPadding),
      x1: Math.min(sourceWidth, Math.max(box.x + box.width, numberX1) + previewPadding),
      y1: Math.min(sourceHeight, Math.max(box.y + box.height, regionY1) + previewPadding),
    };
    if (numberX1 - numberX0 < 6) {
      orderedItems.push({
        kind: 'discard',
        reason: 'number-area-too-small',
        symbolIcon,
        previewImage: cropRowPreviewDataUrl(workingCanvas, previewBox),
      });
      continue;
    }
    const cropCanvas = createNumberCropCanvas(
      workingData,
      sourceWidth,
      numberX0,
      regionY0,
      numberX1,
      regionY1,
      numberThreshold,
    );
    if (!cropCanvas) {
      orderedItems.push({
        kind: 'discard',
        reason: 'number-unreadable',
        symbolIcon,
        previewImage: cropRowPreviewDataUrl(workingCanvas, previewBox),
      });
      continue;
    }
    const cropIndex = crops.length;
    crops.push({ box, canvas: cropCanvas, sheetY0: 0, sheetY1: 0, symbolIcon, previewBox });
    orderedItems.push({ kind: 'crop', cropIndex });
  }
  if (crops.length === 0) {
    return {
      entries: [],
      discarded: orderedItems.flatMap((item) =>
        item.kind === 'discard'
          ? [
              {
                reason: item.reason,
                ...(item.symbolIcon ? { symbolIcon: item.symbolIcon } : {}),
                ...(item.previewImage ? { previewImage: item.previewImage } : {}),
              },
            ]
          : [],
      ),
    };
  }

  const scale = 1.5;
  const sheetPadding = 12;
  const rowGap = 20;
  const maxScaledWidth = crops.reduce((max, crop) => Math.max(max, crop.canvas.width * scale), 0);
  let cursor = sheetPadding;
  for (const crop of crops) {
    const scaledHeight = crop.canvas.height * scale;
    crop.sheetY0 = cursor;
    crop.sheetY1 = cursor + scaledHeight;
    cursor += scaledHeight + rowGap;
  }
  const sheet = document.createElement('canvas');
  sheet.width = Math.max(640, Math.ceil((maxScaledWidth + sheetPadding * 2) / 64) * 64);
  sheet.height = cursor + sheetPadding - rowGap + sheetPadding;
  const sheetContext = sheet.getContext('2d');
  if (!sheetContext) return { entries: [], discarded: [] };
  sheetContext.fillStyle = '#ffffff';
  sheetContext.fillRect(0, 0, sheet.width, sheet.height);
  sheetContext.imageSmoothingEnabled = false;
  for (const crop of crops) {
    const targetWidth = crop.canvas.width * scale;
    const targetHeight = crop.canvas.height * scale;
    sheetContext.drawImage(
      crop.canvas,
      0,
      0,
      crop.canvas.width,
      crop.canvas.height,
      sheetPadding,
      crop.sheetY0,
      targetWidth,
      targetHeight,
    );
  }

  const recognizeWithMode = async (pageSegmentationMode: string): Promise<KeyLegendOcrWord[][]> => {
    await worker.setParameters({
      tessedit_pageseg_mode: pageSegmentationMode,
      tessedit_char_whitelist: '0123456789+',
    });
    const result = await worker.recognize(sheet, {}, { blocks: true, text: false });
    const words = flattenOcrWords(result.data);
    const grouped: KeyLegendOcrWord[][] = crops.map(() => []);
    for (const word of words) {
      if (!word.text.trim()) continue;
      const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
      let bestIndex = -1;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let index = 0; index < crops.length; index += 1) {
        const crop = crops[index];
        if (!crop) continue;
        if (centerY < crop.sheetY0 - 8 || centerY > crop.sheetY1 + 8) continue;
        const distance = Math.abs(centerY - (crop.sheetY0 + crop.sheetY1) / 2);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = index;
        }
      }
      if (bestIndex >= 0) grouped[bestIndex]?.push(word);
    }
    return grouped;
  };
  const primaryWords = await recognizeWithMode('6');
  const alternateWords = await recognizeWithMode('11');

  const readNumbers = (
    cropWords: KeyLegendOcrWord[],
  ): { numbers: string[]; confidence?: number } => {
    const sortedWords = [...cropWords].sort(
      (left, right) => left.bbox.x0 - right.bbox.x0 || left.bbox.y0 - right.bbox.y0,
    );
    const numbers: string[] = [];
    for (const word of sortedWords) {
      for (const number of extractNumbersFromOcrText(word.text)) {
        if (!numbers.includes(number)) numbers.push(number);
      }
    }
    const confidences = sortedWords
      .map((word) => word.confidence)
      .filter(
        (value): value is number => value !== undefined && Number.isFinite(value) && value > 0,
      );
    const confidence =
      confidences.length > 0
        ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length / 100
        : undefined;
    return { numbers, confidence };
  };

  await worker.setParameters({
    tessedit_pageseg_mode: '13',
    tessedit_char_whitelist: '0123456789+',
  });
  const isZeroToSixCorrection = (from: string[], to: string[]): boolean => {
    if (from.length !== to.length || from.length === 0) return false;
    let changed = false;
    for (let index = 0; index < from.length; index += 1) {
      const source = from[index] ?? '';
      const target = to[index] ?? '';
      if (source.length !== target.length) return false;
      for (let digitIndex = 0; digitIndex < source.length; digitIndex += 1) {
        if (source[digitIndex] === target[digitIndex]) continue;
        if (source[digitIndex] === '0' && target[digitIndex] === '6') {
          changed = true;
          continue;
        }
        return false;
      }
    }
    return changed;
  };
  const singleReadings: Array<{ numbers: string[]; confidence?: number }> = [];
  for (const crop of crops) {
    const singleCanvas = document.createElement('canvas');
    singleCanvas.width = Math.max(1, Math.round(crop.canvas.width * scale));
    singleCanvas.height = Math.max(1, Math.round(crop.canvas.height * scale));
    const singleContext = singleCanvas.getContext('2d');
    if (!singleContext) {
      singleReadings.push({ numbers: [] });
      continue;
    }
    singleContext.fillStyle = '#ffffff';
    singleContext.fillRect(0, 0, singleCanvas.width, singleCanvas.height);
    singleContext.imageSmoothingEnabled = false;
    singleContext.drawImage(
      crop.canvas,
      0,
      0,
      crop.canvas.width,
      crop.canvas.height,
      0,
      0,
      singleCanvas.width,
      singleCanvas.height,
    );
    const result = await worker.recognize(singleCanvas, {}, { blocks: true, text: false });
    singleReadings.push(readNumbers(flattenOcrWords(result.data)));
  }

  const entries: ScannedKeyLegendEntry[] = [];
  const discarded: DiscardedKeyLegendEntry[] = [];
  for (const item of orderedItems) {
    if (item.kind === 'discard') {
      discarded.push({
        reason: item.reason,
        ...(item.symbolIcon ? { symbolIcon: item.symbolIcon } : {}),
        ...(item.previewImage ? { previewImage: item.previewImage } : {}),
      });
      continue;
    }
    const crop = crops[item.cropIndex];
    if (!crop) continue;
    const primary = readNumbers(primaryWords[item.cropIndex] ?? []);
    const alternate = readNumbers(alternateWords[item.cropIndex] ?? []);
    let chosen = primary;
    if (primary.numbers.length === 0) {
      chosen = alternate;
    } else if (alternate.numbers.length > 0) {
      const primaryText = primary.numbers.join('');
      const alternateText = alternate.numbers.join('');
      const primaryStartsWithZero = primary.numbers[0]?.startsWith('0') === true;
      const alternateStartsWithZero = alternate.numbers[0]?.startsWith('0') === true;
      const alternateIsLonger =
        alternateText.length > primaryText.length &&
        primary.numbers.every((number) =>
          alternate.numbers.some((candidate) => candidate.includes(number)),
        );
      if (
        primaryText !== alternateText &&
        ((primaryStartsWithZero && !alternateStartsWithZero) || alternateIsLonger)
      ) {
        chosen = alternate;
      }
    }
    const single = singleReadings[item.cropIndex];
    if (chosen.numbers.length === 0 && single && single.numbers.length > 0) {
      chosen = single;
    } else if (
      single &&
      single.numbers.length > 0 &&
      chosen.numbers.length > 0 &&
      isZeroToSixCorrection(chosen.numbers, single.numbers) &&
      (single.confidence ?? 0) > (chosen.confidence ?? 0)
    ) {
      chosen = single;
    }
    if (chosen.numbers.length === 0) {
      const previewImage = cropRowPreviewDataUrl(workingCanvas, crop.previewBox);
      discarded.push({
        reason: 'no-number-recognized',
        ...(crop.symbolIcon ? { symbolIcon: crop.symbolIcon } : {}),
        ...(previewImage ? { previewImage } : {}),
      });
      continue;
    }
    entries.push({
      number: chosen.numbers[0],
      number2: chosen.numbers[1],
      symbolIcon: crop.symbolIcon,
      ocrConfidence: chosen.confidence,
    });
  }
  return { entries, discarded };
}

export interface StackedKeyLegendReading {
  number?: string;
  number2?: string;
  count?: number;
  count2?: number;
  confidence?: number;
}

interface StackedKeyLegendLine {
  centerY: number;
  numbers: string[];
  confidence?: number;
}

export function parseStackedKeyLegendWords(
  words: readonly KeyLegendOcrWord[],
): StackedKeyLegendReading {
  const numericWords: KeyLegendOcrWord[] = [];
  for (const word of words) {
    if (!word.text.trim()) continue;
    if (extractNumbersFromOcrText(word.text).length === 0) continue;
    numericWords.push(word);
  }
  if (numericWords.length === 0) return {};

  const averageHeight = average(
    numericWords.map((word) => Math.max(1, word.bbox.y1 - word.bbox.y0)),
  );
  const tolerance = Math.max(4, averageHeight * 0.65);
  const sortedWords = [...numericWords].sort(
    (left, right) =>
      (left.bbox.y0 + left.bbox.y1) / 2 - (right.bbox.y0 + right.bbox.y1) / 2 ||
      left.bbox.x0 - right.bbox.x0,
  );
  const clusters: Array<{ words: KeyLegendOcrWord[]; centerY: number }> = [];
  for (const word of sortedWords) {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(centerY - last.centerY) <= tolerance) {
      last.words.push(word);
      last.centerY = average(last.words.map((entry) => (entry.bbox.y0 + entry.bbox.y1) / 2));
    } else {
      clusters.push({ words: [word], centerY });
    }
  }
  const lines: StackedKeyLegendLine[] = clusters
    .sort((left, right) => left.centerY - right.centerY)
    .map((cluster) => {
      const sorted = [...cluster.words].sort((left, right) => left.bbox.x0 - right.bbox.x0);
      const numbers: string[] = [];
      for (const word of sorted) {
        for (const part of word.text.split('+')) {
          for (const number of extractNumbersFromOcrText(part)) {
            numbers.push(number);
          }
        }
      }
      const confidences = sorted
        .map((word) => word.confidence)
        .filter(
          (value): value is number => value !== undefined && Number.isFinite(value) && value > 0,
        );
      return {
        centerY: cluster.centerY,
        numbers,
        ...(confidences.length > 0 ? { confidence: Math.min(1, average(confidences) / 100) } : {}),
      };
    })
    .filter((line) => line.numbers.length > 0);
  if (lines.length === 0) return {};

  const colorLine = lines[0];
  if (!colorLine) return {};
  const number = colorLine.numbers[0];
  if (!number) return {};
  const number2 = colorLine.numbers.slice(1).find((value) => value !== number);
  const countLine = lines[1];
  let count: number | undefined;
  let count2: number | undefined;
  if (countLine) {
    const countNumbers = countLine.numbers
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isInteger(value) && value >= 1 && value <= 20);
    if (countNumbers.length === countLine.numbers.length && countNumbers.length > 0) {
      count = countNumbers[0];
      if (countNumbers.length > 1) {
        const blendTotal = countNumbers.slice(1).reduce((sum, value) => sum + value, 0);
        if (blendTotal >= 1 && blendTotal <= 99) count2 = blendTotal;
      }
    }
  }
  const confidenceValues = [colorLine.confidence, countLine?.confidence].filter(
    (value): value is number => value !== undefined,
  );
  return {
    number,
    ...(number2 ? { number2 } : {}),
    ...(count !== undefined ? { count } : {}),
    ...(count2 !== undefined ? { count2 } : {}),
    ...(confidenceValues.length > 0 ? { confidence: average(confidenceValues) } : {}),
  };
}

interface StackedColumnCrop {
  canvas: HTMLCanvasElement;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hasCountBand: boolean;
  previewBox: OcrBoundingBox;
  symbolIcon?: string;
}

interface InkBand {
  top: number;
  bottom: number;
}

function findInkBands(
  mask: Uint8Array,
  width: number,
  height: number,
  x0: number,
  x1: number,
  yStart: number,
  yEnd: number,
  minInk: number,
  minHeight: number,
  mergeGap: number,
): InkBand[] {
  const bands: InkBand[] = [];
  let current: InkBand | null = null;
  let gap = 0;
  const from = Math.max(0, Math.floor(yStart));
  const to = Math.min(height - 1, Math.ceil(yEnd));
  for (let y = from; y <= to; y += 1) {
    let ink = 0;
    const rowOffset = y * width;
    for (let x = x0; x < x1; x += 1) {
      if (mask[rowOffset + x] === 1) ink += 1;
    }
    if (ink >= minInk) {
      if (current && gap <= mergeGap) {
        current.bottom = y;
      } else {
        if (current) bands.push(current);
        current = { top: y, bottom: y };
      }
      gap = 0;
    } else if (current) {
      gap += 1;
    }
  }
  if (current) bands.push(current);
  return bands.filter((band) => band.bottom - band.top + 1 >= minHeight);
}

function findNearestInkClusterX(
  mask: Uint8Array,
  width: number,
  height: number,
  y0: number,
  y1: number,
  xStart: number,
  xEnd: number,
  centerX: number,
  mergeGap: number,
): InkBand | null {
  const from = Math.max(0, Math.floor(xStart));
  const to = Math.min(width - 1, Math.ceil(xEnd));
  const top = Math.max(0, Math.floor(y0));
  const bottom = Math.min(height - 1, Math.ceil(y1));
  if (to < from || bottom < top) return null;
  const runs: InkBand[] = [];
  let runStart = -1;
  for (let x = from; x <= to + 1; x += 1) {
    let hasInk = false;
    if (x <= to) {
      for (let y = top; y <= bottom; y += 1) {
        if (mask[y * width + x] === 1) {
          hasInk = true;
          break;
        }
      }
    }
    if (hasInk) {
      if (runStart < 0) runStart = x;
    } else if (runStart >= 0) {
      runs.push({ top: runStart, bottom: x - 1 });
      runStart = -1;
    }
  }
  if (runs.length === 0) return null;
  const merged: InkBand[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && run.top - last.bottom - 1 <= mergeGap) {
      last.bottom = run.bottom;
    } else {
      merged.push({ ...run });
    }
  }
  let best = merged[0] ?? null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const cluster of merged) {
    const distance =
      centerX < cluster.top
        ? cluster.top - centerX
        : centerX > cluster.bottom
          ? centerX - cluster.bottom
          : 0;
    if (distance < bestDistance) {
      best = cluster;
      bestDistance = distance;
    }
  }
  return best;
}

function createScaledCropCanvas(
  canvas: HTMLCanvasElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  scaleX: number,
  scaleY: number = scaleX,
): HTMLCanvasElement {
  const sourceWidth = Math.max(1, x1 - x0);
  const sourceHeight = Math.max(1, y1 - y0);
  const target = document.createElement('canvas');
  target.width = Math.max(1, Math.round(sourceWidth * scaleX));
  target.height = Math.max(1, Math.round(sourceHeight * scaleY));
  const context = target.getContext('2d');
  if (!context) return target;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, target.width, target.height);
  context.imageSmoothingEnabled = true;
  context.drawImage(canvas, x0, y0, sourceWidth, sourceHeight, 0, 0, target.width, target.height);
  return target;
}

export function groupSymbolBoxesIntoRows(boxes: readonly SymbolBox[]): SymbolBox[][] {
  if (boxes.length === 0) return [];
  const averageHeight = average(boxes.map((box) => box.height));
  const maxGap = Math.max(4, averageHeight * 0.8);
  const sorted = [...boxes].sort(
    (left, right) => left.y + left.height / 2 - (right.y + right.height / 2) || left.x - right.x,
  );
  const rows: SymbolBox[][] = [];
  let previousCenterY = Number.NEGATIVE_INFINITY;
  for (const box of sorted) {
    const centerY = box.y + box.height / 2;
    if (rows.length === 0 || centerY - previousCenterY > maxGap) {
      rows.push([box]);
    } else {
      rows[rows.length - 1]?.push(box);
    }
    previousCenterY = centerY;
  }
  return rows.map((row) => row.sort((left, right) => left.x - right.x));
}

export function detectStackedSymbolBoxes(
  darkMask: Uint8Array,
  width: number,
  height: number,
): SymbolBox[] {
  if (width < 20 || height < 20) return [];
  const visited = new Uint8Array(width * height);
  const boxes: SymbolBox[] = [];
  const stack: number[] = [];
  const minDimension = Math.max(8, Math.round(Math.min(width, height) * 0.06));
  for (let start = 0; start < darkMask.length; start += 1) {
    if (darkMask[start] !== 1 || visited[start] === 1) continue;
    stack.length = 0;
    stack.push(start);
    visited[start] = 1;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;
    let count = 0;
    while (stack.length > 0) {
      const index = stack.pop() ?? 0;
      const y = Math.floor(index / width);
      const x = index - y * width;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const neighbor = ny * width + nx;
          if (darkMask[neighbor] === 1 && visited[neighbor] !== 1) {
            visited[neighbor] = 1;
            stack.push(neighbor);
          }
        }
      }
    }
    const boxWidth = maxX - minX + 1;
    const boxHeight = maxY - minY + 1;
    if (boxWidth < minDimension || boxHeight < minDimension) continue;
    const ratio = boxWidth / boxHeight;
    if (ratio < 0.72 || ratio > 1.38) continue;
    const density = count / (boxWidth * boxHeight);
    if (density < 0.27) continue;
    boxes.push({ x: minX, y: minY, width: boxWidth, height: boxHeight });
  }
  const outerBoxes = boxes.filter((box) => {
    const boxArea = box.width * box.height;
    for (const other of boxes) {
      if (other === box) continue;
      const otherArea = other.width * other.height;
      if (otherArea <= boxArea) continue;
      const overlapX = Math.max(
        0,
        Math.min(box.x + box.width, other.x + other.width) - Math.max(box.x, other.x),
      );
      const overlapY = Math.max(
        0,
        Math.min(box.y + box.height, other.y + other.height) - Math.max(box.y, other.y),
      );
      if ((overlapX * overlapY) / boxArea > 0.7) return false;
    }
    return true;
  });
  if (outerBoxes.length === 0) return [];
  const maxWidth = Math.max(...outerBoxes.map((box) => box.width));
  const maxHeight = Math.max(...outerBoxes.map((box) => box.height));
  return outerBoxes
    .filter((box) => box.width >= maxWidth * 0.6 && box.height >= maxHeight * 0.6)
    .sort((left, right) => left.y - right.y || left.x - right.x);
}

export function fillRowColumnGaps(rowBoxes: readonly SymbolBox[]): SymbolBox[] {
  const sorted = [...rowBoxes].sort((left, right) => left.x - right.x);
  if (sorted.length < 2) return sorted;
  const centers = sorted.map((box) => box.x + box.width / 2);
  const gaps: number[] = [];
  for (let index = 1; index < centers.length; index += 1) {
    gaps.push((centers[index] ?? 0) - (centers[index - 1] ?? 0));
  }
  const shortestGap = Math.min(...gaps);
  const pitch = Math.min(median(gaps), shortestGap * 1.25);
  if (pitch <= 0) return sorted;
  const filled: SymbolBox[] = [];
  for (let index = 0; index < sorted.length; index += 1) {
    const box = sorted[index];
    if (!box) continue;
    filled.push(box);
    const next = sorted[index + 1];
    if (!next) continue;
    const centerX = box.x + box.width / 2;
    const nextCenterX = next.x + next.width / 2;
    const gap = nextCenterX - centerX;
    const missingCount = Math.max(0, Math.round(gap / pitch) - 1);
    for (let missingIndex = 1; missingIndex <= missingCount; missingIndex += 1) {
      const t = missingIndex / (missingCount + 1);
      const width = Math.round(box.width + (next.width - box.width) * t);
      const height = Math.round(box.height + (next.height - box.height) * t);
      const center = centerX + gap * t;
      const y = Math.round(box.y + (next.y - box.y) * t);
      filled.push({
        x: Math.round(center - width / 2),
        y: Math.round(Math.max(0, y)),
        width,
        height,
      });
    }
  }
  return filled.sort((left, right) => left.x - right.x);
}

async function scanStackedSymbols(
  worker: TesseractWorkerLike,
  canvas: HTMLCanvasElement,
  darkMask: Uint8Array,
  boxes: readonly SymbolBox[],
): Promise<KeyLegendScanResult> {
  // The cached numeric worker may retain a page-segmentation mode from a
  // previous boxed scan; reset it before reading stacked columns.
  await worker.setParameters({
    tessedit_pageseg_mode: '6',
    tessedit_char_whitelist: '0123456789+',
  });
  const rows = groupSymbolBoxesIntoRows(boxes);
  const crops: StackedColumnCrop[] = [];
  const discarded: DiscardedKeyLegendEntry[] = [];
  const sourceWidth = canvas.width;
  const sourceHeight = canvas.height;

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const rawRowBoxes = rows[rowIndex] ?? [];
    if (rawRowBoxes.length === 0) continue;
    const rowBoxes = fillRowColumnGaps(rawRowBoxes);
    const centers = rowBoxes.map((box) => box.x + box.width / 2);
    const gaps: number[] = [];
    for (let index = 1; index < centers.length; index += 1) {
      gaps.push((centers[index] ?? 0) - (centers[index - 1] ?? 0));
    }
    const averageWidth = average(rowBoxes.map((box) => box.width));
    const averageHeight = average(rowBoxes.map((box) => box.height));
    const pitch = gaps.length > 0 ? median(gaps) : averageWidth * 1.8;
    const nextRowTop =
      rowIndex + 1 < rows.length
        ? Math.min(...(rows[rowIndex + 1] ?? []).map((box) => box.y))
        : Number.POSITIVE_INFINITY;
    const minInk = Math.max(1, Math.floor(Math.max(1, pitch) * 0.015));
    const minBandHeight = Math.max(2, Math.round(averageHeight * 0.12));
    const mergeGap = Math.max(1, Math.round(averageHeight * 0.06));

    for (let index = 0; index < rowBoxes.length; index += 1) {
      const box = rowBoxes[index];
      if (!box) continue;
      const centerX = box.x + box.width / 2;
      const left =
        index > 0 ? ((centers[index - 1] ?? centerX) + centerX) / 2 : centerX - pitch / 2;
      const right =
        index + 1 < rowBoxes.length
          ? (centerX + (centers[index + 1] ?? centerX)) / 2
          : centerX + pitch / 2;
      const x0 = Math.max(0, Math.floor(left));
      const x1 = Math.min(sourceWidth, Math.ceil(right));
      const searchTop = Math.min(
        sourceHeight - 1,
        Math.floor(box.y + box.height + averageHeight * 0.1),
      );
      const searchBottom = Math.min(
        sourceHeight - 1,
        Number.isFinite(nextRowTop)
          ? Math.floor(nextRowTop - averageHeight * 0.8)
          : sourceHeight - 1,
      );
      const bands = findInkBands(
        darkMask,
        sourceWidth,
        sourceHeight,
        x0,
        x1,
        searchTop,
        searchBottom,
        minInk,
        minBandHeight,
        mergeGap,
      );
      const colorBand = bands[bands.length - 2] ?? bands[bands.length - 1];
      const countBand = bands.length >= 2 ? bands[bands.length - 1] : undefined;
      if (!colorBand) {
        const padding = Math.max(3, Math.round(box.height * 0.12));
        const previewBox: OcrBoundingBox = {
          x0: Math.max(0, Math.min(box.x, x0) - padding),
          y0: Math.max(0, box.y - padding),
          x1: Math.min(sourceWidth, Math.max(box.x + box.width, x1) + padding),
          y1: Math.min(sourceHeight, searchBottom),
        };
        const inset = Math.max(2, Math.round(Math.min(box.width, box.height) * 0.12));
        const symbolIcon = cropToSquareIconDataUrl(canvas, {
          x0: box.x + inset,
          y0: box.y + inset,
          x1: box.x + box.width - inset,
          y1: box.y + box.height - inset,
        });
        const previewImage = cropRowPreviewDataUrl(canvas, previewBox);
        discarded.push({
          reason: 'number-area-too-small',
          ...(symbolIcon ? { symbolIcon } : {}),
          ...(previewImage ? { previewImage } : {}),
        });
        continue;
      }
      const bandBottom = (countBand ?? colorBand).bottom;
      const bandHeight = Math.max(
        colorBand.bottom - colorBand.top + 1,
        (countBand ?? colorBand).bottom - (countBand ?? colorBand).top + 1,
      );
      const paddingY = Math.max(2, Math.round(bandHeight * 0.28));
      const cropY0 = Math.max(0, Math.floor(colorBand.top - paddingY));
      const cropY1 = Math.min(sourceHeight, Math.ceil(bandBottom + paddingY));
      const clusterSearchPadding = Math.max(4, Math.round(Math.max(1, pitch) * 0.22));
      const textCluster = findNearestInkClusterX(
        darkMask,
        sourceWidth,
        sourceHeight,
        colorBand.top,
        bandBottom,
        Math.max(0, centerX - pitch * 0.5 - clusterSearchPadding),
        Math.min(sourceWidth - 1, centerX + pitch * 0.5 + clusterSearchPadding),
        centerX,
        Math.max(2, Math.round(Math.max(1, pitch) * 0.12)),
      );
      const horizontalPadding = Math.max(2, Math.round(box.height * 0.22));
      const cropX0 = Math.max(
        0,
        textCluster ? Math.floor(textCluster.top - horizontalPadding) : x0,
      );
      const cropX1 = Math.min(
        sourceWidth,
        textCluster ? Math.ceil(textCluster.bottom + 1 + horizontalPadding) : x1,
      );
      const previewPadding = Math.max(3, Math.round(box.height * 0.12));
      const previewBox: OcrBoundingBox = {
        x0: Math.max(0, Math.min(box.x, x0) - previewPadding),
        y0: Math.max(0, box.y - previewPadding),
        x1: Math.min(sourceWidth, Math.max(box.x + box.width, x1) + previewPadding),
        y1: Math.min(sourceHeight, cropY1 + previewPadding),
      };
      const inset = Math.max(2, Math.round(Math.min(box.width, box.height) * 0.12));
      const symbolIcon = cropToSquareIconDataUrl(canvas, {
        x0: box.x + inset,
        y0: box.y + inset,
        x1: box.x + box.width - inset,
        y1: box.y + box.height - inset,
      });
      if (cropX1 - cropX0 < 6 || cropY1 - cropY0 < 6) {
        const previewImage = cropRowPreviewDataUrl(canvas, previewBox);
        discarded.push({
          reason: 'number-area-too-small',
          ...(symbolIcon ? { symbolIcon } : {}),
          ...(previewImage ? { previewImage } : {}),
        });
        continue;
      }
      const cropCanvas = createScaledCropCanvas(canvas, cropX0, cropY0, cropX1, cropY1, 2.5, 2);
      crops.push({
        canvas: cropCanvas,
        x0: cropX0,
        y0: cropY0,
        x1: cropX1,
        y1: cropY1,
        hasCountBand: Boolean(countBand),
        previewBox,
        ...(symbolIcon ? { symbolIcon } : {}),
      });
    }
  }

  if (crops.length === 0) {
    return { entries: [], discarded: rows.length > 0 ? discarded : [] };
  }

  const recognizeReading = async (
    cropCanvas: HTMLCanvasElement,
  ): Promise<StackedKeyLegendReading> => {
    const result = await worker.recognize(cropCanvas, {}, { blocks: true, text: false });
    return parseStackedKeyLegendWords(flattenOcrWords(result.data));
  };

  const entries: ScannedKeyLegendEntry[] = [];
  for (const crop of crops) {
    let reading = await recognizeReading(crop.canvas);
    if (!reading.number || (crop.hasCountBand && reading.count === undefined)) {
      const fallbackCanvas = createScaledCropCanvas(
        canvas,
        crop.x0,
        crop.y0,
        crop.x1,
        crop.y1,
        2,
        2,
      );
      const fallbackReading = await recognizeReading(fallbackCanvas);
      if (
        fallbackReading.number &&
        (!reading.number ||
          (reading.count === undefined && fallbackReading.count !== undefined) ||
          ((fallbackReading.confidence ?? 0) > (reading.confidence ?? 0) &&
            reading.number === fallbackReading.number))
      ) {
        reading = fallbackReading;
      }
    }
    if (!reading.number) {
      const previewImage = cropRowPreviewDataUrl(canvas, crop.previewBox);
      discarded.push({
        reason: 'no-number-recognized',
        ...(crop.symbolIcon ? { symbolIcon: crop.symbolIcon } : {}),
        ...(previewImage ? { previewImage } : {}),
      });
      continue;
    }
    entries.push({
      number: reading.number,
      ...(reading.number2 ? { number2: reading.number2 } : {}),
      ...(reading.count !== undefined ? { count: reading.count } : {}),
      ...(reading.count2 !== undefined ? { count2: reading.count2 } : {}),
      ...(crop.symbolIcon ? { symbolIcon: crop.symbolIcon } : {}),
      ...(reading.confidence !== undefined ? { ocrConfidence: reading.confidence } : {}),
    });
  }
  return { entries, discarded };
}

export async function scanKeyLegendDetailed(
  imageUrl: string,
  region: NormalizedRegion,
  options: ScanKeyLegendOptions,
): Promise<KeyLegendScanResult> {
  const image = await loadImage(imageUrl);
  const rawWidth = image.naturalWidth || image.width;
  const rawHeight = image.naturalHeight || image.height;
  const rotation = options.rotation ?? 0;
  const { width: naturalWidth, height: naturalHeight } = getOrientedImageSize(
    rawWidth,
    rawHeight,
    rotation,
  );
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    throw new Error('Legende hat keine gültige Größe.');
  }
  const rawLeft = Math.round(region.x * naturalWidth);
  const rawTop = Math.round(region.y * naturalHeight);
  const rawRight = Math.round((region.x + region.width) * naturalWidth);
  const rawBottom = Math.round((region.y + region.height) * naturalHeight);
  const sourceX = Math.max(0, Math.min(naturalWidth - 1, rawLeft));
  const sourceY = Math.max(0, Math.min(naturalHeight - 1, rawTop));
  const sourceWidth = Math.max(1, Math.min(naturalWidth - sourceX, rawRight - sourceX));
  const sourceHeight = Math.max(1, Math.min(naturalHeight - sourceY, rawBottom - sourceY));
  if (sourceWidth < 12 || sourceHeight < 12) {
    throw new Error('Der gewählte Legendenbereich ist zu klein.');
  }

  let scale = 1;
  if (sourceWidth < 700) scale = Math.min(2.5, 700 / sourceWidth);
  else if (sourceWidth > 2200) scale = 2200 / sourceWidth;
  if (options.symbolSide === 'above') {
    scale = Math.max(scale, Math.min(2, 3200 / Math.max(1, sourceWidth)));
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas ist nicht verfügbar.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  drawOrientedImageRegion(context, image, rawWidth, rawHeight, rotation, {
    x: sourceX,
    y: sourceY,
    width: sourceWidth,
    height: sourceHeight,
  });

  const baseContext = canvas.getContext('2d', { willReadFrequently: true });
  if (!baseContext) throw new Error('Canvas ist nicht verfügbar.');
  const baseData = baseContext.getImageData(0, 0, canvas.width, canvas.height).data;
  const initialThreshold = computeOtsuThreshold(baseData);
  const baseMask = buildDarkMask(baseData, canvas.width, canvas.height, initialThreshold);
  const skewAngle = estimateSkewAngleDegrees(baseMask, canvas.width, canvas.height);
  const rotated = Math.abs(skewAngle) >= 0.5;
  const workingCanvas = rotated ? rotateCanvas(canvas, skewAngle) : canvas;
  let workingData = baseData;
  if (rotated) {
    const workingContext = workingCanvas.getContext('2d', { willReadFrequently: true });
    if (!workingContext) throw new Error('Canvas ist nicht verfügbar.');
    workingData = workingContext.getImageData(0, 0, workingCanvas.width, workingCanvas.height).data;
  }
  const darkThreshold = rotated ? computeOtsuThreshold(workingData) : initialThreshold;
  const boxThreshold = Math.max(45, Math.round(darkThreshold * 0.89));
  const boxMask = buildDarkMask(
    workingData,
    workingCanvas.width,
    workingCanvas.height,
    boxThreshold,
  );

  activeProgressHandler = options.onProgress ?? null;
  try {
    if (options.symbolSide === 'above') {
      const stackedBoxes = detectStackedSymbolBoxes(
        boxMask,
        workingCanvas.width,
        workingCanvas.height,
      );
      if (stackedBoxes.length === 0) return { entries: [], discarded: [] };
      const stackedWorker = await getOcrWorker('numeric');
      return await scanStackedSymbols(stackedWorker, workingCanvas, boxMask, stackedBoxes);
    }
    const symbolBoxes = detectSymbolBoxes(boxMask, workingCanvas.width, workingCanvas.height);
    let boxedResult: KeyLegendScanResult | null = null;
    if (symbolBoxes.length >= 4) {
      const numericWorker = await getOcrWorker('numeric');
      boxedResult = await scanBoxedSymbols(
        numericWorker,
        workingCanvas,
        workingData,
        darkThreshold,
        symbolBoxes,
        options.symbolSide,
      );
      if (boxedResult.entries.length >= Math.max(2, Math.ceil(symbolBoxes.length * 0.5))) {
        return boxedResult;
      }
    }

    const defaultWorker = await getOcrWorker('default');
    const darkMask = rotated
      ? buildDarkMask(workingData, workingCanvas.width, workingCanvas.height, darkThreshold)
      : baseMask;
    const ocrMask = removeTableLines(darkMask, workingCanvas.width, workingCanvas.height);
    const ocrCanvas = maskToCanvas(ocrMask, workingCanvas.width, workingCanvas.height);
    const result = await defaultWorker.recognize(ocrCanvas, {}, { blocks: true, text: false });
    const words = flattenOcrWords(result.data);
    const rows = parseKeyLegendRows(words, ocrCanvas.width, ocrCanvas.height, options.symbolSide);
    const entries: ScannedKeyLegendEntry[] = [];
    for (const row of rows) {
      const symbolIcon = extractSymbolIcon(workingCanvas, row, options.symbolSide, darkThreshold);
      entries.push({
        number: row.number,
        number2: row.number2,
        symbolIcon,
        ocrConfidence: row.confidence,
      });
    }
    if (entries.length === 0 && boxedResult) return boxedResult;
    return { entries, discarded: [] };
  } catch (error) {
    await resetOcrWorkers();
    throw error;
  } finally {
    activeProgressHandler = null;
  }
}
