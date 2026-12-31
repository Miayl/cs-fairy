import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createImageGrid } from '../../domain/gridding/model';
import { createFloss, createProject, type Project } from '../../domain/project/model';
import { getRectificationKey } from '../image/rectify';
import {
  buildProjectArchive,
  buildProjectArchiveFileName,
  decodeProjectArchive,
  decodeProjectArchiveFile,
  MAX_PROJECT_ARCHIVE_BYTES,
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_FORMAT_VERSION,
  ProjectArchiveError,
} from './project-archive';

function createFixture() {
  const project = createProject('Mein Projekt', {
    id: 'project-1',
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  project.images = [
    {
      id: 'image-chart',
      kind: 'chart',
      fileName: 'chart.png',
      mimeType: 'image/png',
      size: 3,
      width: 10,
      height: 20,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'image-key',
      kind: 'key',
      fileName: 'key.jpg',
      mimeType: 'image/jpeg',
      size: 4,
      width: 5,
      height: 6,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  project.grids = [createImageGrid('image-chart')];
  project.flosses = [
    createFloss(
      {
        stitchType: 'cross',
        count: 3,
        brand: 'dmc',
        number: '310',
        symbolIcon: 'data:image/png;base64,AAAA',
      },
      { id: 'floss-1', now: new Date('2026-01-01T00:00:00.000Z') },
    ),
  ];
  project.assignments = [
    {
      imageId: 'image-chart',
      flossId: 'floss-1',
      cells: [{ row: 0, column: 0, part: 'topRight' }],
      referenceCells: [{ row: 0, column: 0, part: 'topRight' }],
      dismissedCandidates: [],
    },
  ];
  project.keyFlossCandidates = [
    {
      id: 'image-key:legend-row:0',
      keyImageId: 'image-key',
      brand: 'anchor',
      stitchType: 'cross',
      count: 2,
      count2: 2,
      number: '110',
      symbolIcon: 'data:image/png;base64,BBBB',
    },
  ];
  project.keyFlossDiscards = [
    {
      id: 'image-key:legend-discard:0',
      keyImageId: 'image-key',
      reason: 'number-unreadable',
      previewImage: 'data:image/png;base64,CCCC',
    },
  ];
  const images = [
    { imageId: 'image-chart', blob: new Blob(['abc'], { type: 'image/png' }) },
    { imageId: 'image-key', blob: new Blob(['wxyz'], { type: 'image/jpeg' }) },
  ];
  return { project, images };
}

async function readArchiveJson(bytes: Uint8Array, path: string): Promise<unknown> {
  const entries = unzipSync(bytes);
  const entry = entries[path];
  if (!entry) throw new Error(`Missing test entry: ${path}`);
  return JSON.parse(strFromU8(entry));
}

async function rewriteArchive(
  bytes: Uint8Array,
  mutate: (entries: Record<string, Uint8Array>) => void,
): Promise<Uint8Array> {
  const entries = unzipSync(bytes);
  mutate(entries);
  return zipSync(entries);
}

describe('project archive', () => {
  it('preserves optional image display names and descriptions', async () => {
    const { project, images } = createFixture();
    project.images[0].displayName = 'Cover chart';
    project.images[0].description = 'Front page\nCheck colors';

    const bytes = await buildProjectArchive({ project, images });
    const decoded = await decodeProjectArchive(bytes);

    expect(decoded.project.images[0]).toMatchObject({
      fileName: 'chart.png',
      displayName: 'Cover chart',
      description: 'Front page\nCheck colors',
    });
  });

  it('rejects invalid optional image display names or descriptions', async () => {
    const { project, images } = createFixture();
    const bytes = await buildProjectArchive({ project, images });
    const tampered = await rewriteArchive(bytes, (entries) => {
      const projectEntry = entries['project.json'];
      const projectJson = projectEntry ? JSON.parse(strFromU8(projectEntry)) : null;
      if (!projectJson) throw new Error('Missing project.json');
      projectJson.images[0].displayName = 42;
      entries['project.json'] = strToU8(JSON.stringify(projectJson));
    });

    await expect(decodeProjectArchive(tampered)).rejects.toThrow(
      'Die Bildangaben im Projektzustand sind ungültig.',
    );
  });

  it('builds and decodes a versioned archive with project and images', async () => {
    const { project, images } = createFixture();
    const now = new Date('2026-02-03T04:05:06.000Z');
    const bytes = await buildProjectArchive({
      project,
      images,
      now,
      appVersion: '9.9.9',
    });

    const manifest = await readArchiveJson(bytes, 'manifest.json');
    expect(manifest).toMatchObject({
      format: PROJECT_ARCHIVE_FORMAT,
      formatVersion: PROJECT_ARCHIVE_FORMAT_VERSION,
      exportedAt: now.toISOString(),
      appVersion: '9.9.9',
      project: {
        id: project.id,
        name: project.name,
        schemaVersion: project.schemaVersion,
        revision: project.revision,
      },
    });
    const entries = unzipSync(bytes);
    expect(Object.keys(entries).sort()).toEqual([
      'images/001-image-chart.png',
      'images/002-image-key.jpg',
      'manifest.json',
      'project.json',
    ]);
    expect(manifest).not.toHaveProperty('entries.history');

    const decoded = await decodeProjectArchive(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
    expect(decoded.manifest.formatVersion).toBe(1);
    expect(decoded.project).toEqual(project);
    expect(decoded).not.toHaveProperty('history');
    expect(decoded.images).toHaveLength(2);
    expect(decoded.images[0]?.blob.type).toBe('image/png');
    expect(await decoded.images[0]?.blob.text()).toBe('abc');
    expect(decoded.images[1]?.blob.type).toBe('image/jpeg');
    expect(await decoded.images[1]?.blob.text()).toBe('wxyz');
    expect(decoded.manifest.entries.images[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(decoded.rectifiedImages).toEqual([]);
  });

  it('round-trips cached rectified images in the archive', async () => {
    const { project, images } = createFixture();
    const grid = project.grids[0];
    if (!grid) throw new Error('Expected grid in fixture');
    const gridKey = getRectificationKey(grid);
    const bytes = await buildProjectArchive({
      project,
      images,
      rectifiedImages: [
        {
          imageId: 'image-chart',
          gridKey,
          blob: new Blob(['fake-png'], { type: 'image/png' }),
        },
      ],
    });
    const entries = unzipSync(bytes);
    expect(Object.keys(entries)).toContain('rectified/001-image-chart.png');
    const decoded = await decodeProjectArchive(bytes);
    expect(decoded.manifest.entries.rectifiedImages).toHaveLength(1);
    expect(decoded.rectifiedImages).toHaveLength(1);
    expect(decoded.rectifiedImages[0]).toMatchObject({
      imageId: 'image-chart',
      gridKey,
    });
    expect(decoded.rectifiedImages[0]?.blob.type).toBe('image/png');
    expect(await decoded.rectifiedImages[0]?.blob.text()).toBe('fake-png');
  });

  it('rejects rectified images that do not belong to a project image', async () => {
    const { project, images } = createFixture();
    await expect(
      buildProjectArchive({
        project,
        images,
        rectifiedImages: [
          {
            imageId: 'missing-image',
            gridKey: 'grid-key',
            blob: new Blob(['fake-png'], { type: 'image/png' }),
          },
        ],
      }),
    ).rejects.toThrow('Ein begradigtes Bild gehört zu keinem Bild des Projekts.');
  });

  it('builds a safe download filename', () => {
    expect(
      buildProjectArchiveFileName({ name: 'Mein: Projekt / Test?' }, new Date('2026-02-03Z')),
    ).toBe('Mein_ Projekt _ Test_-2026-02-03.csfairy');
    expect(buildProjectArchiveFileName({ name: '   ' }, new Date('2026-02-03Z'))).toBe(
      'projekt-2026-02-03.csfairy',
    );
  });

  it('rejects invalid archives and unsupported versions', async () => {
    await expect(decodeProjectArchive(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(
      ProjectArchiveError,
    );
    await expect(decodeProjectArchive(new Uint8Array())).rejects.toThrow(
      'Die Projektdatei ist leer.',
    );

    const missingManifest = zipSync({ 'project.json': strToU8('{}') });
    await expect(decodeProjectArchive(missingManifest)).rejects.toThrow(
      'Das Projektarchiv enthält kein manifest.json.',
    );

    const wrongFormat = zipSync({
      'manifest.json': strToU8(JSON.stringify({ format: 'other', formatVersion: 1 })),
    });
    await expect(decodeProjectArchive(wrongFormat)).rejects.toThrow(
      'Die Datei ist kein cs-fairy-Projektarchiv.',
    );

    const newerVersion = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ format: PROJECT_ARCHIVE_FORMAT, formatVersion: 99 }),
      ),
    });
    await expect(decodeProjectArchive(newerVersion)).rejects.toThrow(
      'Das Projektarchiv verwendet die neuere Formatversion 99.',
    );
  });

  it('rejects tampered archives, unsafe paths and mismatched metadata', async () => {
    const { project, images } = createFixture();
    const valid = await buildProjectArchive({ project, images });

    const badChecksum = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      manifest.entries.images[0].sha256 = '0'.repeat(64);
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(badChecksum)).rejects.toThrow(
      'Die Prüfsumme der Bilddatei „chart.png“ stimmt nicht.',
    );

    const missingImage = await rewriteArchive(valid, (entries) => {
      delete entries['images/002-image-key.jpg'];
    });
    await expect(decodeProjectArchive(missingImage)).rejects.toThrow(
      'Der Eintrag „images/002-image-key.jpg“ fehlt im Projektarchiv.',
    );

    const unsafePath = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      manifest.entries.images[0].path = '../evil.png';
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(unsafePath)).rejects.toThrow(
      'Ein Bildeintrag im manifest.json ist ungültig.',
    );

    const mismatchedId = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      manifest.project.id = 'other-project';
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(mismatchedId)).rejects.toThrow(
      'Die Projekt-ID im Manifest und im Projektzustand stimmt nicht überein.',
    );
  });

  it('rejects archives with a project payload for a newer schema', async () => {
    const { project, images } = createFixture();
    const valid = await buildProjectArchive({ project, images });
    const newer = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      manifest.project.schemaVersion = 2;
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(newer)).rejects.toThrow(
      'Das Projekt wurde mit einer neueren cs-fairy-Version erstellt (Schema 2).',
    );
  });

  it('throws when an image blob is missing during export', async () => {
    const { project } = createFixture();
    await expect(buildProjectArchive({ project, images: [] })).rejects.toThrow(
      'Bilddatei für „chart.png“ wurde nicht gefunden.',
    );
  });

  it('normalizes an imported project payload through basic validation', async () => {
    const { project, images } = createFixture();
    project.name = 'Geändert';
    const bytes = await buildProjectArchive({ project, images });
    const decoded = await decodeProjectArchive(bytes);
    expect((decoded.project as Project).name).toBe('Geändert');
  });

  it('rejects non-image manifest MIME types', async () => {
    const { project, images } = createFixture();
    const valid = await buildProjectArchive({ project, images });
    const badMime = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      manifest.entries.images[0].mimeType = 'text/html';
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(badMime)).rejects.toThrow(
      'Ein Bildeintrag im manifest.json ist ungültig.',
    );

    const unknownImageMime = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      manifest.entries.images[0].mimeType = 'image/unknown';
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(unknownImageMime)).rejects.toThrow(
      'Ein Bildeintrag im manifest.json ist ungültig.',
    );
  });

  it('preserves image rotation and rejects invalid rotations in archives', async () => {
    const { project, images } = createFixture();
    project.images[0].rotation = 90;
    const bytes = await buildProjectArchive({ project, images });
    const decoded = await decodeProjectArchive(bytes);
    expect(decoded.project.images[0]?.rotation).toBe(90);

    const tampered = await rewriteArchive(bytes, (entries) => {
      const projectEntry = entries['project.json'];
      const projectJson = projectEntry ? JSON.parse(strFromU8(projectEntry)) : null;
      if (!projectJson) throw new Error('Missing project.json');
      projectJson.images[0].rotation = 45;
      entries['project.json'] = strToU8(JSON.stringify(projectJson));
    });
    await expect(decodeProjectArchive(tampered)).rejects.toThrow(
      'Die Bildangaben im Projektzustand sind ungültig.',
    );
  });

  it('rejects archived image files whose header dimensions exceed limits', async () => {
    const { project, images } = createFixture();
    const header = new Uint8Array(24);
    header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    header.set([0, 0, 0, 13], 8);
    header.set([0x49, 0x48, 0x44, 0x52], 12);
    header.set([0x00, 0x00, 0x4e, 0x21], 16);
    header.set([0x00, 0x00, 0x00, 0x64], 20);
    images[0] = { imageId: 'image-chart', blob: new Blob([header], { type: 'image/png' }) };
    const bytes = await buildProjectArchive({ project, images });
    await expect(decodeProjectArchive(bytes)).rejects.toThrow('hat zu große Abmessungen');
  });

  it('rejects archives with more than 50 project images', async () => {
    const { project, images } = createFixture();
    const valid = await buildProjectArchive({ project, images });
    const tooManyImages = await rewriteArchive(valid, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()));
      for (let index = 0; index < 49; index += 1) {
        manifest.entries.images.push({
          imageId: `extra-${index}`,
          path: `images/extra-${index}.png`,
          mimeType: 'image/png',
          size: 0,
        });
      }
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(decodeProjectArchive(tooManyImages)).rejects.toThrow(
      'Das Projektarchiv enthält zu viele Bilder (maximal 50).',
    );
  });

  it('rejects projects with more than 50 images during export', async () => {
    const { project } = createFixture();
    project.images = Array.from({ length: 51 }, (_, index) => ({
      id: `image-${index}`,
      kind: 'chart' as const,
      fileName: `image-${index}.png`,
      mimeType: 'image/png',
      size: 1,
      width: 10,
      height: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    }));
    await expect(buildProjectArchive({ project, images: [] })).rejects.toThrow(
      'Das Projekt enthält zu viele Bilder (maximal 50).',
    );
  });

  it('rejects zip archives with too many entries', async () => {
    const entries: Record<string, Uint8Array> = {};
    for (let index = 0; index < 129; index += 1) {
      entries[`file-${index}.txt`] = strToU8('x');
    }
    await expect(decodeProjectArchive(zipSync(entries))).rejects.toThrow(
      'Das Projektarchiv enthält zu viele Dateien (maximal 128).',
    );
  });

  it('rejects oversized archive files before reading their contents', async () => {
    let readContents = false;
    const file = {
      size: MAX_PROJECT_ARCHIVE_BYTES + 1,
      arrayBuffer: async () => {
        readContents = true;
        return new ArrayBuffer(0);
      },
    } as unknown as Blob;
    await expect(decodeProjectArchiveFile(file)).rejects.toThrow(
      'Die Archivdatei ist zu groß (maximal 512 MB).',
    );
    expect(readContents).toBe(false);
  });

  it('strips external image URLs and malformed entries from imported projects', async () => {
    const { project, images } = createFixture();
    const valid = await buildProjectArchive({ project, images });
    const tampered = await rewriteArchive(valid, (entries) => {
      const payload = JSON.parse(strFromU8(entries['project.json'] ?? new Uint8Array()));
      payload.flosses[0].symbolIcon = 'https://tracker.example/icon.png';
      payload.grids = [null];
      payload.flosses.push(null);
      payload.keyFlossCandidates[0].symbolIcon = 'https://tracker.example/candidate.png';
      payload.keyFlossDiscards[0].previewImage = 'data:image/svg+xml;base64,AAAA';
      entries['project.json'] = strToU8(JSON.stringify(payload));
    });
    const decoded = await decodeProjectArchive(tampered);
    expect(decoded.project.flosses).toHaveLength(1);
    expect(decoded.project.flosses[0]?.symbolIcon).toBeUndefined();
    expect(decoded.project.grids).toEqual([]);
    expect(decoded.project.keyFlossCandidates[0]?.symbolIcon).toBeUndefined();
    expect(decoded.project.keyFlossDiscards[0]?.previewImage).toBeUndefined();
  });
});
