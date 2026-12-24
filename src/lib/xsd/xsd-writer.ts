const SIGNATURE = 0x0510;
const FORMAT_LENGTH = 240;
const MAX_SMALL_STITCH_BUFFERS = 0x4000;

const encoder = new TextEncoder();

export type XsdCellPart = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

export interface XsdColor {
  r: number;
  g: number;
  b: number;
}

export interface XsdBlend {
  brandId: number;
  number: string;
  strands: number;
}

export interface XsdPaletteEntry {
  brandId: number;
  number: string;
  name: string;
  color: XsdColor;
  blend?: XsdBlend;
  strands: number;
  symbol: number;
}

export interface XsdCell {
  full?: number;
  parts?: Partial<Record<XsdCellPart, number>>;
}

export interface XsdPatternData {
  width: number;
  height: number;
  title: string;
  author?: string;
  company?: string;
  copyright?: string;
  notes?: string;
  fabricKind?: string;
  palette: readonly XsdPaletteEntry[];
  cells: readonly XsdCell[];
}

const HEADER_PATTERN = [
  0x06, 0x0d, 0x1a, 0x35, 0x6a, 0xd4, 0xa8, 0x51, 0xa3, 0x46, 0x8d, 0x1b, 0x37, 0x6f, 0xde, 0xbc,
  0x79, 0xf2, 0xe4, 0xc9, 0x92, 0x24, 0x48, 0x90, 0x21, 0x42, 0x84, 0x08, 0x10, 0x20, 0x41, 0x83,
] as const;

const HEADER_SUFFIX_HEX =
  '00060d1a356ad4a851a3468d1b00060d1a356ad4a851a3468d1b376fdebc79f2e4c992244890' +
  '2142840810204183060d1a356ad4a851a3468d1b376fdebc79f2e4c99224489021428408102041' +
  '83060d1a356ad4a851a3468d1b376fdebc79f2e4c9922448902142840810204183060d1a356a' +
  'd4a851a3468d1b376fdebc79f2e4c9922448902142840810204183060d1a356ad4a851a3468d' +
  '1b376fdebc79f2e4c9922448902142840810204183060d1a356ad4a851a3468d1b376fdebc79' +
  'f2e4c9922448902142840810204183060d1a356ad4a85100';

const HEADER_FIXED = buildHeaderFixed();

function buildHeaderFixed(): Uint8Array {
  const result = new Uint8Array(727);
  for (let index = 0; index < 512; index += 1) {
    result[index] = HEADER_PATTERN[index % HEADER_PATTERN.length] ?? 0;
  }
  const suffix = new Uint8Array(HEADER_SUFFIX_HEX.length / 2);
  for (let index = 0; index < suffix.length; index += 1) {
    suffix[index] = Number.parseInt(HEADER_SUFFIX_HEX.slice(index * 2, index * 2 + 2), 16);
  }
  result.set(suffix, 512);
  return result;
}

class ByteWriter {
  private buffer = new Uint8Array(1024);
  private length = 0;

  private ensure(additional: number): void {
    const required = this.length + additional;
    if (required <= this.buffer.length) return;
    let nextLength = this.buffer.length;
    while (nextLength < required) nextLength *= 2;
    const next = new Uint8Array(nextLength);
    next.set(this.buffer.subarray(0, this.length));
    this.buffer = next;
  }

  writeU8(value: number): void {
    this.ensure(1);
    this.buffer[this.length] = value & 0xff;
    this.length += 1;
  }

  writeU16(value: number): void {
    this.ensure(2);
    this.buffer[this.length] = value & 0xff;
    this.buffer[this.length + 1] = (value >>> 8) & 0xff;
    this.length += 2;
  }

  writeU32(value: number): void {
    this.ensure(4);
    this.buffer[this.length] = value & 0xff;
    this.buffer[this.length + 1] = (value >>> 8) & 0xff;
    this.buffer[this.length + 2] = (value >>> 16) & 0xff;
    this.buffer[this.length + 3] = (value >>> 24) & 0xff;
    this.length += 4;
  }

  writeBytes(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buffer.set(bytes, this.length);
    this.length += bytes.length;
  }

  writeZeros(count: number): void {
    if (count <= 0) return;
    this.ensure(count);
    this.length += count;
  }

  writeColor(color: XsdColor): void {
    this.writeU8(clampByte(color.r));
    this.writeU8(clampByte(color.g));
    this.writeU8(clampByte(color.b));
  }

  writeCString(value: string, maxBytes: number): void {
    const bytes = encodeFixedString(value, maxBytes);
    this.writeBytes(bytes);
    this.writeZeros(maxBytes - bytes.length + 1);
  }

