/**
 * Structural difference between two versions of a report, for the history view: the text added in
 * the newer version, the text removed from the older one (with where it would sit in the newer), and
 * the key images added and removed (compared by id). Computed with prosemirror-changeset over the
 * documents' structure; a change is widened to whole words so "mild" → "moderate" reads as two
 * words. Pure code over a ProseMirror schema.
 */
import { ChangeSet } from "@tiptap/pm/changeset";
import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";
import { Slice } from "@tiptap/pm/model";
import { ReplaceStep } from "@tiptap/pm/transform";
import { keyImageIdsIn } from "@/modules/report/merge";
import type { DocumentNode } from "@/modules/report/schema";

/** The difference of two versions. */
export interface VersionDiff {
  /** Ranges of the newer document that are new. */
  inserted: { from: number; to: number }[];
  /** Removed text and the newer document's position it was removed at. */
  deleted: { at: number; text: string }[];
  imagesAdded: string[];
  imagesRemoved: string[];
}

/** A word character. */
const WORD = /[A-Za-z0-9]/;

/**
 * How far a position can move over word characters inside its text block.
 *
 * @param doc - Document.
 * @param pos - Position.
 * @param direction - `-1` left, `1` right.
 * @returns The number of word characters.
 */
const wordReach = (
  doc: ProseMirrorNode,
  pos: number,
  direction: -1 | 1,
): number => {
  const resolved = doc.resolve(pos);
  if (!resolved.parent.isTextblock) return 0;
  const text = resolved.parent.textContent;
  let offset = resolved.parentOffset;
  let steps = 0;
  while (
    (direction < 0 ? offset > 0 : offset < text.length) &&
    WORD.test(text[direction < 0 ? offset - 1 : offset])
  ) {
    offset += direction;
    steps += 1;
  }
  return steps;
};

/**
 * Compares two versions.
 *
 * @param schema - The editor's schema.
 * @param before - The older document (JSON).
 * @param after - The newer document (JSON).
 * @returns The difference; empty when the documents are equal.
 */
export const diffDocuments = (
  schema: Schema,
  before: DocumentNode,
  after: DocumentNode,
): VersionDiff => {
  const older = schema.nodeFromJSON(before);
  const newer = schema.nodeFromJSON(after);
  const step = new ReplaceStep(
    0,
    older.content.size,
    new Slice(newer.content, 0, 0),
  );
  const changes = ChangeSet.create(older).addSteps(
    newer,
    [step.getMap()],
    null,
  ).changes;
  const inserted: VersionDiff["inserted"] = [];
  const deleted: VersionDiff["deleted"] = [];
  for (const change of changes) {
    // The text around a change is equal in both versions: widen both sides alike.
    const left = Math.min(
      wordReach(newer, change.fromB, -1),
      wordReach(older, change.fromA, -1),
    );
    const right = Math.min(
      wordReach(newer, change.toB, 1),
      wordReach(older, change.toA, 1),
    );
    const fromA = change.fromA - left;
    const toA = change.toA + right;
    const fromB = change.fromB - left;
    const toB = change.toB + right;
    if (toB > fromB) inserted.push({ from: fromB, to: toB });
    const text = older.textBetween(fromA, toA, " ", " ");
    if (toA > fromA && text.trim()) deleted.push({ at: fromB, text });
  }
  const olderIds = keyImageIdsIn(before);
  const newerIds = keyImageIdsIn(after);
  return {
    inserted,
    deleted,
    imagesAdded: newerIds.filter((id) => !olderIds.includes(id)),
    imagesRemoved: olderIds.filter((id) => !newerIds.includes(id)),
  };
};
