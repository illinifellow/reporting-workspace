/**
 * Rate limits in Postgres: fixed windows counted by one atomic upsert per request.
 *
 * Each route class (`server/config.yaml` → `rateLimits`) allows `limit` requests per `windowSeconds`
 * per key. The upsert starts a new window or adds one to the current window in the same statement, so
 * concurrent requests never lose a count and no separate service is needed. Sign-in adds a growing
 * wait after failures (`signInBackoff`), kept in the same table under the `signInFailure` class.
 */
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG, type RateLimitClass } from "@/server/config";
import type { Database } from "@/server/db";
import { rateLimits } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";

/** Class name of the sign-in failure counter. */
const SIGN_IN_FAILURE_CLASS = "signInFailure";

/**
 * Hashes a key part that should not be stored as is (an IP address).
 *
 * @param value - Raw value.
 * @returns Hex SHA-256.
 */
export const hashKey = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

/**
 * Start of the fixed window holding `now`.
 *
 * @param now - Current time.
 * @param windowSeconds - Window length.
 * @returns The window start.
 */
export const windowStartOf = (now: Date, windowSeconds: number): Date => {
  const windowMs = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
};

/**
 * Counts one request and refuses it when the window is full.
 *
 * @param database - Database.
 * @param routeClass - Route class from config.
 * @param key - Who is counted (user id, user and case, hashed IP).
 * @param now - Current time.
 * @throws ApiError 429 RATE_LIMITED with `Retry-After` (seconds to the window's end).
 */
export const consumeRateLimit = async (
  database: Database,
  routeClass: RateLimitClass,
  key: string,
  now: Date,
): Promise<void> => {
  const { limit, windowSeconds } = SERVER_CONFIG.rateLimits[routeClass];
  const windowStart = windowStartOf(now, windowSeconds);
  const [row] = await database
    .insert(rateLimits)
    .values({ routeClass, key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.routeClass, rateLimits.key],
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} = excluded.window_start THEN ${rateLimits.count} + 1 ELSE 1 END`,
        windowStart: sql`excluded.window_start`,
      },
    })
    .returning({ count: rateLimits.count });
  if (row.count <= limit) return;
  const retryAfter = Math.max(
    1,
    Math.ceil(
      (windowStart.getTime() + windowSeconds * 1000 - now.getTime()) / 1000,
    ),
  );
  throw new ApiError(
    429,
    ERROR_CODES.RATE_LIMITED,
    `Limit of the ${routeClass} class reached`,
    {
      headers: { "Retry-After": String(retryAfter) },
    },
  );
};

/**
 * Refuses a sign-in while the IP waits out its backoff.
 *
 * @param database - Database.
 * @param ipKey - Hashed client IP.
 * @param now - Current time.
 * @throws ApiError 429 RATE_LIMITED with `Retry-After` while blocked.
 */
export const assertSignInAllowed = async (
  database: Database,
  ipKey: string,
  now: Date,
): Promise<void> => {
  const [row] = await database
    .select({ blockedUntil: rateLimits.blockedUntil })
    .from(rateLimits)
    .where(
      and(
        eq(rateLimits.routeClass, SIGN_IN_FAILURE_CLASS),
        eq(rateLimits.key, ipKey),
      ),
    );
  if (!row?.blockedUntil || row.blockedUntil <= now) return;
  const retryAfter = Math.ceil(
    (row.blockedUntil.getTime() - now.getTime()) / 1000,
  );
  throw new ApiError(
    429,
    ERROR_CODES.RATE_LIMITED,
    "Sign-in is paused after failed attempts",
    {
      headers: { "Retry-After": String(retryAfter) },
    },
  );
};

/**
 * Wait after the `failures`-th failure in a window.
 *
 * @param failures - Failures counted so far, this one included.
 * @returns Seconds to wait; 0 within the free attempts.
 */
export const signInBackoffSeconds = (failures: number): number => {
  const { freeAttempts, baseSeconds, maxSeconds } = SERVER_CONFIG.signInBackoff;
  if (failures <= freeAttempts) return 0;
  return Math.min(maxSeconds, baseSeconds * 2 ** (failures - freeAttempts - 1));
};

/**
 * Records a failed sign-in and starts the next wait.
 *
 * @param database - Database.
 * @param ipKey - Hashed client IP.
 * @param now - Current time.
 * @returns Seconds the IP now has to wait (0 within the free attempts).
 */
export const recordSignInFailure = async (
  database: Database,
  ipKey: string,
  now: Date,
): Promise<number> => {
  const windowStart = windowStartOf(
    now,
    SERVER_CONFIG.signInBackoff.windowSeconds,
  );
  const [row] = await database
    .insert(rateLimits)
    .values({
      routeClass: SIGN_IN_FAILURE_CLASS,
      key: ipKey,
      windowStart,
      count: 1,
    })
    .onConflictDoUpdate({
      target: [rateLimits.routeClass, rateLimits.key],
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} = excluded.window_start THEN ${rateLimits.count} + 1 ELSE 1 END`,
        windowStart: sql`excluded.window_start`,
      },
    })
    .returning({ count: rateLimits.count });
  const waitSeconds = signInBackoffSeconds(row.count);
  if (waitSeconds > 0)
    await database
      .update(rateLimits)
      .set({ blockedUntil: new Date(now.getTime() + waitSeconds * 1000) })
      .where(
        and(
          eq(rateLimits.routeClass, SIGN_IN_FAILURE_CLASS),
          eq(rateLimits.key, ipKey),
        ),
      );
  return waitSeconds;
};

/**
 * Forgets the failures of an IP after a successful sign-in.
 *
 * @param database - Database.
 * @param ipKey - Hashed client IP.
 */
export const clearSignInFailures = async (
  database: Database,
  ipKey: string,
): Promise<void> => {
  await database
    .delete(rateLimits)
    .where(
      and(
        eq(rateLimits.routeClass, SIGN_IN_FAILURE_CLASS),
        eq(rateLimits.key, ipKey),
      ),
    );
};
