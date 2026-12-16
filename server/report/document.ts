/**
 * Server-side check of a report document (ProseMirror JSON) and what is derived from it.
 *
 * The schema itself — node and mark types, nesting, attributes, limits, the Latin-only set — lives
 * in `modules/report/schema`, shared with the editor; this file turns its verdict into the API's
 * 422 answers and adds what only the server computes: the SHA-256 of the canonical document (an
 * offline sign compares it) and the version stats.
 */
import { createHash } from "node:crypto";
import { ERROR_CODES } from "@/modules/error/codes";
import {
  collectKeyImageIds,
  inspectDocument,
  isLatinText,
  type DocumentNode,
} from "@/modules/report/schema";
import { ApiError } from "@/server/http/errors";

export { collectKeyImageIds, isLatinText, type DocumentNode };

/** What a checked document yields. */
export interface CheckedDocument {
  plainText: string;
  keyImageIds: string[];
  words: number;
  hash: string;
}

/**
 * Serializes a value with object keys sorted, so equal documents hash equally.
 *
 * @param value - JSON value.
 * @returns Canonical JSON text.
 */
export const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
};

/**
 * Checks a document and derives its plain text, key image ids, word count and hash.
 *
 * @param input - The document as received.
 * @param knownKeyImageIds - Ids of the case's key images, or `null` to skip the reference check.
 * @returns The derived values.
 * @throws ApiError 422 INVALID_DOCUMENT (shape, nesting, attributes, limits), NON_LATIN_TEXT, or
 *   UNKNOWN_KEY_IMAGE (a reference outside `knownKeyImageIds`), with the offending path.
 */
export const checkDocument = (
  input: unknown,
  knownKeyImageIds: ReadonlySet<string> | null,
): CheckedDocument => {
  const result = inspectDocument(input, knownKeyImageIds);
  if (!result.ok) {
    const { problem } = result;
    const path = `body.document${problem.path ? `.${problem.path}` : ""}`;
    throw new ApiError(422, ERROR_CODES[problem.code], problem.message, {
      issues: problem.issues
        ? problem.issues.map((issue) => ({
            path: ["body.document", ...issue.path.map(String)].join("."),
            code: issue.code,
          }))
        : [{ path, code: problem.code.toLowerCase() }],
    });
  }
  const { plainText, keyImageIds, words, document } = result.value;
  return {
    plainText,
    keyImageIds,
    words,
    hash: createHash("sha256").update(canonicalJson(document)).digest("hex"),
  };
};

/** Stats stored with a version. */
export interface VersionStats {
  words: number;
  charsDelta: number;
  keyImagesAdded: number;
  keyImagesRemoved: number;
}

/**
 * Stats of a version against the one it follows.
 *
 * @param current - The new version's checked document.
 * @param previous - The previous version's plain text and key image ids, or `null` for the first.
 * @returns Word count, character delta and key images added and removed.
 */
export const versionStats = (
  current: CheckedDocument,
  previous: { plainText: string; keyImageIds: string[] } | null,
): VersionStats => {
  const before = new Set(previous?.keyImageIds ?? []);
  const after = new Set(current.keyImageIds);
  return {
    words: current.words,
    charsDelta: current.plainText.length - (previous?.plainText.length ?? 0),
    keyImagesAdded: [...after].filter((id) => !before.has(id)).length,
    keyImagesRemoved: [...before].filter((id) => !after.has(id)).length,
  };
};
