/**
 * Selectors of the `laterality` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { RootState } from "@/store/state";

/** @returns The remarks the reader has not dismissed. */
export const selectOpenLateralityIssues = createSelector(
  [
    (state: RootState) => state.laterality.data.issues,
    (state: RootState) => state.laterality.data.dismissed,
  ],
  (issues, dismissed) =>
    issues.filter((issue) => !dismissed.includes(issue.id)),
);
