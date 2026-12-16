/**
 * Error codes of the API contract, shared by the server and the client.
 *
 * Every error response is `{ error: { code, debug, requestId, issues? } }`. The server picks the code;
 * the client maps it to a user-facing sentence from `modules/error/strings.yaml` (generic codes) or
 * from the owning module's strings (domain codes) and decides what to do (toast, retry, read-only,
 * conflict dialog). A code never changes meaning once shipped.
 */
export const ERROR_CODES = {
  /** 400: the body is not valid JSON. */
  MALFORMED_JSON: "MALFORMED_JSON",
  /** 401: no valid session. */
  UNAUTHENTICATED: "UNAUTHENTICATED",
  /** 401: the password matches no role. */
  INVALID_PASSWORD: "INVALID_PASSWORD",
  /** 403: a mutation from a foreign origin. */
  ORIGIN_MISMATCH: "ORIGIN_MISMATCH",
  /** 403: the session's role lacks the capability the route needs. */
  FORBIDDEN_ROLE: "FORBIDDEN_ROLE",
  /** 403: the case belongs to another user. */
  CASE_FORBIDDEN: "CASE_FORBIDDEN",
  /** 404: no such route or resource. */
  NOT_FOUND: "NOT_FOUND",
  /** 405: the path exists, the method does not (`Allow` lists the methods). */
  METHOD_NOT_ALLOWED: "METHOD_NOT_ALLOWED",
  /** 409: `baseSeq` is behind the latest report version (the response carries the latest). */
  REPORT_VERSION_CONFLICT: "REPORT_VERSION_CONFLICT",
  /** 409: the demo data was reset since the client loaded it. */
  DATASET_EPOCH_STALE: "DATASET_EPOCH_STALE",
  /** 409: reopen after the hold ended. */
  HOLD_EXPIRED: "HOLD_EXPIRED",
  /** 409: the action does not fit the case status. */
  INVALID_CASE_STATUS: "INVALID_CASE_STATUS",
  /** 409: an `Idempotency-Key` reused for a different request. */
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",
  /** 413: the body exceeds the route's byte limit. */
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  /** 415: the body is not `application/json`. */
  UNSUPPORTED_MEDIA_TYPE: "UNSUPPORTED_MEDIA_TYPE",
  /** 422: params, query or body break the schema (`issues` lists path and code). */
  VALIDATION_FAILED: "VALIDATION_FAILED",
  /** 422: JSON nested deeper or holding more values than allowed. */
  PAYLOAD_TOO_COMPLEX: "PAYLOAD_TOO_COMPLEX",
  /** 422: the report document breaks the document schema or its limits. */
  INVALID_DOCUMENT: "INVALID_DOCUMENT",
  /** 422: text outside the allowed Latin character set. */
  NON_LATIN_TEXT: "NON_LATIN_TEXT",
  /** 422: the document references a key image unknown for this case. */
  UNKNOWN_KEY_IMAGE: "UNKNOWN_KEY_IMAGE",
  /** 422: an uploaded key image is not a PNG or WebP, or its size or dimensions are out of range. */
  INVALID_IMAGE: "INVALID_IMAGE",
  /** 409: a key image id is already stored with other pixels or for another case. */
  KEY_IMAGE_MISMATCH: "KEY_IMAGE_MISMATCH",
  /** 423: the report is on hold or signed and cannot change. */
  REPORT_LOCKED: "REPORT_LOCKED",
  /** 429: too many requests (`Retry-After` says when to retry). */
  RATE_LIMITED: "RATE_LIMITED",
  /** 500: an unexpected server failure (logged with the request id). */
  INTERNAL_ERROR: "INTERNAL_ERROR",
  /** 503: the database cannot be reached. */
  DATABASE_UNAVAILABLE: "DATABASE_UNAVAILABLE",
  /** 503: no password hash is configured on this deployment. */
  AUTH_NOT_CONFIGURED: "AUTH_NOT_CONFIGURED",
  /** 422: the report breaks a sign check (`issues` name each rule, e.g. IMPRESSION_EMPTY). */
  REPORT_VALIDATION_FAILED: "REPORT_VALIDATION_FAILED",
  /** 409: the document hash sent with a sign differs from the latest version's. */
  SIGN_HASH_MISMATCH: "SIGN_HASH_MISMATCH",
  /** 502: the language model failed, timed out or answered outside the expected shape. */
  LLM_FAILED: "LLM_FAILED",
  /** 503: the language model is not configured on this deployment. */
  LLM_NOT_CONFIGURED: "LLM_NOT_CONFIGURED",
  /** 429: the daily cap of language-model calls is spent (`Retry-After` says when it resets). */
  LLM_DAILY_CAP: "LLM_DAILY_CAP",
  /** 409: a voice utterance id or seq is already used by another session. */
  VOICE_UTTERANCE_CONFLICT: "VOICE_UTTERANCE_CONFLICT",
  /** 403: the demo reset is switched off on this deployment. */
  DEMO_RESET_DISABLED: "DEMO_RESET_DISABLED",
} as const;

/** One error code. */
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** One schema violation of a 422: where and which rule, never the value. */
export interface ErrorIssue {
  /** Path inside params, query or body, e.g. `body.document.content.3`. */
  path: string;
  /** Rule broken, e.g. `too_big`, `invalid_type`, `unrecognized_keys`. */
  code: string;
}

/** Body of every error response. */
export interface ErrorBody {
  error: {
    /** Error key. */
    code: ErrorCode;
    /** Short developer message; never shown in the UI, never echoes input. */
    debug: string;
    /** Request id, also in the `X-Request-Id` header and the server log line. */
    requestId: string;
    /** Schema violations of a 422. */
    issues?: ErrorIssue[];
  };
}

/**
 * Narrows an unknown response body to the error contract.
 *
 * @param body - Parsed JSON of a response.
 * @returns True when the body is `{ error: { code: <known code>, ... } }`.
 */
export const isErrorBody = (body: unknown): body is ErrorBody => {
  if (typeof body !== "object" || body === null || !("error" in body))
    return false;
  const error = (body as { error: unknown }).error;
  return (
    typeof error === "object" &&
    error !== null &&
    Object.values(ERROR_CODES).includes((error as { code: ErrorCode }).code)
  );
};
