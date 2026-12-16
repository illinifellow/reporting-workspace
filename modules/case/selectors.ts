/**
 * Selectors of the `case` slice.
 */
import type { RootState } from "@/store/state";

/** @returns The open case's id, or `null`. */
export const selectOpenCaseId = (state: RootState) => state.case.data.openId;
