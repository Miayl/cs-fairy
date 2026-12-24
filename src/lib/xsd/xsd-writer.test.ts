import { describe, expect, it } from 'vitest';
import { createImageGrid } from '../../domain/gridding/model';
import { createFloss, createProject, type Floss } from '../../domain/project/model';
import { buildProjectXsd } from './chart-xsd';
import { getFlossColor } from './floss-colors';
import { encodeXsdPattern, type XsdPaletteEntry, type XsdPatternData } from './xsd-writer';

const decoder = new TextDecoder();

class TestReader {
  offset = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  u8(): number {
    const value = this.bytes[this.offset] ?? 0;
    this.offset += 1;
    return value;
  }

  u16(): number {
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  u32(): number {
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  i32(): number {
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }

  skip(length: number): void {
    this.offset += length;
  }

  cstr(maxBytes: number): string {
    const slice = this.bytes.slice(this.offset, this.offset + maxBytes + 1);
    const end = slice.indexOf(0);
    this.offset += maxBytes + 1;
    return decoder.decode(slice.slice(0, end < 0 ? slice.length : end));
  }
}

interface ParsedXsd {
  width: number;
  height: number;
  smallStitchesCount: number;
  jointsCount: number;
  palette: Array<{
    brand: number;
    number: string;
    name: string;
    color: [number, number, number];
    blends: Array<{ brand: number; number: string; strands: number }>;
    strands: number[];
  }>;
  symbols: number[];
  cells: number[];
  smallBuffers: number[][];
  title: string;
  notes: string;
}

function rotateLeft(value: number, shift: number): number {
  return (value << shift) | (value >>> (32 - shift)) | 0;
}

function parseXsd(bytes: Uint8Array): ParsedXsd {
  const reader = new TestReader(bytes);
  expect(reader.u16()).toBe(0x0510);
  reader.skip(4);
  reader.skip(8);
  reader.skip(727);
  const width = reader.u16();
  const height = reader.u16();
  const smallStitchesCount = reader.u32();
  const jointsCount = reader.u16();
  reader.skip(4);
  reader.skip(6);
  const paletteSize = reader.u16();
  const palette: ParsedXsd['palette'] = [];
  for (let index = 0; index < paletteSize; index += 1) {
    reader.skip(2);
    const brand = reader.u8();
    const number = reader.cstr(10);
    const name = reader.cstr(40);
    const color: [number, number, number] = [reader.u8(), reader.u8(), reader.u8()];
    reader.skip(1);
    const blendCount = reader.u16();
    const blends: Array<{ brand: number; number: string; strands: number }> = [];
    for (let blend = 0; blend < 4; blend += 1) {
      const blendBrand = reader.u8();
      const blendNumber = reader.cstr(10);
      if (blend < blendCount) blends.push({ brand: blendBrand, number: blendNumber, strands: 0 });
    }
    for (let blend = 0; blend < 4; blend += 1) {
      const strands = reader.u8();
      if (blend < blendCount && blends[blend]) blends[blend].strands = strands;
    }
    reader.u32();
    reader.skip(4);
    reader.skip(2);
    palette.push({ brand, number, name, color, blends, strands: [] });
  }
  reader.skip(paletteSize * 2);
  for (let index = 0; index < paletteSize * 9; index += 1) {
    const length = reader.u16();
    reader.skip(length);
  }
  for (let index = 0; index < paletteSize; index += 1) {
    const strands: number[] = [];
    for (let stitch = 0; stitch < 8; stitch += 1) strands.push(reader.u16());
    const item = palette[index];
    if (item) item.strands = strands;
  }
  reader.skip(28080);
  const symbols: number[] = [];
  for (let index = 0; index < paletteSize; index += 1) {
    const entries: number[] = [];
    for (let symbol = 0; symbol < 6; symbol += 1) entries.push(reader.u16());
    symbols.push(entries[0] ?? 0);
  }
  reader.skip(380 + 56 + 109);
  const title = reader.cstr(40);
  reader.skip(41 + 41 + 201);
  const notes = reader.cstr(2048);
  reader.skip(6);
  reader.skip(41 + 206 + 52 + 32 + 16412 + 512);

  const seeds = [reader.i32(), reader.i32(), reader.i32(), reader.i32()];
  const seed0 = seeds[0] ?? 0;
  const seed1 = seeds[1] ?? 0;
  const seed2 = seeds[2] ?? 0;
  const seed3 = seeds[3] ?? 0;
  const val1 = (seed1 >>> 8) & 0xff;
  const val2 = seed0 << 8;
  const val3 = (val2 | val1) << 8;
  const val4 = (seed2 >>> 16) & 0xff;
  const val5 = (val4 | val3) << 8;
  const val6 = seed3 & 0xff;
  let key = val6 | val5;
  const seedBuffer = new Uint8Array(16);
  const seedView = new DataView(seedBuffer.buffer);
  seeds.forEach((seed, index) => {
    seedView.setInt32(index * 4, seed, true);
  });
  const numbers: number[] = [];
  for (let index = 0; index < 16; index += 1) {
    const offset = Math.floor(index / 4) * 4;
    numbers.push((seedView.getUint32(offset, true) >>> (index % 4)) % 32);
  }
  let random0 = seed0;
  let numberIndex = 0;
  const cells: number[] = [];
  const total = width * height;
  while (cells.length < total) {
    const chunkLength = reader.u32();
    if (chunkLength === 0) continue;
    const decoded: number[] = [];
    for (let index = 0; index < chunkLength; index += 1) {
      decoded.push(reader.i32() ^ key ^ random0);
      key = rotateLeft(key, numbers[numberIndex] ?? 0);
      random0 = (random0 + seed1) | 0;
      numberIndex = (numberIndex + 1) % 16;
    }
    let index = 0;
    while (index < decoded.length) {
      const element = decoded[index] ?? 0;
      let copyCount = 1;
      if ((element & 0x40000000) !== 0) {
        copyCount = (element & 0x3fffffff) >> 16;
        index += 1;
      }
      const value = decoded[index] ?? 0;
      for (let copy = 0; copy < copyCount; copy += 1) cells.push(value);
      index += 1;
    }
  }

  const smallBuffers: number[][] = [];
  for (let index = 0; index < smallStitchesCount; index += 1) {
    smallBuffers.push(Array.from(bytes.slice(reader.offset, reader.offset + 10)));
    reader.skip(10);
  }
  reader.skip(2);
  expect(reader.u16()).toBe(0);
  expect(jointsCount).toBe(0);
  expect(reader.offset).toBe(bytes.length);

  return {
    width,
    height,
    smallStitchesCount,
    jointsCount,
    palette,
    symbols,
    cells,
    smallBuffers,
    title,
    notes,
  };
}

const palette: XsdPaletteEntry[] = [
  {
    brandId: 0,
    number: '310',
    name: 'Black',
    color: { r: 10, g: 20, b: 30 },
    blend: { brandId: 0, number: '379', strands: 2 },
    strands: 2,
    symbol: 0x25a0,
  },
  {
    brandId: 1,
    number: '1234567890123',
    name: 'x'.repeat(50),
    color: { r: 255, g: 128, b: 0 },
    strands: 3,
    symbol: 0x41,
  },
];

function createPattern(): XsdPatternData {
  return {
    width: 2,
    height: 2,
    title: 'Testmuster',
    notes: 'Notiz',
    palette,
    cells: [{ full: 0 }, {}, { parts: { topLeft: 1, bottomRight: 0 } }, { full: 1 }],
  };
}

describe('getFlossColor', () => {
  it('looks up actual DMC and Anchor colours by numeric floss number', () => {
    expect(getFlossColor('dmc', '310')).toEqual({ name: 'Black', r: 0, g: 0, b: 0 });
    expect(getFlossColor('dmc', 'B5200')).toEqual({
      name: 'Snow White',
      r: 255,
      g: 255,
      b: 255,
    });
    expect(getFlossColor('anchor', '403')).toEqual({ name: 'Black', r: 21, g: 20, b: 21 });
    expect(getFlossColor('anchor', '1')).toEqual({
      name: 'White Bright',
      r: 255,
      g: 255,
      b: 255,
    });
  });

  it('returns undefined for unknown numbers and unsupported brands', () => {
    expect(getFlossColor('dmc', '99999')).toBeUndefined();
    expect(getFlossColor('anchor', undefined)).toBeUndefined();
    expect(getFlossColor('riolis', '310')).toBeUndefined();
    expect(getFlossColor('other', '310')).toBeUndefined();
  });
});

describe('encodeXsdPattern', () => {
  it('encodes palette, stitches and split cells in a decodable Pattern Maker file', () => {
    const bytes = encodeXsdPattern(createPattern());
    const parsed = parseXsd(bytes);

    expect(parsed.width).toBe(2);
    expect(parsed.height).toBe(2);
    expect(parsed.smallStitchesCount).toBe(1);
    expect(parsed.jointsCount).toBe(0);
    expect(parsed.title).toBe('Testmuster');
    expect(parsed.notes).toBe('Notiz');
    expect(parsed.palette).toHaveLength(2);
    expect(parsed.palette[0]).toMatchObject({
      brand: 0,
      number: '310',
      name: 'Black',
      color: [10, 20, 30],
      blends: [{ brand: 0, number: '379', strands: 2 }],
      strands: [2, 2, 2, 2, 2, 2, 2, 2],
    });
    expect(parsed.palette[1]?.number).toBe('1234567890');
    expect(parsed.palette[1]?.name).toBe('x'.repeat(40));
    expect(parsed.symbols).toEqual([0x25a0, 0x41]);
    expect(parsed.cells).toEqual([0, 0x0f000000, -2147483648, 0x00010000]);
    expect(parsed.smallBuffers[0]).toEqual([4 + 32, 0, 0, 0, 1, 0, 0, 0, 0, 0]);
  });

  it('is deterministic', () => {
    expect(encodeXsdPattern(createPattern())).toEqual(encodeXsdPattern(createPattern()));
  });

  it('rejects invalid palettes, cells and dimensions', () => {
    const tooManyPaletteEntries: XsdPaletteEntry[] = Array.from({ length: 241 }, () => ({
      brandId: 0,
      number: '1',
      name: 'Floss',
      color: { r: 0, g: 0, b: 0 },
      strands: 2,
      symbol: 0x41,
    }));
    expect(() =>
      encodeXsdPattern({
        ...createPattern(),
        palette: tooManyPaletteEntries,
      }),
    ).toThrow(/240/);

    expect(() =>
      encodeXsdPattern({
        ...createPattern(),
        cells: [{ full: 2 }, {}, {}, {}],
      }),
    ).toThrow(/palette/);

    expect(() =>
      encodeXsdPattern({
        ...createPattern(),
        cells: [{}, {}, {}],
      }),
    ).toThrow(/cell count/);

    expect(() =>
      encodeXsdPattern({
        ...createPattern(),
        width: 2,
        height: 2,
        cells: [{}, {}, {}, { parts: { topLeft: 0 } }],
      }),
    ).not.toThrow();
  });

  it('rejects more than 16384 small-stitch cells', () => {
    const cells = Array.from({ length: 16385 }, () => ({ parts: { topLeft: 0 } }));
    expect(() =>
      encodeXsdPattern({
        width: 16385,
        height: 1,
        title: 'Too many parts',
        palette: [palette[0] as XsdPaletteEntry],
        cells,
      }),
    ).toThrow(/16384/);
  });
});

describe('buildProjectXsd', () => {
  function createXsdProject() {
    const project = createProject('Kreuzstich', { id: 'project-1' });
    const image = {
      id: 'chart-1',
      kind: 'chart' as const,
      fileName: 'chart.png',
      displayName: 'Chart A',
      description: 'Beschreibung',
      mimeType: 'image/png',
      size: 10,
      width: 100,
      height: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    project.images = [image];
    const grid = createImageGrid('chart-1');
    grid.columns = 2;
    grid.rows = 2;
    project.grids = [grid];
    const flosses: Floss[] = [
      createFloss(
        {
          stitchType: 'cross',
          brand: 'dmc',
          number: '310',
          symbolId: 'u25a0',
          count: 2,
        },
        { id: 'floss-dmc' },
      ),
      createFloss(
        {
          stitchType: 'cross',
          brand: 'anchor',
          number: '123',
          number2: '456',
          count: 3,
        },
        { id: 'floss-anchor' },
      ),
      createFloss(
        {
          stitchType: 'half',
          brand: 'riolis',
          number: '9',
          count: 1,
        },
        { id: 'floss-riolis' },
      ),
    ];
    project.flosses = flosses;
    project.assignments = [
      {
        imageId: 'chart-1',
        flossId: 'floss-dmc',
        cells: [
          { row: 0, column: 0 },
          { row: 1, column: 0, part: 'bottomRight' },
          { row: 5, column: 0 },
        ],
        referenceCells: [],
        dismissedCandidates: [],
      },
      {
        imageId: 'chart-1',
        flossId: 'floss-anchor',
        cells: [{ row: 0, column: 1 }],
        referenceCells: [],
        dismissedCandidates: [],
      },
      {
        imageId: 'chart-1',
        flossId: 'floss-riolis',
        cells: [{ row: 1, column: 0, part: 'topLeft' }],
        referenceCells: [],
        dismissedCandidates: [],
      },
      {
        imageId: 'other-chart',
        flossId: 'floss-dmc',
        cells: [{ row: 1, column: 1 }],
        referenceCells: [],
        dismissedCandidates: [],
      },
    ];
    return { project, grid, image };
  }

  it('maps flosses, brands, symbols, cells and project file name to XSD', () => {
    const { project } = createXsdProject();
    const result = buildProjectXsd({ project });
    expect(result.fileName).toBe('Kreuzstich.xsd');
    expect(result.width).toBe(2);
    expect(result.height).toBe(2);
    expect(result.imageCount).toBe(1);
    expect(result.paletteSize).toBe(3);

    const parsed = parseXsd(result.bytes);
    expect(parsed.title).toBe('Kreuzstich');
    expect(parsed.notes).toBe('Beschreibung');
    expect(parsed.palette.map((entry) => entry.brand)).toEqual([1, 0, 11]);
    expect(parsed.palette.map((entry) => entry.number)).toEqual(['123', '310', '9']);
    expect(parsed.palette[0]).toMatchObject({
      name: 'Blue Purple Dark',
      color: [54, 58, 107],
    });
    expect(parsed.palette[1]).toMatchObject({ name: 'Black', color: [0, 0, 0] });
    expect(parsed.palette[2]?.name).toBe('Half');
    expect(parsed.palette[0]?.blends).toEqual([{ brand: 1, number: '456', strands: 3 }]);
    expect(parsed.palette[0]?.strands).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
    expect(parsed.symbols).toEqual(['1'.codePointAt(0), '■'.codePointAt(0), '9'.codePointAt(0)]);
    expect(parsed.cells[0]).toBe(1 << 16);
    expect(parsed.cells[1]).toBe(0);
    expect(parsed.cells[2]).toBe(-2147483648);
    expect(parsed.cells[3]).toBe(0x0f000000);
    expect(parsed.smallBuffers).toEqual([[36, 0, 0, 0, 2, 0, 0, 1, 0, 0]]);
  });

  function addSecondChart(
    project: ReturnType<typeof createProject>,
    grid: ReturnType<typeof createImageGrid>,
  ) {
    const secondImage = {
      id: 'chart-2',
      kind: 'chart' as const,
      fileName: 'chart-2.png',
      displayName: 'Chart B',
      description: 'Zweite Beschreibung',
      mimeType: 'image/png',
      size: 12,
      width: 100,
      height: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const secondGrid = createImageGrid('chart-2');
    secondGrid.columns = 3;
    secondGrid.rows = 1;
    project.images = [...project.images, secondImage];
    project.grids = [grid, secondGrid];
    project.assignments.push({
      imageId: 'chart-2',
      flossId: 'floss-anchor',
      cells: [{ row: 0, column: 2 }],
      referenceCells: [],
      dismissedCandidates: [],
    });
  }

  it('combines all chart images into one XSD in image order', () => {
    const { project, grid } = createXsdProject();
    addSecondChart(project, grid);

    const result = buildProjectXsd({ project });
    expect(result.fileName).toBe('Kreuzstich.xsd');
    expect(result.width).toBe(3);
    expect(result.height).toBe(3);
    expect(result.imageCount).toBe(2);

    const parsed = parseXsd(result.bytes);
    expect(parsed.notes).toBe('Beschreibung\nZweite Beschreibung');
    expect(parsed.cells).toEqual([
      1 << 16,
      0,
      0x0f000000,
      -2147483648,
      0x0f000000,
      0x0f000000,
      0x0f000000,
      0x0f000000,
      0,
    ]);
    expect(parsed.smallBuffers).toHaveLength(1);
  });

  it('arranges chart grids horizontally', () => {
    const { project, grid } = createXsdProject();
    addSecondChart(project, grid);
    project.xsdImagePositions = [
      { imageId: 'chart-1', row: 0, column: 0 },
      { imageId: 'chart-2', row: 0, column: 1 },
    ];

    const result = buildProjectXsd({ project });
    expect(result.width).toBe(5);
    expect(result.height).toBe(2);
    const parsed = parseXsd(result.bytes);
    expect(parsed.cells).toEqual([
      1 << 16,
      0,
      0x0f000000,
      0x0f000000,
      0,
      -2147483648,
      0x0f000000,
      0x0f000000,
      0x0f000000,
      0x0f000000,
    ]);
  });

  it('arranges chart grids in a configurable meta grid', () => {
    const { project, grid } = createXsdProject();
    addSecondChart(project, grid);
    const thirdImage = {
      id: 'chart-3',
      kind: 'chart' as const,
      fileName: 'chart-3.png',
      displayName: 'Chart C',
      mimeType: 'image/png',
      size: 10,
      width: 100,
      height: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const thirdGrid = createImageGrid('chart-3');
    thirdGrid.columns = 1;
    thirdGrid.rows = 2;
    project.images = [...project.images, thirdImage];
    project.grids = [...project.grids, thirdGrid];
    project.assignments.push({
      imageId: 'chart-3',
      flossId: 'floss-anchor',
      cells: [{ row: 1, column: 0 }],
      referenceCells: [],
      dismissedCandidates: [],
    });
    project.xsdImagePositions = [
      { imageId: 'chart-1', row: 0, column: 0 },
      { imageId: 'chart-2', row: 0, column: 1 },
      { imageId: 'chart-3', row: 1, column: 0 },
    ];

    const result = buildProjectXsd({ project });
    expect(result.width).toBe(5);
    expect(result.height).toBe(4);
    expect(result.imageCount).toBe(3);
    const parsed = parseXsd(result.bytes);
    const expected = new Array<number>(20).fill(0x0f000000);
    expected[0] = 1 << 16;
    expected[1] = 0;
    expected[4] = 0;
    expected[5] = -2147483648;
    expected[15] = 0;
    expect(parsed.cells).toEqual(expected);
  });

  it('rejects a project without valid grids', () => {
    const { project, grid } = createXsdProject();
    grid.columns = 0;
    expect(() => buildProjectXsd({ project })).toThrow(/Raster/);
  });
});
