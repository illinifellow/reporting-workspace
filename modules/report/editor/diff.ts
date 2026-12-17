/**
 * What changed in the report against a baseline version, drawn over the text as decorations and
 * never stored in the document.
 *
 * The baseline is a document (the version the report was opened on); the text of both is flattened
 * (blocks joined by a newline) and compared by characters with `diff-match-patch`, its search bounded
 * like any interactive diff. Inserted runs get the `added` class over their own text; a deleted run is
 * a widget at the place it was taken from, showing the removed text struck through. The marks show
 * only while the diff is on (`toggleDiff`); they follow every edit, since they are rebuilt from the
 * current document.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import DiffMatchPatch from "diff-match-patch";
import type { DocumentNode } from "@/modules/report/schema";

/** Text of a document with the document position of each character (`-1` for a block break). */
export interface FlatText {
  text: string;
  positions: number[];
}

/** A run of inserted text, in document positions. */
export interface AddedRange {
  from: number;
  to: number;
}

/** A run of deleted text and the document position it was taken from. */
export interface RemovedRun {
  pos: number;
  text: string;
}

/** Changes of a document against its baseline. */
export interface DiffMarks {
  added: AddedRange[];
  removed: RemovedRun[];
}

/** The one diff engine; its search is bounded so a long report never blocks typing. */
const engine = new DiffMatchPatch();
engine.Diff_Timeout = 0.1;

/**
 * Flattens a document to text, keeping where each character lives.
 *
 * @param doc - A ProseMirror document.
 * @returns Its text (textblocks joined by `\n`) and a position per character.
 */
export const flattenDocument = (doc: ProseMirrorNode): FlatText => {
  let text = "";
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock && text) {
      text += "\n";
      positions.push(-1);
    }
    if (node.isText && node.text) {
      text += node.text;
      for (let index = 0; index < node.text.length; index += 1)
        positions.push(pos + index);
    }
    return true;
  });
  return { text, positions };
};

/**
 * Compares a document with the baseline text.
 *
 * @param baseline - Flattened text of the baseline.
 * @param current - Flattened current document.
 * @returns Inserted ranges (block breaks left out, neighbouring characters merged) and deleted runs
 *   with their anchor: the position of the next current character, else just past the previous one.
 */
export const diffMarks = (baseline: string, current: FlatText): DiffMarks => {
  const diffs = engine.diff_main(baseline, current.text);
  engine.diff_cleanupSemantic(diffs);
  const added: AddedRange[] = [];
  const removed: RemovedRun[] = [];
  let offset = 0;
  const anchorAt = (index: number): number => {
    for (let next = index; next < current.positions.length; next += 1)
      if (current.positions[next] >= 0) return current.positions[next];
    for (let previous = index - 1; previous >= 0; previous -= 1)
      if (current.positions[previous] >= 0)
        return current.positions[previous] + 1;
    return 0;
  };
  for (const [operation, text] of diffs) {
    if (operation === DiffMatchPatch.DIFF_DELETE) {
      const visible = text.replace(/\n/g, " ").trim();
      if (visible) removed.push({ pos: anchorAt(offset), text: visible });
      continue;
    }
    if (operation === DiffMatchPatch.DIFF_INSERT)
      for (let index = offset; index < offset + text.length; index += 1) {
        const pos = current.positions[index];
        if (pos < 0) continue;
        const last = added[added.length - 1];
        if (last && last.to === pos) last.to = pos + 1;
        else added.push({ from: pos, to: pos + 1 });
      }
    offset += text.length;
  }
  return { added, removed };
};

/** State of the diff plugin. */
interface DiffState {
  shown: boolean;
  /** Flattened baseline text, or `null` before a baseline is set. */
  baseline: string | null;
}

/** Meta a transaction carries to change the diff. */
type DiffMeta = { toggle: true } | { baseline: string | null };

/** Key of the diff plugin. */
export const DIFF_KEY = new PluginKey<DiffState>("diff");

/**
 * @param state - Editor state.
 * @returns Whether the diff is shown.
 */
export const isDiffShown = (state: EditorState): boolean =>
  Boolean(DIFF_KEY.getState(state)?.shown);

/** Options of {@link Diff}. */
export interface DiffOptions {
  /** Class of inserted text. */
  addedClassName: string;
  /** Class of the widget showing deleted text. */
  removedClassName: string;
}

/** The extension, with commands `setDiffBaseline` and `toggleDiff`. */
export const Diff = Extension.create<DiffOptions>({
  name: "diff",
  addOptions: () => ({ addedClassName: "", removedClassName: "" }),
  addProseMirrorPlugins() {
    const { addedClassName, removedClassName } = this.options;
    let cache: {
      doc: ProseMirrorNode;
      baseline: string;
      set: DecorationSet;
    } | null = null;
    return [
      new Plugin<DiffState>({
        key: DIFF_KEY,
        state: {
          init: () => ({ shown: false, baseline: null }),
          apply: (tr, value) => {
            const meta = tr.getMeta(DIFF_KEY) as DiffMeta | undefined;
            if (!meta) return value;
            if ("toggle" in meta) return { ...value, shown: !value.shown };
            return { ...value, baseline: meta.baseline };
          },
        },
        props: {
          decorations: (state) => {
            const diff = DIFF_KEY.getState(state);
            if (!diff?.shown || diff.baseline === null) return null;
            if (cache?.doc === state.doc && cache.baseline === diff.baseline)
              return cache.set;
            const marks = diffMarks(diff.baseline, flattenDocument(state.doc));
            const set = DecorationSet.create(state.doc, [
              ...marks.added.map(({ from, to }) =>
                Decoration.inline(from, to, {
                  class: addedClassName,
                  "data-diff": "added",
                }),
              ),
              ...marks.removed.map(({ pos, text }) =>
                Decoration.widget(
                  pos,
                  () => {
                    const element = document.createElement("del");
                    element.className = removedClassName;
                    element.dataset.diff = "removed";
                    element.textContent = text;
                    element.contentEditable = "false";
                    return element;
                  },
                  {
                    side: -1,
                    ignoreSelection: true,
                    key: `removed:${pos}:${text}`,
                  },
                ),
              ),
            ]);
            cache = { doc: state.doc, baseline: diff.baseline, set };
            return set;
          },
        },
      }),
    ];
  },
  addCommands: () => ({
    setDiffBaseline:
      (baseline: DocumentNode | null) =>
      ({ tr, state, dispatch }) => {
        if (dispatch)
          tr.setMeta(DIFF_KEY, {
            baseline: baseline
              ? flattenDocument(state.schema.nodeFromJSON(baseline)).text
              : null,
          });
        return true;
      },
    toggleDiff:
      () =>
      ({ tr, dispatch }) => {
        if (dispatch) tr.setMeta(DIFF_KEY, { toggle: true });
        return true;
      },
  }),
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    diff: {
      /** Sets the document the changes are measured against (`null` clears it). */
      setDiffBaseline: (baseline: DocumentNode | null) => ReturnType;
      /** Shows or hides the changes. */
      toggleDiff: () => ReturnType;
    };
  }
}
