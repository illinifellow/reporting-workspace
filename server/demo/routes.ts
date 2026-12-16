/**
 * `POST /api/demo/reset`: the demo dataset back to its initial state.
 */
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { resetDemo } from "@/server/demo/reset";
import { ApiError } from "@/server/http/errors";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse, SESSION_ERRORS } from "@/server/http/schemas";

/** `POST /api/demo/reset`. */
export const resetRoute = defineRoute({
  id: "demo.reset",
  method: "POST",
  path: "/api/demo/reset",
  summary:
    "Reset the demo data in one transaction: reports, statuses and cases from the seed, work data deleted, statistics regenerated, the dataset epoch raised; settings too when `resetSettings` is true.",
  tags: ["demo"],
  access: { kind: "session", capability: "demo.reset" },
  rateLimit: { routeClass: "reset", by: "user" },
  idempotent: true,
  epochExempt: true,
  bodyLimitBytes: 1024,
  body: z.object({ resetSettings: z.boolean().default(false) }).strict(),
  responses: {
    200: {
      description:
        "Reset; clients reload their data and drop queued report writes.",
      schema: z.object({ datasetEpoch: z.number().int().min(1) }).strict(),
    },
    409: errorResponse("A reused Idempotency-Key."),
    415: errorResponse(
      "Body is not application/json (UNSUPPORTED_MEDIA_TYPE).",
    ),
    422: errorResponse("Body does not match the schema (VALIDATION_FAILED)."),
    ...SESSION_ERRORS,
    403: errorResponse(
      "Reset switched off on this deployment (DEMO_RESET_DISABLED), the role lacks demo.reset (FORBIDDEN_ROLE) or a foreign Origin.",
    ),
  },
  handler: async ({ body, session, database, now }) => {
    if (!SERVER_CONFIG.demo.resetEnabled)
      throw new ApiError(
        403,
        ERROR_CODES.DEMO_RESET_DISABLED,
        "Demo reset is switched off",
      );
    return {
      status: 200,
      body: await resetDemo(database, session.userId, body, now),
    };
  },
});

/** Endpoint of `pages/api/demo/reset.ts`. */
export const resetEndpoint = createEndpoint([resetRoute]);
