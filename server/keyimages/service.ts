/**
 * Key image storage: checks an uploaded frame, re-encodes it to WebP and records it once.
 *
 * The client captures a frame (WebP or PNG), names it with its own UUIDv7 and uploads it before the
 * report version that references it. The server trusts nothing it was told about the bytes: it reads
 * the file signature, the size and the dimensions, re-encodes the pixels to WebP and stores them under
 * `key-images/<sha256>.webp`, the hash taken over the stored bytes — so one frame is stored once and a
 * stored file never changes. Repeating an upload with the same id and the same pixels is a no-op;
 * the same id with other pixels or for another case is refused.
 */
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { ERROR_CODES } from "@/modules/error/codes";
import { loadOwnedCase } from "@/server/cases/service";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import { keyImages } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";
import { getStorage } from "@/server/storage";
import { caseGuard } from "@/modules/guard";

/** Media types a key image upload may carry. */
export type KeyImageUploadMime = "image/webp" | "image/png";

/**
 * Reads the media type from the file signature.
 *
 * @param bytes - The uploaded bytes.
 * @returns `image/png`, `image/webp`, or `null` for anything else.
 */
export const sniffImageMime = (
  bytes: Uint8Array,
): KeyImageUploadMime | null => {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    ascii(1, 4) === "PNG" &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  )
    return "image/png";
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    return "image/webp";
  return null;
};

/** What the server stores about the capture besides the pixels. */
export interface KeyImageCapture {
  studyUid: string;
  seriesUid: string;
  sopUid: string;
  frame: number;
  /** Viewport and caption facts (W/L, zoom, plane, image index, level, side, prior). */
  viewport: Record<string, unknown>;
}

/** An upload as the route received it. */
export interface KeyImageUpload {
  id: string;
  caseId: string;
  /** Media type the client declared. */
  mime: KeyImageUploadMime;
  bytes: Uint8Array;
  capture: KeyImageCapture;
}

/** A checked and re-encoded image. */
export interface EncodedKeyImage {
  bytes: Uint8Array<ArrayBuffer>;
  sha256: string;
  width: number;
  height: number;
}

/**
 * Checks the bytes and re-encodes them to WebP.
 *
 * @param bytes - Uploaded bytes.
 * @param declaredMime - Media type the client declared.
 * @returns The stored bytes, their SHA-256 and the dimensions.
 * @throws ApiError 413 PAYLOAD_TOO_LARGE above `keyImages.maxBytes`; 422 INVALID_IMAGE when the
 *   signature is not PNG or WebP, disagrees with the declared type, the file does not decode, or a
 *   dimension is outside `minDimension`…`maxDimension`.
 */
export const encodeKeyImage = async (
  bytes: Uint8Array,
  declaredMime: KeyImageUploadMime,
): Promise<EncodedKeyImage> => {
  const { maxBytes, minDimension, maxDimension, webpQuality } =
    SERVER_CONFIG.keyImages;
  if (bytes.length > maxBytes)
    throw new ApiError(
      413,
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      `Key image is ${bytes.length} bytes, the limit is ${maxBytes}`,
    );
  const sniffed = sniffImageMime(bytes);
  if (!sniffed || sniffed !== declaredMime)
    throw new ApiError(
      422,
      ERROR_CODES.INVALID_IMAGE,
      `Key image signature is ${sniffed ?? "unknown"}, declared ${declaredMime}`,
      { issues: [{ path: "body.data", code: "invalid_signature" }] },
    );
  let width: number;
  let height: number;
  let encoded: Buffer;
  try {
    const image = sharp(bytes, {
      failOn: "error",
      limitInputPixels: maxDimension * maxDimension,
    });
    const metadata = await image.metadata();
    width = metadata.width ?? 0;
    height = metadata.height ?? 0;
    if (
      width < minDimension ||
      height < minDimension ||
      width > maxDimension ||
      height > maxDimension
    )
      throw new ApiError(
        422,
        ERROR_CODES.INVALID_IMAGE,
        `Key image is ${width}×${height}, allowed ${minDimension}…${maxDimension} per side`,
        { issues: [{ path: "body.data", code: "invalid_dimensions" }] },
      );
    encoded = await image.webp({ quality: webpQuality }).toBuffer();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      422,
      ERROR_CODES.INVALID_IMAGE,
      `Key image does not decode: ${(error as Error).message}`,
      { issues: [{ path: "body.data", code: "undecodable" }] },
    );
  }
  const stored = new Uint8Array(encoded);
  return {
    bytes: stored,
    sha256: createHash("sha256").update(stored).digest("hex"),
    width,
    height,
  };
};

/** Storage folder of the key image files. */
export const KEY_IMAGE_STORAGE_PREFIX = "key-images";

/**
 * Storage key of a key image file.
 *
 * @param sha256 - Hex SHA-256 of the stored bytes.
 * @returns `key-images/<sha256>.webp`.
 */
export const keyImageStorageKey = (sha256: string): string =>
  `${KEY_IMAGE_STORAGE_PREFIX}/${sha256}.webp`;

/**
 * Stores an uploaded key image (idempotent per id).
 *
 * @param database - Database.
 * @param upload - The upload.
 * @param userId - Session user.
 * @returns The id, dimensions and whether the row was created now (`false` for a repeat).
 * @throws ApiError 404/403 for a case the user cannot access, 423 REPORT_LOCKED for a report on
 *   hold or signed, 409 KEY_IMAGE_MISMATCH when the id exists with other pixels or another case, and
 *   the errors of {@link encodeKeyImage}.
 */
export const storeKeyImage = async (
  database: Database,
  upload: KeyImageUpload,
  userId: string,
): Promise<{ id: string; width: number; height: number; created: boolean }> => {
  const owned = await loadOwnedCase(database, upload.caseId, userId);
  const encoded = await encodeKeyImage(upload.bytes, upload.mime);
  const [existing] = await database
    .select()
    .from(keyImages)
    .where(eq(keyImages.id, upload.id));
  if (existing) {
    if (existing.caseId !== upload.caseId || existing.sha256 !== encoded.sha256)
      throw new ApiError(
        409,
        ERROR_CODES.KEY_IMAGE_MISMATCH,
        "Key image id is stored with other pixels or for another case",
      );
    return {
      id: existing.id,
      width: existing.width,
      height: existing.height,
      created: false,
    };
  }
  if (!caseGuard("report.edit", { status: owned.status }))
    throw new ApiError(
      423,
      ERROR_CODES.REPORT_LOCKED,
      `Report is ${owned.status}`,
    );
  const storageKey = keyImageStorageKey(encoded.sha256);
  // Content-addressed: writing the same key again writes the same bytes.
  await getStorage().put(storageKey, encoded.bytes, "image/webp");
  await database
    .insert(keyImages)
    .values({
      id: upload.id,
      caseId: upload.caseId,
      sha256: encoded.sha256,
      storageKey,
      mime: "image/webp",
      bytes: encoded.bytes.length,
      width: encoded.width,
      height: encoded.height,
      studyInstanceUid: upload.capture.studyUid,
      seriesInstanceUid: upload.capture.seriesUid,
      sopInstanceUid: upload.capture.sopUid,
      frameNumber: upload.capture.frame,
      viewport: upload.capture.viewport,
    })
    .onConflictDoNothing();
  return {
    id: upload.id,
    width: encoded.width,
    height: encoded.height,
    created: true,
  };
};
