/**
 * Sagas of the worklist: start, fetch, refresh, keep the view, move the cursor, open a case.
 *
 * - start: read the kept view, fetch the list, then fetch again every `refreshMs` and whenever
 *   the window regains focus;
 * - fetch: `GET /api/cases`; the status bar says "Worklist updated 14:31", or that it failed
 *   (a 401 sends the browser to sign-in);
 * - view: tab and sort are written to IndexedDB on change, and reset from Settings → Data;
 * - cursor: ↑ ↓ move over the visible rows;
 * - open: `case/OPENED { id }` for every module that consumes the open case, and a status line.
 */
import { eventChannel } from "redux-saga";
import {
  call,
  delay,
  fork,
  put,
  select,
  take,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { ApiRequestError, apiRequest } from "@/modules/http";
import { logger } from "@/modules/logger";
import { navigateTo } from "@/modules/navigation";
import { settingsActions } from "@/modules/settings/reducer";
import { statusActions } from "@/modules/status/reducer";
import {
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { toRequestError } from "@/modules/user/sagas";
import {
  SORT_KEYS,
  WORKLIST_CONFIG,
  type WorklistTab,
} from "@/modules/worklist/config";
import { worklistActions, type WorklistView } from "@/modules/worklist/reducer";
import {
  selectVisibleCases,
  selectWorklistCursorId,
} from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import type { RootState } from "@/store/state";

/** IndexedDB key of the kept view. */
export const VIEW_SETTING_KEY = "worklist.view";

/** The view of a first visit. */
export const DEFAULT_VIEW: WorklistView = {
  tab: WORKLIST_CONFIG.tabs[0].id,
  sort: WORKLIST_CONFIG.defaultSort,
};

/**
 * Keeps what is usable of a stored view.
 *
 * @param stored - What IndexedDB returned.
 * @returns The view, with the default for anything unusable.
 */
export const parseView = (stored: unknown): WorklistView => {
  if (typeof stored !== "object" || stored === null) return DEFAULT_VIEW;
  const { tab, sort } = stored as Record<string, unknown>;
  const tabs = WORKLIST_CONFIG.tabs.map((entry) => entry.id) as string[];
  const usableSort =
    typeof sort === "object" &&
    sort !== null &&
    (SORT_KEYS as readonly string[]).includes(
      String((sort as Record<string, unknown>).key),
    ) &&
    ["asc", "desc"].includes(
      String((sort as Record<string, unknown>).direction),
    );
  return {
    tab: tabs.includes(String(tab)) ? (tab as WorklistTab) : DEFAULT_VIEW.tab,
    sort: usableSort ? (sort as WorklistView["sort"]) : DEFAULT_VIEW.sort,
  };
};

/**
 * Formats a time as the status bar shows it.
 *
 * @param at - Milliseconds since epoch.
 * @returns `HH:MM` in the browser's time zone.
 */
export const clockTime = (at: number): string =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** Fetches the list. */
export function* getCasesSaga() {
  try {
    const answer: { cases: WorklistCase[] } = yield call(
      apiRequest<{ cases: WorklistCase[] }>,
      "/api/cases",
    );
    const at = Date.now();
    yield put(worklistActions.GET_CASES_SUCCESS({ cases: answer.cases, at }));
    yield put(
      statusActions.POST({
        source: "worklist",
        key: "worklistUpdated",
        params: { time: clockTime(at) },
        tone: "ok",
      }),
    );
  } catch (error) {
    yield put(worklistActions.GET_CASES_FAILURE(toRequestError(error)));
    if (error instanceof ApiRequestError && error.status === 401) {
      yield call(navigateTo, "/login");
      return;
    }
    logger.error("worklist load failed", {}, error);
    yield put(
      statusActions.POST({
        source: "worklist",
        key: "worklistFailed",
        tone: "error",
      }),
    );
  }
}

/** Fetches again on a timer and when the window regains focus. */
function* refreshSaga() {
  if (typeof window === "undefined") return;
  const focusChannel = eventChannel<true>((emit) => {
    const onFocus = () => emit(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  });
  yield fork(function* () {
    while (true) {
      yield take(focusChannel);
      yield put(worklistActions.GET_CASES());
    }
  });
  while (true) {
    yield delay(WORKLIST_CONFIG.refreshMs);
    yield put(worklistActions.GET_CASES());
  }
}

/** Starts the list. */
export function* startSaga() {
  if (isIndexedDbAvailable()) {
    try {
      const stored: unknown = yield call(readSetting, VIEW_SETTING_KEY);
      yield put(worklistActions.VIEW_READ(parseView(stored)));
    } catch (error) {
      logger.error("worklist view read failed", {}, error);
    }
  }
  yield put(worklistActions.GET_CASES());
  yield fork(refreshSaga);
}

/** Keeps the view on this computer. */
export function* writeViewSaga() {
  const { tab, sort } = yield select((state: RootState) => state.worklist.ui);
  if (!isIndexedDbAvailable()) return;
  try {
    yield call(writeSetting, VIEW_SETTING_KEY, { tab, sort });
  } catch (error) {
    logger.error("worklist view write failed", {}, error);
  }
}

/**
 * Moves the cursor over the visible rows.
 *
 * @param action - `worklist/MOVE_CURSOR`.
 */
export function* moveCursorSaga(
  action: ReturnType<typeof worklistActions.MOVE_CURSOR>,
) {
  const visible: WorklistCase[] = yield select(selectVisibleCases);
  if (!visible.length) return;
  const cursorId: string | null = yield select(selectWorklistCursorId);
  const at = visible.findIndex((item) => item.id === cursorId);
  const next =
    at < 0
      ? action.payload > 0
        ? 0
        : visible.length - 1
      : Math.min(visible.length - 1, Math.max(0, at + action.payload));
  yield put(worklistActions.SET_CURSOR(visible[next].id));
}

/**
 * Opens a case.
 *
 * @param action - `worklist/OPEN_CASE`.
 */
export function* openCaseSaga(
  action: ReturnType<typeof worklistActions.OPEN_CASE>,
) {
  const item: WorklistCase | undefined = yield select((state: RootState) =>
    state.worklist.data.cases.find((entry) => entry.id === action.payload),
  );
  yield put(caseActions.OPENED({ id: action.payload }));
  yield put(
    statusActions.POST({
      source: "worklist",
      key: "caseOpened",
      params: { name: item?.patientName ?? "" },
      tone: "ok",
    }),
  );
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const worklistEffects = () => [
  takeLatest(worklistActions.START.type, startSaga),
  takeLatest(worklistActions.GET_CASES.type, getCasesSaga),
  takeLatest(
    [worklistActions.SET_TAB.type, worklistActions.SORT_BY.type],
    writeViewSaga,
  ),
  takeEvery(worklistActions.MOVE_CURSOR.type, moveCursorSaga),
  takeEvery(worklistActions.OPEN_CASE.type, openCaseSaga),
  takeEvery(
    settingsActions.RESET_LOCAL.type,
    function* (action: ReturnType<typeof settingsActions.RESET_LOCAL>) {
      if (action.payload === "worklistView")
        yield put(worklistActions.VIEW_READ(DEFAULT_VIEW));
    },
  ),
];
