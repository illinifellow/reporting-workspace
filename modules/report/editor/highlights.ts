/**
 * Text highlights of the report: decorations over ranges, never stored in the document.
 *
 * Kinds come from `config.yaml` → `highlights` (`added`: text written by Generate conclusion, an AI
 * review or a restored version, a soft tint that fades after `fadeMs`; `fixable`: a phrase a check
 * proposes a concrete edit for, a wavy underline on a faint tint; `warning`: a phrase a check only
 * points at, a dotted underline; both kept until the remark is closed). A highlight may carry its
 * own `color` (a CSS colour, the check's kind), given to its kind's style as `--highlightColor`. Ranges follow the text as it is edited;
 * a range whose text is deleted disappears. Each highlight carries an id so its owner (a check, a
 * suggestion card) can remove it.
 *
 * A highlight that stays until removed (`fadeMs: 0`) enters on the shared enter motion: it is added
 * `fresh` (`data-highlight-fresh`, which the stylesheet animates) and settled once that has played,
 * so a span the editor redraws while the text is typed never replays it. A removed or cleared
 * highlight leaves on the shared exit motion: it stays as a leaving decoration
 * (`data-highlight-leaving`, which the stylesheet fades) until its spans' animations have played,
 * then the plugin purges it. A leaving highlight is no longer one of {@link highlightsOf}.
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
  /** CSS colour of this one highlight (`--highlightColor`), or omitted for the kind's own. */
  color?: string;
}

/** Meta a transaction carries to change the highlights. */
type HighlightMeta =
  | { add: Highlight[] }
  | { remove: string[] }
  | { clear: true }
  | { settle: string[] }
  | { purge: string[] };

/** Where a highlight is in its life: entering, shown, or leaving. */
type Stage = "fresh" | "settled" | "leaving";

/** Key of the highlights plugin. */
export const HIGHLIGHTS_KEY = new PluginKey<DecorationSet>("highlights");

/**
 * Builds the decoration of one highlight.
 *
 * @param highlight - The highlight.
 * @param classNames - CSS class per kind (`styles[config.className]`).
 * @param stage - Its stage: `fresh` is marked `data-highlight-fresh` for its enter motion,
 *   `leaving` is marked `data-highlight-leaving` for its exit motion. Default `settled`.
 * @param bornAt - When it was first added (epoch ms); a leaving one carries its age since then as
 *   `--highlightAge`, so a kind that fades by itself finishes that fade instead of restarting it.
 *   Default now.
 * @returns An inline decoration carrying the id, kind, fade duration and its own colour when it has
 *   one (what a hover explains is
 *   resolved from the id by its owner).
 * @throws Error for a kind absent from the config.
 */
const decorationOf = (
  highlight: Highlight,
  classNames: Readonly<Record<string, string>>,
  stage: Stage = "settled",
  bornAt = Date.now(),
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
      ...(stage === "settled" ? {} : { [`data-highlight-${stage}`]: "" }),
      style: `--highlightFadeMs: ${kind.fadeMs}ms; --highlightAge: ${Date.now() - bornAt}ms${highlight.color ? `; --highlightColor: ${highlight.color}` : ""}`,
    },
    {
      id: highlight.id,
      kind: highlight.kind,
      color: highlight.color,
      stage,
      leaving: stage === "leaving",
      bornAt,
    },
  );
};

/**
 * Moves highlights to another stage, in place.
 *
 * @param set - The highlights.
 * @param doc - The document they decorate.
 * @param found - The decorations to move.
 * @param classNames - CSS class per kind.
 * @param stage - The stage they move to. Default `leaving`.
 * @returns The set with those decorations at that stage.
 */
