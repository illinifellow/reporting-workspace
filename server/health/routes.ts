/**
 * `GET /api/health`: a public connectivity probe with no data, used by the client's offline detector.
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse } from "@/server/http/schemas";

/** `GET /api/health`. */
export const healthRoute = defineRoute({
  id: "health.get",
  method: "GET",
  path: "/api/health",
  summary: "Connectivity probe: the server answers and reaches its database.",
  tags: ["health"],
  access: { kind: "public" },
  responses: {
    200: {
      description: "Server and database reachable.",
      schema: z.object({ status: z.literal("ok") }).strict(),
    },
    503: errorResponse("Database unreachable (DATABASE_UNAVAILABLE)."),
  },
  handler: async ({ database }) => {
    await database.execute(sql`select 1`);
    return { status: 200, body: { status: "ok" } };
  },
});

/** Endpoint of `pages/api/health.ts`. */
export const healthEndpoint = createEndpoint([healthRoute]);
