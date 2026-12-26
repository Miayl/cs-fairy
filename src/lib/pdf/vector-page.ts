import type { PdfImageResource, PdfRasterImage, PdfVectorPage } from './pdf-builder';

type PdfRgb = readonly [number, number, number];

const HELVETICA_ASCII_WIDTHS: readonly number[] = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const HELVETICA_BOLD_ASCII_WIDTHS: readonly number[] = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

const SPECIAL_CHAR_WIDTHS: Readonly<Record<string, number>> = {
  '…': 1000,
  '–': 556,
  '—': 1000,
  '·': 278,
  '•': 350,
  '€': 556,
  '„': 333,
  '“': 333,
  '”': 333,
  '‘': 222,
  '’': 222,
  '‚': 222,
  '™': 1000,
  ß: 556,
};

const WIN_ANSI_SPECIALS: Readonly<Record<string, number>> = {
  '€': 0x80,
  '‚': 0x82,
  ƒ: 0x83,
  '„': 0x84,
  '…': 0x85,
  '†': 0x86,
  '‡': 0x87,
  ˆ: 0x88,
  '‰': 0x89,
  Š: 0x8a,
  '‹': 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '˜': 0x98,
  '™': 0x99,
  š: 0x9a,
  '›': 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};

const colorCache = new Map<string, PdfRgb>();

function parseHexColor(color: string): PdfRgb | null {
  const trimmed = color.trim();
  if (!/^#[0-9a-f]{6}$/i.test(trimmed)) return null;
  return [
    Number.parseInt(trimmed.slice(1, 3), 16) / 255,
    Number.parseInt(trimmed.slice(3, 5), 16) / 255,
    Number.parseInt(trimmed.slice(5, 7), 16) / 255,
  ];
}

function getColor(color: string): PdfRgb {
  const cached = colorCache.get(color);
  if (cached) return cached;
  const parsed = parseHexColor(color);
  if (!parsed) throw new Error(`Unsupported PDF color: ${color}`);
  colorCache.set(color, parsed);
  return parsed;
}

const rgbCache = new Map<string, string>();

function formatRgb(color: string): string {
  const cached = rgbCache.get(color);
  if (cached !== undefined) return cached;
  const [red, green, blue] = getColor(color);
  const formatted = `${formatPdfNumber(red, 3)} ${formatPdfNumber(green, 3)} ${formatPdfNumber(blue, 3)}`;
  rgbCache.set(color, formatted);
  return formatted;
}

export function formatPdfNumber(value: number, precision = 2): string {
  if (!Number.isFinite(value)) throw new Error('PDF coordinates must be finite.');
  const factor = 10 ** precision;
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  if (Number.isInteger(normalized)) return String(normalized);
  return normalized.toFixed(precision).replace(/\.?0+$/, '');
}

export function encodeWinAnsi(text: string): Uint8Array | null {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      bytes.push(code);
      continue;
    }
    const special = WIN_ANSI_SPECIALS[character];
    if (special === undefined) return null;
    bytes.push(special);
  }
  return Uint8Array.from(bytes);
}

export function encodePdfHexText(text: string): string | null {
  const bytes = encodeWinAnsi(text);
  if (!bytes) return null;
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0').toUpperCase();
  return `<${hex}>`;
}

const regularGlyphWidthCache = new Map<string, number>();
const boldGlyphWidthCache = new Map<string, number>();

function glyphWidthUnits(character: string, bold: boolean): number {
  const code = character.codePointAt(0) ?? 0;
  if (code >= 32 && code <= 126) {
    const table = bold ? HELVETICA_BOLD_ASCII_WIDTHS : HELVETICA_ASCII_WIDTHS;
    return table[code - 32] ?? 556;
  }
  const cache = bold ? boldGlyphWidthCache : regularGlyphWidthCache;
  const cached = cache.get(character);
  if (cached !== undefined) return cached;
  const special = SPECIAL_CHAR_WIDTHS[character];
  let width = special ?? 556;
  if (special === undefined) {
    const decomposed = character.normalize('NFD').replace(/\p{M}/gu, '');
    if (decomposed.length === 1) {
      const baseCode = decomposed.codePointAt(0) ?? 0;
      if (baseCode >= 32 && baseCode <= 126) {
        const table = bold ? HELVETICA_BOLD_ASCII_WIDTHS : HELVETICA_ASCII_WIDTHS;
        width = table[baseCode - 32] ?? 556;
      }
    }
  }
  cache.set(character, width);
  return width;
}

