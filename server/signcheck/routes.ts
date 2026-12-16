/**
 * The sign checks as data, so the editor can show the same rules the server enforces on sign.
 */
import { z } from "zod";
import { SIGN_CHECK_CODES, SIGN_CHECK_CONFIG } from "@/modules/signcheck";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { SESSION_ERRORS } from "@/server/http/schemas";

/** `GET /api/report/sign-rules`. */
export const signRulesRoute = defineRoute({
  id: "report.signRules",
  method: "GET",
  path: "/api/report/sign-rules",
  summary:
    "The sign checks: rule codes with descriptions and the section titles they look for.",
  tags: ["report"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  responses: {
    200: {
      description:
        "The rules (the same `modules/signcheck` code runs on the server).",
      schema: z
        .object({
          rules: z.array(
            z
              .object({
                code: z.enum(SIGN_CHECK_CODES),
                description: z.string(),
              })
              .strict(),
          ),
          sectionLevels: z.array(z.number().int()),
          indicationTitles: z.array(z.string()),
          impressionTitles: z.array(z.string()),
        })
        .strict(),
    },
    ...SESSION_ERRORS,
  },
  handler: async () => ({ status: 200, body: SIGN_CHECK_CONFIG }),
});

/** Endpoint of `pages/api/report/sign-rules.ts`. */
export const signRulesEndpoint = createEndpoint([signRulesRoute]);
