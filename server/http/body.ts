/**
 * Request body reading with limits, before any schema sees it.
 *
 * Next's body parser is off on every API route; this module reads the raw bytes itself so the route's
 * byte cap is enforced while streaming (413 without buffering a huge body), then measures JSON nesting
 * depth and value count with a linear scan BEFORE `JSON.parse` (422 instead of a stack overflow or a
 * CPU-heavy parse), then parses (400 on malformed JSON).
 */
import type { IncomingMessage } from "node:http";
import { ERROR_CODES } from "@/modules/error/codes";
import { ApiError } from "@/server/http/errors";

/**
 * Reads the whole body as bytes.
 *
 * @param request - The incoming request (a readable stream).
 * @param limitBytes - Maximum body size.
 * @returns The body bytes (empty when there is no body).
 * @throws ApiError 413 PAYLOAD_TOO_LARGE when the declared or actual size exceeds the limit.
 */
export const readRawBody = async (
  request: IncomingMessage,
  limitBytes: number,
): Promise<Buffer> => {
  const declared = Number(request.headers["content-length"] ?? 0);
  if (declared > limitBytes)
    throw new ApiError(
      413,
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      "Declared body size exceeds the route limit",
    );
  const chunks: Buffer[] = [];
  let received = 0;
  for await (const chunk of request) {
    const buffer =
      typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    received += buffer.length;
    if (received > limitBytes) {
      request.destroy();
      throw new ApiError(
        413,
        ERROR_CODES.PAYLOAD_TOO_LARGE,
        "Body exceeds the route limit",
      );
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
};

/** Limits of the JSON shape scan. */
export interface JsonShapeLimits {
  /** Deepest allowed nesting of arrays and objects. */
  maxDepth: number;
  /** Most values (objects, arrays, strings, numbers, literals) allowed. */
  maxNodes: number;
}

/**
 * Scans JSON text for nesting depth and value count without parsing it.
 *
 * Strings are skipped with their escapes, so brackets inside strings do not count. Malformed text is
 * left to `JSON.parse`; the scan only bounds the work.
 *
 * @param text - The JSON text.
 * @param limits - Depth and value-count limits.
 * @throws ApiError 422 PAYLOAD_TOO_COMPLEX when a limit is exceeded.
 */
export const assertJsonShape = (
  text: string,
  limits: JsonShapeLimits,
): void => {
  let depth = 0;
  let nodes = 0;
  let inString = false;
  let inScalar = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (character === "\\") index += 1;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      inScalar = false;
      nodes += 1;
    } else if (character === "{" || character === "[") {
      depth += 1;
      nodes += 1;
      inScalar = false;
      if (depth > limits.maxDepth)
        throw new ApiError(
          422,
          ERROR_CODES.PAYLOAD_TOO_COMPLEX,
          "JSON nesting exceeds the depth limit",
        );
    } else if (character === "}" || character === "]") {
      depth -= 1;
      inScalar = false;
    } else if (character === "," || character === ":" || /\s/.test(character)) {
      inScalar = false;
    } else if (!inScalar) {
      inScalar = true;
      nodes += 1;
    }
    if (nodes > limits.maxNodes)
      throw new ApiError(
        422,
        ERROR_CODES.PAYLOAD_TOO_COMPLEX,
        "JSON holds more values than allowed",
      );
  }
};

/**
 * Parses a JSON body after the shape scan.
 *
 * @param raw - Body bytes.
 * @param limits - Shape limits.
 * @returns The parsed value; `undefined` for an empty body.
 * @throws ApiError 422 PAYLOAD_TOO_COMPLEX, or 400 MALFORMED_JSON when the text is not JSON.
 */
export const parseJsonBody = (
  raw: Buffer,
  limits: JsonShapeLimits,
): unknown => {
  if (raw.length === 0) return undefined;
  const text = raw.toString("utf8");
  assertJsonShape(text, limits);
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(
      400,
      ERROR_CODES.MALFORMED_JSON,
      "Body is not valid JSON",
    );
  }
};