export function measurePdfTextWidth(text: string, fontSize: number, bold = false): number {
  let units = 0;
  for (const character of text) units += glyphWidthUnits(character, bold);
  return (units * fontSize) / 1000;
}

export function fitPdfText(text: string, maxWidth: number, fontSize: number, bold = false): string {
  if (measurePdfTextWidth(text, fontSize, bold) <= maxWidth) return text;
  const characters = [...text];
  const prefixUnits = new Float64Array(characters.length + 1);
  for (let index = 0; index < characters.length; index += 1) {
    prefixUnits[index + 1] =
      (prefixUnits[index] ?? 0) + glyphWidthUnits(characters[index] ?? '', bold);
  }
  const ellipsisUnits = glyphWidthUnits('…', bold);
  let end = characters.length;
  while (end > 0 && (((prefixUnits[end] ?? 0) + ellipsisUnits) * fontSize) / 1000 > maxWidth) {
    end -= 1;
  }
  return `${characters.slice(0, end).join('')}…`;
}

interface PathParserState {
  x: number;
  y: number;
  startX: number;
  startY: number;
  lastCommand: string;
  cubicControlX: number;
  cubicControlY: number;
  quadControlX: number;
  quadControlY: number;
}

function isPathCommand(token: string): boolean {
  return /^[a-zA-Z]$/.test(token);
}

function appendCubicCurve(
  operations: string[],
  control1X: number,
  control1Y: number,
  control2X: number,
  control2Y: number,
  endX: number,
  endY: number,
): void {
  operations.push(
    `${formatPdfNumber(control1X, 3)} ${formatPdfNumber(control1Y, 3)} ${formatPdfNumber(
      control2X,
      3,
    )} ${formatPdfNumber(control2Y, 3)} ${formatPdfNumber(endX, 3)} ${formatPdfNumber(endY, 3)} c`,
  );
}

function appendQuadraticCurve(
  operations: string[],
  state: PathParserState,
  controlX: number,
  controlY: number,
  endX: number,
  endY: number,
): void {
  appendCubicCurve(
    operations,
    state.x + (2 / 3) * (controlX - state.x),
    state.y + (2 / 3) * (controlY - state.y),
    endX + (2 / 3) * (controlX - endX),
    endY + (2 / 3) * (controlY - endY),
    endX,
    endY,
  );
}

