/**
 * Store actions every window of the family repeats, so a change made in one window shows in all:
 * preferences, shortcuts, the open case, and the key-image contract (a forwarded capture request, its
 * answer, the report editor's availability) so a viewer in its own window feeds the report. A mirrored action arrives with `meta.remote` and is never sent back.
 */
import { settingsActions } from "@/modules/settings/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { caseActions } from "@/modules/case/reducer";
import { keyImageActions } from "@/modules/keyimage/reducer";

/** Types of mirrored actions. */
export const MIRRORED_ACTION_TYPES: readonly string[] = [
  settingsActions.SET_PREFERENCE.type,
  settingsActions.RESET_PREFERENCES.type,
  shortcutsActions.SET_BINDING.type,
  shortcutsActions.RESET_BINDINGS.type,
  shortcutsActions.RESET_ALL.type,
  caseActions.OPENED.type,
  keyImageActions.CAPTURE_FORWARDED.type,
  keyImageActions.CAPTURED.type,
  keyImageActions.CAPTURE_FAILED.type,
  keyImageActions.AVAILABILITY_CHANGED.type,
  keyImageActions.AVAILABILITY_ASKED.type,
];

/**
 * Whether an action came from another window.
 *
 * @param action - Any action.
 * @returns True when `meta.remote` is set.
 */
export const isRemoteAction = (action: unknown): boolean =>
  (action as { meta?: { remote?: boolean } }).meta?.remote === true;
