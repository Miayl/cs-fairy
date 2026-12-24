import { describe, expect, it } from 'vitest';
import { fitChartIntoArea, MIN_COMBINED_GRID_CELL_PT } from './layout';

describe('fitChartIntoArea', () => {
  it('fits a small grid into the remaining area with readable cells', () => {
    const fit = fitChartIntoArea(4 / 3, 527, 520, 20, 15);
    expect(fit).not.toBeNull();
    if (!fit) return;
    expect(fit.width).toBeCloseTo(527, 5);
    expect(fit.height).toBeCloseTo(395.25, 5);
    expect(fit.minCellSize).toBeCloseTo(26.35, 5);
    expect(fit.minCellSize).toBeGreaterThanOrEqual(MIN_COMBINED_GRID_CELL_PT);
  });

  it('rejects grids that would become too small next to the legend', () => {
    const fit = fitChartIntoArea(1, 527, 520, 100, 100);
    expect(fit).not.toBeNull();
    expect(fit?.minCellSize).toBeLessThan(MIN_COMBINED_GRID_CELL_PT);
  });

  it('handles invalid dimensions', () => {
    expect(fitChartIntoArea(1, 0, 200, 10, 10)).toBeNull();
    expect(fitChartIntoArea(1, 200, 0, 10, 10)).toBeNull();
    expect(fitChartIntoArea(0, 200, 200, 10, 10)).toBeNull();
    expect(fitChartIntoArea(1, 200, 200, 0, 10)).toBeNull();
  });
});