export function svgPathToPdf(pathData: string): string | null {
  const tokens = pathData.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return '';
  const state: PathParserState = {
    x: 0,
    y: 0,
    startX: 0,
    startY: 0,
    lastCommand: '',
    cubicControlX: 0,
    cubicControlY: 0,
    quadControlX: 0,
    quadControlY: 0,
  };
  const operations: string[] = [];
  let command = '';
  let index = 0;

  const nextNumber = (): number | null => {
    if (index >= tokens.length) return null;
    const token = tokens[index];
    if (token === undefined || isPathCommand(token)) return null;
    const value = Number(token);
    if (!Number.isFinite(value)) return null;
    index += 1;
    return value;
  };
  const nextNumbers = (count: number): number[] | null => {
    const values: number[] = [];
    for (let offset = 0; offset < count; offset += 1) {
      const value = nextNumber();
      if (value === null) return null;
      values.push(value);
    }
    return values;
  };

  while (index < tokens.length) {
    const token = tokens[index] ?? '';
    if (isPathCommand(token)) {
      command = token;
      index += 1;
      if (command === 'Z' || command === 'z') {
        operations.push('h');
        state.x = state.startX;
        state.y = state.startY;
        state.lastCommand = 'Z';
        command = '';
        continue;
      }
    } else if (!command) {
      return null;
    }
    if (!command) return null;

    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    const offsetX = relative ? state.x : 0;
    const offsetY = relative ? state.y : 0;

    if (upper === 'M') {
      const values = nextNumbers(2);
      if (!values) return null;
      const [x, y] = values as [number, number];
      const nextX = x + offsetX;
      const nextY = y + offsetY;
      operations.push(`${formatPdfNumber(nextX, 3)} ${formatPdfNumber(nextY, 3)} m`);
      state.x = nextX;
      state.y = nextY;
      state.startX = nextX;
      state.startY = nextY;
      state.lastCommand = 'M';
      command = relative ? 'l' : 'L';
      continue;
    }

    if (upper === 'L') {
      const values = nextNumbers(2);
      if (!values) return null;
      const [x, y] = values as [number, number];
      const nextX = x + offsetX;
      const nextY = y + offsetY;
      operations.push(`${formatPdfNumber(nextX, 3)} ${formatPdfNumber(nextY, 3)} l`);
      state.x = nextX;
      state.y = nextY;
      state.lastCommand = 'L';
      continue;
    }

    if (upper === 'H') {
      const values = nextNumbers(1);
      if (!values) return null;
      const [x] = values as [number];
      state.x = x + offsetX;
      operations.push(`${formatPdfNumber(state.x, 3)} ${formatPdfNumber(state.y, 3)} l`);
      state.lastCommand = 'H';
      continue;
    }

    if (upper === 'V') {
      const values = nextNumbers(1);
      if (!values) return null;
      const [y] = values as [number];
      state.y = y + offsetY;
      operations.push(`${formatPdfNumber(state.x, 3)} ${formatPdfNumber(state.y, 3)} l`);
      state.lastCommand = 'V';
      continue;
    }

    if (upper === 'C') {
      const values = nextNumbers(6);
      if (!values) return null;
      const [x1, y1, x2, y2, x, y] = values as [number, number, number, number, number, number];
      const control1X = x1 + offsetX;
      const control1Y = y1 + offsetY;
      const control2X = x2 + offsetX;
      const control2Y = y2 + offsetY;
      const endX = x + offsetX;
      const endY = y + offsetY;
      appendCubicCurve(operations, control1X, control1Y, control2X, control2Y, endX, endY);
      state.cubicControlX = control2X;
      state.cubicControlY = control2Y;
      state.x = endX;
      state.y = endY;
      state.lastCommand = 'C';
      continue;
    }

    if (upper === 'S') {
      const values = nextNumbers(4);
      if (!values) return null;
      const [x2, y2, x, y] = values as [number, number, number, number];
      const reflected = state.lastCommand === 'C' || state.lastCommand === 'S';
      const control1X = reflected ? 2 * state.x - state.cubicControlX : state.x;
      const control1Y = reflected ? 2 * state.y - state.cubicControlY : state.y;
      const control2X = x2 + offsetX;
      const control2Y = y2 + offsetY;
      const endX = x + offsetX;
      const endY = y + offsetY;
      appendCubicCurve(operations, control1X, control1Y, control2X, control2Y, endX, endY);
      state.cubicControlX = control2X;
      state.cubicControlY = control2Y;
      state.x = endX;
      state.y = endY;
      state.lastCommand = 'S';
      continue;
    }

    if (upper === 'Q') {
      const values = nextNumbers(4);
      if (!values) return null;
      const [x1, y1, x, y] = values as [number, number, number, number];
      const controlX = x1 + offsetX;
      const controlY = y1 + offsetY;
      const endX = x + offsetX;
      const endY = y + offsetY;
      appendQuadraticCurve(operations, state, controlX, controlY, endX, endY);
      state.quadControlX = controlX;
      state.quadControlY = controlY;
      state.x = endX;
      state.y = endY;
      state.lastCommand = 'Q';
      continue;
    }

    if (upper === 'T') {
      const values = nextNumbers(2);
      if (!values) return null;
      const [x, y] = values as [number, number];
      const reflected = state.lastCommand === 'Q' || state.lastCommand === 'T';
      const controlX = reflected ? 2 * state.x - state.quadControlX : state.x;
      const controlY = reflected ? 2 * state.y - state.quadControlY : state.y;
      const endX = x + offsetX;
      const endY = y + offsetY;
      appendQuadraticCurve(operations, state, controlX, controlY, endX, endY);
      state.quadControlX = controlX;
      state.quadControlY = controlY;
      state.x = endX;
      state.y = endY;
      state.lastCommand = 'T';
      continue;
    }

    return null;
  }

  return operations.join(' ');
}

export interface DrawTextOptions {
  bold?: boolean;
  color: string;
  align?: 'left' | 'center';
}

