/**
 * Selectors of the status bus.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { StatusActivity, StatusMessage } from "@/modules/status/reducer";
import {
  selectFocusedPane,
  selectScreen,
} from "@/modules/workstation/selectors";
import type { RootState } from "@/store/state";
import { STATUS_CONFIG } from "@/modules/status/config";

/** Sources each focus context listens to. */
const CONTEXT_SOURCES: Readonly<Record<string, readonly string[]>> =
  STATUS_CONFIG.contextSources;

/**
 * @param state - Root state.
 * @returns Every kept message, oldest first.
 */
export const selectStatusMessages = (state: RootState) =>
  state.status.data.messages;

/**
 * @param state - Root state.
 * @returns Every activity running now, oldest first.
 */
export const selectActivities = (state: RootState) =>
  state.status.data.activities;

/**
 * The one activity the status line shows: of everything running, the one started or updated last.
 *
 * @param activities - The registry's activities.
 * @returns The freshest, or `null` when nothing runs.
 */
export const pickFreshestActivity = (
  activities: readonly StatusActivity[],
): StatusActivity | null =>
  activities.reduce<StatusActivity | null>(
    (freshest, activity) =>
      !freshest || activity.at >= freshest.at ? activity : freshest,
    null,
  );

/** The running activity the status line shows, or `null`. */
export const selectFreshestActivity = createSelector(
  [selectActivities],
  pickFreshestActivity,
);

/**
 * @param state - Root state.
 * @returns The mono leader hint, or `null`.
 */
export const selectLeaderHint = (state: RootState) =>
  state.status.ui.leaderHint;

/**
 * Picks the message the bar shows: the newest of the focused context's sources, else the newest
 * of all.
 *
 * @param messages - Messages, oldest first.
 * @param context - `settings`, `stats` or a pane id.
 * @returns The message, or `null` when none was posted.
 */
export const pickContextMessage = (
  messages: readonly StatusMessage[],
  context: string,
): StatusMessage | null => {
  const sources = CONTEXT_SOURCES[context] ?? [context];
  for (let index = messages.length - 1; index >= 0; index -= 1)
    if (sources.includes(messages[index].source)) return messages[index];
  return messages.at(-1) ?? null;
};

/** The message the status bar's left side shows now. */
export const selectContextMessage = createSelector(
  [selectStatusMessages, selectScreen, selectFocusedPane],
  (messages, screen, focusedPane) =>
    pickContextMessage(messages, screen === "workspace" ? focusedPane : screen),
);
