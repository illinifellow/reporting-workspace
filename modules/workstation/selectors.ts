/**
 * Selectors of the `workstation` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { StatusMarkState } from "@/components/statusmark";
import { selectOpenCaseId } from "@/modules/case/selectors";
import {
  selectOutboxConnection,
  selectOutboxCounts,
} from "@/modules/outbox/selectors";
import {
  CASE_PANES,
  PANE_IDS,
  paneFamily,
  type BasePaneId,
  type PaneId,
} from "@/modules/workstation/panes";
import { selectReaderSettled } from "@/modules/user/selectors";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The focused pane.
 */
export const selectFocusedPane = (state: RootState) =>
  state.workstation.ui.focused;

/**
 * @param state - Root state.
 * @returns The open screen.
 */
export const selectScreen = (state: RootState) => state.workstation.ui.screen;

/**
 * @param state - Root state.
 * @returns Closed panes.
 */
export const selectClosedPanes = (state: RootState) =>
  state.workstation.data.closed;

/**
 * @param state - Root state.
 * @returns Panes in their own window.
 */
export const selectPoppedPanes = (state: RootState) =>
  state.workstation.data.popped;

/**
 * @param state - Root state.
 * @returns Panes minified now.
 */
export const selectFoldedPanes = (state: RootState) =>
  state.workstation.data.folded;

/**
 * @param state - Root state.
 * @returns Whether the window is narrow.
 */
export const selectNarrow = (state: RootState) => state.workstation.ui.narrow;

/**
 * @param state - Root state.
 * @returns Whether the side bar is expanded.
 */
export const selectRailExpanded = (state: RootState) =>
  state.workstation.ui.railExpanded;

/**
 * @param state - Root state.
 * @returns The pane the reader points at in the side bar, outlined as a preview.
 */
export const selectPreviewPane = (state: RootState) =>
  state.workstation.ui.previewPane;

/**
 * @param state - Root state.
 * @returns Whether the focused pane wears its outline (voice moved the focus).
 */
export const selectFocusHighlight = (state: RootState) =>
  state.workstation.ui.focusHighlight;

/**
 * @param state - Root state.
 * @returns Whether the workstation listens for a spoken command.
 */
export const selectListening = (state: RootState) =>
  state.workstation.ui.listening;

/** What the side bar's Sync item marks: work in flight, then trouble, then work waiting. */
export type SyncMark = "sending" | "failed" | "offline" | "waiting" | "saved";

/**
 * @returns `sending` while a write is on its way, `failed` when one was refused, `offline` while
 *   the server does not answer, `waiting` while writes wait to go, `saved` when all is saved.
 */
export const selectSyncMark = createSelector(
  [selectOutboxCounts, selectOutboxConnection],
  (counts, connection): SyncMark =>
    counts.sending > 0
      ? "sending"
      : counts.failed > 0
        ? "failed"
        : connection === "offline"
          ? "offline"
          : counts.waiting > 0
            ? "waiting"
            : "saved",
);

/** The Sync item's state: its word (for the hint) and the status mark that draws it. */
export interface SyncStatus {
  word: SyncMark;
  mark: StatusMarkState;
}

/** The status mark of each sync word: saved is a still positive dot, work waiting breathes, work in flight turns a ring. */
const SYNC_MARK_STATES: Record<SyncMark, StatusMarkState> = {
  saved: "ok",
  waiting: "pending",
  sending: "busy",
  failed: "error",
  offline: "offline",
};

/** What the server draws, knowing nothing of this computer's queue or connection. */
export const SERVER_SYNC_STATUS: SyncStatus = { word: "saved", mark: "ok" };

/** @returns The Sync item's word and the status mark it shows, from the journal and the connection. */
export const selectSyncStatus = createSelector(
  [selectSyncMark],
  (word): SyncStatus => ({ word, mark: SYNC_MARK_STATES[word] }),
);

/**
 * @param state - Root state.
 * @returns Whether the sync centre shows.
 */
export const selectSyncOpen = (state: RootState) =>
  state.workstation.ui.syncOpen;

/**
 * @param state - Root state.
 * @returns The saved arrangement and whether it has been read.
 */
export const selectSavedLayout = (state: RootState) =>
  state.workstation.data.layout;

/**
 * @param state - Root state.
 * @returns Whether the saved shell has been read.
 */
export const selectShellHydrated = (state: RootState) =>
  state.workstation.data.hydrated;

/**
 * @param state - Root state.
 * @returns The one-off fold order for the dock.
 */
export const selectDockCommand = (state: RootState) =>
  state.workstation.ui.command;

/**
 * @param state - Root state.
 * @returns The reset nonce for the dock.
 */
export const selectLayoutReset = (state: RootState) =>
  state.workstation.ui.layoutReset;

/** State words of one pane, as the side bar shows them. */
export interface PaneStatus {
  pane: BasePaneId;
  closed: boolean;
  popped: boolean;
  folded: boolean;
  focused: boolean;
  /** Whether the pane has something to show (viewer and report need an open case). */
  available: boolean;
}

/** Every pane's state, in rail order. */
export const selectPaneStatuses = createSelector(
  [
    selectClosedPanes,
    selectPoppedPanes,
    selectFoldedPanes,
    selectFocusedPane,
    selectOpenCaseId,
  ],
  (closed, popped, folded, focused, openCaseId): PaneStatus[] =>
    PANE_IDS.map((pane) => ({
      pane,
      closed: closed.includes(pane),
      popped: popped.includes(pane),
      folded: folded.includes(pane),
      // Only a shown pane is focused: with every pane hidden nothing is.
      focused: paneFamily(focused) === pane && !closed.includes(pane),
      available: Boolean(openCaseId) || !CASE_PANES.includes(pane),
    })),
);

/** Panes that have a place in the dock arrangement now (not closed). */
export const selectLayoutPanes = createSelector(
  [selectClosedPanes],
  (closed): PaneId[] => PANE_IDS.filter((pane) => !closed.includes(pane)),
);

/**
 * @param state - Root state.
 * @returns Whether the workspace can draw in one step: the saved shell is read and the reader is
 * settled. Until then the global preloader covers the window.
 */
export const selectWorkspaceReady = (state: RootState) =>
  selectShellHydrated(state) && selectReaderSettled(state);
