/**
 * The voice API: the log (sessions, a session's utterances with their steps, new utterances, step
 * state) and the planner that turns a spoken command into command steps.
 */
import { z } from "zod";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  TIMESTAMP_SCHEMA,
  CASE_ID_SCHEMA,
  UUID_SCHEMA,
} from "@/server/http/schemas";
import {
  listVoiceSessions,
  readVoiceSession,
  storeUtterance,
  updateStep,
} from "@/server/voice/service";
import { planUtterance } from "@/server/voice/plan";

/** A timestamp in a body, parsed to a Date. */
const MOMENT = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));

/** Step statuses. */
const STEP_STATUS = z.enum([
  "pending",
  "running",
  "done",
  "failed",
  "cancelled",
]);

/** An error code of a failed step. */
const STEP_ERROR = z.string().regex(/^[A-Z0-9_]{1,64}$/);

/** A session row. */
const SESSION = z
  .object({
    id: UUID_SCHEMA,
    userId: UUID_SCHEMA,
    caseId: CASE_ID_SCHEMA.nullable(),
    title: z.string(),
    startedAt: TIMESTAMP_SCHEMA,
    endedAt: TIMESTAMP_SCHEMA.nullable(),
  })
  .strict();

/** A step row. */
const STEP = z
  .object({
    id: UUID_SCHEMA,
    seq: z.number().int(),
    commandId: z.string(),
    args: z.unknown(),
    label: z.string(),
    source: z.enum(["fast", "ai"]),
    status: STEP_STATUS,
    errorCode: z.string().nullable(),
    startedAt: TIMESTAMP_SCHEMA.nullable(),
    finishedAt: TIMESTAMP_SCHEMA.nullable(),
  })
  .strict();

/** Errors of voice writes. */
const WRITE_ERRORS = {
  404: errorResponse("Unknown session, step or case (NOT_FOUND)."),
  409: errorResponse(
    "Utterance id or seq taken by another session (VOICE_UTTERANCE_CONFLICT), stale dataset (DATASET_EPOCH_STALE) or a reused Idempotency-Key.",
  ),
  413: errorResponse("Body above the route limit (PAYLOAD_TOO_LARGE)."),
  415: errorResponse("Body is not application/json (UNSUPPORTED_MEDIA_TYPE)."),
  422: errorResponse("Body does not match the schema (VALIDATION_FAILED)."),
  ...SESSION_ERRORS,
  403: errorResponse(
    "Another user's case (CASE_FORBIDDEN), the role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
  ),
};

