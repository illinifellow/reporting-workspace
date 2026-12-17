/**
 * Schemas shared by many routes: ids, the error body, time stamps, zone names.
 */
import { z } from "zod";
import { CASE_ID_PATTERN } from "@/modules/case/id";
import { ERROR_CODES } from "@/modules/error/codes";
import { isKnownTimezone } from "@/modules/timezone";

/** A UUID path or body id. */
export const UUID_SCHEMA = z.uuid();

/** A case id (`modules/case/id`): a short base62 token such as `Bx7kQ2mZpLw`. */
export const CASE_ID_SCHEMA = z
  .string()
  .regex(CASE_ID_PATTERN, "malformed case id");

/** An IANA zone name the runtime knows (`Europe/Berlin`). */
export const ZONE_SCHEMA = z
  .string()
  .max(64)
  .refine(isKnownTimezone, "unknown time zone");

/** An ISO-8601 timestamp in a response. */
export const TIMESTAMP_SCHEMA = z.iso.datetime({ offset: true });

/** The error contract, documented on every route. */
export const ERROR_BODY_SCHEMA = z
  .object({
    error: z
      .object({
        code: z.enum(Object.values(ERROR_CODES) as [string, ...string[]]),
        debug: z.string(),
        requestId: z.string(),
        issues: z
          .array(z.object({ path: z.string(), code: z.string() }))
          .optional(),
      })
      .loose(),
  })
  .strict();

/**
 * The documented error response for a status.
 *
 * @param description - What causes it on this route.
 * @returns A route response entry.
 */
export const errorResponse = (description: string) => ({
  description,
  schema: ERROR_BODY_SCHEMA,
});

/** Errors every session route can answer. */
export const SESSION_ERRORS = {
  401: errorResponse("No valid session (UNAUTHENTICATED)."),
  403: errorResponse(
    "The role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
  ),
  429: errorResponse("Rate limit reached (RATE_LIMITED); see Retry-After."),
  500: errorResponse("Unexpected failure (INTERNAL_ERROR)."),
  503: errorResponse("Database unreachable (DATABASE_UNAVAILABLE)."),
} as const;
