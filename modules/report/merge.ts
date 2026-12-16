/**
 * Three-way merge of report documents: the version the local text grew from (base), the local text
 * (ours) and the version another window saved meanwhile (theirs).
 *
 * The documents are merged as their canonical JSON text with diff-match-patch: the patches that
 * turn base into theirs are applied to ours with exact matching, so an edit of theirs lands only
 * where its surrounding text is still unchanged in ours. The merge is refused (the reader chooses)
 * when a patch does not apply, when the result is not a valid document, or when the key images do
 * not come out as both sides intend: every image either side kept stays, every image either side
 * removed goes, each id once. Pure code.
 */
import DiffMatchPatch from "diff-match-patch";
import { inspectDocument, type DocumentNode } from "@/modules/report/schema";

/** Result of {@link mergeDocuments}. */
export type MergeResult =
  { kind: "clean"; document: DocumentNode } | { kind: "conflict" };

/**
 * Serializes a value with object keys sorted, so equal documents read alike.
 *
 * @param value - JSON value.
 * @returns Canonical JSON text.
 */
export const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
};

/**
 * Lists the key image ids of a document in order.
 *
 * @param node - Document or any node.
 * @returns The ids.
 */
export const keyImageIdsIn = (node: DocumentNode): string[] => {
  const ids: string[] = [];
  const visit = (current: DocumentNode) => {
    const id = current.attrs?.id;
    if (current.type === "keyImage" && typeof id === "string") ids.push(id);
    current.content?.forEach(visit);
  };
  visit(node);
  return ids;
};

/**
 * Tells whether the merged images are the ones both sides intend.
 *
 * @param base - Base ids.
 * @param ours - Local ids.
 * @param theirs - Their ids.
 * @param merged - Ids of the merged document.
 * @returns True when every id appears once and the set is `(ours ∪ theirs) − removed by either`.
 */
const imagesAgree = (
  base: string[],
  ours: string[],
  theirs: string[],
  merged: string[],
): boolean => {
  if (new Set(merged).size !== merged.length) return false;
  const removed = new Set(
    base.filter((id) => !ours.includes(id) || !theirs.includes(id)),
  );
  const expected = new Set(
    [...ours, ...theirs].filter((id) => !removed.has(id)),
  );
  return (
    merged.length === expected.size && merged.every((id) => expected.has(id))
  );
};

/**
 * Merges two edits of one base document.
 *
 * @param base - The version both sides grew from.
 * @param ours - The local text.
 * @param theirs - The version saved elsewhere.
 * @returns `{ kind: "clean", document }` — theirs when ours did not change, ours when theirs did not
 *   change, else the merged document; `{ kind: "conflict" }` when the edits overlap, a patch does
 *   not apply exactly, the result breaks the document schema or the key images disagree.
 */
export const mergeDocuments = (
  base: DocumentNode,
  ours: DocumentNode,
  theirs: DocumentNode,
): MergeResult => {
  const baseText = canonicalJson(base);
  const oursText = canonicalJson(ours);
  const theirsText = canonicalJson(theirs);
  if (oursText === theirsText || oursText === baseText)
    return { kind: "clean", document: theirs };
  if (theirsText === baseText) return { kind: "clean", document: ours };
  const engine = new DiffMatchPatch();
  // Exact context only (a tiny threshold), found anywhere in the text (edits of ours shift it).
  engine.Match_Threshold = 0.01;
  engine.Match_Distance = 10_000_000;
  engine.Patch_DeleteThreshold = 0;
  engine.Patch_Margin = 8;
  const diffs = engine.diff_main(baseText, theirsText);
  engine.diff_cleanupSemantic(diffs);
  const patches = engine.patch_make(baseText, diffs);
  const [mergedText, applied] = engine.patch_apply(patches, oursText);
  if (applied.some((ok) => !ok)) return { kind: "conflict" };
  let merged: unknown;
  try {
    merged = JSON.parse(mergedText);
  } catch {
    return { kind: "conflict" };
  }
  const inspected = inspectDocument(merged, null);
  if (!inspected.ok) return { kind: "conflict" };
  const document = merged as DocumentNode;
  if (
    !imagesAgree(
      keyImageIdsIn(base),
      keyImageIdsIn(ours),
      keyImageIdsIn(theirs),
      keyImageIdsIn(document),
    )
  )
    return { kind: "conflict" };
  return { kind: "clean", document };
};

/**
 * Plain text of a document: text blocks joined by newlines, key images as their caption.
 *
 * @param node - Document.
 * @returns The text.
 */
export const plainTextOf = (node: DocumentNode): string => {
  const lines: string[] = [];
  const inline = (current: DocumentNode): string =>
    current.text ?? (current.content ?? []).map(inline).join("");
  const visit = (current: DocumentNode) => {
    if (
      current.type === "paragraph" ||
      current.type === "heading" ||
      current.type === "caption"
    ) {
      lines.push(inline(current));
      return;
    }
    current.content?.forEach(visit);
  };
  visit(node);
  return lines.join("\n");
};

/**
 * Counts the words of a document's text.
 *
 * @param node - Document.
 * @returns Words.
 */
export const wordCountOf = (node: DocumentNode): number =>
  plainTextOf(node).split(/\s+/).filter(Boolean).length;

/**
 * Splits two texts into the runs a side-by-side comparison shows.
 *
 * @param left - Text of one side.
 * @param right - Text of the other.
 * @returns Runs: `equal` on both sides, `removed` only on the left, `added` only on the right.
 */
export const compareTexts = (
  left: string,
  right: string,
): { kind: "equal" | "removed" | "added"; text: string }[] => {
  const engine = new DiffMatchPatch();
  const diffs = engine.diff_main(left, right);
  engine.diff_cleanupSemantic(diffs);
  return diffs.map(([operation, text]) => ({
    kind: operation === 0 ? "equal" : operation < 0 ? "removed" : "added",
    text,
  }));
};
