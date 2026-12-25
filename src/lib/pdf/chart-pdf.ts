import type { ImageGrid } from '../../domain/gridding/model';
import {
  buildProjectPdfFileName,
  type ChartExportMode,
  getChartExportSummaries,
  groupFlossesForLegend,
  resolveChartExportMode,
  sortFlossesForLegend,
} from '../../domain/project/export';
import { getImageRotation, getOrientedImageSize } from '../../domain/project/image-rotation';
import {
  CELL_PART_CORNERS,
  CELL_PARTS,
  type CellPart,
  type Floss,
  formatFlossStrandCount,
  getFlossBrandLabel,
  getFlossIconText,
  getFlossNumberLabel,
  getStitchTypeLabel,
  gridCellBaseKey,
  gridCellKey,
  type Project,
  type ProjectImage,
} from '../../domain/project/model';
import { t } from '../i18n.svelte';
import { loadImageFromBlob, loadImageFromUrl } from '../image/image-loading';
import {
  getRectificationKey,
  getRectifiedSizeForGrid,
  renderRectifiedImageCached,
} from '../image/rectify';
import type { ProjectRepository } from '../storage/project-repository';
import { getStitchSymbolById } from '../symbols/stitch-symbols';
import { fitChartIntoArea, MIN_COMBINED_GRID_CELL_PT } from './layout';
import {
  buildPdfFromPages,
  compressPdfImageRgb,
  type PdfImagePage,
  type PdfPage,
  type PdfRasterImage,
  type PdfVectorPage,
} from './pdf-builder';
import { fitPdfText, measurePdfTextWidth, svgPathToPdf, VectorPageBuilder } from './vector-page';

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const LEGEND_DPI = 200;
const CHART_IMAGE_DPI = 200;
const GRID_DPI = 300;
const PAGE_MARGIN_PT = 30;
const LEGEND_PAGE_MARGIN_PT = 34;
const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
const INK = '#111111';
const GRID_LINE = '#9ca3af';
const GRID_DIAGONAL = '#6b7280';
const MAJOR_LINE = '#111827';
const MUTED_TEXT = '#4b5563';

export type ChartPdfMode = ChartExportMode;

export interface BuildChartPdfInput {
  project: Project;
  image: ProjectImage;
  grid: ImageGrid;
  repository: ProjectRepository;
}

export interface BuildProjectPdfInput {
  project: Project;
  repository: ProjectRepository;
  modes?: Readonly<Record<string, ChartExportMode>>;
}

export interface BuiltProjectPdf {
  bytes: Uint8Array;
  fileName: string;
  pageCount: number;
  chartPageCount: number;
  modes: Record<string, ChartPdfMode>;
}

interface PageCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  widthPt: number;
  heightPt: number;
}

interface CellAssignmentLookup {
  full: Map<string, Floss>;
  parts: Map<string, Floss>;
}

type RasterIconCache = Map<string, PdfRasterImage | null>;

function createPageCanvas(orientation: 'portrait' | 'landscape', dpi: number): PageCanvas {
  const widthPt = orientation === 'landscape' ? A4_HEIGHT_PT : A4_WIDTH_PT;
  const heightPt = orientation === 'landscape' ? A4_WIDTH_PT : A4_HEIGHT_PT;
  const pixelsPerPoint = dpi / 72;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthPt * pixelsPerPoint);
  canvas.height = Math.round(heightPt * pixelsPerPoint);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.setTransform(pixelsPerPoint, 0, 0, pixelsPerPoint, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPt, heightPt);
  return { canvas, ctx, widthPt, heightPt };
}

function rgbaPixelsToRgb(pixels: Uint8ClampedArray): Uint8Array {
  const rgb = new Uint8Array((pixels.length / 4) * 3);
  for (let index = 0, target = 0; index < pixels.length; index += 4, target += 3) {
    const alpha = pixels[index + 3] ?? 0;
    if (alpha === 255) {
      rgb[target] = pixels[index] ?? 0;
      rgb[target + 1] = pixels[index + 1] ?? 0;
      rgb[target + 2] = pixels[index + 2] ?? 0;
      continue;
    }
    const inverseAlpha = 255 - alpha;
    rgb[target] = Math.round(((pixels[index] ?? 0) * alpha + 255 * inverseAlpha) / 255);
    rgb[target + 1] = Math.round(((pixels[index + 1] ?? 0) * alpha + 255 * inverseAlpha) / 255);
    rgb[target + 2] = Math.round(((pixels[index + 2] ?? 0) * alpha + 255 * inverseAlpha) / 255);
  }
  return rgb;
}

function pageToPdfImage(page: PageCanvas): PdfImagePage {
  const { ctx, canvas, widthPt, heightPt } = page;
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return {
    imageWidth: canvas.width,
    imageHeight: canvas.height,
    compressedRgb: compressPdfImageRgb(rgbaPixelsToRgb(pixels)),
    pageWidth: widthPt,
    pageHeight: heightPt,
  };
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) {
    end -= 1;
  }
  return `${text.slice(0, end)}…`;
}

function naturalImageSize(image: HTMLImageElement): { width: number; height: number } {
  return {
    width: image.naturalWidth || image.width || 1,
    height: image.naturalHeight || image.height || 1,
  };
}

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const { width: imageWidth, height: imageHeight } = naturalImageSize(image);
  const scale = Math.min(width / imageWidth, height / imageHeight);
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const drawX = x + (width - drawWidth) / 2;
  const drawY = y + (height - drawHeight) / 2;
  ctx.drawImage(image, drawX, drawY, drawWidth, drawHeight);
}

