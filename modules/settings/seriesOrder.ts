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

/**
 * The 0-based index of a spoken place in the order: 1 is the top, -1 the last.
 *
 * @param length - Entries in the order.
 * @param position - 1-based place, or a negative one counted from the end.
 * @returns The index, or `null` when the order has no such place.
 */
export const orderIndex = (length: number, position: number): number | null => {
  const index = position < 0 ? length + position : position - 1;
  return Number.isInteger(index) && index >= 0 && index < length ? index : null;
};

/**
 * Moves one entry up or down the order.
 *
 * @param entries - The order.
 * @param position - The entry's place (see {@link orderIndex}).
 * @param by - Places to move: negative up, positive down; clamped to the ends.
 * @returns The new order; `"noSuchEntry"` when there is no such place, `"orderLimit"` when the
 *   entry already stands at that end.
 */
export const moveEntry = <Entry>(
  entries: readonly Entry[],
  position: number,
  by: number,
): Entry[] | "noSuchEntry" | "orderLimit" => {
  const from = orderIndex(entries.length, position);
  if (from === null) return "noSuchEntry";
  const to = Math.min(Math.max(from + by, 0), entries.length - 1);
  if (to === from) return "orderLimit";
  const next = [...entries];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

/**
 * Changes the plane or the weighting of one entry.
 *
 * @param entries - The order.
 * @param position - The entry's place (see {@link orderIndex}).
 * @param change - The new plane, weighting or both.
 * @returns The new order; `"noSuchEntry"` when there is no such place, `"pairTaken"` when another
 *   entry already holds the resulting pair.
 */
export const changeEntry = <Entry extends SeriesPair>(
  entries: readonly Entry[],
  position: number,
  change: Partial<SeriesPair>,
): Entry[] | "noSuchEntry" | "pairTaken" => {
  const index = orderIndex(entries.length, position);
  if (index === null) return "noSuchEntry";
  const changed = { ...entries[index], ...change };
  if (pairsHeldElsewhere(entries, index).has(seriesPairKey(changed)))
    return "pairTaken";
  return entries.map((entry, at) => (at === index ? changed : entry));
};
