/**
 * @file timezone — the reader's clock zone as the browser names it, and the part of a sign or reopen
 * request that carries it.
 *
 * The server keeps the zone sent with each sign and reopen as the reader's zone, so the signing time
 * in the PDF and the statistics' local days follow the clock the radiologist had when signing. Free
 * of browser-only imports: the server validates the zone it receives with the same check.
 */

/** The zone part of a sign or reopen request body. */
export interface ZoneBody {
  /** IANA zone name, e.g. `Europe/Berlin`. */
  clientTimezone: string;
}

/**
 * Tells whether a value names an IANA zone this runtime knows.
 *
 * @param zone - Any value.
 * @returns `true` for a non-empty string `Intl` accepts as `timeZone`.
 */
export const isKnownTimezone = (zone: unknown): zone is string => {
  if (typeof zone !== "string" || !zone.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    // `Intl` answers an unknown name with a RangeError: that is the "no" this check gives.
    return false;
  }
};

/**
 * The reader's zone as the runtime reports it.
 *
 * @returns The IANA name, or `null` when the runtime reports none or one `Intl` refuses.
 */
export const readClientTimezone = (): string | null => {
  const zone: unknown = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isKnownTimezone(zone) ? zone : null;
};

/**
 * The zone part of a sign or reopen body.
 *
 * @param zone - The IANA name, or `null` when unknown. Defaults to the runtime's own.
 * @returns `{ clientTimezone }`, or an empty object without a zone (the server then keeps the zone
 *   it already has).
 */
export const zoneBody = (
  zone: string | null = readClientTimezone(),
): ZoneBody | Record<string, never> => (zone ? { clientTimezone: zone } : {});
