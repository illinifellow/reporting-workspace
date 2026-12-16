/**
 * Shared store types: request states and the per-slice section layout.
 *
 * Every slice holds `data` (domain payload), `ui` (transient view state), `requests` (one state per
 * request kind) and `errors` (the last error code per request kind).
 */
import type { ErrorCode } from "@/modules/error/codes";

/** State of one request kind. */
export type RequestState = "idle" | "pending" | "success" | "failure";

/** Last error of one request kind: a contract code, `NETWORK` for no answer, or `null`. */
export type RequestError = ErrorCode | "NETWORK" | null;