/** `GET /api/voice/sessions`. */
export const listSessionsRoute = defineRoute({
  id: "voice.sessions.list",
  method: "GET",
  path: "/api/voice/sessions",
  summary:
    "The user's voice sessions, newest first; `caseId` keeps one case's.",
  tags: ["voice"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  query: z.object({ caseId: CASE_ID_SCHEMA.optional() }).strict(),
  responses: {
    200: {
      description: "Up to 100 sessions.",
      schema: z.object({ sessions: z.array(SESSION) }).strict(),
    },
    422: errorResponse("Query does not match the schema (VALIDATION_FAILED)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ query, session, database }) => ({
    status: 200,
    body: {
      sessions: await listVoiceSessions(database, session.userId, query.caseId),
    },
  }),
});

/** `GET /api/voice/sessions/{id}`. */
export const getSessionRoute = defineRoute({
  id: "voice.sessions.get",
  method: "GET",
  path: "/api/voice/sessions/{id}",
  summary:
    "A session with its latest utterances (oldest first) and their steps; `before` (the first seq shown) reads the ones said earlier. At most `voice.pageSize` (50) per call.",
  tags: ["voice"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: z.object({ id: UUID_SCHEMA }).strict(),
  query: z
    .object({
      before: z.coerce.number().int().min(0).max(2_147_483_647).optional(),
      limit: z.coerce.number().int().min(1).optional(),
    })
    .strict(),
  responses: {
    200: {
      description: "The session and one window of its log.",
      schema: z
        .object({
          session: SESSION,
          utterances: z.array(
            z
              .object({
                id: UUID_SCHEMA,
                seq: z.number().int(),
                mode: z.enum(["dictation", "command"]),
                text: z.string(),
                confidence: z.number().nullable(),
                startedAt: TIMESTAMP_SCHEMA,
                endedAt: TIMESTAMP_SCHEMA,
                steps: z.array(STEP),
              })
              .strict(),
          ),
          hasMore: z.boolean(),
        })
        .strict(),
    },
    404: errorResponse("Unknown session (NOT_FOUND)."),
    422: errorResponse(
      "Params or query do not match the schema (VALIDATION_FAILED).",
    ),
    ...SESSION_ERRORS,
  },
  handler: async ({ params, query, session, database }) => ({
    status: 200,
    body: await readVoiceSession(
      database,
      session.userId,
      params.id,
      query.before,
      query.limit,
    ),
  }),
});

/** `POST /api/voice/utterances`. */
export const postUtteranceRoute = defineRoute({
  id: "voice.utterances.create",
  method: "POST",
  path: "/api/voice/utterances",
  summary:
    "Store an utterance with its steps; the session is created on its first utterance. Replays are harmless.",
  tags: ["voice"],
  access: { kind: "session", capability: "cases.write" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  body: z
    .object({
      session: z
        .object({
          id: UUID_SCHEMA,
          caseId: CASE_ID_SCHEMA.nullable(),
          title: z.string().min(1).max(200),
          startedAt: MOMENT,
        })
        .strict(),
      utterance: z
        .object({
          id: UUID_SCHEMA,
          seq: z.number().int().min(0).max(1_000_000),
          mode: z.enum(["dictation", "command"]),
          text: z.string().max(5000),
          confidence: z.number().min(0).max(1).nullable(),
          startedAt: MOMENT,
          endedAt: MOMENT,
        })
        .strict(),
      steps: z
        .array(
          z
            .object({
              id: UUID_SCHEMA,
              seq: z.number().int().min(0).max(1000),
              commandId: z.string().regex(/^[a-z][a-zA-Z0-9.]{0,99}$/),
              args: z.json(),
              label: z.string().min(1).max(300),
              source: z.enum(["fast", "ai"]),
              status: STEP_STATUS,
              errorCode: STEP_ERROR.nullable().optional(),
              startedAt: MOMENT.nullable().optional(),
              finishedAt: MOMENT.nullable().optional(),
            })
            .strict(),
        )
        .max(50),
    })
    .strict(),
  responses: {
    201: {
      description: "Stored; `created` is false for a replay.",
      schema: z.object({ created: z.boolean() }).strict(),
    },
    ...WRITE_ERRORS,
  },
  handler: async ({ body, session, database }) => ({
    status: 201,
    body: await storeUtterance(database, session.userId, body),
  }),
});

/** `PATCH /api/voice/steps/{id}`. */
export const patchStepRoute = defineRoute({
  id: "voice.steps.update",
  method: "PATCH",
  path: "/api/voice/steps/{id}",
  summary: "Update a step's state: status, error code, start and finish times.",
  tags: ["voice"],
  access: { kind: "session", capability: "cases.write" },
  rateLimit: { routeClass: "write", by: "user" },
  idempotent: true,
  params: z.object({ id: UUID_SCHEMA }).strict(),
  body: z
    .object({
      status: STEP_STATUS.optional(),
      errorCode: STEP_ERROR.nullable().optional(),
      startedAt: MOMENT.nullable().optional(),
      finishedAt: MOMENT.nullable().optional(),
    })
    .strict()
    .refine((patch) => Object.keys(patch).length > 0, {
      message: "Empty patch",
    }),
  responses: {
    200: { description: "The step after the update.", schema: STEP },
    ...WRITE_ERRORS,
  },
  handler: async ({ params, body, session, database }) => ({
    status: 200,
    body: await updateStep(database, session.userId, params.id, body),
  }),
});

/** A planned step in an answer. */
const PLANNED_STEP = z
  .object({
    commandId: z.string(),
    args: z.record(z.string(), z.unknown()),
  })
  .strict();

/** `POST /api/voice/plan`. */
export const planRoute = defineRoute({
  id: "voice.plan",
  method: "POST",
  path: "/api/voice/plan",
  summary:
    "Turn a spoken command into steps over the offered commands (the language model), or a question when several targets fit.",
  tags: ["voice"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "voicePlan", by: "user" },
  body: z
    .object({
      utterance: z.string().trim().min(1).max(1000),
      mode: z.enum(["dictation", "command"]),
      tools: z
        .array(
          z
            .object({
              id: z.string().regex(/^[a-z][a-zA-Z0-9.]{0,99}$/),
              description: z.string().min(1).max(400),
              args: z.json().nullable(),
              blocked: z.string().max(300).optional(),
            })
            .strict(),
        )
        .min(1)
        .max(300),
      context: z.json(),
      done: z
        .array(
          z
            .object({
              commandId: z.string().regex(/^[a-z][a-zA-Z0-9.]{0,99}$/),
              args: z.json(),
            })
            .strict(),
        )
        .max(20),
    })
    .strict(),
  responses: {
    200: {
      description:
        "The steps in the order said (possibly none), the words left for once they ran (or empty), and a question or `null`, with the provider and model.",
      schema: z
        .object({
          steps: z.array(PLANNED_STEP),
          rest: z.string(),
          question: z
            .object({
              text: z.string(),
              choices: z.array(
                z
                  .object({ label: z.string(), steps: z.array(PLANNED_STEP) })
                  .strict(),
              ),
            })
            .strict()
            .nullable(),
          provider: z.string(),
          model: z.string(),
        })
        .strict(),
    },
    413: errorResponse("Body above the route limit (PAYLOAD_TOO_LARGE)."),
    415: errorResponse(
      "Body is not application/json (UNSUPPORTED_MEDIA_TYPE).",
    ),
    422: errorResponse("Body does not match the schema (VALIDATION_FAILED)."),
    ...SESSION_ERRORS,
    403: errorResponse(
      "The role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
    ),
    429: errorResponse(
      "Per-user limit (RATE_LIMITED) or the deployment's daily voice cap (LLM_DAILY_CAP); see Retry-After.",
    ),
    502: errorResponse(
      "The model failed, timed out or answered out of shape (LLM_FAILED).",
    ),
    503: errorResponse(
      "No model configured (LLM_NOT_CONFIGURED) or database unreachable.",
    ),
  },
  handler: async ({ body, database, now }) => ({
    status: 200,
    body: await planUtterance(database, body, now),
  }),
});

/** Endpoint of `pages/api/voice/plan.ts`. */
export const voicePlanEndpoint = createEndpoint([planRoute]);

/** Endpoint of `pages/api/voice/sessions/index.ts`. */
export const voiceSessionsEndpoint = createEndpoint([listSessionsRoute]);

/** Endpoint of `pages/api/voice/sessions/[id].ts`. */
export const voiceSessionEndpoint = createEndpoint([getSessionRoute]);

/** Endpoint of `pages/api/voice/utterances.ts`. */
export const voiceUtterancesEndpoint = createEndpoint([postUtteranceRoute]);

/** Endpoint of `pages/api/voice/steps/[id].ts`. */
export const voiceStepEndpoint = createEndpoint([patchStepRoute]);
