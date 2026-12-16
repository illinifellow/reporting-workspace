/**
 * Errors the route layer turns into the API error contract.
 *
 * A handler or a guard throws `ApiError(status, code, debug)`; the route layer answers
 * `{ error: { code, debug, requestId, issues? } }` with that status and any extra headers
 * (`Allow`, `Retry-After`). `debug` is a short developer note: it never echoes input, SQL, paths or
 * stacks. `extra` adds fields to the error body when a code's contract carries data (a 409 carries the
 * latest report version).
 */
import type { ErrorCode, ErrorIssue } from "@/modules/error/codes";

/** Options of an {@link ApiError}. */
export interface ApiErrorOptions {
  /** Schema violations of a 422. */
  issues?: ErrorIssue[];
  /** Extra response headers. */
  headers?: Record<string, string>;
  /** Extra fields of the `error` object, part of the code's documented contract. */
  extra?: Record<string, unknown>;
}

/** An error with a status and an error code, answered as the API error contract. */
export class ApiError extends Error {
  override name = "ApiError";

  /**
   * @param status - HTTP status (4xx, 503).
   * @param code - Error key from `modules/error/codes.ts`.
   * @param debug - Developer note; no input values.
   * @param options - Issues, headers and extra fields.
   */
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly debug: string,
    readonly options: ApiErrorOptions = {},
  ) {
    super(`${code}: ${debug}`);
  }
}