  finish(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function encodeFixedString(value: string, maxBytes: number): Uint8Array {
  const clean = value.replace(/\0/g, '');
  const encoded = encoder.encode(clean);
  if (encoded.length <= maxBytes) return encoded;
  let end = 0;
  for (const character of clean) {
    const bytes = encoder.encode(character);
    if (end + bytes.length > maxBytes) break;
    end += bytes.length;
  }
  return encoded.slice(0, end);
}

function validatePattern(pattern: XsdPatternData): void {
  if (!Number.isInteger(pattern.width) || pattern.width <= 0 || pattern.width > 0xffff) {
    throw new Error('XSD pattern width is invalid.');
  }
  if (!Number.isInteger(pattern.height) || pattern.height <= 0 || pattern.height > 0xffff) {
    throw new Error('XSD pattern height is invalid.');
  }
  if (pattern.cells.length !== pattern.width * pattern.height) {
    throw new Error('XSD pattern cell count does not match its dimensions.');
  }
  if (pattern.palette.length > FORMAT_LENGTH) {
    throw new Error(`XSD supports at most ${FORMAT_LENGTH} palette entries.`);
  }
  for (const cell of pattern.cells) {
    if (cell.full !== undefined && !isValidPaletteIndex(cell.full, pattern.palette.length)) {
      throw new Error('XSD cell references an invalid palette entry.');
    }
    for (const paletteIndex of Object.values(cell.parts ?? {})) {
      if (!isValidPaletteIndex(paletteIndex, pattern.palette.length)) {
        throw new Error('XSD cell references an invalid palette entry.');
      }
    }
  }
}

function isValidPaletteIndex(index: number, paletteSize: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < paletteSize && index <= 0xff;
}

function writeHeaderFixed(writer: ByteWriter): void {
  writer.writeBytes(HEADER_FIXED);
}

function writePalette(writer: ByteWriter, palette: readonly XsdPaletteEntry[]): void {
  writer.writeU16(palette.length);
  for (const entry of palette) {
    writer.writeBytes(new Uint8Array([0x04, 0x00]));
    writer.writeU8(clampByte(entry.brandId));
    writer.writeCString(entry.number, 10);
    writer.writeCString(entry.name, 40);
    writer.writeColor(entry.color);
    writer.writeU8(0);
    const hasBlend = entry.blend !== undefined;
    writer.writeU16(hasBlend ? 1 : 0);
    for (let index = 0; index < 4; index += 1) {
      if (hasBlend && index === 0 && entry.blend) {
        writer.writeU8(clampByte(entry.blend.brandId));
        writer.writeCString(entry.blend.number, 10);
      } else {
        writer.writeZeros(12);
      }
    }
    for (let index = 0; index < 4; index += 1) {
      writer.writeU8(hasBlend && index === 0 && entry.blend ? clampByte(entry.blend.strands) : 0);
    }
    writer.writeU32(0);
    writer.writeZeros(4);
    writer.writeZeros(2);
  }
  for (let index = 0; index < palette.length; index += 1) {
    writer.writeU16(index);
  }
  for (let index = 0; index < palette.length; index += 1) {
    for (let note = 0; note < 9; note += 1) writer.writeU16(0);
  }
  for (const entry of palette) {
    const strands = clampByte(entry.strands);
    for (let stitchType = 0; stitchType < 8; stitchType += 1) writer.writeU16(strands);
  }
}

function writeSymbolFormat(writer: ByteWriter, entry: XsdPaletteEntry | undefined): void {
  writer.writeU16(0);
  writer.writeColor(entry?.color ?? { r: 255, g: 255, b: 255 });
  writer.writeU8(0);
  writer.writeColor({ r: 17, g: 17, b: 17 });
  writer.writeU8(0);
}

function writeLineFormat(writer: ByteWriter, entry: XsdPaletteEntry | undefined): void {
  writer.writeU16(0);
  writer.writeColor(entry?.color ?? { r: 17, g: 17, b: 17 });
  writer.writeU8(0);
  writer.writeU16(0);
  writer.writeU16(10);
}

function writeNodeFormat(writer: ByteWriter, entry: XsdPaletteEntry | undefined): void {
  writer.writeU16(0);
  writer.writeColor(entry?.color ?? { r: 17, g: 17, b: 17 });
  writer.writeU8(0);
  writer.writeU16(0);
  writer.writeU16(10);
}

function writeFontFormat(writer: ByteWriter): void {
  writer.writeCString('Arial', 32);
  writer.writeZeros(2);
  writer.writeU16(400);
  writer.writeU8(0);
  writer.writeZeros(11);
  writer.writeU16(100);
  writer.writeU16(100);
}

function writeFormats(writer: ByteWriter, palette: readonly XsdPaletteEntry[]): void {
  const size = palette.length;
  for (let index = 0; index < size; index += 1) {
    writeSymbolFormat(writer, palette[index]);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 10);

  for (let index = 0; index < size; index += 1) {
    writeLineFormat(writer, palette[index]);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 10);

  writer.writeZeros(FORMAT_LENGTH * 4);

  for (let index = 0; index < size; index += 1) {
    writeLineFormat(writer, palette[index]);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 10);

  for (let index = 0; index < size; index += 1) {
    writeLineFormat(writer, palette[index]);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 10);

  for (let index = 0; index < size; index += 1) {
    writeNodeFormat(writer, palette[index]);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 10);

  for (let index = 0; index < size; index += 1) {
    writeNodeFormat(writer, palette[index]);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 10);

  for (let index = 0; index < size; index += 1) {
    writeFontFormat(writer);
  }
  writer.writeZeros((FORMAT_LENGTH - size) * 53);
}

function writeSymbols(writer: ByteWriter, palette: readonly XsdPaletteEntry[]): void {
  for (const entry of palette) {
    const symbol = entry.symbol > 0 && entry.symbol <= 0xffff ? entry.symbol : 0x3f;
    writer.writeU16(symbol);
    writer.writeU16(symbol);
    writer.writeU16(symbol);
    writer.writeU16(symbol);
    writer.writeU16(symbol);
    writer.writeU16(symbol);
  }
}

function writePatternSettings(writer: ByteWriter): void {
  writer.writeCString('Arial', 32);
  writer.writeZeros(20);
  writer.writeCString('Arial', 32);
  writer.writeU16(12);
  writer.writeU16(400);
  writer.writeU16(0);
  writer.writeZeros(10);
  writer.writeU16(1);
  writer.writeU16(100);
  writer.writeU16(1);
  writer.writeU16(1);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeZeros(4);
  writer.writeU16(0);
  writer.writeCString('', 119);
  writer.writeCString('', 119);
  for (let index = 0; index < 6; index += 1) writer.writeU16(50);
  writer.writeU16(1);
  writer.writeU16(1);
  writer.writeU16(1);
  writer.writeZeros(2);
}

function writeGrid(writer: ByteWriter): void {
  writer.writeU16(10);
  writer.writeZeros(2);
  for (const color of [
    { r: 204, g: 204, b: 204 },
    { r: 128, g: 128, b: 128 },
    { r: 204, g: 204, b: 204 },
    { r: 128, g: 128, b: 128 },
  ]) {
    writer.writeU16(10);
    writer.writeZeros(2);
    writer.writeColor(color);
    writer.writeZeros(3);
  }
  writer.writeZeros(12);
}

function writeFabricAndInfo(writer: ByteWriter, pattern: XsdPatternData): void {
  writer.writeCString('White', 40);
  writer.writeColor({ r: 255, g: 255, b: 255 });
  writer.writeZeros(65);
  writer.writeCString(pattern.title, 40);
  writer.writeCString(pattern.author ?? '', 40);
  writer.writeCString(pattern.company ?? '', 40);
  writer.writeCString(pattern.copyright ?? '', 200);
  writer.writeCString(pattern.notes ?? '', 2048);
  writer.writeZeros(6);
  writer.writeCString(pattern.fabricKind ?? 'Aida', 40);
  writer.writeZeros(206);
}

function writeStitchSettings(writer: ByteWriter): void {
  for (let index = 0; index < 7; index += 1) writer.writeU16(2);
  for (let index = 0; index < 13; index += 1) writer.writeU16(10);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeU16(100);
  writer.writeZeros(4);
  writer.writeU16(10);
}

function writeSymbolSettings(writer: ByteWriter): void {
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeU16(100);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeZeros(6);
  writer.writeU16(100);
  writer.writeU16(0);
  writer.writeU16(0);
  writer.writeZeros(2);
}

const PART_FLAGS: Record<XsdCellPart, { bit: number; slot: number }> = {
  topLeft: { bit: 1 << 2, slot: 4 },
  bottomLeft: { bit: 1 << 3, slot: 5 },
  topRight: { bit: 1 << 4, slot: 6 },
  bottomRight: { bit: 1 << 5, slot: 7 },
};

interface EncodedCells {
  values: Int32Array;
  smallBuffers: Uint8Array[];
}

function encodeCells(pattern: XsdPatternData): EncodedCells {
  const values = new Int32Array(pattern.cells.length);
  values.fill(0x0f000000);
  const smallBuffers: Uint8Array[] = [];

  for (let index = 0; index < pattern.cells.length; index += 1) {
    const cell = pattern.cells[index];
    if (!cell) continue;
    if (cell.full !== undefined) {
      values[index] = cell.full << 16;
      continue;
    }
    const buffer = new Uint8Array(10);
    let flags = 0;
    for (const part of Object.keys(PART_FLAGS) as XsdCellPart[]) {
      const paletteIndex = cell.parts?.[part];
      if (paletteIndex === undefined) continue;
      const flag = PART_FLAGS[part];
      flags |= flag.bit;
      buffer[flag.slot] = paletteIndex;
    }
    if (flags === 0) continue;
    buffer[0] = flags;
    if (smallBuffers.length >= MAX_SMALL_STITCH_BUFFERS) {
      throw new Error('XSD supports at most 16384 small-stitch cells.');
    }
    const position = smallBuffers.length;
    smallBuffers.push(buffer);
    values[index] = ((0x8000 | position) << 16) | 0;
  }

  return { values, smallBuffers };
}

function rotateLeft32(value: number, shift: number): number {
  return (value << shift) | (value >>> (32 - shift)) | 0;
}

function createDecodingState(seeds: Int32Array): {
  key: number;
  numbers: number[];
} {
  const val1 = ((seeds[1] ?? 0) >>> 8) & 0xff;
  const val2 = ((seeds[0] ?? 0) << 8) | 0;
  const val3 = ((val2 | val1) << 8) | 0;
  const val4 = ((seeds[2] ?? 0) >>> 16) & 0xff;
  const val5 = ((val4 | val3) << 8) | 0;
  const val6 = (seeds[3] ?? 0) & 0xff;
  const key = val6 | val5 | 0;

  const buffer = new Uint8Array(16);
  const view = new DataView(buffer.buffer);
  for (let index = 0; index < 4; index += 1) {
    view.setInt32(index * 4, seeds[index] ?? 0, true);
  }
  const numbers: number[] = [];
  for (let index = 0; index < 16; index += 1) {
    const offset = Math.floor(index / 4) * 4;
    numbers.push((view.getUint32(offset, true) >>> (index % 4)) % 32);
  }
  return { key, numbers };
}

const XSD_SEEDS = new Int32Array([0x00112233, 0x00445566, 0x00778899, 0x00aabbcc]);

function writeStitchData(
  writer: ByteWriter,
  values: Int32Array,
  smallBuffers: readonly Uint8Array[],
): void {
  for (const seed of XSD_SEEDS) writer.writeU32(seed >>> 0);
  const { key: initialKey, numbers } = createDecodingState(XSD_SEEDS);
  let key = initialKey;
  let random0 = XSD_SEEDS[0] ?? 0;
  const step = XSD_SEEDS[1] ?? 0;
  let numberIndex = 0;

  if (values.length > 0) {
    writer.writeU32(values.length);
    for (const value of values) {
      writer.writeU32((value ^ key ^ random0) >>> 0);
      key = rotateLeft32(key, numbers[numberIndex] ?? 0);
      random0 = (random0 + step) | 0;
      numberIndex = (numberIndex + 1) % 16;
    }
  }

  for (const buffer of smallBuffers) {
    writer.writeBytes(buffer);
  }
}

export function encodeXsdPattern(pattern: XsdPatternData): Uint8Array {
  validatePattern(pattern);
  const { values, smallBuffers } = encodeCells(pattern);
  const writer = new ByteWriter();

  writer.writeU16(SIGNATURE);
  writer.writeBytes(new Uint8Array([0x80, 0x03, 0xb4, 0x51]));
  writer.writeU16(8);
  writer.writeU16(4);
  writer.writeU16(12);
  writer.writeU16(4);
  writeHeaderFixed(writer);

  writer.writeU16(pattern.width);
  writer.writeU16(pattern.height);
  writer.writeU32(smallBuffers.length);
  writer.writeU16(0);
  writer.writeU16(14);
  writer.writeU16(14);
  writer.writeZeros(4);
  writer.writeBytes(new Uint8Array([0x00, 0x16]));

  writePalette(writer, pattern.palette);
  writeFormats(writer, pattern.palette);
  writeSymbols(writer, pattern.palette);
  writePatternSettings(writer);
  writeGrid(writer);
  writeFabricAndInfo(writer, pattern);
  writeStitchSettings(writer);
  writeSymbolSettings(writer);
  writer.writeZeros(16412 + 512);
  writeStitchData(writer, values, smallBuffers);
  writer.writeBytes(new Uint8Array([1, 0, 0, 0]));

  return writer.finish();
}
