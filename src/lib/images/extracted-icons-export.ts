import {
  type Floss,
  getFlossBrandLabel,
  getFlossNumberLabel,
  getStitchTypeLabel,
} from '../../domain/project/model';

export const EXTRACTED_ICONS_EXPORT_FORMAT = 'cs-fairy-extracted-icons';

export interface ExportedExtractedIcon {
  flossId: string;
  name: string;
  stitchType: string;
  brand: string;
  number?: string;
  number2?: string;
  dataUrl: string;
}

export interface ExtractedIconsExport {
  format: typeof EXTRACTED_ICONS_EXPORT_FORMAT;
  version: 1;
  exportedAt: string;
  icons: ExportedExtractedIcon[];
}

export function buildExtractedIconsExport(
  flosses: readonly Floss[],
  now: Date = new Date(),
): ExtractedIconsExport {
  const icons: ExportedExtractedIcon[] = [];
  for (const floss of flosses) {
    if (!floss.symbolIcon) continue;
    const numberLabel = getFlossNumberLabel(floss);
    const name = [
      getStitchTypeLabel(floss.stitchType),
      getFlossBrandLabel(floss.brand),
      numberLabel || floss.id.slice(-6),
    ].join(' ');
    const entry: ExportedExtractedIcon = {
      flossId: floss.id,
      name,
      stitchType: floss.stitchType,
      brand: floss.brand ?? 'anchor',
      dataUrl: floss.symbolIcon,
    };
    if (floss.number) entry.number = floss.number;
    if (floss.number2) entry.number2 = floss.number2;
    icons.push(entry);
  }
  return {
    format: EXTRACTED_ICONS_EXPORT_FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    icons,
  };
}

export function downloadExtractedIconsExport(
  flosses: readonly Floss[],
  now: Date = new Date(),
): number {
  const payload = buildExtractedIconsExport(flosses, now);
  if (payload.icons.length === 0) return 0;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cs-fairy-extracted-icons.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return payload.icons.length;
}
