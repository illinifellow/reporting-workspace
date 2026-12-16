/**
 * `GET /api/key-images/{id}`: the image file of a key image, after the session and case checks.
 *
 * The upload (`PUT`) arrives with the report editor; this route serves what `key_images` points at.
 * Files are content-addressed and never change, hence `private, immutable`.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import { cases, keyImages } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";
import { createEndpoint, defineRoute } from "@/server/http/route";
import {
  errorResponse,
  SESSION_ERRORS,
  UUID_SCHEMA,
} from "@/server/http/schemas";
import { getStorage } from "@/server/storage";

/** `GET /api/key-images/{id}`. */
export const getKeyImageRoute = defineRoute({
  id: "keyImages.get",
  method: "GET",
  path: "/api/key-images/{id}",
  summary: "Key image file (WebP), streamed from storage.",
  tags: ["keyImages"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "read", by: "user" },
  params: z.object({ id: UUID_SCHEMA }).strict(),
  responses: {
    200: { description: "The image.", contentType: "image/webp" },
    404: errorResponse("Unknown key image or its file is missing (NOT_FOUND)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ params, database, session }) => {
    const [row] = await database
      .select({
        storageKey: keyImages.storageKey,
        mime: keyImages.mime,
        assigneeId: cases.assigneeId,
      })
      .from(keyImages)
      .innerJoin(cases, eq(cases.id, keyImages.caseId))
      .where(eq(keyImages.id, params.id));
    if (!row)
      throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown key image");
    if (row.assigneeId !== session.userId)
      throw new ApiError(
        403,
        ERROR_CODES.CASE_FORBIDDEN,
        "Key image of another user's case",
      );
    const stored = await getStorage().get(row.storageKey);
    if (!stored)
      throw new ApiError(
        404,
        ERROR_CODES.NOT_FOUND,
        "Key image file is missing",
      );
    return {
      status: 200,
      stream: stored.body,
      headers: {
        "Content-Type": row.mime,
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    };
  },
});

/** Endpoint of `pages/api/key-images/[id].ts`. */
export const keyImageEndpoint = createEndpoint([getKeyImageRoute]);
