/**
 * `GET /api/organizations/{id}/logo`: an organization's logo, public (no session), so a report PDF
 * or any page can show it. Organizations have no write routes: only the boot seed writes them.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import { organizations } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse, UUID_SCHEMA } from "@/server/http/schemas";
import { getStorage } from "@/server/storage";

/** `GET /api/organizations/{id}/logo`. */
export const getOrganizationLogoRoute = defineRoute({
  id: "organizations.logo",
  method: "GET",
  path: "/api/organizations/{id}/logo",
  summary: "Organization logo (PNG), public, streamed from storage.",
  tags: ["organizations"],
  access: { kind: "public" },
  rateLimit: { routeClass: "read", by: "ip" },
  params: z.object({ id: UUID_SCHEMA }).strict(),
  responses: {
    200: { description: "The logo.", contentType: "image/png" },
    404: errorResponse(
      "Unknown organization, no logo, or its file is missing (NOT_FOUND).",
    ),
  },
  handler: async ({ params, database }) => {
    const [row] = await database
      .select({ logoKey: organizations.logoKey })
      .from(organizations)
      .where(eq(organizations.id, params.id));
    if (!row?.logoKey)
      throw new ApiError(
        404,
        ERROR_CODES.NOT_FOUND,
        "No such organization logo",
      );
    const stored = await getStorage().get(row.logoKey);
    if (!stored)
      throw new ApiError(
        404,
        ERROR_CODES.NOT_FOUND,
        "Organization logo file is missing",
      );
    return {
      status: 200,
      stream: stored.body,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
      },
    };
  },
});

/** Endpoint of `pages/api/organizations/[id]/logo.ts`. */
export const organizationLogoEndpoint = createEndpoint([
  getOrganizationLogoRoute,
]);
