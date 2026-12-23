import { normalizeFlossNumber } from '../../domain/project/model';

export interface NormalizedRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type KeyLegendSymbolSide = 'left' | 'right';

export interface ScanKeyLegendOptions {
  symbolSide: KeyLegendSymbolSide;
  onProgress?: (progress: number, status: string) => void;
}

export interface ScannedKeyLegendEntry {
  number?: string;
  number2?: string;
  symbolIcon?: string;
  ocrConfidence?: number;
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
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Legendenbild konnte nicht geladen werden.'));
    image.src = url;
  });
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
    image: HTMLCanvasElement,
    options?: Record<string, unknown>,
    output?: Record<string, boolean>,
  ) => Promise<{ data: TesseractPageLike }>;
  terminate: () => Promise<unknown>;
}

let ocrWorkerPromise: Promise<TesseractWorkerLike> | null = null;
let activeProgressHandler: ((progress: number, status: string) => void) | null = null;

async function getOcrWorker(): Promise<TesseractWorkerLike> {
  if (!ocrWorkerPromise) {
    const module = await import('tesseract.js');
    const createWorker = module.createWorker ?? module.default?.createWorker;
    const oem = module.OEM ?? module.default?.OEM;
    if (!createWorker) throw new Error('OCR-Bibliothek konnte nicht geladen werden.');
    ocrWorkerPromise = (
      createWorker('eng', oem?.LSTM_ONLY ?? 1, {
        logger: (message: { progress?: number; status?: string }) => {
          if (typeof message.progress === 'number') {
            activeProgressHandler?.(message.progress, message.status ?? '');
          }
        },
      }) as Promise<unknown>
    ).then((worker) => worker as TesseractWorkerLike);
  }
  return ocrWorkerPromise;
}

async function resetOcrWorker(): Promise<void> {
  const pending = ocrWorkerPromise;
  ocrWorkerPromise = null;
  if (!pending) return;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    // The failed worker is already unusable.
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

function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = (data[offset + 3] ?? 255) / 255;
    const red = (data[offset] ?? 255) * alpha + 255 * (1 - alpha);
    const green = (data[offset + 1] ?? 255) * alpha + 255 * (1 - alpha);
    const blue = (data[offset + 2] ?? 255) * alpha + 255 * (1 - alpha);
    const luminance = Math.round(0.299 * red + 0.587 * green + 0.114 * blue);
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
    const offset = index * 4;
    const alpha = (data[offset + 3] ?? 255) / 255;
    const red = (data[offset] ?? 255) * alpha + 255 * (1 - alpha);
    const green = (data[offset + 1] ?? 255) * alpha + 255 * (1 - alpha);
    const blue = (data[offset + 2] ?? 255) * alpha + 255 * (1 - alpha);
    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
    if (luminance < threshold) mask[index] = 1;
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

export async function scanKeyLegend(
  imageUrl: string,
  region: NormalizedRegion,
  options: ScanKeyLegendOptions,
): Promise<ScannedKeyLegendEntry[]> {
  const image = await loadImage(imageUrl);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    throw new Error('Legendenbild hat keine gültige Größe.');
  }
  const sourceX = Math.max(0, Math.min(naturalWidth, region.x * naturalWidth));
  const sourceY = Math.max(0, Math.min(naturalHeight, region.y * naturalHeight));
  const sourceWidth = Math.max(1, Math.min(naturalWidth - sourceX, region.width * naturalWidth));
  const sourceHeight = Math.max(
    1,
    Math.min(naturalHeight - sourceY, region.height * naturalHeight),
  );
  if (sourceWidth < 12 || sourceHeight < 12) {
    throw new Error('Der gewählte Legendenbereich ist zu klein.');
  }

  let scale = 1;
  if (sourceWidth < 700) scale = Math.min(2.5, 700 / sourceWidth);
  else if (sourceWidth > 1400) scale = 1400 / sourceWidth;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas ist nicht verfügbar.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.drawImage(
    image,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  const baseContext = canvas.getContext('2d', { willReadFrequently: true });
  if (!baseContext) throw new Error('Canvas ist nicht verfügbar.');
  const baseData = baseContext.getImageData(0, 0, canvas.width, canvas.height).data;
  const initialThreshold = computeOtsuThreshold(baseData);
  const baseMask = buildDarkMask(baseData, canvas.width, canvas.height, initialThreshold);
  const skewAngle = estimateSkewAngleDegrees(baseMask, canvas.width, canvas.height);
  const workingCanvas = Math.abs(skewAngle) >= 0.5 ? rotateCanvas(canvas, skewAngle) : canvas;
  const workingContext = workingCanvas.getContext('2d', { willReadFrequently: true });
  if (!workingContext) throw new Error('Canvas ist nicht verfügbar.');
  const workingData = workingContext.getImageData(
    0,
    0,
    workingCanvas.width,
    workingCanvas.height,
  ).data;
  const darkThreshold = computeOtsuThreshold(workingData);
  const darkMask = buildDarkMask(
    workingData,
    workingCanvas.width,
    workingCanvas.height,
    darkThreshold,
  );
  const ocrMask = removeTableLines(darkMask, workingCanvas.width, workingCanvas.height);
  const ocrCanvas = maskToCanvas(ocrMask, workingCanvas.width, workingCanvas.height);

  activeProgressHandler = options.onProgress ?? null;
  try {
    const worker = await getOcrWorker();
    const result = await worker.recognize(ocrCanvas, {}, { blocks: true, text: false });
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
    return entries;
  } catch (error) {
    await resetOcrWorker();
    throw error;
  } finally {
    activeProgressHandler = null;
  }
}
