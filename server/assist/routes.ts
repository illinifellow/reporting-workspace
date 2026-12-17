/**
 * `POST /api/cases/{id}/report/conclusion` and `POST /api/cases/{id}/report/review`: the language-
 * model features of the report.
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
import { generateConclusion, reviewReport } from "@/server/assist/service";
import { LLM_PROVIDER_NAMES } from "@/server/llm/names";

/** Path params. */
const PARAMS = z.object({ id: CASE_ID_SCHEMA }).strict();

/** A version number. */
const SEQ = z.number().int().min(1).max(2_147_483_647);

/** Body of both routes. */
const BODY = z
  .object({
    baseSeq: SEQ,
    epoch: z.number().int().min(1).max(2_147_483_647).optional(),
  })
  .strict();

/** Provider and model that answered. */
const ORIGIN = {
  provider: z.enum(LLM_PROVIDER_NAMES),
  model: z.string(),
};

/** Errors of both routes. */
const MODEL_ERRORS = {
  404: errorResponse("Unknown case (NOT_FOUND)."),
  409: errorResponse(
    "baseSeq is not the latest (REPORT_VERSION_CONFLICT), stale dataset (DATASET_EPOCH_STALE) or a reused Idempotency-Key.",
  ),
  415: errorResponse("Body is not application/json (UNSUPPORTED_MEDIA_TYPE)."),
  422: errorResponse("Body does not match the schema (VALIDATION_FAILED)."),
  423: errorResponse("Report on hold or signed (REPORT_LOCKED)."),
  ...SESSION_ERRORS,
  403: errorResponse(
    "Another user's case (CASE_FORBIDDEN), the role lacks the capability (FORBIDDEN_ROLE) or a foreign Origin.",
  ),
  429: errorResponse(
    "Per-user limit (RATE_LIMITED) or the deployment's daily cap (LLM_DAILY_CAP); see Retry-After.",
  ),
  502: errorResponse(
    "The model failed, timed out or answered out of shape (LLM_FAILED).",
  ),
  503: errorResponse(
    "No model configured (LLM_NOT_CONFIGURED) or database unreachable.",
  ),
};

/** `POST /api/cases/{id}/report/conclusion`. */
export const conclusionRoute = defineRoute({
  id: "report.conclusion",
  method: "POST",
  path: "/api/cases/{id}/report/conclusion",
  summary:
    "Generate the Conclusion from version `baseSeq` (without its old Conclusion) and save it as a new `conclusion` version.",
  tags: ["report"],
  access: { kind: "session", capability: "cases.write" },
  rateLimit: { routeClass: "llm", by: "user" },
  idempotent: true,
  params: PARAMS,
  body: BODY,
  responses: {
    201: {
      description: "The new version (with its document) and the case status.",
      schema: z
        .object({
          version: z
            .object({
              seq: SEQ,
              kind: z.literal("conclusion"),
              createdAt: TIMESTAMP_SCHEMA,
              authorId: UUID_SCHEMA.nullable(),
              stats: z.record(z.string(), z.number()),
              document: z.record(z.string(), z.unknown()),
            })
            .strict(),
          status: z.enum(["unread", "draft", "on_hold", "signed"]),
          ...ORIGIN,
        })
        .strict(),
    },
    ...MODEL_ERRORS,
  },
  handler: async ({ params, body, session, database, now }) => ({
    status: 201,
    body: await generateConclusion(
      database,
      { caseId: params.id, userId: session.userId, ...body },
      now,
    ),
  }),
});

/** `POST /api/cases/{id}/report/review`. */
export const reviewRoute = defineRoute({
  id: "report.review",
  method: "POST",
  path: "/api/cases/{id}/report/review",
  summary:
    "Review version `baseSeq` with the model: items of kind `fix` (replace the quote, occurring once, with the replacement), `delete` (remove the quote, or block `blockIndex` whole) or `remark` (no automatic change; quote empty when it has no place).",
  tags: ["report"],
  access: { kind: "session", capability: "cases.write" },
  rateLimit: { routeClass: "llm", by: "user" },
  params: PARAMS,
  body: BODY,
  responses: {
    200: {
      description: "The reviewed seq and the remarks.",
      schema: z
        .object({
          seq: SEQ,
          suggestions: z.array(
            z
              .object({
                kind: z.enum(["fix", "delete", "remark"]),
                quote: z.string(),
                problem: z.string(),
                replacement: z.string(),
                blockIndex: z.number().int().min(0).optional(),
              })
              .strict(),
          ),
          ...ORIGIN,
        })
        .strict(),
    },
    ...MODEL_ERRORS,
  },
  handler: async ({ params, body, session, database, now }) => ({
    status: 200,
    body: await reviewReport(
      database,
      { caseId: params.id, userId: session.userId, baseSeq: body.baseSeq },
      now,
    ),
  }),
});

/** Endpoint of `pages/api/cases/[id]/report/conclusion.ts`. */
export const conclusionEndpoint = createEndpoint([conclusionRoute]);

/** Endpoint of `pages/api/cases/[id]/report/review.ts`. */
export const reviewEndpoint = createEndpoint([reviewRoute]);
