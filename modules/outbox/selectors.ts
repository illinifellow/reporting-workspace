/**
 * Selectors of the `outbox` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The journal in sending order.
 */
export const selectOutboxItems = (state: RootState) => state.outbox.data.items;

/**
 * @param state - Root state.
 * @returns Whether the server answers.
 */
export const selectOutboxConnection = (state: RootState) =>
  state.outbox.ui.connection;

/**
 * @param state - Root state.
 * @returns When the last write reached the server, or `null`.
 */
export const selectOutboxLastSentAt = (state: RootState) =>
  state.outbox.data.lastSentAt;

/** Counts of the journal by state. */
export const selectOutboxCounts = createSelector(
  [selectOutboxItems],
  (items) => ({
    total: items.length,
    waiting: items.filter((item) => item.state === "waiting").length,
    sending: items.filter((item) => item.state === "sending").length,
    failed: items.filter((item) => item.state === "failed").length,
  }),
);

/**
 * @param caseId - Case, or `null`.
 * @returns A selector of the case's writes in the journal.
 */
export const selectOutboxItemsOfCase = (caseId: string | null) =>
  createSelector([selectOutboxItems], (items) =>
    items.filter((item) => item.caseId === caseId),
  );
