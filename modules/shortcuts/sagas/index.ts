/**
 * Sagas of the `shortcuts` slice: read the overrides at start, write them on every change and
 * say "Shortcut changed" in the status bar.
 */
import { call, put, select, takeLatest } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import type { ShortcutOverrides } from "@/modules/shortcuts/keymap";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { selectOverrides } from "@/modules/shortcuts/selectors";
import { statusActions } from "@/modules/status/reducer";
import { isIndexedDbAvailable, readSetting } from "@/modules/storage";
import { writeSyncedSaga } from "@/modules/statesync";

/** IndexedDB key of the overrides. */
export const OVERRIDES_SETTING_KEY = "shortcuts.overrides";

/**
 * Keeps only well-formed overrides from a stored value.
 *
 * @param stored - What IndexedDB returned.
 * @returns The overrides (empty when nothing usable was stored).
 */
export const parseOverrides = (stored: unknown): ShortcutOverrides => {
  if (typeof stored !== "object" || stored === null) return {};
  const result: ShortcutOverrides = {};
  Object.entries(stored as Record<string, unknown>).forEach(([id, value]) => {
    if (typeof value !== "object" || value === null) return;
    const { chord, leader } = value as Record<string, unknown>;
    const entry: ShortcutOverrides[string] = {};
    if (chord === null || typeof chord === "string") entry.chord = chord;
    if (
      leader === null ||
      (typeof leader === "string" && /^[A-Z]$/.test(leader))
    )
      entry.leader = leader;
    if (Object.keys(entry).length) result[id] = entry;
  });
  return result;
};

/** Reads the stored overrides. */
export function* readOverridesSaga() {
  if (!isIndexedDbAvailable()) {
    yield put(shortcutsActions.READ_OVERRIDES_SUCCESS({}));
    return;
  }
  try {
    const stored: unknown = yield call(readSetting, OVERRIDES_SETTING_KEY);
    yield put(shortcutsActions.READ_OVERRIDES_SUCCESS(parseOverrides(stored)));
  } catch (error) {
    logger.error("shortcut overrides read failed", {}, error);
    yield put(shortcutsActions.READ_OVERRIDES_FAILURE(null));
  }
}

/**
 * Writes the overrides and tells the status bar.
 *
 * @param action - The change that triggered the write.
 */
export function* writeOverridesSaga(action: { type: string }) {
  const overrides: ShortcutOverrides = yield select(selectOverrides);
  try {
    if (isIndexedDbAvailable())
      yield call(writeSyncedSaga, OVERRIDES_SETTING_KEY, overrides);
    yield put(shortcutsActions.WRITE_OVERRIDES_SUCCESS());
    yield put(
      statusActions.POST({
        source: "shortcuts",
        key:
          action.type === shortcutsActions.SET_BINDING.type
            ? "shortcutChanged"
            : "shortcutsReset",
        tone: "ok",
      }),
    );
  } catch (error) {
    logger.error("shortcut overrides write failed", {}, error);
    yield put(shortcutsActions.WRITE_OVERRIDES_FAILURE(null));
  }
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const shortcutsEffects = () => [
  takeLatest(shortcutsActions.READ_OVERRIDES.type, readOverridesSaga),
  takeLatest(
    [
      shortcutsActions.SET_BINDING.type,
      shortcutsActions.RESET_BINDINGS.type,
      shortcutsActions.RESET_ALL.type,
    ],
    writeOverridesSaga,
  ),
];
