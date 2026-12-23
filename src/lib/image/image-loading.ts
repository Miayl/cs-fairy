function loadImageElement(url: string, errorMessage: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(errorMessage));
    image.src = url;
  });
}

export function loadImageFromUrl(url: string, errorMessage: string): Promise<HTMLImageElement> {
  return loadImageElement(url, errorMessage);
}

export async function loadImageFromBlob(
  blob: Blob,
  errorMessage: string,
): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await loadImageElement(url, errorMessage);
  } finally {
    URL.revokeObjectURL(url);
  }
}