export class VectorPageBuilder {
  readonly width: number;
  readonly height: number;
  private readonly operations: string[] = [];
  private readonly images: PdfImageResource[] = [];
  private readonly imageNames = new Map<string, string>();

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.operations.push(
      'q',
      '1 1 1 rg',
      `0 0 ${formatPdfNumber(width)} ${formatPdfNumber(height)} re`,
      'f',
      'Q',
    );
  }

  private toPdfY(y: number): number {
    return this.height - y;
  }

  save(): void {
    this.operations.push('q');
  }

  restore(): void {
    this.operations.push('Q');
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, lineWidth: number): void {
    this.operations.push(
      'q',
      `${formatRgb(color)} RG`,
      `${formatPdfNumber(lineWidth, 3)} w`,
      `${formatPdfNumber(x1)} ${formatPdfNumber(this.toPdfY(y1))} m`,
      `${formatPdfNumber(x2)} ${formatPdfNumber(this.toPdfY(y2))} l`,
      'S',
      'Q',
    );
  }

  fillRect(x: number, y: number, width: number, height: number, color: string): void {
    this.operations.push(
      'q',
      `${formatRgb(color)} rg`,
      `${formatPdfNumber(x)} ${formatPdfNumber(this.toPdfY(y + height))} ${formatPdfNumber(
        width,
      )} ${formatPdfNumber(height)} re`,
      'f',
      'Q',
    );
  }

  strokeRect(
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    lineWidth: number,
  ): void {
    this.operations.push(
      'q',
      `${formatRgb(color)} RG`,
      `${formatPdfNumber(lineWidth, 3)} w`,
      `${formatPdfNumber(x)} ${formatPdfNumber(this.toPdfY(y + height))} ${formatPdfNumber(
        width,
      )} ${formatPdfNumber(height)} re`,
      'S',
      'Q',
    );
  }

  clipPolygon(points: readonly (readonly [number, number])[]): void {
    if (points.length < 3) return;
    const [first, ...rest] = points;
    if (!first) return;
    const path: string[] = [
      `${formatPdfNumber(first[0])} ${formatPdfNumber(this.toPdfY(first[1]))} m`,
    ];
    for (const point of rest) {
      path.push(`${formatPdfNumber(point[0])} ${formatPdfNumber(this.toPdfY(point[1]))} l`);
    }
    path.push('h', 'W', 'n');
    this.operations.push(...path);
  }

  fillSymbolPath(
    pathOperations: string,
    centerX: number,
    centerY: number,
    size: number,
    color: string,
  ): void {
    if (!pathOperations) return;
    const scale = size / 64;
    const translateX = centerX - size / 2;
    const translateY = this.toPdfY(centerY - size / 2);
    this.operations.push(
      'q',
      `${formatRgb(color)} rg`,
      `${formatPdfNumber(scale, 4)} 0 0 ${formatPdfNumber(-scale, 4)} ${formatPdfNumber(
        translateX,
      )} ${formatPdfNumber(translateY)} cm`,
      pathOperations,
      'f*',
      'Q',
    );
  }

  drawText(
    text: string,
    x: number,
    baselineY: number,
    fontSize: number,
    options: DrawTextOptions,
  ): boolean {
    if (text.length === 0) return true;
    const hex = encodePdfHexText(text);
    if (hex === null) return false;
    const bold = options.bold ?? false;
    const drawX =
      options.align === 'center' ? x - measurePdfTextWidth(text, fontSize, bold) / 2 : x;
    this.operations.push(
      'q',
      `${formatRgb(options.color)} rg`,
      'BT',
      `${bold ? '/F2' : '/F1'} ${formatPdfNumber(fontSize)} Tf`,
      `1 0 0 1 ${formatPdfNumber(drawX)} ${formatPdfNumber(this.toPdfY(baselineY))} Tm`,
      `${hex} Tj`,
      'ET',
      'Q',
    );
    return true;
  }

  addImage(key: string, image: PdfRasterImage): string {
    const existing = this.imageNames.get(key);
    if (existing) return existing;
    const name = `Im${this.images.length}`;
    this.images.push({ name, key, image });
    this.imageNames.set(key, name);
    return name;
  }

  drawImageContain(
    name: string,
    imageWidth: number,
    imageHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    const scale = Math.min(width / imageWidth, height / imageHeight);
    const drawWidth = imageWidth * scale;
    const drawHeight = imageHeight * scale;
    const drawX = x + (width - drawWidth) / 2;
    const drawY = y + (height - drawHeight) / 2;
    this.operations.push(
      'q',
      `${formatPdfNumber(drawWidth)} 0 0 ${formatPdfNumber(drawHeight)} ${formatPdfNumber(
        drawX,
      )} ${formatPdfNumber(this.toPdfY(drawY + drawHeight))} cm`,
      `/${name} Do`,
      'Q',
    );
  }

  build(): PdfVectorPage {
    return {
      pageWidth: this.width,
      pageHeight: this.height,
      content: this.operations.join('\n'),
      images: this.images.length > 0 ? [...this.images] : undefined,
    };
  }
}
