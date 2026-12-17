/**
 * Selectors of the `voice` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { RootState } from "@/store/state";

/** @returns The mode speech becomes now. */
export const selectVoiceMode = (state: RootState) => state.voice.data.mode;

/** @returns How far listening got. */
export const selectVoiceListen = (state: RootState) => state.voice.ui.listen;

/** @returns Why listening failed, or `null`. */
export const selectVoiceListenError = (state: RootState) =>
  state.voice.ui.listenError;

/** @returns When listening started (epoch ms), or `null`. */
export const selectListeningSince = (state: RootState) =>
  state.voice.ui.listeningSince;

/** @returns The phrase being said, live. */
export const selectVoicePartial = (state: RootState) =>
  state.voice.data.partial;

/** @returns The current session, or `null`. */
export const selectVoiceSession = (state: RootState) =>
  state.voice.data.session;

/** @returns The sessions of the open case, newest first. */
export const selectVoiceSessions = (state: RootState) =>
  state.voice.data.sessions;

/** @returns The current session's log. */
export const selectVoiceUtterances = (state: RootState) =>
  state.voice.data.utterances;

/** @returns The question waiting for an answer, or `null`. */
export const selectVoiceQuestion = (state: RootState) =>
  state.voice.data.question;

/** @returns Whether the planner is working on a phrase. */
export const selectVoicePlanning = (state: RootState) =>
  state.voice.requests.plan === "pending";

/** When "cancel" was last heard (ISO), or `null`. */
export const selectVoiceCancelledAt = (state: RootState) =>
  state.voice.ui.cancelledAt;

/** Whether the planner's last request failed (offline, unreachable or refused). */
export const selectVoicePlanFailed = (state: RootState) =>
  state.voice.requests.plan === "failure";

/** @returns Whether the log of the current session is loading. */
export const selectVoiceLogLoading = (state: RootState) =>
  state.voice.requests.session === "pending" ||
  state.voice.requests.sessions === "pending";

/** @returns The steps unfolded in the log. */
export const selectExpandedSteps = (state: RootState) =>
  state.voice.ui.expanded;

/** @returns Where the floating transcript was dropped, or `null`. */
export const selectFloatingSpot = (state: RootState) => state.voice.ui.floating;

/** How many steps of the current session are done. */
export const selectDoneStepCount = createSelector(
  [selectVoiceUtterances],
  (utterances) =>
    utterances.reduce(
      (count, utterance) =>
        count + utterance.steps.filter((step) => step.status === "done").length,
      0,
    ),
);

/** @returns Whether the Voice pane shows the "What can I say?" list. */
export const selectVoiceHelpOpen = (state: RootState) =>
  state.voice.ui.helpOpen;
