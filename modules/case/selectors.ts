/**
 * Selectors of the `case` slice.
 */
import type { RootState } from "@/store/state";

/** @returns The open case's id, or `null`. */
export const selectOpenCaseId = (state: RootState) => state.case.data.openId;

/** @returns The id of an address that named no case of the reader's, or `null`. */
export const selectMissingCaseId = (state: RootState) =>
  state.case.data.missingId;
