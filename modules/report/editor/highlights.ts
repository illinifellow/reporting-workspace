/**
 * Text highlights of the report: decorations over ranges, never stored in the document.
 *
 * Kinds come from `config.yaml` → `highlights` (`added`: text written by Generate conclusion, an AI
 * review or a restored version, a soft tint that fades after `fadeMs`; `recheck`: a phrase a check
 * flagged, amber underline kept until the remark is closed). Ranges follow the text as it is edited;
 * a range whose text is deleted disappears. Each highlight carries an id so its owner (a check, a
 * suggestion card) can remove it.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { REPORT_CONFIG } from "@/modules/report/config";

/** One highlight. */
export interface Highlight {
  id: string;
  kind: string;
  from: number;
  to: number;
  /** Hover text (an AI suggestion's problem and replacement), or absent. */
  title?: string;
}

/** Meta a transaction carries to change the highlights. */
type HighlightMeta =
  { add: Highlight[] } | { remove: string[] } | { clear: true };

/** Key of the highlights plugin. */
export const HIGHLIGHTS_KEY = new PluginKey<DecorationSet>("highlights");

/**
 * Builds the decoration of one highlight.
 *
 * @param highlight - The highlight.
 * @param classNames - CSS class per kind (`styles[config.className]`).
 * @returns An inline decoration carrying the id, kind, fade duration and hover text.
 * @throws Error for a kind absent from the config.
 */
const decorationOf = (
  highlight: Highlight,
  classNames: Readonly<Record<string, string>>,
): Decoration => {
  const kind = REPORT_CONFIG.highlights[highlight.kind];
  if (!kind) throw new Error(`Unknown highlight kind "${highlight.kind}"`);
  return Decoration.inline(
    highlight.from,
    highlight.to,
    {
      class: classNames[kind.className] ?? kind.className,
      "data-highlight": highlight.kind,
      "data-highlight-id": highlight.id,
      style: `--highlightFadeMs: ${kind.fadeMs}ms`,
      ...(highlight.title ? { title: highlight.title } : {}),
    },
    { id: highlight.id, kind: highlight.kind },
  );
};

/**
 * Reads the highlights of a state.
 *
 * @param state - Editor state.
 * @returns Every highlight with its current range.
 */
export const highlightsOf = (state: EditorState): Highlight[] =>
  (HIGHLIGHTS_KEY.getState(state)?.find() ?? []).map((decoration) => ({
    id: String(decoration.spec.id),
    kind: String(decoration.spec.kind),
    from: decoration.from,
    to: decoration.to,
  }));

/** Options of {@link Highlights}. */
export interface HighlightsOptions {
  /** CSS module class names by config `className`. */
  classNames: Readonly<Record<string, string>>;
}

/** The extension, with commands `addHighlights`, `removeHighlights`, `clearHighlights`. */
export const Highlights = Extension.create<HighlightsOptions>({
  name: "highlights",
  addOptions: () => ({ classNames: {} }),
  addProseMirrorPlugins() {
    const { classNames } = this.options;
    return [
      new Plugin<DecorationSet>({
        key: HIGHLIGHTS_KEY,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, set) => {
            let next = set.map(tr.mapping, tr.doc);
            const meta = tr.getMeta(HIGHLIGHTS_KEY) as
              HighlightMeta | undefined;
            if (!meta) return next;
            if ("clear" in meta) return DecorationSet.empty;
            if ("remove" in meta)
              return next.remove(
                next.find(undefined, undefined, (spec) =>
                  meta.remove.includes(String(spec.id)),
                ),
              );
            const size = tr.doc.content.size;
            next = next.add(
              tr.doc,
              meta.add
                .filter(
                  (highlight) =>
                    highlight.from >= 0 &&
                    highlight.to <= size &&
                    highlight.to > highlight.from,
                )
                .map((highlight) => decorationOf(highlight, classNames)),
            );
            return next;
          },
        },
        props: {
          decorations: (state) => HIGHLIGHTS_KEY.getState(state),
        },
      }),
    ];
  },
  addCommands: () => ({
    addHighlights:
      (highlights: Highlight[]) =>
      ({ tr, dispatch }) => {
        if (dispatch) tr.setMeta(HIGHLIGHTS_KEY, { add: highlights });
        return true;
      },
    removeHighlights:
      (ids: string[]) =>
      ({ tr, dispatch }) => {
        if (dispatch) tr.setMeta(HIGHLIGHTS_KEY, { remove: ids });
        return true;
      },
    clearHighlights:
      () =>
      ({ tr, dispatch }) => {
        if (dispatch) tr.setMeta(HIGHLIGHTS_KEY, { clear: true });
        return true;
      },
  }),
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    highlights: {
      /** Adds highlights over document ranges. */
      addHighlights: (highlights: Highlight[]) => ReturnType;
      /** Removes highlights by id. */
      removeHighlights: (ids: string[]) => ReturnType;
      /** Removes every highlight. */
      clearHighlights: () => ReturnType;
    };
  }
}
