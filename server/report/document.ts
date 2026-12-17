/**
 * Server-side check of a report document (ProseMirror JSON) and what is derived from it.
 *
 * The schema itself — node and mark types, nesting, attributes, limits, the Latin-only set — lives
 * in `modules/report/schema`, shared with the editor; this file turns its verdict into the API's
 * 422 answers and adds what only the server computes: the SHA-256 of the canonical document (an
 * offline sign compares it) and the version stats.
 */
import DiffMatchPatch from "diff-match-patch";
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
  /** Characters the version added and removed against the one it follows (absent on old versions). */
  charsAdded?: number;
  charsRemoved?: number;
  /** Words added and removed, kept on versions saved before characters were counted. */
  wordsAdded?: number;
  wordsRemoved?: number;
  /** The changed text, one line, capped ('+new', '−old' or '−old → +new'; absent on old versions). */
  excerpt?: string;
  keyImagesAdded: number;
  keyImagesRemoved: number;
}

/** Longest excerpt of changed text a version keeps, in characters. */
export const EXCERPT_LIMIT = 120;

/** The character diff of two versions; its search is bounded like any interactive diff. */
const engine = new DiffMatchPatch();
engine.Diff_Timeout = 0.5;

/** A changed stretch, as character offsets into one text. */
interface Span {
  from: number;
  to: number;
}

/**
 * Widens changed stretches to whole words and joins those that then touch.
 *
 * @param text - The text the spans point into.
 * @param spans - Changed stretches, in order.
 * @returns The words they touch, one line, joined by ' … ' where apart.
 */
const wordsAround = (text: string, spans: Span[]): string => {
  const widened: Span[] = [];
  for (const { from, to } of spans) {
    let start = from;
    let end = to;
    // A run that starts or ends with a space touches only the words inside it.
    while (start < end && /\s/.test(text[start])) start += 1;
    while (end > start && /\s/.test(text[end - 1])) end -= 1;
    if (start === end) continue;
    while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
    while (end < text.length && !/\s/.test(text[end])) end += 1;
    const last = widened[widened.length - 1];
    if (last && start <= last.to + 1) last.to = Math.max(last.to, end);
    else widened.push({ from: start, to: end });
  }
  return widened
    .map(({ from, to }) => text.slice(from, to).replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" … ");
};

/**
 * @param text - Changed text.
 * @param limit - Most characters kept.
 * @returns The text cut to the limit with an ellipsis.
 */
const clip = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;

/**
 * Counts the characters one text added and removed against another and quotes the changed words.
 * The texts are compared by characters (`diff-match-patch`, cleaned up to human-sized runs): letters
 * typed into a word are added characters only, letters deleted are removed characters only, a
 * replaced run counts both. Whitespace counts as characters.
 *
 * @param before - The earlier plain text ('' for none).
 * @param after - The later plain text.
 * @returns Characters added and removed, and the words the changes touch: '+new' for insertions,
 *   '−old' for removals, '−old → +new' when both, at most {@link EXCERPT_LIMIT} characters ('' when
 *   nothing changed).
 */
export const textChanges = (
  before: string,
  after: string,
): { charsAdded: number; charsRemoved: number; excerpt: string } => {
  const diffs = engine.diff_main(before, after);
  engine.diff_cleanupSemantic(diffs);
  const inserted: Span[] = [];
  const deleted: Span[] = [];
  let beforeOffset = 0;
  let afterOffset = 0;
  for (const [operation, text] of diffs) {
    if (operation === DiffMatchPatch.DIFF_INSERT) {
      inserted.push({ from: afterOffset, to: afterOffset + text.length });
      afterOffset += text.length;
    } else if (operation === DiffMatchPatch.DIFF_DELETE) {
      deleted.push({ from: beforeOffset, to: beforeOffset + text.length });
      beforeOffset += text.length;
    } else {
      beforeOffset += text.length;
      afterOffset += text.length;
    }
  }
  const length = (spans: Span[]) =>
    spans.reduce((sum, { from, to }) => sum + to - from, 0);
  const newWords = wordsAround(after, inserted);
  const oldWords = wordsAround(before, deleted);
  const half = Math.floor((EXCERPT_LIMIT - 3) / 2);
  const excerpt = !oldWords
    ? newWords && clip(`+${newWords}`, EXCERPT_LIMIT)
    : !newWords
      ? clip(`−${oldWords}`, EXCERPT_LIMIT)
      : `${clip(`−${oldWords}`, half)} → ${clip(`+${newWords}`, half)}`;
  return {
    charsAdded: length(inserted),
    charsRemoved: length(deleted),
    excerpt,
  };
};

/**
 * Stats of a version against the one it follows.
 *
 * @param current - The new version's checked document.
 * @param previous - The previous version's plain text and key image ids, or `null` for the first.
 * @returns Word count, character delta, characters added and removed, the changed words, key images
 *   added and removed.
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
    ...textChanges(previous?.plainText ?? "", current.plainText),
    keyImagesAdded: [...after].filter((id) => !before.has(id)).length,
    keyImagesRemoved: [...before].filter((id) => !after.has(id)).length,
  };
};
