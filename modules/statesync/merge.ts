/**
 * @file Per-field three-way merge of a synced key changed on two computers.
 *
 * The value this computer last took from the server (base), its own value (ours) and the server's
 * newer value (theirs) are walked field by field through plain objects; arrays and scalars are
 * single fields. A field changed on one side only takes that side's value (added and removed fields
 * included); a field changed on both sides to different values takes the side changed later (the
 * server's stored time of theirs against this computer's change time; a tie goes to the server, so
 * every computer settles alike). A new setting merges like any other field, so it needs no wiring.
 */

/** A field missing on one side while the base is known. */
const ABSENT = Symbol("absent");

/** The base of a field is not known (no server value was ever kept here). */
const UNKNOWN = Symbol("unknown");

/** Outcome of a merge. */
export interface FieldMerge {
  /** The merged value (`undefined` when every side removed it). */
  value: unknown;
  /** Dotted paths changed on both sides to different values (`""` for the whole value). */
  collisions: string[];
  /** Whether a field of ours lost a collision (the caller keeps ours in the key's history). */
  ourLoss: boolean;
  /** Whether a field of theirs lost a collision (the caller keeps theirs in the key's history). */
  theirLoss: boolean;
}

/**
 * @param value - Any value.
 * @returns Whether it is a plain object, walked field by field.
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * Structural equality of JSON-like values (what IndexedDB and `user_state` hold).
 *
 * @param left - A value.
 * @param right - Another value.
 * @returns Whether they hold the same data.
 */
export const sameValue = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]))
    );
  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = Object.keys(left);
    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => key in right && sameValue(left[key], right[key]))
    );
  }
  return false;
};

/**
 * Merges three versions of one key.
 *
 * @param base - The server value this computer last held, `undefined` when unknown (every field that
 *   differs then counts as changed on both sides).
 * @param ours - This computer's value.
 * @param theirs - The server's newer value.
 * @param oursChangedAt - When ours last changed here (epoch ms).
 * @param theirsChangedAt - When the server stored theirs (epoch ms).
 * @returns The merged value, the colliding paths and which side lost a collision.
 */
export const mergeFields = (
  base: unknown,
  ours: unknown,
  theirs: unknown,
  oursChangedAt: number,
  theirsChangedAt: number,
): FieldMerge => {
  const collisions: string[] = [];
  const oursWins = oursChangedAt > theirsChangedAt;
  let ourLoss = false;
  let theirLoss = false;
  const walk = (
    baseValue: unknown,
    ourValue: unknown,
    theirValue: unknown,
    path: string,
  ): unknown => {
    if (sameValue(ourValue, theirValue)) return ourValue;
    if (baseValue !== UNKNOWN && sameValue(baseValue, ourValue))
      return theirValue;
    if (baseValue !== UNKNOWN && sameValue(baseValue, theirValue))
      return ourValue;
    if (isPlainObject(ourValue) && isPlainObject(theirValue)) {
      const baseObject = isPlainObject(baseValue) ? baseValue : null;
      const merged: Record<string, unknown> = {};
      for (const field of new Set([
        ...Object.keys(theirValue),
        ...Object.keys(ourValue),
      ])) {
        const next = walk(
          baseObject
            ? field in baseObject
              ? baseObject[field]
              : ABSENT
            : UNKNOWN,
          field in ourValue ? ourValue[field] : ABSENT,
          field in theirValue ? theirValue[field] : ABSENT,
          path ? `${path}.${field}` : field,
        );
        if (next !== ABSENT) merged[field] = next;
      }
      return merged;
    }
    collisions.push(path);
    if (oursWins) {
      if (theirValue !== ABSENT) theirLoss = true;
      return ourValue;
    }
    if (ourValue !== ABSENT) ourLoss = true;
    return theirValue;
  };
  const value = walk(
    base === undefined ? UNKNOWN : base,
    ours === undefined ? ABSENT : ours,
    theirs === undefined ? ABSENT : theirs,
    "",
  );
  return {
    value: value === ABSENT ? undefined : value,
    collisions,
    ourLoss,
    theirLoss,
  };
};
