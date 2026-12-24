export const MIN_COMBINED_GRID_CELL_PT = 8;

export interface ChartAreaFit {
  width: number;
  height: number;
  minCellSize: number;
}

export function fitChartIntoArea(
  aspect: number,
  areaWidth: number,
  areaHeight: number,
  columns: number,
  rows: number,
): ChartAreaFit | null {
  if (
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    areaWidth <= 0 ||
    areaHeight <= 0 ||
    columns <= 0 ||
    rows <= 0
  ) {
    return null;
  }
  const width = Math.min(areaWidth, areaHeight * aspect);
  const height = width / aspect;
  return {
    width,
    height,
    minCellSize: Math.min(width / columns, height / rows),
  };
}
