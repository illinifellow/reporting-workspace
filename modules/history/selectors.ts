/**
 * Selectors of the `history` slice.
 */
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The history slice.
 */
export const selectHistory = (state: RootState) => state.history;

/**
 * @param state - Root state.
 * @returns The loaded versions, newest first, one History row each.
 */
export const selectHistoryVersions = (state: RootState) =>
  state.history.data.versions;

/**
 * @param state - Root state.
 * @returns Whether a version is on view instead of the live report.
 */
export const selectHistoryPreviewing = (state: RootState) =>
  state.history.ui.selectedSeq !== null;
