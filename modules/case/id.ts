/**
 * @file case/id — the shape of a case id, checked on the client before any request, so an address
 * cut short or mistyped is known to name no case without asking the server.
 */

/** A case id: a UUID in its canonical 8-4-4-4-12 hexadecimal form, any letter case. */
const CASE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param id - Text taken from an address or a command.
 * @returns `true` when it has the shape of a case id; says nothing about whether the case exists.
 */
export const isCaseId = (id: string): boolean => CASE_ID_PATTERN.test(id);

/**
 * Whether a failed read of a case means the address names no case of the reader's.
 *
 * @param status - The HTTP status of the answer, `0` when there was none.
 * @returns `true` for 404 (absent), 403 (someone else's) and 422 (an id the server refuses);
 *   `false` for every other failure, which is a fault worth retrying rather than a missing case.
 */
export const isMissingCaseStatus = (status: number): boolean =>
  status === 404 || status === 403 || status === 422;
