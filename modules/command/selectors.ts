/**
 * Selectors of the command layer: the context keys availability rules read, and per-command
 * availability for buttons and the palette.
 */
import { createSelector } from "@reduxjs/toolkit";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { selectViewerReady } from "@/modules/ohifext/selectors";
import { findCommand } from "@/modules/command/catalog";
import {
  selectStatusCounts,
  selectVisibleCases,
  selectWorklistCursorId,
  selectWorklistSort,
} from "@/modules/worklist/selectors";
import type { CommandContext } from "@/modules/command/types";
import {
  selectCaptionBlock,
  selectKeyImageBlock,
  selectReportActionBlocks,
  selectReportEditBlock,
} from "@/modules/report/selectors";
import {
  selectClosedPanes,
  selectFocusedPane,
  selectFoldedPanes,
  selectNarrow,
  selectPoppedPanes,
  selectScreen,
} from "@/modules/workstation/selectors";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns Whether the palette shows.
 */
export const selectPaletteOpen = (state: RootState) =>
  state.command.ui.paletteOpen;

/**
 * @param state - Root state.
 * @returns The last command outcome, or `null`.
 */
export const selectLastCommand = (state: RootState) => state.command.data.last;

/** Whether the browser reports a connection (true outside a browser). */
const isOnline = () =>
  typeof navigator === "undefined" ? true : navigator.onLine;

/** The context keys of availability rules, memoised on the slices they read. */
export const selectCommandContext = createSelector(
  [
    selectViewerReady,
    selectFocusedPane,
    selectScreen,
    selectClosedPanes,
    selectPoppedPanes,
    selectFoldedPanes,
    selectNarrow,
    selectOpenCaseId,
    selectWorklistCursorId,
    selectVisibleCases,
    selectStatusCounts,
    selectWorklistSort,
    selectReportEditBlock,
    selectKeyImageBlock,
    selectCaptionBlock,
    selectReportActionBlocks,
  ],
  (
    viewerReady,
    focusedPane,
    screen,
    closedPanes,
    poppedPanes,
    foldedPanes,
    narrow,
    openCaseId,
    worklistCursorId,
    visibleCases,
    worklistStatusCounts,
    worklistSort,
    reportEditBlock,
    reportKeyImageBlock,
    reportCaptionBlock,
    reportActionBlocks,
  ): CommandContext => ({
    viewerReady,
    focusedPane,
    screen,
    closedPanes,
    poppedPanes,
    foldedPanes,
    narrow,
    openCaseId,
    worklistCursorId,
    worklistCount: visibleCases.length,
    worklistUnreadCount: worklistStatusCounts.unread,
    worklistSortKey: worklistSort.key,
    online: isOnline(),
    reportEditBlock,
    reportCanInsertKeyImage: reportKeyImageBlock === null,
    reportKeyImageBlock,
    reportCaptionBlock,
    reportActionBlocks,
  }),
);

/**
 * Availability of one command now.
 *
 * @param state - Root state.
 * @param id - Command id.
 * @param args - Arguments it would get.
 * @returns `null` when it may run, else the reason key (`unknown` for an unknown id).
 */
export const selectCommandBlock = (
  state: RootState,
  id: string,
  args?: unknown,
): string | null => {
  const command = findCommand(id);
  if (!command) return "unknown";
  return command.when?.(selectCommandContext(state), args) ?? null;
};
