/**
 * Selectors of the `voice` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The mode speech becomes now.
 */
export const selectVoiceMode = (state: RootState) => state.voice.data.mode;

/**
 * @param state - Root state.
 * @returns How far listening got.
 */
export const selectVoiceListen = (state: RootState) => state.voice.ui.listen;

/**
 * @param state - Root state.
 * @returns Why listening failed, or `null`.
 */
export const selectVoiceListenError = (state: RootState) =>
  state.voice.ui.listenError;

/**
 * @param state - Root state.
 * @returns When listening started (epoch ms), or `null`.
 */
export const selectListeningSince = (state: RootState) =>
  state.voice.ui.listeningSince;

/**
 * @param state - Root state.
 * @returns The phrase being said, live.
 */
export const selectVoicePartial = (state: RootState) =>
  state.voice.data.partial;

/**
 * @param state - Root state.
 * @returns The current session, or `null`.
 */
export const selectVoiceSession = (state: RootState) =>
  state.voice.data.session;

/**
 * @param state - Root state.
 * @returns The sessions of the open case, newest first.
 */
export const selectVoiceSessions = (state: RootState) =>
  state.voice.data.sessions;

/**
 * @param state - Root state.
 * @returns The current session's log.
 */
export const selectVoiceUtterances = (state: RootState) =>
  state.voice.data.utterances;

/**
 * @param state - Root state.
 * @returns Whether phrases said before the loaded log remain to be read.
 */
export const selectVoiceHasMore = (state: RootState) =>
  state.voice.data.hasMore;

/**
 * @param state - Root state.
 * @returns Whether the phrases before the loaded log are being read.
 */
export const selectVoiceOlderLoading = (state: RootState) =>
  state.voice.requests.older === "pending";

/**
 * @param state - Root state.
 * @returns The question waiting for an answer, or `null`.
 */
export const selectVoiceQuestion = (state: RootState) =>
  state.voice.data.question;

/**
 * @param state - Root state.
 * @returns Whether the planner is working on a phrase.
 */
export const selectVoicePlanning = (state: RootState) =>
  state.voice.requests.plan === "pending";

/**
 * @param state - Root state.
 * @returns When "cancel" was last heard (ISO), or `null`.
 */
export const selectVoiceCancelledAt = (state: RootState) =>
  state.voice.ui.cancelledAt;

/**
 * @param state - Root state.
 * @returns Whether the planner's last request failed (offline, unreachable or refused).
 */
export const selectVoicePlanFailed = (state: RootState) =>
  state.voice.requests.plan === "failure";

/**
 * @param state - Root state.
 * @returns Whether the log of the current session is loading.
 */
export const selectVoiceLogLoading = (state: RootState) =>
  state.voice.requests.session === "pending" ||
  state.voice.requests.sessions === "pending";

/**
 * @param state - Root state.
 * @returns The steps unfolded in the log.
 */
export const selectExpandedSteps = (state: RootState) =>
  state.voice.ui.expanded;

/**
 * @param state - Root state.
 * @returns Where the floating transcript was dropped, or `null`.
 */
export const selectFloatingSpot = (state: RootState) => state.voice.ui.floating;

/**
 * @param state - Root state.
 * @returns Whether the Voice pane shows the "What can I say?" list.
 */
export const selectVoiceHelpOpen = (state: RootState) =>
  state.voice.ui.helpOpen;

/**
 * @param state - Root state.
 * @returns How the Voice pane stood before "?" brought it up for the help, or `null`.
 */
export const selectVoiceHelpFrom = (state: RootState) =>
  state.voice.ui.helpFrom;

/** The Voice pane's id in the dock. */
const VOICE_PANE = "voice";

/**
 * @returns Where the voice plate (the composer) stands now: `"pane"` inside the Voice pane while
 * the pane is shown, `"floating"` over the workspace while voice listens (or a phrase is still
 * being said) and the pane is closed, folded or in its own window, `null` when it is on no screen
 * of this window.
 */
export const selectPlateHome = createSelector(
  [
    selectVoiceListen,
    selectVoicePartial,
    (state: RootState) => state.workstation.data.closed,
    (state: RootState) => state.workstation.data.folded,
    (state: RootState) => state.workstation.data.popped,
  ],
  (listen, partial, closed, folded, popped): "pane" | "floating" | null => {
    const paneHidden = [closed, folded, popped].some((panes) =>
      panes.includes(VOICE_PANE),
    );
    if (!paneHidden) return "pane";
    return listen === "starting" || listen === "listening" || Boolean(partial)
      ? "floating"
      : null;
  },
);
