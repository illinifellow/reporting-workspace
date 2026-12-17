/**
 * What closing or reloading the tab would leave behind: report text typed but not yet handed to
 * the outbound journal (it lives only in this window until its save settles), and an open case
 * that waits for this reader's Sign. Everything already in the journal survives a closed tab (the
 * service worker sends it), so it is not listed.
 */
import { caseGuard } from "@/modules/guard";
import type { RootState } from "@/store/state";

/** A reason the tab asks before it closes. */
export type LeaveReason = "unsaved" | "sign";

/**
 * Lists what closing the tab now would leave behind.
 *
 * @param state - Root state.
 * @returns `unsaved` while the open report's typed text waits for its save to settle, `sign` while
 *   the open case waits for this reader's Sign (`report.leaveAsksSign`); empty when nothing is left
 *   behind.
 */
export const readLeaveReasons = (state: RootState): LeaveReason[] => {
  const { data, ui } = state.report;
  if (!data.caseId || data.caseId !== state.case.data.openId) return [];
  return [
    ...(ui.save === "pending" ? (["unsaved"] as const) : []),
    ...(data.caseStatus &&
    caseGuard("report.leaveAsksSign", {
      status: data.caseStatus,
      signQueued: data.signQueued,
    })
      ? (["sign"] as const)
      : []),
  ];
};

/** What leaving the open case inside the app asks about. */
export interface AbandonedWork {
  caseId: string;
  /** The case as the reader knows it: its accession, else its id. */
  accession: string;
  /** `sign` while the case waits for this reader's Sign, `task` while typed text still waits for its save. */
  stage: "sign" | "task";
}

/**
 * Names what switching or closing the open case inside the app would leave behind, so the move is
 * asked about first ({@link readLeaveReasons}: a case waiting for this reader's Sign wins over text
 * still on its way to the server). A case only opened and looked at names nothing.
 *
 * @param state - Root state.
 * @returns The abandoned work, or `null` when nothing is left behind or no case is open.
 */
export const readAbandonedWork = (state: RootState): AbandonedWork | null => {
  const reasons = readLeaveReasons(state);
  const caseId = state.report.data.caseId;
  if (!reasons.length || !caseId) return null;
  return {
    caseId,
    accession: state.worklist.data.cases[caseId]?.accession || caseId,
    stage: reasons.includes("sign") ? "sign" : "task",
  };
};
