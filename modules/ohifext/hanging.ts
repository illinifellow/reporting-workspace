/**
 * The workspace's hanging protocol: which series of a study each viewport of the grid shows.
 *
 * The reader's Settings → Viewer decide it: the grid (target layout, and the prior layout unless one
 * layout is used everywhere) and the series order (plane and weighting, e.g. sagittal T2 first).
 * Each order entry takes the first unused series of its plane whose description names its
 * weighting; viewports left over take the remaining series by series number. A comparison sets the
 * prior's series beside the target's, as OHIF's two-study protocol does. Pure: the bridge feeds it the
 * series a viewer loaded and hands the plan to the viewer.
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

/** The grid a comparison opens with when each study has two series to show. */
export const COMPARISON_GRID = { rows: 2, columns: 2 } as const;

/**
 * Plans a comparison: the target's series in the left column, the prior's in the right, row by
 * row, two rows when each study has two series to show (the first two of the reader's order),
 * otherwise one.
 *
 * @param target - The target's series.
 * @param prior - The prior's series.
 * @param order - The reader's series order.
 * @returns The plan; `null` when either study has no series with images.
 */
export const planComparison = (
  target: readonly ViewerSeries[],
  prior: readonly ViewerSeries[],
  order: readonly SeriesOrderEntry[],
): HangingPlan | null => {
  const column = { rows: COMPARISON_GRID.rows, columns: 1 };
  const left = planHanging(target, column, order).displaySetInstanceUids;
  const right = planHanging(prior, column, order).displaySetInstanceUids;
  const rows = Math.min(left.length, right.length);
  if (!rows) return null;
  return {
    rows,
    columns: COMPARISON_GRID.columns,
    displaySetInstanceUids: left
      .slice(0, rows)
      .flatMap((uid, row) => [uid, right[row]]),
  };
};

/** What a series is asked for by: its plane, its weighting, or both. */
export interface SeriesQuery {
  plane?: ViewerSeries["plane"];
  weighting?: string;
}

/**
 * The series a query names, by the same rules the series order follows: the plane must match and
 * the description must name the weighting.
 *
 * @param series - Series of one study (any order); series with no images are skipped.
 * @param query - Plane and/or weighting; an empty query matches nothing.
 * @returns The matching series of the lowest series number, or `null` when none matches.
 */
export const findSeries = (
  series: readonly ViewerSeries[],
  { plane, weighting }: SeriesQuery,
): ViewerSeries | null =>
  !plane && !weighting
    ? null
    : ([...series]
        .filter(
          (entry) =>
            entry.imageCount > 0 &&
            (!plane || entry.plane === plane) &&
            (!weighting || namesWeighting(entry.description, weighting)),
        )
        .sort((a, b) => a.seriesNumber - b.seriesNumber)[0] ?? null);
