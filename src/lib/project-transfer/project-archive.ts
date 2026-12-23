import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from 'fflate';
import packageInfo from '../../../package.json';
import type { Project } from '../../domain/project/model';
import { sha256Hex } from '../crypto/sha256';
import {
  createEmptyHistory,
  type HistoryEntry,
  limitHistory,
  type ProjectHistory,
} from '../history/project-history';

export const PROJECT_ARCHIVE_FORMAT = 'cs-fairy-project';
export const PROJECT_ARCHIVE_FORMAT_VERSION = 1;
export const PROJECT_ARCHIVE_EXTENSION = '.csfairy';

const PROJECT_SCHEMA_VERSION = 1;
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_PROJECT_BYTES = 64 * 1024 * 1024;
const MAX_HISTORY_BYTES = 128 * 1024 * 1024;
const MAX_IMAGE_ENTRIES = 2048;
const MAX_RECTIFIED_IMAGE_BYTES = 64 * 1024 * 1024;

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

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
    history?: string;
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
  history: ProjectHistory;
  images: Array<{ imageId: string; blob: Blob }>;
  rectifiedImages: Array<{ imageId: string; gridKey: string; blob: Blob }>;
}

export interface BuildProjectArchiveInput {
  project: Project;
  history?: ProjectHistory;
  images: ReadonlyArray<ProjectArchiveImageInput>;
  rectifiedImages?: ReadonlyArray<ProjectArchiveRectifiedImageInput>;
  now?: Date;
  appVersion?: string;
}

function fail(message: string): never {
  throw new ProjectArchiveError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function extensionForMimeType(mimeType: string): string {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_EXTENSIONS[normalized] ?? 'bin';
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
  if (
    entries.history !== undefined &&
    (typeof entries.history !== 'string' || !isSafeArchivePath(entries.history))
  ) {
    fail('Der Verlaufspfad im manifest.json ist ungültig.');
  }
  if (!Array.isArray(entries.images) || entries.images.length > MAX_IMAGE_ENTRIES) {
    fail('Die Bildliste im manifest.json ist ungültig.');
  }

  const seenImageIds = new Set<string>();
  const seenPaths = new Set<string>([entries.project]);
  if (typeof entries.history === 'string') seenPaths.add(entries.history);
  const images: ProjectArchiveManifestImage[] = [];
  for (const entry of entries.images) {
    if (!isRecord(entry)) fail('Ein Bildeintrag im manifest.json ist ungültig.');
    if (
      typeof entry.imageId !== 'string' ||
      entry.imageId.length === 0 ||
      typeof entry.path !== 'string' ||
      !isSafeArchivePath(entry.path) ||
      typeof entry.mimeType !== 'string' ||
      entry.mimeType.length === 0 ||
      typeof entry.size !== 'number' ||
      !Number.isInteger(entry.size) ||
      entry.size < 0 ||
      (entry.sha256 !== undefined && typeof entry.sha256 !== 'string')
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
    if (
      !Array.isArray(entries.rectifiedImages) ||
      entries.rectifiedImages.length > MAX_IMAGE_ENTRIES
    ) {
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
        typeof entry.path !== 'string' ||
        !isSafeArchivePath(entry.path) ||
        typeof entry.mimeType !== 'string' ||
        entry.mimeType.length === 0 ||
        typeof entry.size !== 'number' ||
        !Number.isInteger(entry.size) ||
        entry.size < 0 ||
        (entry.sha256 !== undefined && typeof entry.sha256 !== 'string') ||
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
      ...(typeof entries.history === 'string' ? { history: entries.history } : {}),
      images,
      rectifiedImages,
    },
  };
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    Array.isArray(value.patches) &&
    Array.isArray(value.inversePatches) &&
    typeof value.createdAt === 'string'
  );
}

function parseHistory(raw: unknown, projectId: string): ProjectHistory {
  if (
    !isRecord(raw) ||
    raw.projectId !== projectId ||
    !Array.isArray(raw.past) ||
    !Array.isArray(raw.future) ||
    !raw.past.every(isHistoryEntry) ||
    !raw.future.every(isHistoryEntry)
  ) {
    fail('Der Undo-/Redo-Verlauf im Projektarchiv ist ungültig.');
  }
  return limitHistory({
    projectId,
    past: raw.past as HistoryEntry[],
    future: raw.future as HistoryEntry[],
  });
}

function isProjectPayload(value: unknown): value is Project {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.name === 'string' &&
    typeof value.schemaVersion === 'number' &&
    Number.isInteger(value.schemaVersion) &&
    Array.isArray(value.images)
  );
}

