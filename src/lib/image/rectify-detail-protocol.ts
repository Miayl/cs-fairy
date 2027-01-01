import type { ImageGrid } from '../../domain/gridding/model';
import type { ImageRotation } from '../../domain/project/image-rotation';
import type { RectifiedRegion } from './rectify-mapping';

export interface RectifyDetailWorkerRequest {
  id: number;
  sourceKey: number;
  blob: Blob;
  grid: ImageGrid;
  rotation: ImageRotation;
  region: RectifiedRegion;
  width: number;
  height: number;
}

export type RectifyDetailWorkerResponse =
  { id: number; ok: true; bitmap: ImageBitmap } | { id: number; ok: false; error: string };
