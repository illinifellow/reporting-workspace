/**
 * What a highlighted phrase in the report is about: the remark behind a "please re-check" highlight
 * (a laterality remark or an AI review suggestion) and its copy — the title, the explanation and the
 * proposed edits. The Checks panel cards and the hover explanation over the text read the same copy.
 */
import type { AssistSuggestion } from "@/modules/assist/reducer";
import { formatUiString } from "@/modules/i18n";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import type { resolveLateralityStrings } from "@/modules/laterality/strings";
import { CHECK_ID_PREFIX } from "@/modules/report/checkIds";
import type { resolveReportStrings } from "@/modules/report/strings";
import type { RootState } from "@/store/state";

/** Laterality copy of one locale. */
type LateralityStrings = ReturnType<typeof resolveLateralityStrings>;

/** Report copy of one locale. */
type ReportStrings = ReturnType<typeof resolveReportStrings>;

/** The remark behind a highlight. */
export type HighlightSource =
  | { source: "laterality"; issue: LateralityIssue }
  | { source: "assist"; suggestion: AssistSuggestion };

/** What the hover explanation of a highlight shows. */
export interface HighlightExplanation {
  title: string;
  /** Why the phrase is flagged, or absent when the title says it all. */
  body?: string;
  /** Each proposed edit in words (one, several choices, or none). */
  proposals: string[];
}

/**
 * Fills a laterality remark's copy.
 *
 * @param issue - The remark.
 * @param strings - Laterality copy.
 * @returns Its title, body and the copy of each fix by its label key.
 */
export const lateralityCopy = (
  issue: LateralityIssue,
  strings: LateralityStrings,
) => {
  const rule = strings.rules[issue.rule];
  const params = {
    ...issue.params,
    structure:
      strings.structures[issue.params.structure] ?? issue.params.structure,
    section: strings.sections[issue.params.section] ?? issue.params.section,
  };
  return {
    title: rule.title,
    body: formatUiString(rule.body, params),
    fixes: Object.fromEntries(
      Object.entries(rule.fixes ?? {}).map(([key, text]) => [
        key,
        formatUiString(text, params),
      ]),
    ),
  };
};

/**
 * Words an AI suggestion's edit: replace (`fix`), remove (`delete`), or the suggested wording of a
 * `remark` that carries one.
 *
 * @param suggestion - The suggestion.
 * @param panels - Report panel copy (`replaceWith`, `removeText`, `suggestedWording`).
 * @returns The edit in words, or `undefined` for a remark without wording.
 */
export const suggestionProposal = (
  suggestion: AssistSuggestion,
  panels: ReportStrings["panels"],
): string | undefined =>
  suggestion.kind === "fix"
    ? formatUiString(panels.replaceWith, { text: suggestion.replacement })
    : suggestion.kind === "delete"
      ? formatUiString(panels.removeText, { text: suggestion.quote })
      : suggestion.replacement
        ? formatUiString(panels.suggestedWording, {
            text: suggestion.replacement,
          })
        : undefined;

/**
 * Finds the open remark behind a highlight id.
 *
 * @param state - Root state.
 * @param id - The highlight's id (`laterality:<id>`, `assist:<id>`), or `null`.
 * @returns The remark, or `null` for no id, another kind of highlight or a remark closed meanwhile.
 */
export const selectHighlightSource = (
  state: RootState,
  id: string | null,
): HighlightSource | null => {
  if (!id) return null;
  if (id.startsWith(CHECK_ID_PREFIX.laterality)) {
    const issueId = id.slice(CHECK_ID_PREFIX.laterality.length);
    const issue = selectOpenLateralityIssues(state).find(
      (open) => open.id === issueId,
    );
    return issue ? { source: "laterality", issue } : null;
  }
  if (id.startsWith(CHECK_ID_PREFIX.assist)) {
    const suggestionId = id.slice(CHECK_ID_PREFIX.assist.length);
    const suggestion = state.assist.data.suggestions.find(
      (open) => open.id === suggestionId,
    );
    return suggestion ? { source: "assist", suggestion } : null;
  }
  return null;
};

/**
 * Words what a highlight's remark says.
 *
 * @param source - The remark.
 * @param strings - Report and laterality copy.
 * @returns Its title, explanation and proposed edits.
 */
export const explainHighlight = (
  source: HighlightSource,
  strings: { report: ReportStrings; laterality: LateralityStrings },
): HighlightExplanation => {
  if (source.source === "laterality") {
    const copy = lateralityCopy(source.issue, strings.laterality);
    return {
      title: copy.title,
      body: copy.body,
      proposals: (source.issue.fixes ?? []).map(
        (fix) => copy.fixes[fix.label] ?? fix.label,
      ),
    };
  }
  const proposal = suggestionProposal(source.suggestion, strings.report.panels);
  return {
    title: source.suggestion.problem,
    proposals: proposal ? [proposal] : [],
  };
};
