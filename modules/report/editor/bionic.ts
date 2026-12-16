/**
 * @file report/editor/bionic — bionic reading for the report: the head of every word wears a
 * class, as a decoration that is never stored in the document. The class draws nothing until the
 * editor's root carries `data-bionic`, so switching the setting changes one attribute and leaves
 * the document and the decorations alone.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { REPORT_CONFIG } from "@/modules/report/config";

/** Options of {@link Bionic}. */
export interface BionicOptions {
  /** Class of a word's head. */
  className: string;
}

/** A word: letters and digits, with inner apostrophes and hyphens. */
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/**
 * @param length - The word's length in characters.
 * @returns How many leading characters form its head (`bionic` in the report config).
 */
export const bionicHeadLength = (length: number): number =>
  length <= REPORT_CONFIG.bionic.shortWord
    ? 1
    : Math.ceil(length * REPORT_CONFIG.bionic.headShare);

/**
 * @param doc - The document.
 * @param className - Class of a head.
 * @returns One inline decoration per word head.
 */
const decorate = (doc: ProseMirrorNode, className: string): DecorationSet => {
  const marks: Decoration[] = [];
  doc.descendants((node, position) => {
    if (!node.isText || !node.text) return;
    for (const match of node.text.matchAll(WORD)) {
      const from = position + (match.index ?? 0);
      marks.push(
        Decoration.inline(from, from + bionicHeadLength(match[0].length), {
          class: className,
        }),
      );
    }
  });
  return DecorationSet.create(doc, marks);
};

const BIONIC_KEY = new PluginKey<DecorationSet>("bionic");

/** The extension: word heads decorated, recomputed when the text changes. */
export const Bionic = Extension.create<BionicOptions>({
  name: "bionic",
  addOptions: () => ({ className: "" }),
  addProseMirrorPlugins() {
    const { className } = this.options;
    return [
      new Plugin<DecorationSet>({
        key: BIONIC_KEY,
        state: {
          init: (_config, state) => decorate(state.doc, className),
          apply: (transaction, previous) =>
            transaction.docChanged
              ? decorate(transaction.doc, className)
              : previous,
        },
        props: {
          decorations: (state) => BIONIC_KEY.getState(state),
        },
      }),
    ];
  },
});
