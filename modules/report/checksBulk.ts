/**
 * What Fix all and Dismiss all of the report strip act on. Fix all takes every open check with
 * exactly one clear edit: a laterality remark with a single fix, an AI `fix` or `delete`. Remarks
 * with two choices, AI remarks and the sign checks' proposals (they need the reader's writing) stay.
 * Dismiss all takes every open laterality remark and AI suggestion. Pure code.
 */
import type { AssistSuggestion } from "@/modules/assist/reducer";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import type { QuoteEdit } from "@/modules/report/editor/bridge";

/** One edit of Fix all and the check it resolves. */
export interface BulkEdit {
  source: "laterality" | "assist";
  id: string;
  edit: QuoteEdit;
}

/**
 * @param laterality - Open laterality remarks.
 * @param suggestions - Open AI suggestions.
 * @returns The edits of every check with one clear edit, laterality first; an AI `delete` of a
 *   repeated stray paragraph removes its whole block, every other edit replaces its quote, an AI
 *   edit's new text marked as added.
 */
export const planApplyAll = (
  laterality: LateralityIssue[],
  suggestions: AssistSuggestion[],
): BulkEdit[] => [
  ...laterality.flatMap((issue): BulkEdit[] =>
    issue.fixes?.length === 1
      ? [
          {
            source: "laterality",
            id: issue.id,
            edit: {
              quote: issue.fixes[0].quote,
              replacement: issue.fixes[0].replacement,
              blockIndex: issue.fixes[0].blockIndex,
            },
          },
        ]
      : [],
  ),
  ...suggestions.flatMap((suggestion): BulkEdit[] =>
    suggestion.kind === "remark"
      ? []
      : [
          {
            source: "assist",
            id: suggestion.id,
            edit:
              suggestion.blockIndex !== undefined
                ? {
                    quote: suggestion.quote,
                    replacement: "",
                    blockIndex: suggestion.blockIndex,
                    wholeBlock: true,
                  }
                : {
                    quote: suggestion.quote,
                    replacement: suggestion.replacement,
                    highlightKind: "added",
                  },
          },
        ],
  ),
];