export async function buildProjectArchive(input: BuildProjectArchiveInput): Promise<Uint8Array> {
  const { project } = input;
  const history = limitHistory(input.history ?? createEmptyHistory(project.id));
  const blobsById = new Map(input.images.map((image) => [image.imageId, image.blob]));
  const files: Zippable = {};
  const manifestImages: ProjectArchiveManifestImage[] = [];
  const seenImageIds = new Set<string>();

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
    const mimeType = projectImage.mimeType || blob.type || 'application/octet-stream';
    const safeId = sanitizePathSegment(projectImage.id) || `image-${index + 1}`;
    const path = `images/${String(index + 1).padStart(3, '0')}-${safeId}.${extensionForMimeType(mimeType)}`;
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
      const bytes = new Uint8Array(await rectified.blob.arrayBuffer());
      const mimeType = rectified.blob.type || 'image/png';
      const safeId = sanitizePathSegment(rectified.imageId) || `image-${index + 1}`;
      const path = `rectified/${String(index + 1).padStart(3, '0')}-${safeId}.${extensionForMimeType(mimeType)}`;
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
      history: 'history.json',
      images: manifestImages,
      rectifiedImages: manifestRectifiedImages,
    },
  };

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files['project.json'] = strToU8(JSON.stringify(project, null, 2));
  files['history.json'] = strToU8(JSON.stringify(history, null, 2));

  return zipSync(files, {
    level: 6,
    mtime: input.now ?? new Date(),
  });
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
  if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
    fail('Die Archivdatei ist zu groß (maximal 512 MB).');
  }
  if (bytes.byteLength === 0) {
    fail('Die Projektdatei ist leer.');
  }

  let manifestBytes: Uint8Array | undefined;
  try {
    let manifestCount = 0;
    const manifestEntries = unzipSync(bytes, {
      filter: (file) => {
        if (file.name !== 'manifest.json') return false;
        manifestCount += 1;
        if (manifestCount > 1) {
          fail('Das Projektarchiv enthält mehrere manifest.json-Dateien.');
        }
        if (file.originalSize > MAX_MANIFEST_BYTES) {
          fail('Das manifest.json im Projektarchiv ist zu groß.');
        }
        return true;
      },
    });
    manifestBytes = manifestEntries['manifest.json'];
  } catch (error) {
    if (error instanceof ProjectArchiveError) throw error;
    fail('Die Datei konnte nicht als ZIP-Archiv gelesen werden.');
  }
  if (!manifestBytes) fail('Das Projektarchiv enthält kein manifest.json.');

  const manifest = parseManifest(parseJson(manifestBytes, 'manifest.json'));
  if (manifest.project.schemaVersion > PROJECT_SCHEMA_VERSION) {
    fail(
      `Das Projekt wurde mit einer neueren cs-fairy-Version erstellt (Schema ${manifest.project.schemaVersion}).`,
    );
  }

  const wantedPaths = new Set<string>([manifest.entries.project]);
  if (manifest.entries.history) wantedPaths.add(manifest.entries.history);
  for (const image of manifest.entries.images) wantedPaths.add(image.path);
  for (const image of manifest.entries.rectifiedImages) wantedPaths.add(image.path);
  const entryLimits = new Map<string, number>([[manifest.entries.project, MAX_PROJECT_BYTES]]);
  if (manifest.entries.history) {
    entryLimits.set(manifest.entries.history, MAX_HISTORY_BYTES);
  }
  for (const image of manifest.entries.rectifiedImages) {
    entryLimits.set(image.path, MAX_RECTIFIED_IMAGE_BYTES);
  }

  let archiveEntries: Record<string, Uint8Array>;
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
        const entryLimit = entryLimits.get(file.name);
        if (entryLimit !== undefined && file.originalSize > entryLimit) {
          fail(`Der Eintrag „${file.name}“ im Projektarchiv ist zu groß.`);
        }
        totalBytes += file.originalSize;
        if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
          fail('Das entpackte Projektarchiv ist zu groß.');
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ProjectArchiveError) throw error;
    fail('Die Datei konnte nicht als ZIP-Archiv gelesen werden.');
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

  const projectImageIds = new Set<string>();
  for (const image of rawProject.images) {
    if (
      !isRecord(image) ||
      typeof image.id !== 'string' ||
      image.id.length === 0 ||
      typeof image.fileName !== 'string' ||
      typeof image.mimeType !== 'string' ||
      typeof image.size !== 'number' ||
      typeof image.width !== 'number' ||
      typeof image.height !== 'number' ||
      typeof image.createdAt !== 'string' ||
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
    if (entry.sha256 !== undefined) {
      const digest = await sha256Hex(imageBytes);
      if (digest !== undefined && digest !== entry.sha256.toLowerCase()) {
        fail(`Die Prüfsumme der Bilddatei „${projectImage.fileName}“ stimmt nicht.`);
      }
    }
    images.push({
      imageId: projectImage.id,
      blob: new Blob([imageBytes], { type: entry.mimeType }),
    });
  }

  const rectifiedImages: Array<{ imageId: string; gridKey: string; blob: Blob }> = [];
  for (const entry of manifest.entries.rectifiedImages) {
    const projectImage = rawProject.images.find((image) => image.id === entry.imageId);
    if (!projectImage) {
      fail('Ein begradigtes Bild gehört zu keinem Bild des Projekts.');
    }
    const rectifiedBytes = getEntry(entry.path, entry.path);
    if (rectifiedBytes.byteLength !== entry.size) {
      fail(
        `Begradigte Bilddatei für „${projectImage.fileName}“ ist unvollständig oder beschädigt.`,
      );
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
      blob: new Blob([rectifiedBytes], { type: entry.mimeType }),
    });
  }

  const history = manifest.entries.history
    ? parseHistory(
        parseJson(
          getEntry(manifest.entries.history, manifest.entries.history),
          manifest.entries.history,
        ),
        rawProject.id,
      )
    : createEmptyHistory(rawProject.id);

  return {
    manifest,
    project: rawProject,
    history,
    images,
    rectifiedImages,
  };
}
