/**
 * A step's failure reason in two spellings: the command copy's reason key (`noCases`) in the store
 * and the log, and the upper-case code (`NO_CASES`) the log API stores.
 */

/**
 * A reason key as a stored error code (`noCases` → `NO_CASES`).
 *
 * @param reason - Reason key.
 * @returns The code.
 */
export const errorCodeOf = (reason: string): string =>
  reason
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .toUpperCase()
    .slice(0, 64);

/**
 * A stored error code as a reason key (`NO_CASES` → `noCases`).
 *
 * @param code - Error code.
 * @returns The reason key.
 */
export const reasonOf = (code: string): string =>
  code
    .toLowerCase()
    .replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());
