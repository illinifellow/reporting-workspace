/**
 * Selectors of the `report` slice: what the editor, the status bar and the command layer read.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { ReportCaseStatus } from "@/modules/report/reducer";
import { caseGuard, selectGuard } from "@/modules/guard";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import { planApplyAll } from "@/modules/report/checksBulk";
import { validateReport, type ValidationResult } from "@/modules/validator";
import { checkStatusOf } from "@/modules/report/checkStatus";
import { REPORT_CONFIG } from "@/modules/report/config";
import {
  stripStackOf,
  VIEW_ONLY_VERSION_KINDS,
} from "@/modules/report/stripStack";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The report slice.
 */
export const selectReport = (state: RootState) => state.report;

/**
 * @param state - Root state.
 * @returns The case the report belongs to, or `null`.
 */
export const selectReportCaseId = (state: RootState) =>
  state.report.data.caseId;

/**
 * @param state - Root state.
 * @returns The saving state.
 */
export const selectReportSave = (state: RootState) => state.report.ui.save;

/**
 * @param state - Root state.
 * @returns The strip message over the pane footer, or `null`.
 */
export const selectReportStrip = (state: RootState) => state.report.ui.strip;

/**
 * @param state - Root state.
 * @returns The side panel open in the report pane (`checks`, `history`), or `null`.
 */
export const selectReportPanel = (state: RootState) => state.report.ui.panel;

/**
 * Why the open report cannot be edited now.
 *
 * @param state - Root state.
 * @returns `null` when it can, else a reason key of the command strings: `noCase`,
 *   `reportLoading` (not loaded yet or failed to load), `reportSigned` (on hold or signed),
 *   `reportOpenElsewhere` (another tab of this browser edits the case), `reportWritingConclusion`
 *   (Generate conclusion runs).
 */
export const selectReportEditBlock = (state: RootState): string | null => {
  const { data, requests, ui } = state.report;
  if (!state.case.data.openId || data.caseId !== state.case.data.openId)
    return "noCase";
  if (requests.load !== "success") return "reportLoading";
  if (
    data.caseStatus &&
    !caseGuard("report.edit", {
      status: data.caseStatus,
      signQueued: data.signQueued,
    })
  )
    return "reportSigned";
  if (ui.lock === "shadowed") return "reportOpenElsewhere";
  if (state.assist.requests.conclusion === "pending")
    return "reportWritingConclusion";
  return null;
};

/**
 * @param state - Root state.
 * @returns Whether the open case's report is editable now.
 */
export const selectReportEditable = (state: RootState): boolean =>
  selectReportEditBlock(state) === null;

/**
 * Why this window's report editor would not insert a key image now (without a caret it goes after
 * the `keyImageSection` section, else at the end).
 *
 * @param state - Root state.
 * @returns `null` when it would (the report is editable), else a reason key of the command strings
 *   ({@link selectReportEditBlock}).
 */
export const selectLocalKeyImageBlock = (state: RootState): string | null =>
  selectReportEditBlock(state);

/**
 * Why a key image cannot be inserted at the caret now, wherever the report editor is: this
 * window's when it shows the editor, else what the editor's window announced (a viewer popped out to
 * its own window reads it).
 *
 * @param state - Root state.
 * @returns `null` when it can, else a reason key as {@link selectLocalKeyImageBlock}.
 */
export const selectKeyImageBlock = (state: RootState): string | null =>
  !state.report.ui.mounted && state.keyImage.ui.remote
    ? state.keyImage.ui.remote.block
    : selectLocalKeyImageBlock(state);

/**
 * @param state - Root state.
 * @returns Why "Set as caption" is unavailable for the current selection, or `null`.
 */
export const selectCaptionBlock = (state: RootState): string | null =>
  selectReportEditBlock(state) ?? state.report.ui.captionBlock;

/**
 * @param state - Root state.
 * @returns The document on screen: the unsaved local text, else the saved version.
 */
export const selectReportDocument = (state: RootState) =>
  state.report.data.unsavedDocument ?? state.report.data.savedDocument;

/** The validator's result on the document on screen (blocking sign checks and warnings). */
export const selectValidation = createSelector(
  [selectReportDocument],
  (document): ValidationResult =>
    document ? validateReport(document) : { errors: [], warnings: [] },
);

/**
 * What the Checks panel holds open now: the server's refused sign checks not already among the
 * validator's errors, the validator's errors and warnings, open laterality remarks and AI review
 * suggestions. The panel's badge, the strip's check status and nothing else count from this.
 */
export const selectOpenChecks = createSelector(
  [
    selectValidation,
    (state: RootState) => state.report.ui.signIssues,
    selectOpenLateralityIssues,
    (state: RootState) => state.assist.data.suggestions,
  ],
  (validation, signIssues, laterality, suggestions) => {
    const refused = signIssues.filter(
      (issue) => !validation.errors.some((error) => error.code === issue.code),
    ).length;
    return {
      /** Every open item of the panel. */
      count:
        validation.errors.length +
        refused +
        validation.warnings.length +
        laterality.length +
        suggestions.length,
      /** Whether any of them blocks Sign. */
      blocking: validation.errors.length + refused > 0,
    };
  },
);

