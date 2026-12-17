/**
 * Taking a past version as the base of the live text. Pure code.
 *
 * - `applyHeldEdit` lays an edit tried on the version on view (ProseMirror steps as JSON) over that
 *   version's document, so the keystroke that asked "continue from this version?" is not lost;
 * - `baseForCommand` names the document a toolbar action starts from while a past version is on view:
 *   undo and redo step to the version before and after it, Clear to an empty document, every other
 *   action to the version itself.
 */
import { Node as ProseMirrorNode, type Schema } from "@tiptap/pm/model";
import { Step } from "@tiptap/pm/transform";
import type { DocumentNode } from "@/modules/report/schema";

/** An empty report document. */
export const EMPTY_DOCUMENT: DocumentNode = {
  type: "doc",
  content: [{ type: "paragraph" }],
} as DocumentNode;

/**
 * Applies held steps to a document.
 *
 * @param schema - The editor schema.
 * @param document - The version's document.
 * @param steps - Steps as `Step.toJSON()` wrote them.
 * @returns The document with the edit on top.
 * @throws Error when a step does not apply (the document changed under it).
 */
export const applyHeldEdit = (
  schema: Schema,
  document: DocumentNode,
  steps: readonly unknown[],
): DocumentNode => {
  let node = ProseMirrorNode.fromJSON(schema, document);
  for (const json of steps) {
    const result = Step.fromJSON(schema, json).apply(node);
    if (!result.doc)
      throw new Error(
        `history: a held edit does not apply to the version (${result.failed ?? "unknown"})`,
      );
    node = result.doc;
  }
  return node.toJSON() as DocumentNode;
};

/** Where a toolbar action takes its base from while a past version is on view. */
export type CommandBase =
  | { kind: "shown" }
  | { kind: "empty" }
  | { kind: "version"; seq: number };

/**
 * @param name - Editor command name (`undo`, `redo`, `clear`, `bold`, …).
 * @param seq - The version on view.
 * @param latestSeq - The newest version.
 * @returns The document the action starts from: the version before (undo; empty before the
 *   first), the one after (redo; the version itself when it is the newest), empty (Clear), else the
 *   version on view.
 */
export const baseForCommand = (
  name: string,
  seq: number,
  latestSeq: number,
): CommandBase => {
  if (name === "clear") return { kind: "empty" };
  if (name === "undo")
    return seq > 1 ? { kind: "version", seq: seq - 1 } : { kind: "empty" };
  if (name === "redo" && seq < latestSeq)
    return { kind: "version", seq: seq + 1 };
  return { kind: "shown" };
};

/**
 * @param name - Editor command name.
 * @returns Whether the command is applied on the new base after it is taken (undo, redo and Clear
 *   are the base themselves).
 */
export const runsOnBase = (name: string): boolean =>
  name !== "undo" && name !== "redo" && name !== "clear";
