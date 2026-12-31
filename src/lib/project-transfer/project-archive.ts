import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from 'fflate';
import packageInfo from '../../../package.json';
import { isImageRotation } from '../../domain/project/image-rotation';
import { MAX_PROJECT_IMAGES, type Project } from '../../domain/project/model';
import { sha256Hex } from '../crypto/sha256';
import { parseImageHeaderDimensions } from '../images/image-header';
import { exceedsImageLimits, MAX_IMAGE_FILE_BYTES } from '../images/image-limits';
import { extensionForImageMimeType } from '../images/image-mime';
import { isSafeImageMimeType, isSafeStorageId } from '../security/validation';
import { normalizeProject } from '../storage/project-normalization';
import { isRecord } from '../type-guards';

export const PROJECT_ARCHIVE_FORMAT = 'cs-fairy-project';
export const PROJECT_ARCHIVE_FORMAT_VERSION = 1;
export const PROJECT_ARCHIVE_EXTENSION = '.csfairy';

const PROJECT_SCHEMA_VERSION = 1;
export const MAX_PROJECT_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_PROJECT_BYTES = 32 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 128;
const MAX_ARCHIVE_PATH_LENGTH = 512;
const MAX_ARCHIVE_MEGABYTES = MAX_PROJECT_ARCHIVE_BYTES / (1024 * 1024);
const ARCHIVE_FILE_TOO_LARGE_MESSAGE = `Die Archivdatei ist zu groß (maximal ${MAX_ARCHIVE_MEGABYTES} MB).`;
const PROJECT_ARCHIVE_TOO_LARGE_MESSAGE = `Das Projektarchiv ist zu groß (maximal ${MAX_ARCHIVE_MEGABYTES} MB).`;

export class ProjectArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectArchiveError';
  }
}

export interface ProjectArchiveManifestImage {
  imageId: string;
  path: string;
  mimeType: string;
  size: number;
  sha256?: string;
}

export interface ProjectArchiveManifestRectifiedImage {
  imageId: string;
  gridKey: string;
  path: string;
  mimeType: string;
  size: number;
  sha256?: string;
}

export interface ProjectArchiveManifest {
  format: typeof PROJECT_ARCHIVE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  appVersion: string;
  project: {
    id: string;
    name: string;
    schemaVersion: number;
    revision: number;
  };
  entries: {
    project: string;
    images: ProjectArchiveManifestImage[];
    rectifiedImages: ProjectArchiveManifestRectifiedImage[];
  };
}

export interface ProjectArchiveImageInput {
  imageId: string;
  blob: Blob;
}

export interface ProjectArchiveRectifiedImageInput {
  imageId: string;
  gridKey: string;
  blob: Blob;
}

export interface ProjectArchiveData {
  manifest: ProjectArchiveManifest;
  project: Project;
  images: Array<{ imageId: string; blob: Blob }>;
  rectifiedImages: Array<{ imageId: string; gridKey: string; blob: Blob }>;
}

export interface BuildProjectArchiveInput {
  project: Project;
  images: ReadonlyArray<ProjectArchiveImageInput>;
  rectifiedImages?: ReadonlyArray<ProjectArchiveRectifiedImageInput>;
  now?: Date;
  appVersion?: string;
}

function fail(message: string): never {
  throw new ProjectArchiveError(message);
}

function assertArchiveByteLength(byteLength: number): void {
  if (byteLength > MAX_PROJECT_ARCHIVE_BYTES) {
    fail(ARCHIVE_FILE_TOO_LARGE_MESSAGE);
  }
}

function assertConsistentEntrySizes(file: {
  name: string;
  compression: number;
  size: number;
  originalSize: number;
}): void {
  if (file.compression === 0 && file.originalSize !== file.size) {
    fail(`Der Eintrag „${file.name}“ im Projektarchiv hat ungültige Größenangaben.`);
  }
}

interface ProjectArchiveFileMetadata {
  path: string;
  mimeType: string;
  size: number;
  sha256?: string;
}

function isArchiveFileMetadata(value: unknown): value is ProjectArchiveFileMetadata {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    isSafeArchivePath(value.path) &&
    isSafeImageMimeType(value.mimeType) &&
    typeof value.size === 'number' &&
    Number.isInteger(value.size) &&
    value.size >= 0 &&
    value.size <= MAX_IMAGE_FILE_BYTES &&
    (value.sha256 === undefined || typeof value.sha256 === 'string')
  );
}

function isSafeArchivePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  return path
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function sanitizePathSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

function parseJson(bytes: Uint8Array, label: string): unknown {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    fail(`Die Datei „${label}“ im Projektarchiv ist kein gültiges JSON.`);
  }
}

function parseManifest(raw: unknown): ProjectArchiveManifest {
  if (!isRecord(raw)) fail('Das Projektarchiv enthält kein gültiges manifest.json.');
  if (raw.format !== PROJECT_ARCHIVE_FORMAT) {
    fail('Die Datei ist kein cs-fairy-Projektarchiv.');
  }
  const formatVersion = raw.formatVersion;
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1) {
    fail('Das Projektarchiv hat eine ungültige Formatversion.');
  }
  if (formatVersion > PROJECT_ARCHIVE_FORMAT_VERSION) {
    fail(
      `Das Projektarchiv verwendet die neuere Formatversion ${formatVersion}. Bitte aktualisiere cs-fairy.`,
    );
  }
  if (
    typeof raw.exportedAt !== 'string' ||
    typeof raw.appVersion !== 'string' ||
    !isRecord(raw.project) ||
    !isRecord(raw.entries)
  ) {
    fail('Das Projektarchiv hat ein unvollständiges manifest.json.');
  }

  const manifestProject = raw.project;
  if (
    typeof manifestProject.id !== 'string' ||
    manifestProject.id.length === 0 ||
    typeof manifestProject.name !== 'string' ||
    typeof manifestProject.schemaVersion !== 'number' ||
    !Number.isInteger(manifestProject.schemaVersion) ||
    typeof manifestProject.revision !== 'number' ||
    !Number.isInteger(manifestProject.revision)
  ) {
    fail('Die Projektangaben im manifest.json sind ungültig.');
  }

  const entries = raw.entries;
  if (typeof entries.project !== 'string' || !isSafeArchivePath(entries.project)) {
    fail('Der Projektpfad im manifest.json ist ungültig.');
  }
  if (!Array.isArray(entries.images)) {
    fail('Die Bildliste im manifest.json ist ungültig.');
  }
  if (entries.images.length > MAX_PROJECT_IMAGES) {
    fail(`Das Projektarchiv enthält zu viele Bilder (maximal ${MAX_PROJECT_IMAGES}).`);
  }

  const seenImageIds = new Set<string>();
  const seenPaths = new Set<string>([entries.project]);
  const images: ProjectArchiveManifestImage[] = [];
  for (const entry of entries.images) {
    if (!isRecord(entry)) fail('Ein Bildeintrag im manifest.json ist ungültig.');
    if (
      typeof entry.imageId !== 'string' ||
      entry.imageId.length === 0 ||
      !isArchiveFileMetadata(entry)
    ) {
      fail('Ein Bildeintrag im manifest.json ist ungültig.');
    }
    if (seenImageIds.has(entry.imageId) || seenPaths.has(entry.path)) {
      fail('Das manifest.json enthält doppelte Bild-IDs oder Pfade.');
    }
    seenImageIds.add(entry.imageId);
    seenPaths.add(entry.path);
    images.push({
      imageId: entry.imageId,
      path: entry.path,
      mimeType: entry.mimeType,
      size: entry.size,
      ...(typeof entry.sha256 === 'string' ? { sha256: entry.sha256 } : {}),
    });
  }

  const rectifiedImages: ProjectArchiveManifestRectifiedImage[] = [];
  if (entries.rectifiedImages !== undefined) {
    if (!Array.isArray(entries.rectifiedImages) || entries.rectifiedImages.length > images.length) {
      fail('Die Liste begradigter Bilder im manifest.json ist ungültig.');
    }
    const seenRectifiedIds = new Set<string>();
    for (const entry of entries.rectifiedImages) {
      if (!isRecord(entry)) {
        fail('Ein Eintrag für ein begradigtes Bild im manifest.json ist ungültig.');
      }
      if (
        typeof entry.imageId !== 'string' ||
        !seenImageIds.has(entry.imageId) ||
        seenRectifiedIds.has(entry.imageId) ||
        typeof entry.gridKey !== 'string' ||
        entry.gridKey.length === 0 ||
        !isArchiveFileMetadata(entry) ||
        seenPaths.has(entry.path)
      ) {
        fail('Ein Eintrag für ein begradigtes Bild im manifest.json ist ungültig.');
      }
      seenRectifiedIds.add(entry.imageId);
      seenPaths.add(entry.path);
      rectifiedImages.push({
        imageId: entry.imageId,
        gridKey: entry.gridKey,
        path: entry.path,
        mimeType: entry.mimeType,
        size: entry.size,
        ...(typeof entry.sha256 === 'string' ? { sha256: entry.sha256 } : {}),
      });
    }
  }

  return {
    format: PROJECT_ARCHIVE_FORMAT,
    formatVersion,
    exportedAt: raw.exportedAt,
    appVersion: raw.appVersion,
    project: {
      id: manifestProject.id,
      name: manifestProject.name,
      schemaVersion: manifestProject.schemaVersion,
      revision: manifestProject.revision,
    },
    entries: {
      project: entries.project,
      images,
      rectifiedImages,
    },
  };
}