async function loadFlossIconImages(
  flosses: readonly Floss[],
): Promise<Map<string, HTMLImageElement>> {
  const urls = [
    ...new Set(
      flosses.map((floss) => floss.symbolIcon).filter((url): url is string => Boolean(url)),
    ),
  ];
  const loaded = await Promise.all(
    urls.map(async (url) => {
      try {
        return [url, await loadImageFromUrl(url, 'Symbol icon could not be loaded.')] as const;
      } catch {
        return null;
      }
    }),
  );
  const images = new Map<string, HTMLImageElement>();
  for (const entry of loaded) {
    if (entry) images.set(entry[0], entry[1]);
  }
  return images;
}

const vectorPathCache = new Map<string, Path2D>();
const pdfPathCache = new Map<string, string | null>();

function getPdfSymbolPath(symbolId: string): string | null {
  if (pdfPathCache.has(symbolId)) return pdfPathCache.get(symbolId) ?? null;
  const symbol = getStitchSymbolById(symbolId);
  let path: string | null = null;
  if (symbol) {
    try {
      const parsed = svgPathToPdf(symbol.path);
      path = parsed && parsed.length > 0 ? parsed : null;
    } catch {
      path = null;
    }
  }
  pdfPathCache.set(symbolId, path);
  return path;
}

function getVectorPath(symbolId: string): Path2D | null {
  const cached = vectorPathCache.get(symbolId);
  if (cached) return cached;
  const symbol = getStitchSymbolById(symbolId);
  if (!symbol) return null;
  try {
    const path = new Path2D(symbol.path);
    vectorPathCache.set(symbolId, path);
    return path;
  } catch {
    return null;
  }
}

function drawFlossIcon(
  ctx: CanvasRenderingContext2D,
  floss: Floss,
  centerX: number,
  centerY: number,
  size: number,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
): void {
  const path = floss.symbolId ? getVectorPath(floss.symbolId) : null;
  if (path) {
    ctx.save();
    ctx.translate(centerX - size / 2, centerY - size / 2);
    ctx.scale(size / 64, size / 64);
    ctx.fillStyle = INK;
    ctx.fill(path, 'evenodd');
    ctx.restore();
    return;
  }
  if (floss.symbolColor) {
    const left = centerX - size / 2;
    const top = centerY - size / 2;
    ctx.save();
    ctx.fillStyle = floss.symbolColor;
    ctx.fillRect(left, top, size, size);
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(0.35, size * 0.035);
    ctx.strokeRect(left, top, size, size);
    ctx.restore();
    return;
  }
  const image = floss.symbolIcon ? iconImages.get(floss.symbolIcon) : undefined;
  if (image) {
    ctx.save();
    drawImageContain(ctx, image, centerX - size / 2, centerY - size / 2, size, size);
    ctx.restore();
    return;
  }

  const label = getFlossIconText(floss);
  let fontSize = Math.max(4, size * 0.62);
  const font = (candidate: number) => `700 ${candidate}px ${FONT_FAMILY}`;
  ctx.save();
  ctx.fillStyle = INK;
  ctx.font = font(fontSize);
  while (fontSize > 3 && ctx.measureText(label).width > size * 0.95) {
    fontSize -= 0.5;
    ctx.font = font(fontSize);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, centerX, centerY + fontSize * 0.04);
  ctx.restore();
}

function getRasterIconAsset(
  url: string,
  image: HTMLImageElement,
  cache: RasterIconCache,
): PdfRasterImage | null {
  if (cache.has(url)) return cache.get(url) ?? null;
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    cache.set(url, null);
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    cache.set(url, null);
    return null;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const rgb = rgbaPixelsToRgb(ctx.getImageData(0, 0, width, height).data);
  const asset: PdfRasterImage = {
    width,
    height,
    compressedRgb: compressPdfImageRgb(rgb),
  };
  cache.set(url, asset);
  return asset;
}

function drawFlossIconVector(
  page: VectorPageBuilder,
  floss: Floss,
  centerX: number,
  centerY: number,
  size: number,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): boolean {
  const pathOperations = floss.symbolId ? getPdfSymbolPath(floss.symbolId) : null;
  if (pathOperations) {
    page.fillSymbolPath(pathOperations, centerX, centerY, size, INK);
    return true;
  }
  if (floss.symbolColor) {
    const left = centerX - size / 2;
    const top = centerY - size / 2;
    page.fillRect(left, top, size, size, floss.symbolColor);
    page.strokeRect(left, top, size, size, INK, Math.max(0.35, size * 0.035));
    return true;
  }
  const iconUrl = floss.symbolIcon;
  const image = iconUrl ? iconImages.get(iconUrl) : undefined;
  if (iconUrl && image) {
    const asset = getRasterIconAsset(iconUrl, image, rasterIconCache);
    if (asset) {
      const name = page.addImage(iconUrl, asset);
      page.drawImageContain(
        name,
        asset.width,
        asset.height,
        centerX - size / 2,
        centerY - size / 2,
        size,
        size,
      );
      return true;
    }
  }

  const label = getFlossIconText(floss);
  let fontSize = Math.max(4, size * 0.62);
  while (fontSize > 3 && measurePdfTextWidth(label, fontSize, true) > size * 0.95) {
    fontSize -= 0.5;
  }
  return page.drawText(label, centerX, centerY + fontSize * 0.4, fontSize, {
    bold: true,
    color: INK,
    align: 'center',
  });
}

