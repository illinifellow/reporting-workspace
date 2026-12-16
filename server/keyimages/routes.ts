/**
 * Key image routes:
 * - `PUT /api/key-images/{id}`: upload a captured frame under the client's UUIDv7 (base64 in JSON,
 *   with the case and the capture facts); the server checks and re-encodes it and records it once;
 * - `GET /api/key-images/{id}`: the stored WebP, after the session and case checks. Files are
 *   content-addressed and never change, hence `private, immutable`.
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
import { storeKeyImage } from "@/server/keyimages/service";
import { getStorage } from "@/server/storage";

/** Capture facts stored with a key image (caption and viewport state). */
const CAPTURE_SCHEMA = z
  .object({
    studyUid: z.string().min(1).max(128),
    seriesUid: z.string().min(1).max(128),
    sopUid: z.string().min(1).max(128),
    frame: z.number().int().min(0).max(100_000),
    imageIndex: z.number().int().min(0).max(100_000),
    imageCount: z.number().int().min(0).max(100_000),
    plane: z.enum(["sagittal", "axial", "coronal", "oblique"]),
    seriesDescription: z.string().max(256),
    studyDate: z.string().max(32),
    isPrior: z.boolean(),
    windowCenter: z.number().finite(),
    windowWidth: z.number().finite(),
    zoom: z.number().finite(),
    level: z.string().max(32).optional(),
    side: z.enum(["left", "right", "midline"]).optional(),
  })
  .strict();

/** `PUT /api/key-images/{id}`. */
export const putKeyImageRoute = defineRoute({
  id: "keyImages.put",
  method: "PUT",
  path: "/api/key-images/{id}",
  summary:
    "Upload a key image (PNG or WebP, base64, ≤ 2 MB); re-encoded to WebP and stored once. A repeat with the same id and pixels is a no-op.",
  tags: ["keyImages"],
  access: { kind: "session", capability: "cases.write" },
  rateLimit: { routeClass: "upload", by: "user" },
  idempotent: true,
  // Base64 of the 2 MB image limit plus the capture facts.
  bodyLimitBytes: 3_000_000,
  params: z.object({ id: UUID_SCHEMA }).strict(),
  body: z
    .object({
      caseId: UUID_SCHEMA,
      mime: z.enum(["image/webp", "image/png"]),
      data: z.base64().max(2_900_000),
      meta: CAPTURE_SCHEMA,
    })
    .strict(),
  responses: {
    200: {
      description: "Already stored with the same pixels.",
      schema: z
        .object({
          id: UUID_SCHEMA,
          width: z.number(),
          height: z.number(),
          url: z.string(),
        })
        .strict(),
    },
    201: {
      description: "Stored.",
      schema: z
        .object({
          id: UUID_SCHEMA,
          width: z.number(),
          height: z.number(),
          url: z.string(),
        })
        .strict(),
    },
    404: errorResponse("Unknown case (NOT_FOUND)."),
    409: errorResponse(
      "The id is stored with other pixels or for another case (KEY_IMAGE_MISMATCH).",
    ),
    413: errorResponse("Image above the limit (PAYLOAD_TOO_LARGE)."),
    422: errorResponse(
      "Schema (VALIDATION_FAILED) or the bytes are not a PNG/WebP of allowed dimensions (INVALID_IMAGE).",
    ),
    423: errorResponse("The report is on hold or signed (REPORT_LOCKED)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ params, body, session, database }) => {
    const { meta } = body;
    const stored = await storeKeyImage(
      database,
      {
        id: params.id,
        caseId: body.caseId,
        mime: body.mime,
        bytes: new Uint8Array(Buffer.from(body.data, "base64")),
        capture: {
          studyUid: meta.studyUid,
          seriesUid: meta.seriesUid,
          sopUid: meta.sopUid,
          frame: meta.frame,
          viewport: {
            windowCenter: meta.windowCenter,
            windowWidth: meta.windowWidth,
            zoom: meta.zoom,
            plane: meta.plane,
            imageIndex: meta.imageIndex,
            imageCount: meta.imageCount,
            seriesDescription: meta.seriesDescription,
            studyDate: meta.studyDate,
            isPrior: meta.isPrior,
            ...(meta.level ? { level: meta.level } : {}),
            ...(meta.side ? { side: meta.side } : {}),
          },
        },
      },
      session.userId,
    );
    return {
      status: stored.created ? 201 : 200,
      body: {
        id: stored.id,
        width: stored.width,
        height: stored.height,
        url: `/api/key-images/${stored.id}`,
      },
    };
  },
});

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
export const keyImageEndpoint = createEndpoint([
  getKeyImageRoute,
  putKeyImageRoute,
]);