function isProjectPayload(value: unknown): value is Project {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    isSafeStorageId(value.id) &&
    typeof value.name === 'string' &&
    typeof value.schemaVersion === 'number' &&
    Number.isInteger(value.schemaVersion) &&
    Array.isArray(value.images)
  );
}

export async function buildProjectArchive(input: BuildProjectArchiveInput): Promise<Uint8Array> {
  const { project } = input;
  if (project.images.length > MAX_PROJECT_IMAGES) {
    fail(`Das Projekt enthält zu viele Bilder (maximal ${MAX_PROJECT_IMAGES}).`);
  }
  const blobsById = new Map(input.images.map((image) => [image.imageId, image.blob]));
  const files: Zippable = {};
  const manifestImages: ProjectArchiveManifestImage[] = [];
  const seenImageIds = new Set<string>();
  let archiveBytes = 0;

  for (const [index, projectImage] of project.images.entries()) {
    if (seenImageIds.has(projectImage.id)) {
      fail('Das Projekt enthält doppelte Bild-IDs.');
    }
    seenImageIds.add(projectImage.id);
    const blob = blobsById.get(projectImage.id);
    if (!blob) {
      fail(`Bilddatei für „${projectImage.fileName}“ wurde nicht gefunden.`);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.byteLength > MAX_IMAGE_FILE_BYTES) {
      fail(
        `Die Bilddatei für „${projectImage.fileName}“ ist zu groß (maximal ${MAX_IMAGE_FILE_BYTES / (1024 * 1024)} MB).`,
      );
    }
    archiveBytes += bytes.byteLength;
    if (archiveBytes > MAX_PROJECT_ARCHIVE_BYTES) {
      fail(PROJECT_ARCHIVE_TOO_LARGE_MESSAGE);
    }
    const mimeType = projectImage.mimeType || blob.type || 'application/octet-stream';
    const safeId = sanitizePathSegment(projectImage.id) || `image-${index + 1}`;
    const path = `images/${String(index + 1).padStart(3, '0')}-${safeId}.${extensionForImageMimeType(mimeType)}`;
    const sha256 = await sha256Hex(bytes);
    files[path] = [bytes, { level: 0 }];
    manifestImages.push({
      imageId: projectImage.id,
      path,
      mimeType,
      size: bytes.byteLength,
      ...(sha256 ? { sha256 } : {}),
    });
  }

  const manifestRectifiedImages: ProjectArchiveManifestRectifiedImage[] = [];
  if (input.rectifiedImages && input.rectifiedImages.length > 0) {
    const seenRectifiedIds = new Set<string>();
    for (const [index, rectified] of input.rectifiedImages.entries()) {
      if (!seenImageIds.has(rectified.imageId)) {
        fail('Ein begradigtes Bild gehört zu keinem Bild des Projekts.');
      }
      if (seenRectifiedIds.has(rectified.imageId)) {
        fail('Das Projekt enthält mehrere begradigte Versionen desselben Bildes.');
      }
      if (!rectified.gridKey) {
        fail('Ein begradigtes Bild hat keinen gültigen Raster-Schlüssel.');
      }
      seenRectifiedIds.add(rectified.imageId);
      const projectImage = project.images.find((image) => image.id === rectified.imageId);
      const bytes = new Uint8Array(await rectified.blob.arrayBuffer());
      if (bytes.byteLength > MAX_IMAGE_FILE_BYTES) {
        fail(
          `Die begradigte Bilddatei für „${projectImage?.fileName ?? rectified.imageId}“ ist zu groß (maximal ${MAX_IMAGE_FILE_BYTES / (1024 * 1024)} MB).`,
        );
      }
      archiveBytes += bytes.byteLength;
      if (archiveBytes > MAX_PROJECT_ARCHIVE_BYTES) {
        fail(PROJECT_ARCHIVE_TOO_LARGE_MESSAGE);
      }
      const mimeType = rectified.blob.type || 'image/png';
      const safeId = sanitizePathSegment(rectified.imageId) || `image-${index + 1}`;
      const path = `rectified/${String(index + 1).padStart(3, '0')}-${safeId}.${extensionForImageMimeType(mimeType)}`;
      const sha256 = await sha256Hex(bytes);
      files[path] = [bytes, { level: 0 }];
      manifestRectifiedImages.push({
        imageId: rectified.imageId,
        gridKey: rectified.gridKey,
        path,
        mimeType,
        size: bytes.byteLength,
        ...(sha256 ? { sha256 } : {}),
      });
    }
  }

  const manifest: ProjectArchiveManifest = {
    format: PROJECT_ARCHIVE_FORMAT,
    formatVersion: PROJECT_ARCHIVE_FORMAT_VERSION,
    exportedAt: (input.now ?? new Date()).toISOString(),
    appVersion: input.appVersion ?? packageInfo.version,
    project: {
      id: project.id,
      name: project.name,
      schemaVersion: project.schemaVersion,
      revision: project.revision,
    },
    entries: {
      project: 'project.json',
      images: manifestImages,
      rectifiedImages: manifestRectifiedImages,
    },
  };

  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  const projectBytes = strToU8(JSON.stringify(project, null, 2));
  if (
    archiveBytes + manifestBytes.byteLength + projectBytes.byteLength >
    MAX_PROJECT_ARCHIVE_BYTES
  ) {
    fail(PROJECT_ARCHIVE_TOO_LARGE_MESSAGE);
  }
  files['manifest.json'] = manifestBytes;
  files['project.json'] = projectBytes;

  const archive = zipSync(files, {
    level: 6,
    mtime: input.now ?? new Date(),
  });
  if (archive.byteLength > MAX_PROJECT_ARCHIVE_BYTES) {
    fail(PROJECT_ARCHIVE_TOO_LARGE_MESSAGE);
  }
  return archive;
}

