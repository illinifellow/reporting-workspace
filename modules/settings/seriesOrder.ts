/**
 * Series-order rules: an entry is one plane and weighting pair, and a pair stands in the order at
 * most once, since the viewer places the first series that matches it.
 */

/** One series-order entry: a plane and a weighting. */
export interface SeriesPair {
  plane: string;
  weighting: string;
}

/**
 * @param entry - An entry.
 * @returns The pair's identity, `plane:weighting`.
 */
export const seriesPairKey = ({ plane, weighting }: SeriesPair) =>
  `${plane}:${weighting}`;

/**
 * @param entries - An order.
 * @returns `true` when no pair repeats.
 */
export const hasDistinctPairs = (entries: readonly SeriesPair[]) =>
  new Set(entries.map(seriesPairKey)).size === entries.length;

/**
 * Pairs other rows already hold, so a row's choices can leave them out.
 *
 * @param entries - The order.
 * @param exceptIndex - The row asking; its own pair stays free to it.
 * @returns The keys of the other rows' pairs.
 */
export const pairsHeldElsewhere = (
  entries: readonly SeriesPair[],
  exceptIndex: number,
) =>
  new Set(
    entries.filter((_entry, index) => index !== exceptIndex).map(seriesPairKey),
  );

/**
 * The first pair, planes first then weightings in their configured order, that the order lacks.
 *
 * @param entries - The order.
 * @param planes - Configured planes.
 * @param weightings - Configured weightings.
 * @returns That pair, or `null` when every pair is taken.
 */
export const firstFreePair = (
  entries: readonly SeriesPair[],
  planes: readonly string[],
  weightings: readonly string[],
): SeriesPair | null => {
  const held = new Set(entries.map(seriesPairKey));
  for (const plane of planes)
    for (const weighting of weightings)
      if (!held.has(seriesPairKey({ plane, weighting })))
        return { plane, weighting };
  return null;
};
