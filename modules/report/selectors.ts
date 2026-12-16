/**
 * Selectors of the `report` slice: what the editor, the status bar and the command layer read.
 */
import type { RootState } from "@/store/state";

/** @returns The report slice. */
export const selectReport = (state: RootState) => state.report;

/** @returns The case the report belongs to, or `null`. */
export const selectReportCaseId = (state: RootState) =>
  state.report.data.caseId;

/** @returns The saving state. */
export const selectReportSave = (state: RootState) => state.report.ui.save;

/** @returns The strip message over the pane footer, or `null`. */
export const selectReportStrip = (state: RootState) => state.report.ui.strip;

/**
 * Why the open report cannot be edited now.
 *
 * @param state - Root state.
 * @returns `null` when it can, else a reason key of the command strings: `noCase`,
 *   `reportLoading` (not loaded yet or failed to load), `reportSigned` (on hold or signed).
 */
export const selectReportEditBlock = (state: RootState): string | null => {
  const { data, requests } = state.report;
  if (!state.case.data.openId || data.caseId !== state.case.data.openId)
    return "noCase";
  if (requests.load !== "success") return "reportLoading";
  if (data.caseStatus === "on_hold" || data.caseStatus === "signed")
    return "reportSigned";
  return null;
};

/**
 * @param state - Root state.
 * @returns Whether the open case's report is editable now.
 */
export const selectReportEditable = (state: RootState): boolean =>
  selectReportEditBlock(state) === null;

/**
 * Why a key image cannot be inserted at the caret now.
 *
 * @param state - Root state.
 * @returns `null` when it can (the report is editable and a caret was placed in it), else a
 *   reason key of the command strings: those of {@link selectReportEditBlock}, or
 *   `placeCaretFirst`.
 */
export const selectKeyImageBlock = (state: RootState): string | null =>
  selectReportEditBlock(state) ??
  (state.report.ui.hasCaret ? null : "placeCaretFirst");

/** @returns Why "Set as caption" is unavailable for the current selection, or `null`. */
export const selectCaptionBlock = (state: RootState): string | null =>
  selectReportEditBlock(state) ?? state.report.ui.captionBlock;
