import type { ImageGrid } from '../../domain/gridding/model';
import type { ImageRotation } from '../../domain/project/image-rotation';

export interface RectifyWorkerRequest {
  id: number;
  blob: Blob;
  grid: ImageGrid;
  rotation: ImageRotation;
}

export type RectifyWorkerResponse =
  { id: number; ok: true; blob: Blob } | { id: number; ok: false; error: string };
