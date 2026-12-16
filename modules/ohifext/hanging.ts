/**
 * The workspace's hanging protocol: which series of a study each viewport of the grid shows.
 *
 * The reader's Settings → Viewer decide it: the grid (target layout, and the prior layout unless one
 * layout is used everywhere) and the series order (plane and weighting, e.g. sagittal T2 first).
 * Each order entry takes the first unused series of its plane whose description names its
 * weighting; viewports left over take the remaining series by series number. Pure: the bridge
 * feeds it the series a viewer loaded and hands the plan to the viewer.
 */
import type { HangingPlan, ViewerSeries } from "@/modules/ohifext/handle";
import type { SeriesOrderEntry } from "@/modules/settings/config";

/** A grid. */
export interface GridSize {
  rows: number;
  columns: number;
}

/**
 * Whether a series description names a weighting (`T2` in `Sag T2 TSE`, not in `T2*` or `T21`).
 *
 * @param description - DICOM `SeriesDescription`.
 * @param weighting - `T1`, `T2`, `STIR`, `PD`, `FLAIR`.
 * @returns True for a whole-word, case-insensitive match.
 */
export const namesWeighting = (
  description: string,
  weighting: string,
): boolean =>
  new RegExp(`(^|[^A-Za-z0-9])${weighting}(?![A-Za-z0-9*])`, "i").test(
    description,
  );

/**
 * Plans the grid of one study.
 *
 * @param series - The study's series (any order); series with no images are skipped.
 * @param grid - Rows and columns, each at least 1.
 * @param order - The reader's series order.
 * @returns The grid and up to rows × columns display sets, row by row; fewer when the study has
 *   fewer series (the remaining viewports stay empty).
 */
export const planHanging = (
  series: readonly ViewerSeries[],
  grid: GridSize,
  order: readonly SeriesOrderEntry[],
): HangingPlan => {
  const cells = Math.max(1, grid.rows) * Math.max(1, grid.columns);
  const candidates = [...series]
    .filter((entry) => entry.imageCount > 0)
    .sort((a, b) => a.seriesNumber - b.seriesNumber);
  const chosen: ViewerSeries[] = [];
  for (const entry of order) {
    if (chosen.length >= cells) break;
    const match = candidates.find(
      (candidate) =>
        !chosen.includes(candidate) &&
        candidate.plane === entry.plane &&
        namesWeighting(candidate.description, entry.weighting),
    );
    if (match) chosen.push(match);
  }
  for (const candidate of candidates) {
    if (chosen.length >= cells) break;
    if (!chosen.includes(candidate)) chosen.push(candidate);
  }
  return {
    rows: Math.max(1, grid.rows),
    columns: Math.max(1, grid.columns),
    displaySetInstanceUids: chosen.map((entry) => entry.displaySetInstanceUid),
  };
};
