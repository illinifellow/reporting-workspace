/**
 * Selectors of the `workstation` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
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

/** @returns The focused pane. */
export const selectFocusedPane = (state: RootState) =>
  state.workstation.ui.focused;

/** @returns The open screen. */
export const selectScreen = (state: RootState) => state.workstation.ui.screen;

/** @returns Closed panes. */
export const selectClosedPanes = (state: RootState) =>
  state.workstation.data.closed;

/** @returns Panes in their own window. */
export const selectPoppedPanes = (state: RootState) =>
  state.workstation.data.popped;

/** @returns Panes minified now. */
export const selectFoldedPanes = (state: RootState) =>
  state.workstation.data.folded;

/** @returns Whether the window is narrow. */
export const selectNarrow = (state: RootState) => state.workstation.ui.narrow;

/** @returns Whether the side bar is expanded. */
export const selectRailExpanded = (state: RootState) =>
  state.workstation.ui.railExpanded;

/** The pane the reader points at in the side bar, outlined as a preview. */
export const selectPreviewPane = (state: RootState) =>
  state.workstation.ui.previewPane;

/** Whether the focused pane wears its outline (voice moved the focus). */
export const selectFocusHighlight = (state: RootState) =>
  state.workstation.ui.focusHighlight;

/** Whether the workstation listens for a spoken command. */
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

/** @returns Whether the sync centre shows. */
export const selectSyncOpen = (state: RootState) =>
  state.workstation.ui.syncOpen;

/** @returns The saved arrangement and whether it has been read. */
export const selectSavedLayout = (state: RootState) =>
  state.workstation.data.layout;

/** @returns Whether the saved shell has been read. */
export const selectShellHydrated = (state: RootState) =>
  state.workstation.data.hydrated;

/** @returns The one-off fold order for the dock. */
export const selectDockCommand = (state: RootState) =>
  state.workstation.ui.command;

/** @returns The reset nonce for the dock. */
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
 * @returns Whether the workspace can draw in one step: the saved shell is read and the reader is
 * settled. Until then the global preloader covers the window.
 */
export const selectWorkspaceReady = (state: RootState) =>
  selectShellHydrated(state) && selectReaderSettled(state);
