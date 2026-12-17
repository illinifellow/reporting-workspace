/**
 * The report's length limits in the editor: the text of the whole document and of one caption.
 *
 * Both numbers come from `schema.yaml` → `limits` (`maxTextLength`, `maxCaptionLength`), the same
 * values the server checks every saved version against, so the editor never produces a document the
 * server refuses for its length. A transaction that would take the text past a limit and make it
 * longer than it was is refused whole (typing, paste, drop, dictation alike) and `onReject` is
 * called; a transaction that shortens an over-long text (an old version restored) passes.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { DOCUMENT_CONFIG } from "@/modules/report/schema";

/** Key of the limit's plugin. */
export const TEXT_LIMIT_KEY = new PluginKey("textLimit");

/**
 * Counts the characters of a document's text nodes, captions included — the measure the server
 * applies (`inspectDocument`); hard breaks and block boundaries count nothing.
 *
 * @param doc - A ProseMirror node.
 * @returns Characters of text under it.
 */
export const textLengthOf = (doc: ProseMirrorNode): number => {
  let length = 0;
  doc.descendants((node) => {
    if (node.isText) length += node.text?.length ?? 0;
    return true;
  });
  return length;
};

/**
 * @param doc - A ProseMirror document.
 * @returns Characters of its longest caption (0 without captions).
 */
export const longestCaptionOf = (doc: ProseMirrorNode): number => {
  let longest = 0;
  doc.descendants((node) => {
    if (node.type.name !== "caption") return true;
    longest = Math.max(longest, node.textContent.length);
    return false;
  });
  return longest;
};

/** Which limit a refused transaction would break. */
export type TextLimitReason = "text" | "caption";

/**
 * Decides whether a change of the document stays within the limits.
 *
 * @param before - Document before the change.
 * @param after - Document after it.
 * @param limits - `maxTextLength` and `maxCaptionLength`.
 * @returns `null` when the change may pass, else the limit it breaks: a document over the limit
 *   passes only when the change does not make it longer.
 */
export const breakingLimit = (
  before: ProseMirrorNode,
  after: ProseMirrorNode,
  limits: { maxTextLength: number; maxCaptionLength: number },
): TextLimitReason | null => {
  const length = textLengthOf(after);
  if (length > limits.maxTextLength && length > textLengthOf(before))
    return "text";
  const caption = longestCaptionOf(after);
  if (caption > limits.maxCaptionLength && caption > longestCaptionOf(before))
    return "caption";
  return null;
};

/** Options of {@link TextLimit}. */
export interface TextLimitOptions {
  /** Called when a change is refused, with the limit it would break. */
  onReject: (reason: TextLimitReason) => void;
}

/** The extension: refuses changes past the document's length limits. */
export const TextLimit = Extension.create<TextLimitOptions>({
  name: "textLimit",
  addOptions: () => ({ onReject: () => undefined }),
  addProseMirrorPlugins() {
    const { onReject } = this.options;
    return [
      new Plugin({
        key: TEXT_LIMIT_KEY,
        filterTransaction: (tr, state) => {
          if (!tr.docChanged) return true;
          const reason = breakingLimit(
            state.doc,
            tr.doc,
            DOCUMENT_CONFIG.limits,
          );
          if (!reason) return true;
          onReject(reason);
          return false;
        },
      }),
    ];
  },
});
