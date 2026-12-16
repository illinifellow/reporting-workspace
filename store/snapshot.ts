/**
 * @file store/snapshot — what the client held when something failed, attached to every browser
 * failure line by the logger.
 *
 * A failure that never reached the server leaves nothing in the server's logs, so the line itself
 * says what state the workstation was in: every slice's view, request and error state and the case
 * that was open. Slice `data` stays out: it carries report text and patient details, which never go
 * into a log, and the server already has them.
 */
import type { RootState } from "@/store/state";

/** The snapshot of one failure. */
export interface StoreSnapshot {
  /** Each slice without its `data`: `ui`, `requests`, `errors`. */
  slices: Record<string, unknown>;
  /** The case open in the workstation, or `null`. */
  openCaseId: string | null;
}

/**
 * Builds the snapshot from the whole store.
 *
 * @param state - Root state.
 * @returns A plain, serializable object; a slice that is not an object is kept as it is.
 */
export const buildStoreSnapshot = (state: RootState): StoreSnapshot => ({
  slices: Object.fromEntries(
    Object.entries(state).map(([name, slice]: [string, unknown]) => {
      if (!slice || typeof slice !== "object") return [name, slice];
      const { data: _data, ...withoutData } = slice as { data?: unknown };
      return [name, withoutData];
    }),
  ),
  openCaseId: state.report.data.caseId,
});
