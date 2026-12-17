/**
 * Store actions every window of the family repeats, so a change made in one window shows in all:
 * preferences, shortcuts, the open case, a command sent to the window showing its pane and its
 * outcome, and the key-image contract (a forwarded capture request, its
 * answer, the report editor's availability) so a viewer in its own window feeds the report, and the
 * voice log (the listening state, the live phrase, phrases, steps, the question) so a Voice pane in
 * its own window shows what the main window hears and does; a phrase heard there (listening started
 * in that window), a cancel or a clicked choice reaches the main window, which carries it out. A mirrored action arrives with `meta.remote` and is never sent back.
 */
import { settingsActions } from "@/modules/settings/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { caseActions } from "@/modules/case/reducer";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { voiceActions } from "@/modules/voice/reducer";
import { commandActions } from "@/modules/command/reducer";

/** Types of mirrored actions. */
export const MIRRORED_ACTION_TYPES: readonly string[] = [
  settingsActions.SET_PREFERENCE.type,
  settingsActions.RESET_PREFERENCES.type,
  shortcutsActions.SET_BINDING.type,
  shortcutsActions.RESET_BINDINGS.type,
  shortcutsActions.RESET_ALL.type,
  caseActions.OPENED.type,
  caseActions.CLOSED.type,
  commandActions.FORWARDED.type,
  commandActions.FORWARD_SETTLED.type,
  keyImageActions.CAPTURE_FORWARDED.type,
  keyImageActions.CAPTURED.type,
  keyImageActions.CAPTURE_FAILED.type,
  keyImageActions.AVAILABILITY_CHANGED.type,
  keyImageActions.AVAILABILITY_ASKED.type,
  voiceActions.SET_MODE.type,
  voiceActions.LISTEN_STARTING.type,
  voiceActions.LISTEN_STARTED.type,
  voiceActions.LISTEN_STOPPED.type,
  voiceActions.LISTEN_FAILED.type,
  voiceActions.PARTIAL.type,
  voiceActions.HEARD.type,
  voiceActions.CANCEL.type,
  voiceActions.SESSION_STARTED.type,
  voiceActions.GET_SESSION_SUCCEEDED.type,
  voiceActions.UTTERANCE_ADDED.type,
  voiceActions.STEPS_ADDED.type,
  voiceActions.STEP_UPDATED.type,
  voiceActions.QUESTION_ASKED.type,
  voiceActions.QUESTION_CLEARED.type,
  voiceActions.ANSWERED.type,
];

/**
 * Whether an action came from another window.
 *
 * @param action - Any action.
 * @returns True when `meta.remote` is set.
 */
export const isRemoteAction = (action: unknown): boolean =>
  (action as { meta?: { remote?: boolean } }).meta?.remote === true;
