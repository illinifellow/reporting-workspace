/**
 * The Latin-only filter of the report editor.
 *
 * Every transaction that adds text — typing, paste, drop, autocorrect, dictation, commands — passes
 * through one `appendTransaction` guard: characters outside the report's set (`modules/report/schema`)
 * are removed from the inserted ranges, and typographic substitutes become their ASCII meaning. The
 * first refusal of a case tells the reader why ("Only English characters can be used in the
 * report"); the server refuses the same characters with 422 NON_LATIN_TEXT.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { filterLatin, isLatinText } from "@/modules/report/schema";

/** Options of {@link LatinFilter}. */
export interface LatinFilterOptions {
  /** Called once per transaction that had characters removed. */
  onReject: () => void;
}

/** Key of the filter's plugin. */
export const LATIN_FILTER_KEY = new PluginKey("latinFilter");

/**
 * Ranges of the new document touched by a set of transactions.
 *
 * @param transactions - Applied transactions.
 * @param doc - The document after them.
 * @returns `[from, to]` pairs in the final document.
 */
const changedRanges = (
  transactions: readonly Transaction[],
  doc: ProseMirrorNode,
): [number, number][] => {
  const ranges: [number, number][] = [];
  transactions.forEach((transaction, index) => {
    transaction.mapping.maps.forEach((map, mapIndex) => {
      map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
        let from = newStart;
        let to = newEnd;
        // Map through the rest of this transaction and every later one.
        for (
          let rest = mapIndex + 1;
          rest < transaction.mapping.maps.length;
          rest += 1
        ) {
          from = transaction.mapping.maps[rest].map(from, -1);
          to = transaction.mapping.maps[rest].map(to, 1);
        }
        for (let later = index + 1; later < transactions.length; later += 1) {
          from = transactions[later].mapping.map(from, -1);
          to = transactions[later].mapping.map(to, 1);
        }
        if (to > from) ranges.push([from, Math.min(to, doc.content.size)]);
      });
    });
  });
  return ranges;
};

/**
 * Builds the transaction that removes disallowed characters from the changed ranges.
 *
 * @param transactions - Transactions just applied.
 * @param doc - Document after them.
 * @param tr - A fresh transaction on that document.
 * @returns `tr` with the replacements, or `null` when every new character is allowed.
 */
export const filterTransactionText = (
  transactions: readonly Transaction[],
  doc: ProseMirrorNode,
  tr: Transaction,
): Transaction | null => {
  const edits: {
    from: number;
    to: number;
    text: string;
    node: ProseMirrorNode;
  }[] = [];
  for (const [from, to] of changedRanges(transactions, doc))
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText || !node.text || isLatinText(node.text)) return;
      const { text } = filterLatin(node.text);
      edits.push({ from: pos, to: pos + node.nodeSize, text, node });
    });
  if (!edits.length) return null;
  const seen = new Set<number>();
  edits
    .filter((edit) => !seen.has(edit.from) && seen.add(edit.from))
    .sort((left, right) => right.from - left.from)
    .forEach((edit) => {
      if (edit.text)
        tr.replaceWith(
          edit.from,
          edit.to,
          doc.type.schema.text(edit.text, edit.node.marks),
        );
      else tr.delete(edit.from, edit.to);
    });
  return tr;
};

/** The extension. */
export const LatinFilter = Extension.create<LatinFilterOptions>({
  name: "latinFilter",
  addOptions: () => ({ onReject: () => {} }),
  addProseMirrorPlugins() {
    const { onReject } = this.options;
    return [
      new Plugin({
        key: LATIN_FILTER_KEY,
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged))
            return null;
          const tr = filterTransactionText(
            transactions,
            newState.doc,
            newState.tr,
          );
          if (tr) onReject();
          return tr;
        },
      }),
    ];
  },
});
