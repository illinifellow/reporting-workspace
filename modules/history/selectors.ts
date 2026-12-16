/**
 * Selectors of the `history` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import { HISTORY_CONFIG } from "@/modules/history/config";
import { groupSessions } from "@/modules/history/group";
import type { RootState } from "@/store/state";

/** @returns The history slice. */
export const selectHistory = (state: RootState) => state.history;

/** @returns The version list grouped into editing sessions, newest first. */
export const selectHistorySessions = createSelector(
  [(state: RootState) => state.history.data.versions],
  (versions) =>
    groupSessions(versions, HISTORY_CONFIG.sessionGapMinutes * 60_000),
);

/** @returns Whether a version is on view instead of the live report. */
export const selectHistoryPreviewing = (state: RootState) =>
  state.history.ui.selectedSeq !== null;
