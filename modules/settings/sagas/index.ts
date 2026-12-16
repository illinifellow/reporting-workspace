/**
 * Sagas of the `settings` slice: read and write the preferences, apply the ones the page itself
 * shows (text size), switch the theme, and carry out the resets of the Data section, the demo
 * reset on the server included.
 *
 * Writes are debounced (`saveDelayMs`), so a run of changes costs one IndexedDB write, after
 * which the status bar says "Setting saved". Each write also goes to the server's `user_state`
 * through the outbound journal, from the revision this computer holds; a change made from an older
 * revision gets the server's value back. After sign-in, keys the server holds at a newer revision
 * replace this computer's.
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
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import { appendWrite, listRows, outboxActions } from "@/modules/outbox";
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
import { userActions } from "@/modules/user/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
import type { PaneId } from "@/modules/workstation/panes";

/** IndexedDB key of the preferences (also their `user_state` key on the server). */
export const PREFERENCES_SETTING_KEY = "settings.preferences";

/** Journal lane and kind of `user_state` changes. */
export const STATE_WRITE_KIND = "settings.state";

/** Route the journal sends `user_state` changes to. */
const STATE_BATCH_PATH = "/api/state/batch";

/** Route of every `user_state` key of the user. */
const STATE_PATH = "/api/state";

/**
 * @param key - A `user_state` key.
 * @returns The IndexedDB key holding the server revision this computer's value grew from.
 */
export const revisionKeyOf = (key: string): string => `revision:${key}`;

/** One result of `POST /api/state/batch`. */
type StateResult =
  | { id: string; key: string; status: "applied"; revision: number }
  | {
      id: string;
      key: string;
      status: "stale";
      revision: number;
      value: unknown;
    };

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

/**
 * Hands a changed `user_state` key to the outbound journal, from the server revision this computer
 * holds (a newer change of the key replaces one still waiting).
 *
 * @param key - The key.
 * @param value - Its new value.
 */
export function* queueStateChangeSaga(key: string, value: unknown) {
  const revision: unknown = yield call(readSetting, revisionKeyOf(key));
  yield call(appendWrite, {
    lane: STATE_WRITE_KIND,
    kind: STATE_WRITE_KIND,
    epoch: null,
    supersedeKey: key,
    request: {
      path: STATE_BATCH_PATH,
      method: "POST",
      body: {
        changes: [
          {
            id: uuidv7(),
            key,
            value,
            baseRevision: typeof revision === "number" ? revision : 0,
          },
        ],
      },
    },
  });
  yield put(outboxActions.KICK());
}

/**
 * Keeps the server's answer to a `user_state` change: the new revision, or, for a change made from
 * an older revision, the server's value (the preferences are read again).
 *
 * @param action - `outbox/SENT`.
 */
export function* stateSentSaga(action: ReturnType<typeof outboxActions.SENT>) {
  if (action.payload.item.kind !== STATE_WRITE_KIND) return;
  const { results } = action.payload.result as { results: StateResult[] };
  try {
    for (const result of results) {
      yield call(writeSetting, revisionKeyOf(result.key), result.revision);
      if (result.status !== "stale") continue;
      yield call(writeSetting, result.key, result.value);
      if (result.key === PREFERENCES_SETTING_KEY)
        yield put(settingsActions.READ_PREFERENCES());
    }
  } catch (error) {
    logger.error("user state answer could not be kept", {}, error);
  }
}

/**
 * After sign-in, takes every `user_state` key the server holds at a newer revision than this
 * computer, unless a change of that key waits in the journal (it goes out and meets the revision).
 */
export function* pullStateSaga() {
  if (!isIndexedDbAvailable()) return;
  try {
    const {
      entries,
    }: { entries: { key: string; value: unknown; revision: number }[] } =
      yield call(apiRequest, STATE_PATH);
    const waiting = new Set(
      (
        (yield call(listRows)) as {
          kind: string;
          supersedeKey: string | null;
        }[]
      )
        .filter((row) => row.kind === STATE_WRITE_KIND)
        .map((row) => row.supersedeKey),
    );
    let preferencesChanged = false;
    for (const entry of entries) {
      if (waiting.has(entry.key)) continue;
      const local: unknown = yield call(readSetting, revisionKeyOf(entry.key));
      if (typeof local === "number" && local >= entry.revision) continue;
      yield call(writeSetting, entry.key, entry.value);
      yield call(writeSetting, revisionKeyOf(entry.key), entry.revision);
      if (entry.key === PREFERENCES_SETTING_KEY) preferencesChanged = true;
    }
    if (preferencesChanged) yield put(settingsActions.READ_PREFERENCES());
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.status === 0))
      logger.error("user state pull failed", {}, error);
  }
}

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
    if (isIndexedDbAvailable()) {
      yield call(writeSetting, PREFERENCES_SETTING_KEY, preferences);
      yield call(queueStateChangeSaga, PREFERENCES_SETTING_KEY, preferences);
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
  takeEvery(outboxActions.SENT.type, stateSentSaga),
  takeLatest(userActions.GET_ME_SUCCESS.type, pullStateSaga),
  takeLatest(settingsActions.RESET_DEMO.type, resetDemoSaga),
  takeEvery(settingsActions.TOGGLE_THEME.type, function* () {
    yield call(toggleTheme);
  }),
];