export function buildProjectArchiveFileName(
  project: Pick<Project, 'name'>,
  now: Date = new Date(),
): string {
  const safeName =
    Array.from(project.name.trim(), (character) => (character.charCodeAt(0) < 32 ? '_' : character))
      .join('')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .slice(0, 80)
      .trim() || 'projekt';
  return `${safeName}-${now.toISOString().slice(0, 10)}${PROJECT_ARCHIVE_EXTENSION}`;
}

export async function decodeProjectArchive(
  input: ArrayBuffer | Uint8Array,
): Promise<ProjectArchiveData> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  assertArchiveByteLength(bytes.byteLength);
  if (bytes.byteLength === 0) {
    fail('Die Projektdatei ist leer.');
  }

  let manifestBytes: Uint8Array | undefined;
  let expectedManifestBytes = 0;
  try {
    let manifestCount = 0;
    let entryCount = 0;
    let declaredUncompressedBytes = 0;
    const entryNames = new Set<string>();
    const manifestEntries = unzipSync(bytes, {
      filter: (file) => {
        entryCount += 1;
        if (entryCount > MAX_ARCHIVE_ENTRIES) {
          fail(`Das Projektarchiv enthält zu viele Dateien (maximal ${MAX_ARCHIVE_ENTRIES}).`);
        }
        if (
          file.name.length === 0 ||
          file.name.length > MAX_ARCHIVE_PATH_LENGTH ||
          file.name.includes('\0')
        ) {
          fail('Ein Eintrag im Projektarchiv hat einen ungültigen Namen.');
        }
        if (entryNames.has(file.name)) {
          fail(`Das Projektarchiv enthält den Eintrag „${file.name}“ mehrfach.`);
        }
        entryNames.add(file.name);
        assertConsistentEntrySizes(file);
        const declaredBytes = Math.max(file.originalSize, file.size);
        if (declaredBytes > MAX_IMAGE_FILE_BYTES) {
          fail(`Der Eintrag „${file.name}“ im Projektarchiv ist zu groß.`);
        }
        declaredUncompressedBytes += declaredBytes;
        if (declaredUncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
          fail('Das entpackte Projektarchiv ist zu groß.');
        }
        if (file.name !== 'manifest.json') return false;
        manifestCount += 1;
        if (manifestCount > 1) {
          fail('Das Projektarchiv enthält mehrere manifest.json-Dateien.');
        }
        if (declaredBytes > MAX_MANIFEST_BYTES) {
          fail('Das manifest.json im Projektarchiv ist zu groß.');
        }
        expectedManifestBytes = file.originalSize;
        return true;
      },
    });
    manifestBytes = manifestEntries['manifest.json'];
  } catch (error) {
    if (error instanceof ProjectArchiveError) throw error;
    fail('Die Datei konnte nicht als ZIP-Archiv gelesen werden.');
  }
  if (!manifestBytes) fail('Das Projektarchiv enthält kein manifest.json.');
  if (manifestBytes.byteLength !== expectedManifestBytes) {
    fail('Das manifest.json im Projektarchiv ist beschädigt.');
  }

  const manifest = parseManifest(parseJson(manifestBytes, 'manifest.json'));
  if (manifest.project.schemaVersion > PROJECT_SCHEMA_VERSION) {
    fail(
      `Das Projekt wurde mit einer neueren cs-fairy-Version erstellt (Schema ${manifest.project.schemaVersion}).`,
    );
  }

  const wantedPaths = new Set<string>([manifest.entries.project]);
  for (const image of manifest.entries.images) wantedPaths.add(image.path);
  for (const image of manifest.entries.rectifiedImages) wantedPaths.add(image.path);
  const entryLimits = new Map<string, number>([[manifest.entries.project, MAX_PROJECT_BYTES]]);
  for (const image of manifest.entries.images) {
    entryLimits.set(image.path, MAX_IMAGE_FILE_BYTES);
  }
  for (const image of manifest.entries.rectifiedImages) {
    entryLimits.set(image.path, MAX_IMAGE_FILE_BYTES);
  }

  let archiveEntries: Record<string, Uint8Array>;
  const expectedEntrySizes = new Map<string, number>();
  try {
    let totalBytes = 0;
    const seenPaths = new Set<string>();
    archiveEntries = unzipSync(bytes, {
      filter: (file) => {
        if (!wantedPaths.has(file.name)) return false;
        if (seenPaths.has(file.name)) {
          fail(`Das Projektarchiv enthält den Eintrag „${file.name}“ mehrfach.`);
        }
        seenPaths.add(file.name);
        assertConsistentEntrySizes(file);
        const declaredBytes = Math.max(file.originalSize, file.size);
        const entryLimit = entryLimits.get(file.name);
        if (entryLimit !== undefined && declaredBytes > entryLimit) {
          fail(`Der Eintrag „${file.name}“ im Projektarchiv ist zu groß.`);
        }
        totalBytes += declaredBytes;
        if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
          fail('Das entpackte Projektarchiv ist zu groß.');
        }
        expectedEntrySizes.set(file.name, file.originalSize);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ProjectArchiveError) throw error;
    fail('Die Datei konnte nicht als ZIP-Archiv gelesen werden.');
  }
  for (const [path, expectedSize] of expectedEntrySizes) {
    const entry = archiveEntries[path];
    if (entry && entry.byteLength !== expectedSize) {
      fail(`Der Eintrag „${path}“ im Projektarchiv ist beschädigt.`);
    }
  }

  const getEntry = (path: string, label: string): Uint8Array => {
    const entry = archiveEntries[path];
    if (!entry) fail(`Der Eintrag „${label}“ fehlt im Projektarchiv.`);
    return entry;
  };

  const rawProject = parseJson(
    getEntry(manifest.entries.project, manifest.entries.project),
    manifest.entries.project,
  );
  if (!isProjectPayload(rawProject)) {
    fail('Der Projektzustand im Archiv ist ungültig.');
  }
  if (rawProject.schemaVersion > PROJECT_SCHEMA_VERSION) {
    fail(
      `Das Projekt wurde mit einer neueren cs-fairy-Version erstellt (Schema ${rawProject.schemaVersion}).`,
    );
  }
  if (rawProject.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    fail('Das Projektarchiv enthält eine nicht unterstützte Projektversion.');
  }
  if (rawProject.id !== manifest.project.id) {
    fail('Die Projekt-ID im Manifest und im Projektzustand stimmt nicht überein.');
  }

  if (rawProject.images.length > MAX_PROJECT_IMAGES) {
    fail(`Das Projektarchiv enthält zu viele Bilder (maximal ${MAX_PROJECT_IMAGES}).`);
  }
  const projectImageIds = new Set<string>();
  for (const image of rawProject.images) {
    if (
      !isRecord(image) ||
      typeof image.id !== 'string' ||
      !isSafeStorageId(image.id) ||
      typeof image.fileName !== 'string' ||
      (image.displayName !== undefined && typeof image.displayName !== 'string') ||
      (image.description !== undefined && typeof image.description !== 'string') ||
      !isSafeImageMimeType(image.mimeType) ||
      typeof image.size !== 'number' ||
      !Number.isFinite(image.size) ||
      image.size < 0 ||
      image.size > MAX_IMAGE_FILE_BYTES ||
      typeof image.width !== 'number' ||
      typeof image.height !== 'number' ||
      exceedsImageLimits(image.width, image.height) ||
      typeof image.createdAt !== 'string' ||
      (image.rotation !== undefined && !isImageRotation(image.rotation)) ||
      (image.kind !== 'chart' && image.kind !== 'key') ||
      projectImageIds.has(image.id)
    ) {
      fail('Die Bildangaben im Projektzustand sind ungültig.');
    }
    projectImageIds.add(image.id);
  }

  const manifestImagesById = new Map(
    manifest.entries.images.map((image) => [image.imageId, image]),
  );
  if (manifestImagesById.size !== projectImageIds.size) {
    fail('Die Bildliste im Manifest passt nicht zum Projektzustand.');
  }
  const projectImagesById = new Map(rawProject.images.map((image) => [image.id, image]));

  const images: Array<{ imageId: string; blob: Blob }> = [];
  for (const projectImage of rawProject.images) {
    const entry = manifestImagesById.get(projectImage.id);
    if (!entry) {
      fail(`Bilddatei für „${projectImage.fileName}“ fehlt im Projektarchiv.`);
    }
    const imageBytes = getEntry(entry.path, entry.path);
    if (imageBytes.byteLength !== entry.size) {
      fail(`Bilddatei für „${projectImage.fileName}“ ist unvollständig oder beschädigt.`);
    }
    const headerDimensions = parseImageHeaderDimensions(imageBytes);
    if (headerDimensions && exceedsImageLimits(headerDimensions.width, headerDimensions.height)) {
      fail(`Die Bilddatei für „${projectImage.fileName}“ hat zu große Abmessungen.`);
    }
    if (entry.sha256 !== undefined) {
      const digest = await sha256Hex(imageBytes);
      if (digest !== undefined && digest !== entry.sha256.toLowerCase()) {
        fail(`Die Prüfsumme der Bilddatei „${projectImage.fileName}“ stimmt nicht.`);
      }
    }
    images.push({
      imageId: projectImage.id,
      blob: new Blob([imageBytes as BlobPart], { type: entry.mimeType }),
    });
  }

  const rectifiedImages: Array<{ imageId: string; gridKey: string; blob: Blob }> = [];
  for (const entry of manifest.entries.rectifiedImages) {
    const projectImage = projectImagesById.get(entry.imageId);
    if (!projectImage) {
      fail('Ein begradigtes Bild gehört zu keinem Bild des Projekts.');
    }
    const rectifiedBytes = getEntry(entry.path, entry.path);
    if (rectifiedBytes.byteLength !== entry.size) {
      fail(
        `Begradigte Bilddatei für „${projectImage.fileName}“ ist unvollständig oder beschädigt.`,
      );
    }
    const rectifiedHeaderDimensions = parseImageHeaderDimensions(rectifiedBytes);
    if (
      rectifiedHeaderDimensions &&
      exceedsImageLimits(rectifiedHeaderDimensions.width, rectifiedHeaderDimensions.height)
    ) {
      fail(`Die begradigte Bilddatei für „${projectImage.fileName}“ hat zu große Abmessungen.`);
    }
    if (entry.sha256 !== undefined) {
      const digest = await sha256Hex(rectifiedBytes);
      if (digest !== undefined && digest !== entry.sha256.toLowerCase()) {
        fail(
          `Die Prüfsumme der begradigten Bilddatei für „${projectImage.fileName}“ stimmt nicht.`,
        );
      }
    }
    rectifiedImages.push({
      imageId: projectImage.id,
      gridKey: entry.gridKey,
      blob: new Blob([rectifiedBytes as BlobPart], { type: entry.mimeType }),
    });
  }

  return {
    manifest,
    project: normalizeProject(rawProject),
    images,
    rectifiedImages,
  };
}

export async function decodeProjectArchiveFile(file: Blob): Promise<ProjectArchiveData> {
  assertArchiveByteLength(file.size);
  return decodeProjectArchive(new Uint8Array(await file.arrayBuffer()));
}
