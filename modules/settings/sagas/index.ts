/**
 * Sagas of the `settings` slice: read and write the preferences, apply the ones the page itself
 * shows (text size), switch the theme, and carry out the resets of the Data section, the demo
 * reset on the server included.
 *
 * Writes are debounced (`saveDelayMs`), so a run of changes costs one IndexedDB write, after
 * which the status bar says "Setting saved".
 */
import {
  call,
  debounce,
  put,
  select,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { ApiRequestError, apiRequest } from "@/modules/http";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import {
  PREFERENCES_SCHEMA,
  SETTINGS_CONFIG,
  type Preferences,
} from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { statusActions } from "@/modules/status/reducer";
import {
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { toggleTheme } from "@/modules/theme";
import { workstationActions } from "@/modules/workstation/reducer";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
import type { PaneId } from "@/modules/workstation/panes";

/** IndexedDB key of the preferences. */
export const PREFERENCES_SETTING_KEY = "settings.preferences";

/**
 * Merges a stored record over the defaults field by field: a field that is missing or no longer
 * valid keeps its default, so a record from an older version always loads.
 *
 * @param stored - What IndexedDB returned (anything).
 * @returns Complete, valid preferences.
 */
export const mergePreferences = (stored: unknown): Preferences => {
  const merged = structuredClone(SETTINGS_CONFIG.defaults);
  if (typeof stored !== "object" || stored === null) return merged;
  const sections = PREFERENCES_SCHEMA.shape;
  (Object.keys(sections) as (keyof Preferences)[]).forEach((section) => {
    const storedSection = (stored as Record<string, unknown>)[section];
    if (typeof storedSection !== "object" || storedSection === null) return;
    const fields = sections[section].shape as Record<
      string,
      { safeParse: (value: unknown) => { success: boolean } }
    >;
    Object.keys(fields).forEach((key) => {
      const value = (storedSection as Record<string, unknown>)[key];
      if (value !== undefined && fields[key].safeParse(value).success)
        (merged[section] as Record<string, unknown>)[key] = value;
    });
  });
  return merged;
};

/**
 * Applies the preferences the page shows itself: the base text size.
 *
 * @param preferences - The preferences.
 */
export const applyPagePreferences = (preferences: Preferences): void => {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty(
    "--textSize",
    `${SETTINGS_CONFIG.textSizes[preferences.display.textSize]}px`,
  );
};

/** Reads the stored preferences. */
export function* readPreferencesSaga() {
  if (!isIndexedDbAvailable()) {
    yield put(
      settingsActions.READ_PREFERENCES_SUCCESS(SETTINGS_CONFIG.defaults),
    );
    return;
  }
  try {
    const stored: unknown = yield call(readSetting, PREFERENCES_SETTING_KEY);
    const preferences = mergePreferences(stored);
    yield put(settingsActions.READ_PREFERENCES_SUCCESS(preferences));
    yield call(applyPagePreferences, preferences);
  } catch (error) {
    logger.error("preferences read failed", {}, error);
    yield put(settingsActions.READ_PREFERENCES_FAILURE(null));
  }
}

/** Writes the preferences after a change and says so. */
export function* writePreferencesSaga() {
  const preferences: Preferences = yield select(selectPreferences);
  yield call(applyPagePreferences, preferences);
  try {
    if (isIndexedDbAvailable())
      yield call(writeSetting, PREFERENCES_SETTING_KEY, preferences);
    yield put(settingsActions.WRITE_PREFERENCES_SUCCESS());
    yield put(
      statusActions.POST({
        source: "settings",
        key: "settingSaved",
        tone: "ok",
      }),
    );
  } catch (error) {
    logger.error("preferences write failed", {}, error);
    yield put(settingsActions.WRITE_PREFERENCES_FAILURE(null));
    yield put(
      statusActions.POST({
        source: "settings",
        key: "settingFailed",
        tone: "error",
      }),
    );
  }
}

/**
 * Carries out one reset of the Data section.
 *
 * @param action - `settings/RESET_LOCAL`.
 */
export function* resetLocalSaga(
  action: ReturnType<typeof settingsActions.RESET_LOCAL>,
) {
  switch (action.payload) {
    case "layout":
      yield put(workstationActions.RESET_LAYOUT());
      break;
    case "popped": {
      const popped: PaneId[] = yield select(selectPoppedPanes);
      for (const pane of popped)
        yield put(workstationActions.RETURN_PANE(pane));
      break;
    }
    case "shortcuts":
      yield put(shortcutsActions.RESET_ALL());
      break;
    case "worklistView":
      if (isIndexedDbAvailable())
        yield call(writeSetting, "worklist.view", null);
      break;
  }
  yield put(
    statusActions.POST({
      source: "settings",
      key: "localDataReset",
      params: { whatKey: action.payload },
      tone: "ok",
    }),
  );
}

/**
 * Resets the demo dataset on the server, then reloads the page so every pane reads the new data
 * and drops writes queued against the old one. A failure says so in a notice.
 */
export function* resetDemoSaga() {
  try {
    yield call(apiRequest, "/api/demo/reset", {
      method: "POST",
      body: { resetSettings: false },
      idempotencyKey: crypto.randomUUID(),
    });
    yield put(settingsActions.RESET_DEMO_SUCCESS());
    yield call([window.location, window.location.reload]);
  } catch (error) {
    logger.error("demo reset failed", {}, error);
    yield put(
      settingsActions.RESET_DEMO_FAILURE(
        error instanceof ApiRequestError ? (error.code ?? "NETWORK") : null,
      ),
    );
    yield put(
      noticesActions.SHOW({
        kind: "error",
        message: resolveSettingsStrings(DEFAULT_LOCALE).data.demoFailed,
      }),
    );
  }
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const settingsEffects = () => [
  takeLatest(settingsActions.READ_PREFERENCES.type, readPreferencesSaga),
  debounce(
    SETTINGS_CONFIG.saveDelayMs,
    [
      settingsActions.SET_PREFERENCE.type,
      settingsActions.RESET_PREFERENCES.type,
    ],
    writePreferencesSaga,
  ),
  takeEvery(settingsActions.RESET_LOCAL.type, resetLocalSaga),
  takeLatest(settingsActions.RESET_DEMO.type, resetDemoSaga),
  takeEvery(settingsActions.TOGGLE_THEME.type, function* () {
    yield call(toggleTheme);
  }),
];
