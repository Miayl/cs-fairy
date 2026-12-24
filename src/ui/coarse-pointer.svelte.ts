import { createMediaQuery } from './media-query.svelte.ts';

export function createCoarsePointer() {
  return createMediaQuery('(pointer: coarse)');
}
