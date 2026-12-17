/**
 * The TipTap extension that keeps a past version unchanged while it takes a caret and keystrokes:
 * every transaction that would change the document is refused, and its steps (as JSON) and the
 * selection after them are handed to the caller, which asks the reader whether to continue from
 * that version (`modules/history`). Changes other plugins append are refused silently.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/** Receives a refused edit: its steps as `Step.toJSON()` writes them and the caret after it. */
export type HeldEditHandler = (
  steps: unknown[],
  selection: { anchor: number; head: number },
) => void;

/**
 * @param onAttempt - Called once per refused edit.
 * @returns The extension.
 */
export const holdEdits = (onAttempt: HeldEditHandler) =>
  Extension.create({
    name: "holdEdits",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey("holdEdits"),
          filterTransaction: (transaction) => {
            if (!transaction.docChanged) return true;
            // A plugin's own follow-up (a trailing paragraph) is refused without asking.
            if (transaction.getMeta("appendedTransaction")) return false;
            onAttempt(
              transaction.steps.map((step) => step.toJSON()),
              {
                anchor: transaction.selection.anchor,
                head: transaction.selection.head,
              },
            );
            return false;
          },
        }),
      ];
    },
  });