const restage = (
  set: DecorationSet,
  doc: Parameters<DecorationSet["add"]>[0],
  found: Decoration[],
  classNames: Readonly<Record<string, string>>,
  stage: Stage = "leaving",
): DecorationSet => {
  // Rebuilt BEFORE the removal: `DecorationSet.remove` nulls out the entries of the array it is
  // given as it consumes them, so it gets a copy and the originals are read first.
  const moved = found.map((decoration) =>
    decorationOf(
      {
        id: String(decoration.spec.id),
        kind: String(decoration.spec.kind),
        from: decoration.from,
        to: decoration.to,
        color: decoration.spec.color as string | undefined,
      },
      classNames,
      stage,
      Number(decoration.spec.bornAt),
    ),
  );
  return found.length ? set.remove([...found]).add(doc, moved) : set;
};

/**
 * Reads the highlights of a state.
 *
 * @param state - Editor state.
 * @returns Every highlight with its current range.
 */
export const highlightsOf = (state: EditorState): Highlight[] =>
  (
    HIGHLIGHTS_KEY.getState(state)?.find(
      undefined,
      undefined,
      (spec) => !spec.leaving,
    ) ?? []
  ).map((decoration) => ({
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
            if ("purge" in meta)
              return next.remove(
                next.find(
                  undefined,
                  undefined,
                  (spec) =>
                    spec.leaving && meta.purge.includes(String(spec.id)),
                ),
              );
            if ("settle" in meta)
              return restage(
                next,
                tr.doc,
                next.find(
                  undefined,
                  undefined,
                  (spec) =>
                    spec.stage === "fresh" &&
                    meta.settle.includes(String(spec.id)),
                ),
                classNames,
                "settled",
              );
            if ("clear" in meta)
              return restage(
                next,
                tr.doc,
                next.find(undefined, undefined, (spec) => !spec.leaving),
                classNames,
              );
            if ("remove" in meta)
              return restage(
                next,
                tr.doc,
                next.find(
                  undefined,
                  undefined,
                  (spec) =>
                    !spec.leaving && meta.remove.includes(String(spec.id)),
                ),
                classNames,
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
                .map((highlight) =>
                  decorationOf(
                    highlight,
                    classNames,
                    REPORT_CONFIG.highlights[highlight.kind]?.fadeMs === 0
                      ? "fresh"
                      : "settled",
                  ),
                ),
            );
            return next;
          },
        },
        props: {
          decorations: (state) => HIGHLIGHTS_KEY.getState(state),
        },
        // Settles each fresh highlight and purges each leaving one once its spans' animations
        // have played (at once when they run none). Endless animations are not waited for.
        view: () => {
          const waiting = new Set<string>();
          let destroyed = false;
          return {
            update: (view) => {
              const due = (
                HIGHLIGHTS_KEY.getState(view.state)?.find(
                  undefined,
                  undefined,
                  (spec) => spec.stage !== "settled",
                ) ?? []
              )
                .map((decoration) => ({
                  id: String(decoration.spec.id),
                  stage: decoration.spec.stage as Exclude<Stage, "settled">,
                }))
                .filter(({ id, stage }) => !waiting.has(`${stage}:${id}`));
              for (const { id, stage } of due) {
                const key = `${stage}:${id}`;
                if (waiting.has(key)) continue;
                waiting.add(key);
                const animations = [
                  ...view.dom.querySelectorAll(
                    `[data-highlight-${stage}][data-highlight-id="${CSS.escape(id)}"]`,
                  ),
                ]
                  .flatMap((element) => element.getAnimations?.() ?? [])
                  .filter(
                    (animation) =>
                      animation.effect?.getComputedTiming().iterations !==
                      Infinity,
                  );
                void Promise.allSettled(
                  animations.map((animation) => animation.finished),
                ).then(() => {
                  waiting.delete(key);
                  if (destroyed || view.isDestroyed) return;
                  view.dispatch(
                    view.state.tr
                      .setMeta(
                        HIGHLIGHTS_KEY,
                        stage === "fresh" ? { settle: [id] } : { purge: [id] },
                      )
                      .setMeta("addToHistory", false),
                  );
                });
              }
            },
            destroy: () => {
              destroyed = true;
            },
          };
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
