export interface ImageImportError {
  fileName: string;
  message: string;
}

export interface ImageImportResult {
  importedCount: number;
  errors: ImageImportError[];
}
