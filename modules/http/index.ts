/**
 * Client for the workspace API: JSON in and out, errors as {@link ApiRequestError}.
 *
 * Every non-2xx answer is read against the error contract; the error carries the HTTP status, the
 * error code (or `null` when the network failed or the body was not the contract), the request id and
 * `Retry-After` in seconds when the server sent one, so callers decide between a toast, a retry, a
 * read-only state or a conflict dialog. A lapsed session is not one of them: the request waits for the
 * sign-in cover and goes out again. Every answer's `Date` header sets the server's clock
 * (`store/serverClock`), which deadline countdowns read.
 */
import { isErrorBody, type ErrorCode } from "@/modules/error/codes";
import { awaitSessionRenewal, isRenewable } from "@/modules/reauth";
import { noteServerDate } from "@/store/serverClock";

/** A failed API request. */
export class ApiRequestError extends Error {
  override name = "ApiRequestError";

  /**
   * @param status - HTTP status, `0` when the request never got an answer.
   * @param code - Error code from the contract, or `null`.
   * @param requestId - Request id from the answer, or `null`.
   * @param retryAfterSeconds - `Retry-After` in seconds, or `null`.
   * @param body - The parsed error body (domain codes carry data, e.g. the latest version).
   */
  constructor(
    readonly status: number,
    readonly code: ErrorCode | null,
    readonly requestId: string | null,
    readonly retryAfterSeconds: number | null,
    readonly body: unknown,
  ) {
    super(`API request failed: ${status} ${code ?? "no code"}`);
  }
}

/** Options of {@link apiRequest}. */
export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Sent as `Idempotency-Key` (actions replayed from the offline journal). */
  idempotencyKey?: string;
  /** Sent as `X-Dataset-Epoch`: the dataset the write belongs to (a stale one answers 409). */
  epoch?: number;
  signal?: AbortSignal;
}

/**
 * Calls the API.
 *
 * @param path - Same-origin path, e.g. `/api/me`.
 * @param options - Method, JSON body, idempotency key, dataset epoch, abort signal.
 * @returns The parsed JSON body, or `undefined` for an empty answer.
 * A `401` of a renewable path (`modules/reauth`) is no error: the call waits until the reader signs
 * in again over the workspace, then sends the same request once more.
 *
 * @throws ApiRequestError for a non-2xx answer or a network failure (status 0); the abort reason
 *   when `signal` aborts, also while waiting for a sign-in.
 */
export const apiRequest = async <TResult>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<TResult> => {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.idempotencyKey)
    headers["Idempotency-Key"] = options.idempotencyKey;
  if (options.epoch !== undefined)
    headers["X-Dataset-Epoch"] = String(options.epoch);
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiRequestError(0, null, null, null, null);
  }
  noteServerDate(response.headers.get("Date"), Date.now());
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  if (response.ok) return parsed as TResult;
  if (response.status === 401 && isRenewable(path)) {
    await awaitSessionRenewal(options.signal);
    return apiRequest<TResult>(path, options);
  }
  const retryAfter = Number(response.headers.get("Retry-After"));
  throw new ApiRequestError(
    response.status,
    isErrorBody(parsed) ? parsed.error.code : null,
    isErrorBody(parsed)
      ? parsed.error.requestId
      : response.headers.get("X-Request-Id"),
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    parsed,
  );
};
