/**
 * `GET /dicom-web/*` (rewritten to `/api/dicom-web/*`): static DICOMweb from storage, after the
 * session check.
 *
 * The viewer reads `studies/<uid>/series` (series list), `studies/<uid>/series/<uid>/metadata`
 * (instance metadata, DICOM JSON) and `studies/<uid>/series/<uid>/instances/<uid>/frames/<n>` (pixel
 * data). Files are immutable, so responses are cacheable by the browser, privately.
 */
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import { ApiError } from "@/server/http/errors";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse, SESSION_ERRORS } from "@/server/http/schemas";
import {
  DICOMWEB_STORAGE_PREFIX,
  getStorage,
  isSafeStorageKey,
} from "@/server/storage";

/**
 * Path shapes served, with their media types and storage key suffixes. The series list is stored as
 * `series/index.json`, because `series` is also the folder of each series' files.
 */
const DICOMWEB_PATHS: {
  pattern: RegExp;
  contentType: string;
  keySuffix: string;
}[] = [
  {
    pattern: /^studies\/[\d.]+\/series$/,
    contentType: "application/dicom+json",
    keySuffix: "/index.json",
  },
  {
    pattern: /^studies\/[\d.]+\/series\/[\d.]+\/metadata$/,
    contentType: "application/dicom+json",
    keySuffix: "",
  },
  {
    pattern:
      /^studies\/[\d.]+\/series\/[\d.]+\/instances\/[\d.]+\/frames\/\d+$/,
    contentType: "application/octet-stream",
    keySuffix: "",
  },
];

/**
 * Storage key and media type of a DICOMweb path.
 *
 * @param relativePath - Path below `/dicom-web/`.
 * @returns `{ key, contentType }`, or `null` for a path outside the served shapes.
 */
export const resolveDicomwebPath = (
  relativePath: string,
): { key: string; contentType: string } | null => {
  const shape = DICOMWEB_PATHS.find(({ pattern }) =>
    pattern.test(relativePath),
  );
  return shape
    ? {
        key: `${DICOMWEB_STORAGE_PREFIX}/${relativePath}${shape.keySuffix}`,
        contentType: shape.contentType,
      }
    : null;
};

/** `GET /dicom-web/{path*}`. */
export const dicomwebRoute = defineRoute({
  id: "dicomweb.get",
  method: "GET",
  path: "/api/dicom-web/{path*}",
  summary:
    "Static DICOMweb file (series list, series metadata or a frame), streamed from storage.",
  tags: ["dicomweb"],
  access: { kind: "session", capability: "cases.read" },
  rateLimit: { routeClass: "dicom", by: "user" },
  params: z
    .object({ path: z.array(z.string().min(1).max(128)).min(1).max(12) })
    .strict(),
  responses: {
    200: { description: "The file.", contentType: "application/dicom+json" },
    404: errorResponse("No such file (NOT_FOUND)."),
    ...SESSION_ERRORS,
  },
  handler: async ({ params }) => {
    const resolved = resolveDicomwebPath(params.path.join("/"));
    if (!resolved || !isSafeStorageKey(resolved.key))
      throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Not a DICOMweb path");
    const { key, contentType } = resolved;
    const stored = await getStorage().get(key);
    if (!stored)
      throw new ApiError(404, ERROR_CODES.NOT_FOUND, "No such DICOMweb file");
    return {
      status: 200,
      stream: stored.body,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=31536000, immutable",
        ...(stored.contentLength === null
          ? {}
          : { "Content-Length": String(stored.contentLength) }),
      },
    };
  },
});

/** Endpoint of `pages/api/dicom-web/[...path].ts`. */
export const dicomwebEndpoint = createEndpoint([dicomwebRoute]);
