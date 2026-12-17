/**
 * Selectors of the command layer: the context keys availability rules read, and per-command
 * availability for buttons and the palette.
 */
import { createSelector } from "@reduxjs/toolkit";
import { selectOpenCaseId } from "@/modules/case/selectors";
import {
  selectViewerFacts,
  selectViewerReady,
} from "@/modules/ohifext/selectors";
import { selectGuard } from "@/modules/guard";
import { findCommand } from "@/modules/command/catalog";
import {
  selectStatusCounts,
  selectVisibleCases,
  selectWorklistCursorId,
  selectWorklistQuery,
  selectWorklistSort,
} from "@/modules/worklist/selectors";
import { selectPreferences } from "@/modules/settings/selectors";
import type {
  CommandContext,
  CommandDescriptor,
  CommandIcon,
} from "@/modules/command/types";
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
  selectRailExpanded,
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
    selectViewerFacts,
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
    selectGuard,
    selectPreferences,
    selectRailExpanded,
    selectWorklistQuery,
  ],
  (
    viewerReady,
    viewer,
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
    guard,
    preferences,
    railExpanded,
    worklistQuery,
  ): CommandContext => ({
    viewerReady,
    viewer,
    focusedPane,
    screen,
    closedPanes,
    poppedPanes,
    foldedPanes,
    narrow,
    openCaseId,
    worklistCursorId,
    worklistCount: visibleCases.length,
    worklistCaseIds: visibleCases.map((row) => row.id),
    worklistUnreadCount: worklistStatusCounts.unread,
    worklistSortKey: worklistSort.key,
    online: isOnline(),
    reportEditBlock,
    reportCanInsertKeyImage: reportKeyImageBlock === null,
    reportKeyImageBlock,
    reportCaptionBlock,
    reportActionBlocks,
    guard,
    preferences,
    railExpanded,
    worklistQuery,
  }),
);

/**
 * Availability of one command in a context: its guard first, then its own rule.
 *
 * @param command - The command.
 * @param context - The context keys.
 * @param args - Arguments it would get.
 * @returns `null` when it may run, `forbiddenRole` when the user's role fails the command's guard,
 *   else the reason key of its `when`.
 */
export const commandBlockOf = (
  command: CommandDescriptor,
  context: CommandContext,
  args?: unknown,
): string | null =>
  command.guard && !context.guard(command.guard)
    ? "forbiddenRole"
    : (command.when?.(context, args) ?? null);

/**
 * Availability of one command now.
 *
 * @param state - Root state.
 * @param id - Command id.
 * @param args - Arguments it would get.
 * @returns `null` when it may run, else the reason key (`unknown` for an unknown id,
 *   `forbiddenRole` when the user's role fails the command's guard).
 */
export const selectCommandBlock = (
  state: RootState,
  id: string,
  args?: unknown,
): string | null => {
  const command = findCommand(id);
  if (!command) return "unknown";
  return commandBlockOf(command, selectCommandContext(state), args);
};

/**
 * @param state - The store's state.
 * @param id - Command id.
 * @param args - Arguments it would run with.
 * @returns The glyph the command shows now: its state's (`iconFor`) when it has one, else its own;
 *   `undefined` for an unknown command or one without a glyph.
 */
export const selectCommandIcon = (
  state: RootState,
  id: string,
  args?: unknown,
): CommandIcon | undefined => {
  const command = findCommand(id);
  return command?.iconFor
    ? command.iconFor(selectCommandContext(state), args)
    : command?.icon;
};

/**
 * @param state - Root state.
 * @param id - Command id.
 * @returns Whether the command's action is running (its `pending` selector), `false` for an unknown
 *   command or one that declares none.
 */
export const selectCommandPending = (state: RootState, id: string): boolean =>
  findCommand(id)?.pending?.(state) ?? false;
