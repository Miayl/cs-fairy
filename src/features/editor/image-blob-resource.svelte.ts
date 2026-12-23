import type { ProjectRepository } from '../../lib/storage/project-repository';

export interface ImageBlobResourceOptions {
  notFoundError: string;
  loadError: string;
  logLabel: string;
}

export function createImageBlobResource(
  getRepository: () => ProjectRepository,
  getImageId: () => string | undefined,
  options: ImageBlobResourceOptions,
) {
  let url = $state<string | null>(null);
  let blob = $state<Blob | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);

  $effect(() => {
    const imageId = getImageId();
    if (!imageId) {
      url = null;
      blob = null;
      loading = false;
      error = null;
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    url = null;
    blob = null;
    loading = true;
    error = null;

    getRepository()
      .getImageBlob(imageId)
      .then((nextBlob) => {
        if (cancelled) return;
        if (!nextBlob) {
          error = options.notFoundError;
          loading = false;
          return;
        }
        objectUrl = URL.createObjectURL(nextBlob);
        blob = nextBlob;
        url = objectUrl;
        loading = false;
      })
      .catch((cause) => {
        console.error(`Failed to load ${options.logLabel}`, imageId, cause);
        if (!cancelled) {
          error = options.loadError;
          loading = false;
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });

  return {
    get url() {
      return url;
    },
    get blob() {
      return blob;
    },
    get loading() {
      return loading;
    },
    get error() {
      return error;
    },
  };
}