interface LegendMetrics {
  columns: number;
  columnGap: number;
  entryWidth: number;
  headingHeight: number;
  sectionGap: number;
  rowHeight: number;
  iconSize: number;
  headingFont: number;
  primaryFont: number;
  secondaryFont: number;
  totalHeight: number;
}

const LEGEND_CONTENT_TOP_OFFSET = 62;
const EMPTY_LEGEND_HEIGHT = 20;
const COMBINED_LEGEND_CHART_GAP = 14;

function computeLegendMetrics(
  groups: ReturnType<typeof groupFlossesForLegend>,
  contentWidth: number,
  maxHeight?: number,
): LegendMetrics {
  const columns = 4;
  const columnGap = 8;
  const baseHeadingHeight = 15;
  const baseSectionGap = 8;
  const baseRowHeight = 30;
  const totalRows = groups.reduce(
    (sum, group) => sum + Math.ceil(group.flosses.length / columns),
    0,
  );
  const baseHeight =
    groups.length * baseHeadingHeight +
    Math.max(0, groups.length - 1) * baseSectionGap +
    totalRows * baseRowHeight;
  const fitScale = maxHeight === undefined ? 1 : Math.min(1, maxHeight / Math.max(1, baseHeight));
  const headingHeight = baseHeadingHeight * fitScale;
  const sectionGap = baseSectionGap * fitScale;
  const rowHeight = baseRowHeight * fitScale;
  return {
    columns,
    columnGap,
    entryWidth: (contentWidth - (columns - 1) * columnGap) / columns,
    headingHeight,
    sectionGap,
    rowHeight,
    iconSize: Math.max(6, Math.min(22, rowHeight * 0.68)),
    headingFont: Math.max(5, Math.min(9, headingHeight * 0.58)),
    primaryFont: Math.max(4.5, Math.min(9, rowHeight * 0.32)),
    secondaryFont: Math.max(4, Math.min(7.5, rowHeight * 0.25)),
    totalHeight: baseHeight * fitScale,
  };
}

