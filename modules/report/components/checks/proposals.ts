/**
 * What the Checks panel proposes for a sign check or a validator warning: each card gets the edit
 * that resolves it (add the missing section, fill it from the case, write the caption, add text
 * beside an image), as one or two card actions. The edits go through the editor bridge, so they
 * are the reader's own edits, saved by the normal autosave.
 */
import type { CheckCardAction } from "@/modules/report/components/checks/card";
import { focusCaption, insertBlocksAt } from "@/modules/report/editor/bridge";
import type { DocumentNode } from "@/modules/report/schema";
import { SIGN_CHECK_CONFIG } from "@/modules/signcheck";
import type { ValidatorStrings } from "@/modules/validator/strings";

/** Level of a section heading the proposals add: the deepest level that starts a section. */
const SECTION_LEVEL = Math.max(...SIGN_CHECK_CONFIG.sectionLevels);

/**
 * A paragraph node.
 *
 * @param text - Its text; empty gives an empty paragraph the caret goes into.
 * @returns The node.
 */
const paragraph = (text = ""): DocumentNode =>
  text
    ? { type: "paragraph", content: [{ type: "text", text }] }
    : { type: "paragraph" };

/**
 * A section heading node.
 *
 * @param title - Heading text.
 * @returns The node.
 */
const heading = (title: string): DocumentNode => ({
  type: "heading",
  attrs: { level: SECTION_LEVEL },
  content: [{ type: "text", text: title }],
});

/** What {@link signCheckActions} reads. */
export interface SignCheckContext {
  code: string;
  /** Heading of the empty section, or `null` for a missing one. */
  blockIndex: number | null;
  /** Number of top-level blocks (a missing Conclusion goes after the last). */
  blockCount: number;
  /** The case's clinical history (fills History), or empty. */
  clinicalHistory: string;
  /** Generate conclusion, or omitted while it is unavailable. */
  onGenerate?: () => void;
  copy: ValidatorStrings["proposals"];
}

/**
 * Proposals for a sign check.
 *
 * @param context - {@link SignCheckContext}.
 * @returns Up to two actions: History is added or filled with the case's clinical history (an
 *   empty paragraph to type into without one); Conclusion is added or opened for typing, with
 *   Generate beside it when available; an unknown code gets none.
 */
export const signCheckActions = ({
  code,
  blockIndex,
  blockCount,
  clinicalHistory,
  onGenerate,
  copy,
}: SignCheckContext): CheckCardAction[] => {
  const history = clinicalHistory.trim();
  const generate = onGenerate
    ? [{ label: copy.generateConclusion, onPress: onGenerate }]
    : [];
  switch (code) {
    case "INDICATION_MISSING":
      return [
        {
          label: copy.addHistory,
          hint: history ? copy.fromCaseHint : undefined,
          onPress: () =>
            insertBlocksAt(0, [
              heading(SIGN_CHECK_CONFIG.indicationTitles[0]),
              paragraph(history),
            ]),
        },
      ];
    case "INDICATION_EMPTY":
      return blockIndex === null
        ? []
        : [
            {
              label: history ? copy.fillHistory : copy.writeHistory,
              hint: history ? copy.fromCaseHint : undefined,
              onPress: () =>
                insertBlocksAt(blockIndex + 1, [paragraph(history)]),
            },
          ];
    case "IMPRESSION_MISSING":
      return [
        {
          label: copy.addConclusion,
          onPress: () =>
            insertBlocksAt(blockCount, [
              heading(SIGN_CHECK_CONFIG.impressionTitles[0]),
              paragraph(),
            ]),
        },
        ...generate,
      ];
    case "IMPRESSION_EMPTY":
      return blockIndex === null
        ? []
        : [
            {
              label: copy.writeConclusion,
              onPress: () => insertBlocksAt(blockIndex + 1, [paragraph()]),
            },
            ...generate,
          ];
    default:
      return [];
  }
};

/**
 * Proposals for a validator warning.
 *
 * @param code - Warning code.
 * @param blockIndex - The key image block it is about.
 * @param copy - Proposal copy.
 * @returns An empty caption gets the caret in it; an image without text gets a paragraph above or
 *   below it; an unknown code gets none.
 */
export const warningActions = (
  code: string,
  blockIndex: number,
  copy: ValidatorStrings["proposals"],
): CheckCardAction[] => {
  switch (code) {
    case "captionEmpty":
      return [
        { label: copy.writeCaption, onPress: () => focusCaption(blockIndex) },
      ];
    case "imageWithoutText":
      return [
        {
          label: copy.textAbove,
          onPress: () => insertBlocksAt(blockIndex, [paragraph()]),
        },
        {
          label: copy.textBelow,
          onPress: () => insertBlocksAt(blockIndex + 1, [paragraph()]),
        },
      ];
    default:
      return [];
  }
};
