/**
 * `Idempotency-Key` handling: a mutation applied once, replayed on retry.
 *
 * The client sends the id of the action from its offline journal as `Idempotency-Key`. The first
 * request runs and its response (status below 500) is stored per user and key; a retry with the same
 * key and the same request gets the stored response with `Idempotent-Replayed: true`; the same key
 * with a different request is refused (409). Stored responses expire after `http.idempotencyTtlSeconds`.
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import { idempotencyKeys } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";

/** Allowed key shape: the client's action ids (UUIDs) and similar tokens. */
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

/** A stored response. */
export interface StoredResponse {
  status: number;
  body: unknown;
}

/**
 * Validates an `Idempotency-Key` header.
 *
 * @param header - Header value(s).
 * @returns The key, or `null` when absent.
 * @throws ApiError 422 VALIDATION_FAILED for a malformed key.
 */
export const readIdempotencyKey = (
  header: string | string[] | undefined,
): string | null => {
  if (header === undefined) return null;
  const value = Array.isArray(header) ? header[0] : header;
  if (!IDEMPOTENCY_KEY_PATTERN.test(value))
    throw new ApiError(
      422,
      ERROR_CODES.VALIDATION_FAILED,
      "Malformed Idempotency-Key",
      {
        issues: [{ path: "header.Idempotency-Key", code: "invalid_format" }],
      },
    );
  return value;
};

/**
 * Fingerprint of a request.
 *
 * @param method - HTTP method.
 * @param url - Request URL (path and query).
 * @param rawBody - Body bytes.
 * @returns Hex SHA-256.
 */
export const hashRequest = (
  method: string,
  url: string,
  rawBody: Buffer,
): string =>
  createHash("sha256")
    .update(`${method} ${url}\n`)
    .update(rawBody)
    .digest("hex");

/**
 * Finds the stored response of a key.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param key - Idempotency key.
 * @param route - `METHOD path-template`.
 * @param requestHash - Fingerprint of this request.
 * @param now - Current time.
 * @returns The stored response, or `null` when the key is new or expired.
 * @throws ApiError 409 IDEMPOTENCY_KEY_REUSED when the key belongs to a different request.
 */
export const findStoredResponse = async (
  database: Database,
  userId: string,
  key: string,
  route: string,
  requestHash: string,
  now: Date,
): Promise<StoredResponse | null> => {
  const [row] = await database
    .select()
    .from(idempotencyKeys)
    .where(
      and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)),
    );
  if (!row) return null;
  const ageSeconds = (now.getTime() - row.createdAt.getTime()) / 1000;
  if (ageSeconds > SERVER_CONFIG.http.idempotencyTtlSeconds) return null;
  if (row.route !== route || row.requestHash !== requestHash)
    throw new ApiError(
      409,
      ERROR_CODES.IDEMPOTENCY_KEY_REUSED,
      "Key was used for another request",
    );
  return { status: row.status, body: row.body };
};

/**
 * Stores the response of a key (replacing an expired one).
 *
 * @param database - Database.
 * @param entry - User, key, route, fingerprint and the response.
 */
export const storeResponse = async (
  database: Database,
  entry: {
    userId: string;
    key: string;
    route: string;
    requestHash: string;
  } & StoredResponse,
): Promise<void> => {
  const values = { ...entry, body: entry.body ?? null, createdAt: new Date() };
  await database
    .insert(idempotencyKeys)
    .values(values)
    .onConflictDoUpdate({
      target: [idempotencyKeys.userId, idempotencyKeys.key],
      set: values,
    });
};
