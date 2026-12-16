/**
 * `GET /api/state` and `POST /api/state/batch`: the user's key/value state synchronised with IDB.
 */
import { z } from "zod";
import { SERVER_CONFIG } from "@/server/config";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  TIMESTAMP_SCHEMA,
} from "@/server/http/schemas";
import { applyStateChanges, readState } from "@/server/state/service";

/** A state key: `settings.viewer`, `history.search`. */
const KEY_SCHEMA = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);

/** A revision. */
const REVISION_SCHEMA = z.number().int().min(0).max(2_147_483_647);

/** A JSON value no larger than `userState.maxValueBytes` once serialized. */
const VALUE_SCHEMA = z
  .json()
  .refine(
    (value) =>
      value !== null &&
      Buffer.byteLength(JSON.stringify(value)) <=
        SERVER_CONFIG.userState.maxValueBytes,
    { message: "Value is null or too large" },
  );

/** `GET /api/state`. */
export const getStateRoute = defineRoute({
  id: "state.list",
  method: "GET",
  path: "/api/state",
  summary: "Every state key of the user, for the first load on a device.",
  tags: ["state"],
  access: { kind: "session", capability: "settings.own" },
  rateLimit: { routeClass: "read", by: "user" },
  responses: {
    200: {
      description: "Entries ordered by key.",
      schema: z
        .object({
          entries: z.array(
            z
              .object({
                key: KEY_SCHEMA,
                value: z.json(),
                revision: REVISION_SCHEMA,
                updatedAt: TIMESTAMP_SCHEMA,
              })
              .strict(),
          ),
        })
        .strict(),
    },
    ...SESSION_ERRORS,
  },
  handler: async ({ session, database }) => ({
    status: 200,
    body: { entries: await readState(database, session.userId) },
  }),
});

/** `POST /api/state/batch`. */
export const postStateBatchRoute = defineRoute({
  id: "state.batch",
  method: "POST",
  path: "/api/state/batch",
  summary:
    "Apply a queue of key changes in order. A change made from an older revision is not applied and answers `stale` with the stored value.",
  tags: ["state"],
  access: { kind: "session", capability: "settings.own" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  body: z
    .object({
      changes: z
        .array(
          z
            .object({
              id: z.string().min(1).max(64),
              key: KEY_SCHEMA,
              value: VALUE_SCHEMA,
              baseRevision: REVISION_SCHEMA,
            })
            .strict(),
        )
        .min(1)
        .max(SERVER_CONFIG.userState.maxBatch),
    })
    .strict(),
  responses: {
    200: {
      description: "One result per change, in order.",
      schema: z
        .object({
          results: z.array(
            z.discriminatedUnion("status", [
              z
                .object({
                  id: z.string(),
                  key: KEY_SCHEMA,
                  status: z.literal("applied"),
                  revision: REVISION_SCHEMA,
                })
                .strict(),
              z
                .object({
                  id: z.string(),
                  key: KEY_SCHEMA,
                  status: z.literal("stale"),
                  revision: REVISION_SCHEMA,
                  value: z.json(),
                  updatedAt: TIMESTAMP_SCHEMA,
                })
                .strict(),
            ]),
          ),
        })
        .strict(),
    },
    409: errorResponse(
      "Stale dataset (DATASET_EPOCH_STALE) or a reused Idempotency-Key.",
    ),
    413: errorResponse("Body above the route limit (PAYLOAD_TOO_LARGE)."),
    415: errorResponse(
      "Body is not application/json (UNSUPPORTED_MEDIA_TYPE).",
    ),
    422: errorResponse("Schema, key format or value size (VALIDATION_FAILED)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ body, session, database, now }) => ({
    status: 200,
    body: {
      results: await applyStateChanges(
        database,
        session.userId,
        body.changes,
        now,
      ),
    },
  }),
});

/** Endpoint of `pages/api/state/index.ts`. */
export const stateEndpoint = createEndpoint([getStateRoute]);

/** Endpoint of `pages/api/state/batch.ts`. */
export const stateBatchEndpoint = createEndpoint([postStateBatchRoute]);
