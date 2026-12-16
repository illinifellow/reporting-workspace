/**
 * What closing or reloading the tab would leave behind: report text typed but not yet handed to
 * the outbound journal (it lives only in this window until its save settles), and an open case
 * that waits for this reader's Sign. Everything already in the journal survives a closed tab (the
 * service worker sends it), so it is not listed.
 */
import type { RootState } from "@/store/state";

/** A reason the tab asks before it closes. */
export type LeaveReason = "unsaved" | "sign";

/**
 * Lists what closing the tab now would leave behind.
 *
 * @param state - Root state.
 * @returns `unsaved` while the open report's typed text waits for its save to settle, `sign` while
 *   the open case is a draft with no Sign pressed or queued; empty when nothing is left behind.
 */
export const readLeaveReasons = (state: RootState): LeaveReason[] => {
  const { data, ui } = state.report;
  if (!data.caseId || data.caseId !== state.case.data.openId) return [];
  return [
    ...(ui.save === "pending" ? (["unsaved"] as const) : []),
    ...(data.caseStatus === "draft" && !data.signQueued
      ? (["sign"] as const)
      : []),
  ];
};
