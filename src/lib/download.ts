export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadBytes(bytes: Uint8Array, mimeType: string, fileName: string): void {
  downloadBlob(new Blob([bytes as BlobPart], { type: mimeType }), fileName);
}