/**
 * The report's hold now.
 *
 * @param caseStatus - Stored status.
 * @param holdUntil - End of the hold (ISO), or `null`.
 * @param now - Current time, ms.
 * @returns `draft` (unread or draft), `hold` with the milliseconds left, or `signed` (signed, or on
 *   hold past `holdUntil`: the server treats it as signed too).
 */
export const holdStateOf = (
  caseStatus: ReportCaseStatus | null,
  holdUntil: string | null,
  now: number,
):
  { kind: "draft" } | { kind: "hold"; leftMs: number } | { kind: "signed" } => {
  if (caseStatus === "signed") return { kind: "signed" };
  if (caseStatus !== "on_hold") return { kind: "draft" };
  const leftMs = holdUntil ? Date.parse(holdUntil) - now : 0;
  return leftMs > 0 ? { kind: "hold", leftMs } : { kind: "signed" };
};

/**
 * Formats the time left of a hold.
 *
 * @param leftMs - Milliseconds left.
 * @returns `m:ss`, rounded up to the second.
 */
export const formatHoldLeft = (leftMs: number): string => {
  const seconds = Math.max(0, Math.ceil(leftMs / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * Why each report action of the bottom bar and the panels cannot run now (reason keys of the command
 * strings), `null` when it can. Connection is checked by the commands from their context.
 */
export const selectReportActionBlocks = createSelector(
  [
    selectReportEditBlock,
    (state: RootState) => state.report.data.caseStatus,
    (state: RootState) => state.report.data.signQueued,
    (state: RootState) => state.report.requests,
    (state: RootState) => state.report.ui.lock,
    (state: RootState) => state.assist.ui.unavailable,
    (state: RootState) => state.assist.requests,
    selectValidation,
    selectGuard,
  ],
  (
    editBlock,
    caseStatus,
    signQueued,
    requests,
    lock,
    unavailable,
    assistRequests,
    validation,
    guard,
  ): Record<
    "sign" | "reopen" | "conclusion" | "review" | "pdf" | "panels",
    string | null
  > => {
    const opened =
      editBlock === "noCase" || editBlock === "reportLoading"
        ? editBlock
        : null;
    return {
      sign:
        editBlock ??
        (!guard("report.sign") ? "forbiddenRole" : null) ??
        (requests.sign === "pending" ? "reportSigning" : null) ??
        (validation.errors.length ? "reportChecksFail" : null),
      reopen:
        opened ??
        (!caseGuard("report.reopen", {
          status: caseStatus ?? undefined,
          signQueued,
        })
          ? "reportNotOnHold"
          : null) ??
        (lock === "shadowed" ? "reportOpenElsewhere" : null) ??
        (requests.reopen === "pending" ? "reportBusy" : null),
      conclusion:
        editBlock ??
        (unavailable.conclusion ? "notAvailableYet" : null) ??
        (assistRequests.conclusion === "pending" ? "reportBusy" : null),
      review:
        editBlock ??
        (unavailable.review ? "notAvailableYet" : null) ??
        (assistRequests.review === "pending" ? "reportBusy" : null),
      pdf:
        opened ??
        (unavailable.pdf ? "notAvailableYet" : null) ??
        (assistRequests.pdf === "pending" ? "reportBusy" : null),
      panels: opened,
    };
  },
);

/**
 * @param state - Root state.
 * @returns When the report was last saved to the server (epoch ms), or `null`.
 */
export const selectReportSavedAt = (state: RootState) =>
  state.report.data.savedAt;

/**
 * The strip's rows over the footer, in the configured order, without those the reader closed.
 *
 * @returns {@link stripStackOf} of the report, the version on view, a key image capture and the
 *   check status.
 */
export const selectStripStack = createSelector(
  [
    selectReport,
    (state: RootState) => state.history.data.preview?.createdAt ?? null,
    (state: RootState) => {
      const seq = state.history.data.preview?.seq;
      const kind = state.history.data.versions.find(
        (version) => version.seq === seq,
      )?.kind;
      return !!kind && VIEW_ONLY_VERSION_KINDS.includes(kind);
    },
    (state: RootState) => Object.keys(state.keyImage.ui.pending).length > 0,
    (state: RootState) => state.assist.ui.auto,
    selectOpenChecks,
    selectOpenLateralityIssues,
    (state: RootState) => state.assist.data.suggestions,
  ],
  (
    report,
    versionAt,
    versionViewOnly,
    capturing,
    auto,
    openChecks,
    laterality,
    suggestions,
  ) =>
    stripStackOf(
      {
        versionAt,
        versionViewOnly,
        capturing,
        notice: report.ui.strip,
        save: report.ui.save,
        saveReason: report.ui.saveReason,
        shadowed: report.ui.lock === "shadowed",
        caseId: report.data.caseId,
        fixable: planApplyAll(laterality, suggestions).length,
        checks: checkStatusOf({
          auto,
          ...openChecks,
          draft:
            !report.data.signQueued &&
            report.data.caseStatus !== "on_hold" &&
            report.data.caseStatus !== "signed",
        }),
      },
      REPORT_CONFIG.stripOrder,
      report.ui.stripDismissed,
    ),
);
