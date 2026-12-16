/**
 * `POST /api/reading-intervals`: batches of active reading from the client's activity tracker.
 */
import { z } from "zod";
import { SERVER_CONFIG } from "@/server/config";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  UUID_SCHEMA,
} from "@/server/http/schemas";
import { storeIntervals } from "@/server/intervals/service";

/** `POST /api/reading-intervals`. */
export const postIntervalsRoute = defineRoute({
  id: "readingIntervals.create",
  method: "POST",
  path: "/api/reading-intervals",
  summary:
    "Store a batch of active-reading intervals; each gets its work stretch (bout) and the day's statistics are refreshed. Replays are harmless: interval ids are the client's.",
  tags: ["stats"],
  access: { kind: "session", capability: "stats.own" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  bodyLimitBytes: 131_072,
  body: z
    .object({
      intervals: z
        .array(
          z
            .object({
              id: UUID_SCHEMA,
              caseId: UUID_SCHEMA,
              startedAt: z.iso
                .datetime({ offset: true })
                .transform((value) => new Date(value)),
              endedAt: z.iso
                .datetime({ offset: true })
                .transform((value) => new Date(value)),
              activeMs: z.number().int().min(0).max(86_400_000),
            })
            .strict(),
        )
        .min(1)
        .max(SERVER_CONFIG.readingIntervals.maxBatch),
    })
    .strict(),
  responses: {
    201: {
      description: "Stored; `duplicates` were already stored before.",
      schema: z
        .object({
          inserted: z.array(UUID_SCHEMA),
          duplicates: z.array(UUID_SCHEMA),
        })
        .strict(),
    },
    404: errorResponse("A case is unknown (NOT_FOUND)."),
    409: errorResponse(
      "Stale dataset (DATASET_EPOCH_STALE) or a reused Idempotency-Key.",
    ),
    413: errorResponse("Body above the route limit (PAYLOAD_TOO_LARGE)."),
    415: errorResponse(
      "Body is not application/json (UNSUPPORTED_MEDIA_TYPE).",
    ),
    422: errorResponse(
      "Schema or an interval out of range (VALIDATION_FAILED).",
    ),
    ...SESSION_ERRORS,
    403: errorResponse(
      "Another user's case (CASE_FORBIDDEN), the role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
    ),
  },
  handler: async ({ body, session, database }) => ({
    status: 201,
    body: await storeIntervals(database, session.userId, body.intervals),
  }),
});

/** Endpoint of `pages/api/reading-intervals.ts`. */
export const readingIntervalsEndpoint = createEndpoint([postIntervalsRoute]);