function drawLegendHeader(
  ctx: CanvasRenderingContext2D,
  projectName: string,
  widthPt: number,
  margin: number,
): void {
  const contentWidth = widthPt - margin * 2;
  ctx.fillStyle = MUTED_TEXT;
  ctx.font = `600 9px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(fitText(ctx, projectName, contentWidth), margin, margin + 9);

  ctx.fillStyle = INK;
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText(t('Legende'), margin, margin + 38);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(margin, margin + 48);
  ctx.lineTo(widthPt - margin, margin + 48);
  ctx.stroke();
}

function drawLegendBody(
  ctx: CanvasRenderingContext2D,
  groups: ReturnType<typeof groupFlossesForLegend>,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  margin: number,
  startY: number,
  metrics: LegendMetrics,
): number {
  if (groups.length === 0) {
    ctx.fillStyle = MUTED_TEXT;
    ctx.font = `400 11px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(t('Noch kein Garn.'), margin, startY + 11);
    return EMPTY_LEGEND_HEIGHT;
  }

  let y = startY;
  for (const [groupIndex, group] of groups.entries()) {
    if (groupIndex > 0) y += metrics.sectionGap;

    ctx.fillStyle = INK;
    ctx.font = `700 ${metrics.headingFont}px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(getStitchTypeLabel(group.stitchType), margin, y + metrics.headingHeight * 0.68);

    ctx.strokeStyle = GRID_LINE;
    ctx.lineWidth = Math.max(0.35, 0.6 * (metrics.headingHeight / 15));
    ctx.beginPath();
    ctx.moveTo(margin, y + metrics.headingHeight - 1.5);
    ctx.lineTo(
      margin + metrics.columns * metrics.entryWidth + (metrics.columns - 1) * metrics.columnGap,
      y + metrics.headingHeight - 1.5,
    );
    ctx.stroke();
    y += metrics.headingHeight;

    for (const [index, floss] of group.flosses.entries()) {
      const column = index % metrics.columns;
      const row = Math.floor(index / metrics.columns);
      const x = margin + column * (metrics.entryWidth + metrics.columnGap);
      const entryY = y + row * metrics.rowHeight;
      const iconY = entryY + (metrics.rowHeight - metrics.iconSize) / 2;

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = GRID_LINE;
      ctx.lineWidth = 0.5;
      ctx.fillRect(x, iconY, metrics.iconSize, metrics.iconSize);
      ctx.strokeRect(x, iconY, metrics.iconSize, metrics.iconSize);
      drawFlossIcon(
        ctx,
        floss,
        x + metrics.iconSize / 2,
        iconY + metrics.iconSize / 2,
        metrics.iconSize * 0.78,
        iconImages,
      );

      const textX = x + metrics.iconSize + 5;
      const textWidth = Math.max(10, x + metrics.entryWidth - textX);
      const numberLabel = getFlossNumberLabel(floss) || '—';

      ctx.fillStyle = INK;
      ctx.font = `600 ${metrics.primaryFont}px ${FONT_FAMILY}`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(fitText(ctx, numberLabel, textWidth), textX, entryY + metrics.rowHeight * 0.43);

      ctx.fillStyle = MUTED_TEXT;
      ctx.font = `400 ${metrics.secondaryFont}px ${FONT_FAMILY}`;
      ctx.fillText(
        fitText(
          ctx,
          `${getFlossBrandLabel(floss.brand)} · ${formatFlossStrandCount(floss.count)}`,
          textWidth,
        ),
        textX,
        entryY + metrics.rowHeight * 0.76,
      );
    }
    y += Math.ceil(group.flosses.length / metrics.columns) * metrics.rowHeight;
  }
  return y - startY;
}

function drawLegendHeaderVector(
  page: VectorPageBuilder,
  projectName: string,
  widthPt: number,
  margin: number,
): boolean {
  const contentWidth = widthPt - margin * 2;
  if (
    !page.drawText(fitPdfText(projectName, contentWidth, 9, true), margin, margin + 9, 9, {
      bold: true,
      color: MUTED_TEXT,
    })
  ) {
    return false;
  }
  if (
    !page.drawText(t('Legende'), margin, margin + 38, 22, {
      bold: true,
      color: INK,
    })
  ) {
    return false;
  }
  page.line(margin, margin + 48, widthPt - margin, margin + 48, INK, 0.9);
  return true;
}

function drawLegendBodyVector(
  page: VectorPageBuilder,
  groups: ReturnType<typeof groupFlossesForLegend>,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
  margin: number,
  startY: number,
  metrics: LegendMetrics,
  contentWidth: number,
): boolean {
  if (groups.length === 0) {
    return page.drawText(t('Noch kein Garn.'), margin, startY + 11, 11, {
      color: MUTED_TEXT,
    });
  }

  let y = startY;
  for (const [groupIndex, group] of groups.entries()) {
    if (groupIndex > 0) y += metrics.sectionGap;

    if (
      !page.drawText(
        fitPdfText(getStitchTypeLabel(group.stitchType), contentWidth, metrics.headingFont, true),
        margin,
        y + metrics.headingHeight * 0.68,
        metrics.headingFont,
        { bold: true, color: INK },
      )
    ) {
      return false;
    }

    page.line(
      margin,
      y + metrics.headingHeight - 1.5,
      margin + contentWidth,
      y + metrics.headingHeight - 1.5,
      GRID_LINE,
      Math.max(0.35, 0.6 * (metrics.headingHeight / 15)),
    );
    y += metrics.headingHeight;

    for (const [index, floss] of group.flosses.entries()) {
      const column = index % metrics.columns;
      const row = Math.floor(index / metrics.columns);
      const x = margin + column * (metrics.entryWidth + metrics.columnGap);
      const entryY = y + row * metrics.rowHeight;
      const iconY = entryY + (metrics.rowHeight - metrics.iconSize) / 2;

      page.fillRect(x, iconY, metrics.iconSize, metrics.iconSize, '#ffffff');
      page.strokeRect(x, iconY, metrics.iconSize, metrics.iconSize, GRID_LINE, 0.5);
      if (
        !drawFlossIconVector(
          page,
          floss,
          x + metrics.iconSize / 2,
          iconY + metrics.iconSize / 2,
          metrics.iconSize * 0.78,
          iconImages,
          rasterIconCache,
        )
      ) {
        return false;
      }

      const textX = x + metrics.iconSize + 5;
      const textWidth = Math.max(10, x + metrics.entryWidth - textX);
      const numberLabel = getFlossNumberLabel(floss) || '—';
      if (
        !page.drawText(
          fitPdfText(numberLabel, textWidth, metrics.primaryFont, true),
          textX,
          entryY + metrics.rowHeight * 0.43,
          metrics.primaryFont,
          { bold: true, color: INK },
        )
      ) {
        return false;
      }

      const secondary = `${getFlossBrandLabel(floss.brand)} · ${formatFlossStrandCount(floss.count)}`;
      if (
        !page.drawText(
          fitPdfText(secondary, textWidth, metrics.secondaryFont, false),
          textX,
          entryY + metrics.rowHeight * 0.76,
          metrics.secondaryFont,
          { color: MUTED_TEXT },
        )
      ) {
        return false;
      }
    }
    y += Math.ceil(group.flosses.length / metrics.columns) * metrics.rowHeight;
  }
  return true;
}

function renderLegendVectorPage(
  projectName: string,
  flosses: readonly Floss[],
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): PdfVectorPage | null {
  const margin = LEGEND_PAGE_MARGIN_PT;
  const contentWidth = A4_WIDTH_PT - margin * 2;
  const contentTop = margin + LEGEND_CONTENT_TOP_OFFSET;
  const contentBottom = A4_HEIGHT_PT - margin;
  const groups = groupFlossesForLegend(flosses);
  const metrics = computeLegendMetrics(groups, contentWidth, contentBottom - contentTop);
  const page = new VectorPageBuilder(A4_WIDTH_PT, A4_HEIGHT_PT);
  if (!drawLegendHeaderVector(page, projectName, A4_WIDTH_PT, margin)) return null;
  if (
    !drawLegendBodyVector(
      page,
      groups,
      iconImages,
      rasterIconCache,
      margin,
      contentTop,
      metrics,
      contentWidth,
    )
  ) {
    return null;
  }
  return page.build();
}

function renderLegendPage(
  projectName: string,
  flosses: readonly Floss[],
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): PdfPage {
  const vectorPage = renderLegendVectorPage(projectName, flosses, iconImages, rasterIconCache);
  if (vectorPage) return vectorPage;
  const page = createPageCanvas('portrait', LEGEND_DPI);
  const { ctx, widthPt, heightPt } = page;
  const margin = LEGEND_PAGE_MARGIN_PT;
  const contentWidth = widthPt - margin * 2;
  const contentTop = margin + LEGEND_CONTENT_TOP_OFFSET;
  const contentBottom = heightPt - margin;
  const groups = groupFlossesForLegend(flosses);
  const metrics = computeLegendMetrics(groups, contentWidth, contentBottom - contentTop);

  drawLegendHeader(ctx, projectName, widthPt, margin);
  drawLegendBody(ctx, groups, iconImages, margin, contentTop, metrics);
  return pageToPdfImage(page);
}

async function loadRectifiedImage(input: BuildChartPdfInput): Promise<HTMLImageElement> {
  const { image, grid, repository } = input;
  const rotation = getImageRotation(image);
  const key = getRectificationKey(grid, rotation);
  let rectifiedBlob: Blob | undefined;
  try {
    const stored = await repository.getRectifiedImage(image.id);
    if (stored && stored.gridKey === key) rectifiedBlob = stored.blob;
  } catch (error) {
    console.error('Failed to read cached rectified image for PDF', image.id, error);
  }
  if (!rectifiedBlob) {
    const sourceBlob = await repository.getImageBlob(image.id);
    if (!sourceBlob) {
      throw new Error(`Bilddatei für „${image.fileName}“ wurde nicht gefunden.`);
    }
    const rendered = await renderRectifiedImageCached(sourceBlob, grid, rotation);
    rectifiedBlob = rendered.blob;
    void repository
      .putRectifiedImage({ imageId: image.id, gridKey: key, blob: rendered.blob })
      .catch((error) => {
        console.error('Failed to cache rectified image for PDF', image.id, error);
      });
  }
  return loadImageFromBlob(rectifiedBlob, 'Begradigtes Bild konnte nicht geladen werden.');
}

function drawRectifiedChart(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  drawImageContain(ctx, image, x, y, width, height);
}

function renderRectifiedChartPage(image: HTMLImageElement): PdfImagePage {
  const { width, height } = naturalImageSize(image);
  const aspect = width / height;
  const page = createPageCanvas(aspect >= 1 ? 'landscape' : 'portrait', CHART_IMAGE_DPI);
  const { ctx, widthPt, heightPt } = page;
  const margin = PAGE_MARGIN_PT;
  drawRectifiedChart(ctx, image, margin, margin, widthPt - margin * 2, heightPt - margin * 2);
  return pageToPdfImage(page);
}

function buildCellAssignmentLookup(
  project: Project,
  imageId: string,
  grid: ImageGrid,
): CellAssignmentLookup {
  const flosses = new Map(project.flosses.map((floss) => [floss.id, floss]));
  const full = new Map<string, Floss>();
  const parts = new Map<string, Floss>();
  for (const assignment of project.assignments) {
    if (assignment.imageId !== imageId) continue;
    const floss = flosses.get(assignment.flossId);
    if (!floss) continue;
    for (const cell of assignment.cells) {
      if (cell.row < 0 || cell.column < 0 || cell.row >= grid.rows || cell.column >= grid.columns) {
        continue;
      }
      if (cell.part) {
        parts.set(gridCellKey(cell), floss);
      } else {
        full.set(gridCellBaseKey(cell), floss);
      }
    }
  }
  return { full, parts };
}

function drawSplitPart(
  ctx: CanvasRenderingContext2D,
  part: CellPart,
  floss: Floss,
  cellX: number,
  cellY: number,
  cellWidth: number,
  cellHeight: number,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
): void {
  const corners = CELL_PART_CORNERS[part].map(
    ([x, y]) => [cellX + x * cellWidth, cellY + y * cellHeight] as const,
  );
  if (corners.length === 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(corners[0]?.[0] ?? cellX, corners[0]?.[1] ?? cellY);
  for (const corner of corners.slice(1)) ctx.lineTo(corner[0], corner[1]);
  ctx.closePath();
  ctx.clip();

  const centerX = corners.reduce((sum, corner) => sum + corner[0], 0) / corners.length;
  const centerY = corners.reduce((sum, corner) => sum + corner[1], 0) / corners.length;
  const iconSize = Math.min(cellWidth, cellHeight) * 0.42;
  drawFlossIcon(ctx, floss, centerX, centerY, iconSize, iconImages);
  ctx.restore();
}

function getGeneratedGridAspect(input: BuildChartPdfInput): number {
  const { image, grid } = input;
  const oriented = getOrientedImageSize(image.width, image.height, getImageRotation(image));
  const rectifiedSize = getRectifiedSizeForGrid(grid, oriented.width, oriented.height);
  return rectifiedSize
    ? rectifiedSize.width / Math.max(1, rectifiedSize.height)
    : grid.columns / Math.max(1, grid.rows);
}

function drawGeneratedGrid(
  ctx: CanvasRenderingContext2D,
  input: BuildChartPdfInput,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  gridX: number,
  gridY: number,
  gridWidth: number,
  gridHeight: number,
): void {
  const { project, image, grid } = input;
  const cellWidth = gridWidth / grid.columns;
  const cellHeight = gridHeight / grid.rows;
  const minCell = Math.min(cellWidth, cellHeight);
  const lookup = buildCellAssignmentLookup(project, image.id, grid);

  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      const cellX = gridX + column * cellWidth;
      const cellY = gridY + row * cellHeight;
      const baseKey = `${row}:${column}`;
      const fullFloss = lookup.full.get(baseKey);
      if (fullFloss) {
        drawFlossIcon(
          ctx,
          fullFloss,
          cellX + cellWidth / 2,
          cellY + cellHeight / 2,
          minCell * 0.66,
          iconImages,
        );
        continue;
      }
      for (const part of CELL_PARTS) {
        const floss = lookup.parts.get(`${baseKey}:${part}`);
        if (!floss) continue;
        drawSplitPart(ctx, part, floss, cellX, cellY, cellWidth, cellHeight, iconImages);
      }
    }
  }

  const thinLine = Math.max(0.22, Math.min(0.5, minCell * 0.035));
  const majorLine = Math.max(0.55, Math.min(1.3, minCell * 0.085));

  // Draw split-cell diagonals on top of the clipped symbols so halves stay distinct.
  ctx.strokeStyle = GRID_DIAGONAL;
  ctx.lineWidth = thinLine;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      const baseKey = `${row}:${column}`;
      if (lookup.full.has(baseKey)) continue;
      const hasBackslash =
        lookup.parts.has(`${baseKey}:topRight`) || lookup.parts.has(`${baseKey}:bottomLeft`);
      const hasSlash =
        lookup.parts.has(`${baseKey}:topLeft`) || lookup.parts.has(`${baseKey}:bottomRight`);
      const x0 = gridX + column * cellWidth;
      const y0 = gridY + row * cellHeight;
      if (hasBackslash) {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + cellWidth, y0 + cellHeight);
        ctx.stroke();
      }
      if (hasSlash) {
        ctx.beginPath();
        ctx.moveTo(x0 + cellWidth, y0);
        ctx.lineTo(x0, y0 + cellHeight);
        ctx.stroke();
      }
    }
  }

  const verticalMajor = new Set(grid.verticalMajorIndexes);
  for (let column = 0; column <= grid.columns; column += 1) {
    const isMajor = column === 0 || column === grid.columns || verticalMajor.has(column);
    ctx.strokeStyle = isMajor ? MAJOR_LINE : GRID_LINE;
    ctx.lineWidth = isMajor ? majorLine : thinLine;
    ctx.beginPath();
    ctx.moveTo(gridX + column * cellWidth, gridY);
    ctx.lineTo(gridX + column * cellWidth, gridY + gridHeight);
    ctx.stroke();
  }

  const horizontalMajor = new Set(grid.horizontalMajorIndexes);
  for (let row = 0; row <= grid.rows; row += 1) {
    const isMajor = row === 0 || row === grid.rows || horizontalMajor.has(row);
    ctx.strokeStyle = isMajor ? MAJOR_LINE : GRID_LINE;
    ctx.lineWidth = isMajor ? majorLine : thinLine;
    ctx.beginPath();
    ctx.moveTo(gridX, gridY + row * cellHeight);
    ctx.lineTo(gridX + gridWidth, gridY + row * cellHeight);
    ctx.stroke();
  }
}

function drawSplitPartVector(
  page: VectorPageBuilder,
  part: CellPart,
  floss: Floss,
  cellX: number,
  cellY: number,
  cellWidth: number,
  cellHeight: number,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): boolean {
  const corners = CELL_PART_CORNERS[part].map(
    ([x, y]) => [cellX + x * cellWidth, cellY + y * cellHeight] as const,
  );
  if (corners.length === 0) return true;
  page.save();
  page.clipPolygon(corners);
  const centerX = corners.reduce((sum, corner) => sum + corner[0], 0) / corners.length;
  const centerY = corners.reduce((sum, corner) => sum + corner[1], 0) / corners.length;
  const iconSize = Math.min(cellWidth, cellHeight) * 0.42;
  const result = drawFlossIconVector(
    page,
    floss,
    centerX,
    centerY,
    iconSize,
    iconImages,
    rasterIconCache,
  );
  page.restore();
  return result;
}

function drawGeneratedGridVector(
  page: VectorPageBuilder,
  input: BuildChartPdfInput,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
  gridX: number,
  gridY: number,
  gridWidth: number,
  gridHeight: number,
): boolean {
  const { project, image, grid } = input;
  const cellWidth = gridWidth / grid.columns;
  const cellHeight = gridHeight / grid.rows;
  const minCell = Math.min(cellWidth, cellHeight);
  const lookup = buildCellAssignmentLookup(project, image.id, grid);

  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      const cellX = gridX + column * cellWidth;
      const cellY = gridY + row * cellHeight;
      const baseKey = `${row}:${column}`;
      const fullFloss = lookup.full.get(baseKey);
      if (fullFloss) {
        if (
          !drawFlossIconVector(
            page,
            fullFloss,
            cellX + cellWidth / 2,
            cellY + cellHeight / 2,
            minCell * 0.66,
            iconImages,
            rasterIconCache,
          )
        ) {
          return false;
        }
        continue;
      }
      for (const part of CELL_PARTS) {
        const floss = lookup.parts.get(`${baseKey}:${part}`);
        if (!floss) continue;
        if (
          !drawSplitPartVector(
            page,
            part,
            floss,
            cellX,
            cellY,
            cellWidth,
            cellHeight,
            iconImages,
            rasterIconCache,
          )
        ) {
          return false;
        }
      }
    }
  }

  const thinLine = Math.max(0.22, Math.min(0.5, minCell * 0.035));
  const majorLine = Math.max(0.55, Math.min(1.3, minCell * 0.085));

  for (let row = 0; row < grid.rows; row += 1) {
    for (let column = 0; column < grid.columns; column += 1) {
      const baseKey = `${row}:${column}`;
      if (lookup.full.has(baseKey)) continue;
      const hasBackslash =
        lookup.parts.has(`${baseKey}:topRight`) || lookup.parts.has(`${baseKey}:bottomLeft`);
      const hasSlash =
        lookup.parts.has(`${baseKey}:topLeft`) || lookup.parts.has(`${baseKey}:bottomRight`);
      const x0 = gridX + column * cellWidth;
      const y0 = gridY + row * cellHeight;
      if (hasBackslash) {
        page.line(x0, y0, x0 + cellWidth, y0 + cellHeight, GRID_DIAGONAL, thinLine);
      }
      if (hasSlash) {
        page.line(x0 + cellWidth, y0, x0, y0 + cellHeight, GRID_DIAGONAL, thinLine);
      }
    }
  }

  const verticalMajor = new Set(grid.verticalMajorIndexes);
  for (let column = 0; column <= grid.columns; column += 1) {
    const isMajor = column === 0 || column === grid.columns || verticalMajor.has(column);
    page.line(
      gridX + column * cellWidth,
      gridY,
      gridX + column * cellWidth,
      gridY + gridHeight,
      isMajor ? MAJOR_LINE : GRID_LINE,
      isMajor ? majorLine : thinLine,
    );
  }

  const horizontalMajor = new Set(grid.horizontalMajorIndexes);
  for (let row = 0; row <= grid.rows; row += 1) {
    const isMajor = row === 0 || row === grid.rows || horizontalMajor.has(row);
    page.line(
      gridX,
      gridY + row * cellHeight,
      gridX + gridWidth,
      gridY + row * cellHeight,
      isMajor ? MAJOR_LINE : GRID_LINE,
      isMajor ? majorLine : thinLine,
    );
  }
  return true;
}

function renderGeneratedGridVectorPage(
  input: BuildChartPdfInput,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): PdfVectorPage | null {
  const { grid } = input;
  const aspect = getGeneratedGridAspect(input);
  const pageWidth = aspect >= 1 ? A4_HEIGHT_PT : A4_WIDTH_PT;
  const pageHeight = aspect >= 1 ? A4_WIDTH_PT : A4_HEIGHT_PT;
  const margin = PAGE_MARGIN_PT;
  const availableWidth = pageWidth - margin * 2;
  const availableHeight = pageHeight - margin * 2;
  const fit = fitChartIntoArea(aspect, availableWidth, availableHeight, grid.columns, grid.rows);
  const page = new VectorPageBuilder(pageWidth, pageHeight);
  if (!fit) return page.build();
  const gridX = margin + (availableWidth - fit.width) / 2;
  const gridY = margin + (availableHeight - fit.height) / 2;
  if (
    !drawGeneratedGridVector(
      page,
      input,
      iconImages,
      rasterIconCache,
      gridX,
      gridY,
      fit.width,
      fit.height,
    )
  ) {
    return null;
  }
  return page.build();
}

function renderGeneratedGridRasterPage(
  input: BuildChartPdfInput,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
): PdfImagePage {
  const { grid } = input;
  const aspect = getGeneratedGridAspect(input);
  const page = createPageCanvas(aspect >= 1 ? 'landscape' : 'portrait', GRID_DPI);
  const { ctx, widthPt, heightPt } = page;
  const margin = PAGE_MARGIN_PT;
  const availableWidth = widthPt - margin * 2;
  const availableHeight = heightPt - margin * 2;
  const fit = fitChartIntoArea(aspect, availableWidth, availableHeight, grid.columns, grid.rows);
  if (!fit) return pageToPdfImage(page);
  const gridX = margin + (availableWidth - fit.width) / 2;
  const gridY = margin + (availableHeight - fit.height) / 2;
  drawGeneratedGrid(ctx, input, iconImages, gridX, gridY, fit.width, fit.height);
  return pageToPdfImage(page);
}

function renderGeneratedGridPage(
  input: BuildChartPdfInput,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): PdfPage {
  const vectorPage = renderGeneratedGridVectorPage(input, iconImages, rasterIconCache);
  if (vectorPage) return vectorPage;
  return renderGeneratedGridRasterPage(input, iconImages);
}

type PreparedChartPage =
  | { kind: 'grid'; input: BuildChartPdfInput; aspect: number }
  | { kind: 'image'; input: BuildChartPdfInput; image: HTMLImageElement; aspect: number };

async function prepareChartPage(
  input: BuildChartPdfInput,
  mode: ChartPdfMode,
): Promise<PreparedChartPage> {
  if (mode === 'grid') {
    return { kind: 'grid', input, aspect: getGeneratedGridAspect(input) };
  }
  const image = await loadRectifiedImage(input);
  const size = naturalImageSize(image);
  return { kind: 'image', input, image, aspect: size.width / Math.max(1, size.height) };
}

function renderPreparedChartPage(
  prepared: PreparedChartPage,
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
): PdfPage {
  if (prepared.kind === 'grid') {
    return renderGeneratedGridPage(prepared.input, iconImages, rasterIconCache);
  }
  return renderRectifiedChartPage(prepared.image);
}

interface CombinedPageCandidate {
  orientation: 'portrait' | 'landscape';
  contentWidth: number;
  metrics: LegendMetrics;
  legendHeight: number;
  chartTop: number;
  areaHeight: number;
  fit: NonNullable<ReturnType<typeof fitChartIntoArea>>;
}

function renderCombinedLegendChartPage(
  projectName: string,
  flosses: readonly Floss[],
  iconImages: ReadonlyMap<string, HTMLImageElement>,
  rasterIconCache: RasterIconCache,
  prepared: PreparedChartPage,
  columns: number,
  rows: number,
): PdfPage | null {
  const groups = groupFlossesForLegend(flosses);
  const margin = LEGEND_PAGE_MARGIN_PT;
  const contentTop = margin + LEGEND_CONTENT_TOP_OFFSET;
  const candidates: CombinedPageCandidate[] = [];

  for (const orientation of ['portrait', 'landscape'] as const) {
    const pageWidth = orientation === 'landscape' ? A4_HEIGHT_PT : A4_WIDTH_PT;
    const pageHeight = orientation === 'landscape' ? A4_WIDTH_PT : A4_HEIGHT_PT;
    const contentWidth = pageWidth - margin * 2;
    const metrics = computeLegendMetrics(groups, contentWidth);
    const legendHeight = groups.length === 0 ? EMPTY_LEGEND_HEIGHT : metrics.totalHeight;
    const chartTop = contentTop + legendHeight + COMBINED_LEGEND_CHART_GAP;
    const areaWidth = contentWidth;
    const areaHeight = pageHeight - margin - chartTop;
    const fit = fitChartIntoArea(prepared.aspect, areaWidth, areaHeight, columns, rows);
    if (!fit || fit.minCellSize < MIN_COMBINED_GRID_CELL_PT) continue;
    candidates.push({
      orientation,
      contentWidth,
      metrics,
      legendHeight,
      chartTop,
      areaHeight,
      fit,
    });
  }

  candidates.sort((left, right) => right.fit.minCellSize - left.fit.minCellSize);
  const best = candidates[0];
  if (!best) return null;
  const chartX = margin + (best.contentWidth - best.fit.width) / 2;
  const chartY = best.chartTop + (best.areaHeight - best.fit.height) / 2;

  if (prepared.kind === 'grid') {
    const widthPt = best.orientation === 'landscape' ? A4_HEIGHT_PT : A4_WIDTH_PT;
    const heightPt = best.orientation === 'landscape' ? A4_WIDTH_PT : A4_HEIGHT_PT;
    const vectorPage = new VectorPageBuilder(widthPt, heightPt);
    if (
      drawLegendHeaderVector(vectorPage, projectName, widthPt, margin) &&
      drawLegendBodyVector(
        vectorPage,
        groups,
        iconImages,
        rasterIconCache,
        margin,
        contentTop,
        best.metrics,
        best.contentWidth,
      ) &&
      drawGeneratedGridVector(
        vectorPage,
        prepared.input,
        iconImages,
        rasterIconCache,
        chartX,
        chartY,
        best.fit.width,
        best.fit.height,
      )
    ) {
      return vectorPage.build();
    }
  }

  const page = createPageCanvas(
    best.orientation,
    prepared.kind === 'grid' ? GRID_DPI : CHART_IMAGE_DPI,
  );
  const { ctx, widthPt } = page;
  drawLegendHeader(ctx, projectName, widthPt, margin);
  drawLegendBody(ctx, groups, iconImages, margin, contentTop, best.metrics);
  if (prepared.kind === 'grid') {
    drawGeneratedGrid(
      ctx,
      prepared.input,
      iconImages,
      chartX,
      chartY,
      best.fit.width,
      best.fit.height,
    );
  } else {
    drawRectifiedChart(ctx, prepared.image, chartX, chartY, best.fit.width, best.fit.height);
  }
  return pageToPdfImage(page);
}

export async function buildProjectPdf(input: BuildProjectPdfInput): Promise<BuiltProjectPdf> {
  const { project, repository, modes: requestedModes = {} } = input;
  const exportable = getChartExportSummaries(project).filter(
    (summary): summary is typeof summary & { grid: ImageGrid } =>
      summary.completeGrid && summary.grid !== undefined,
  );
  if (exportable.length === 0) {
    throw new Error('Für den PDF-Export wird ein vollständiges Raster benötigt.');
  }

  const sortedFlosses = sortFlossesForLegend(project.flosses);
  const iconImages = await loadFlossIconImages(sortedFlosses);
  const rasterIconCache: RasterIconCache = new Map();
  const pages: PdfPage[] = [];
  const chartPages: PdfPage[] = [];
  const modes: Record<string, ChartPdfMode> = {};
  let legendCombined = false;

  for (const [index, summary] of exportable.entries()) {
    const chartInput: BuildChartPdfInput = {
      project,
      image: summary.image,
      grid: summary.grid,
      repository,
    };
    const mode = resolveChartExportMode(summary, requestedModes[summary.image.id]);
    const prepared = await prepareChartPage(chartInput, mode);
    modes[summary.image.id] = mode;
    if (index === 0) {
      const combined = renderCombinedLegendChartPage(
        project.name,
        project.flosses,
        iconImages,
        rasterIconCache,
        prepared,
        summary.grid.columns,
        summary.grid.rows,
      );
      if (combined) {
        pages.push(combined);
        legendCombined = true;
        continue;
      }
    }
    chartPages.push(renderPreparedChartPage(prepared, iconImages, rasterIconCache));
  }

  if (!legendCombined) {
    pages.unshift(renderLegendPage(project.name, sortedFlosses, iconImages, rasterIconCache));
  }
  pages.push(...chartPages);

  const bytes = buildPdfFromPages(pages, {
    title: `${project.name} – Charts`,
    producer: 'Cross Stitch Fairy',
  });
  return {
    bytes,
    fileName: buildProjectPdfFileName(project.name),
    pageCount: pages.length,
    chartPageCount: exportable.length,
    modes,
  };
}

export function downloadProjectPdf(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
