/**
 * Sagas of the `settings` slice: read and write the preferences, apply the ones the page itself
 * shows (text size), switch the theme, and carry out the resets of the Data section, the demo
 * reset on the server included.
 *
 * Writes are debounced (`saveDelayMs`), so a run of changes costs one IndexedDB write, after
 * which the status bar says "Setting saved". Each write also goes to the server's `user_state`
 * (`modules/statesync`), which also brings the stored preferences in line with the server before
 * they are read.
 */
import type { SagaIterator } from "redux-saga";
import {
  call,
  debounce,
  delay,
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
import { selectOpenCaseId } from "@/modules/case/selectors";
import { writeSyncedSaga } from "@/modules/statesync";
import {
  settingsActions,
  type PreferenceSection,
  type ResetRequest,
} from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { statusActions } from "@/modules/status/reducer";
import {
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  readSetting,
} from "@/modules/storage";
import { showTheme, toggleTheme } from "@/modules/theme";
import { winsyncActions } from "@/modules/winsync/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
import { worklistActions } from "@/modules/worklist/reducer";
import { DEFAULT_VIEW, VIEW_SETTING_KEY } from "@/modules/worklist/sagas";
import type { PaneId } from "@/modules/workstation/panes";

/** IndexedDB key of the preferences (also their `user_state` key on the server). */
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

/**
 * Puts every pane back on the app's theme: a switch of the app's theme ends each pane's own theme,
 * so all panes, torn-off windows included, follow the new one. Saved and synced as any preference.
 */
export function* clearPaneThemesSaga() {
  const preferences: Preferences = yield select(selectPreferences);
  if (Object.keys(preferences.display.paneThemes).length === 0) return;
  yield put(
    settingsActions.SET_PREFERENCE({
      section: "display",
      key: "paneThemes",
      value: {},
    }),
  );
}

/** Writes the preferences after a change and says so. */
export function* writePreferencesSaga() {
  const preferences: Preferences = yield select(selectPreferences);
  yield call(applyPagePreferences, preferences);
  try {
    if (isIndexedDbAvailable()) {
      yield call(writeSyncedSaga, PREFERENCES_SETTING_KEY, preferences);
    }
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

/** Preference sections a reset of every preference covers; the profile is identity, not settings. */
const RESETTABLE_SECTIONS: readonly PreferenceSection[] = [
  "display",
  "workflow",
  "viewer",
];

/**
 * Returns preferences to their defaults, one `RESET_PREFERENCES` per section, so the write saga
 * stores them and sends them to the server's `user_state`.
 *
 * @param paths - `<section>.<key>` of each preference.
 */
function* resetPreferencePathsSaga(paths: readonly string[]) {
  const bySection = new Map<PreferenceSection, string[]>();
  for (const path of paths) {
    const [section, key] = path.split(".") as [PreferenceSection, string];
    bySection.set(section, [...(bySection.get(section) ?? []), key]);
  }
  for (const [section, keys] of bySection)
    yield put(settingsActions.RESET_PREFERENCES({ section, keys }));
}

/**
 * Forgets the report drafts this computer keeps, except the open case's, which the editor holds.
 */
async function forgetDrafts(openCaseId: string | null) {
  const database = await getWorkspaceDatabase();
  await database.reportDrafts
    .filter((draft) => draft.caseId !== openCaseId)
    .delete();
}

/**
 * Carries out one reset scope.
 *
 * @param request - The scope, and for `preferences` the section it covers.
 * @throws When storage refuses a write; the caller turns it into the row's failed state.
 */
function* runResetSaga(request: ResetRequest): SagaIterator {
  const { scope, section } = request;
  switch (scope) {
    case "worklistView":
      yield put(worklistActions.VIEW_READ(DEFAULT_VIEW));
      yield put(worklistActions.SET_QUERY(""));
      if (isIndexedDbAvailable())
        yield call(writeSyncedSaga, VIEW_SETTING_KEY, DEFAULT_VIEW);
      break;
    case "layout":
      yield put(workstationActions.RESET_LAYOUT());
      break;
    case "popped": {
      const popped: PaneId[] = yield select(selectPoppedPanes);
      for (const pane of popped)
        yield put(workstationActions.RETURN_PANE(pane));
      yield put(winsyncActions.FORGET_PLACEMENTS());
      break;
    }
    case "shortcuts":
      yield put(shortcutsActions.RESET_ALL());
      break;
    case "drafts":
      if (isIndexedDbAvailable())
        yield call(forgetDrafts, yield select(selectOpenCaseId));
      break;
    case "compareSync":
    case "hangingProtocol":
    case "seriesOrder":
      yield call(resetPreferencePathsSaga, SETTINGS_CONFIG.resets[scope]);
      break;
    case "preferences":
      for (const each of section ? [section] : RESETTABLE_SECTIONS)
        yield put(
          settingsActions.RESET_PREFERENCES({
            section: each,
            keys: Object.keys(SETTINGS_CONFIG.defaults[each]),
          }),
        );
      break;
    case "everything":
      for (const each of SETTINGS_CONFIG.resetAll)
        yield call(runResetSaga, { scope: each });
      break;
  }
}

/**
 * Runs one reset row: the button spins, then says done or failed for `resetSettledMs`, then comes
 * back.
 *
 * @param action - `settings/RESET`.
 */
export function* resetSaga(action: ReturnType<typeof settingsActions.RESET>) {
  try {
    yield call(runResetSaga, action.payload);
    yield put(settingsActions.RESET_SUCCESS(action.payload));
    yield put(
      statusActions.POST({
        source: "settings",
        key: "localDataReset",
        params: { whatKey: action.payload.scope },
        tone: "ok",
      }),
    );
  } catch (error) {
    logger.error("settings reset failed", { ...action.payload }, error);
    yield put(settingsActions.RESET_FAILURE(action.payload));
  }
  yield delay(SETTINGS_CONFIG.resetSettledMs);
  yield put(settingsActions.RESET_SETTLED(action.payload));
}

/**
 * Resets the demo dataset on the server, then reloads the page so every pane reads the new data
 * and drops writes queued against the old one. A failure says so in a notice.
 */
export function* resetDemoSaga() {
  try {
    yield call(apiRequest, "/api/demo/reset", {
      method: "POST",
      body: { resetSettings: true },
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
  takeEvery(settingsActions.RESET.type, resetSaga),
  takeLatest(settingsActions.RESET_DEMO.type, resetDemoSaga),
  takeEvery(settingsActions.TOGGLE_THEME.type, function* () {
    yield call(toggleTheme);
    yield call(clearPaneThemesSaga);
  }),
  takeEvery(
    settingsActions.SET_THEME.type,
    function* (action: ReturnType<typeof settingsActions.SET_THEME>) {
      yield call(showTheme, action.payload);
      yield call(clearPaneThemesSaga);
    },
  ),
];
