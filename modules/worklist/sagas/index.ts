/**
 * Sagas of the worklist: start, read lists in batches, refresh, keep the view, move the cursor, open
 * a case.
 *
 * - start: read the kept view, read the list, then read it again every `refreshMs` and whenever the
 *   window regains focus;
 * - lists: `GET /api/cases` one batch (`pageSize`) at a time, by keyset cursor, for the open tab,
 *   search and sort. One list task runs at a time: a new view, search or refresh cancels the running
 *   one (its request is aborted); a request for the next batch is dropped while a task runs. A view
 *   whose list was loaded before shows at once; a search waits `searchDelayMs` after the last
 *   keystroke. A refresh reads the current list again as far as it was loaded. The status bar says
 *   "Worklist updated 14:31", or that it failed (a lapsed session waits for the sign-in cover);
 * - view: tab and sort are written to IndexedDB on change, and reset from Settings → Data;
 * - cursor: ↑ ↓ move over the visible rows; ↓ on the last loaded row loads the next batch first;
 * - open: `case/OPENED { id }` for every module that consumes the open case, and a status line; the
 *   first unread case is asked of the server, so it opens even when it is not loaded yet;
 * - holds: a timer set to the earliest `holdUntil` of the loaded cases ends those holds the moment
 *   they run out, so rows, tabs and counts change then rather than at the next refresh.
 */
import type { SagaIterator, Task } from "redux-saga";
import {
  call,
  cancel,
  cancelled,
  delay,
  fork,
  put,
  race,
  select,
  take,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { ApiRequestError, apiRequest } from "@/modules/http";
import { isCaseId, isMissingCaseStatus } from "@/modules/case/id";
import { requestLeave } from "@/modules/leave/hold";
import { type AbandonedWork, readAbandonedWork } from "@/modules/leave/work";
import { selectMissingCaseId } from "@/modules/case/selectors";
import { workstationActions } from "@/modules/workstation/reducer";
import { logger } from "@/modules/logger";
import { statusActions } from "@/modules/status/reducer";
import { isIndexedDbAvailable, readSetting } from "@/modules/storage";
import { toRequestError } from "@/modules/user/sagas";
import {
  SORT_KEYS,
  WORKLIST_CONFIG,
  type WorklistTab,
} from "@/modules/worklist/config";
import {
  listKey,
  normalizeQuery,
  worklistActions,
  type WorklistList,
  type WorklistSort,
  type WorklistView,
} from "@/modules/worklist/reducer";
import {
  selectCurrentList,
  selectHasMoreCases,
  selectVisibleCases,
  selectWorklistCursorId,
  selectWorklistEpoch,
  selectWorklistSort,
  tabStatuses,
} from "@/modules/worklist/selectors";
import type {
  CaseStatus,
  WorklistCase,
  WorklistPage,
} from "@/modules/worklist/types";
import type { RootState } from "@/store/state";
import { formatDateTime } from "@/modules/datetime";
import { writeSyncedSaga } from "@/modules/statesync";
import { pollSaga } from "@/modules/poll";

/** IndexedDB key of the kept view. */
export const VIEW_SETTING_KEY = "worklist.view";

/** The view of a first visit. */
export const DEFAULT_VIEW: WorklistView = {
  tab: WORKLIST_CONFIG.tabs[0].id,
  sort: WORKLIST_CONFIG.defaultSort,
  columns: {},
};

/**
 * Keeps what is usable of a stored view.
 *
 * @param stored - What IndexedDB returned.
 * @returns The view, with the default for anything unusable.
 */
export const parseView = (stored: unknown): WorklistView => {
  if (typeof stored !== "object" || stored === null) return DEFAULT_VIEW;
  const { tab, sort, columns } = stored as Record<string, unknown>;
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
    columns:
      typeof columns === "object" && columns !== null
        ? Object.fromEntries(
            Object.entries(columns).filter(
              ([column, visible]) =>
                (SORT_KEYS as readonly string[]).includes(column) &&
                typeof visible === "boolean",
            ),
          )
        : DEFAULT_VIEW.columns,
  };
};

/**
 * Formats a time as the status bar shows it.
 *
 * @param at - Milliseconds since epoch.
 * @returns `HH:MM` in the browser's time zone.
 */
export const clockTime = (at: number): string => formatDateTime(at, "clock");

/** What one request for a page asks. */
export interface CasesRequest {
  statuses: readonly CaseStatus[];
  /** Normalized search text; blank for none. */
  query: string;
  sort: WorklistSort;
  /** The previous page's `nextCursor`; `null` for the first page. */
  cursor: string | null;
  limit: number;
}

/**
 * Builds the URL of one page.
 *
 * @param request - See {@link CasesRequest}.
 * @returns `/api/cases?…` with every status as its own `status` parameter.
 */
export const casesPath = (request: CasesRequest): string => {
  const params = new URLSearchParams();
  for (const status of request.statuses) params.append("status", status);
  if (request.query) params.set("q", request.query);
  params.set("sort", request.sort.key);
  params.set("order", request.sort.direction);
  if (request.cursor) params.set("cursor", request.cursor);
  params.set("limit", String(request.limit));
  return `/api/cases?${params}`;
};

/**
 * Reads one page; a cancelled task aborts its request.
 *
 * @param request - See {@link CasesRequest}.
 * @returns The page.
 */
export function* fetchPageSaga(
  request: CasesRequest,
): SagaIterator<WorklistPage> {
  const controller = new AbortController();
  try {
    const page: WorklistPage = yield call(
      apiRequest<WorklistPage>,
      casesPath(request),
      { signal: controller.signal },
    );
    return page;
  } finally {
    if (yield cancelled()) controller.abort();
  }
}

/**
 * Says a failed read in the status bar.
 *
 * @param error - What the request threw.
 * @param message - Developer note for the log.
 */
function* readFailedSaga(error: unknown, message: string): SagaIterator {
  logger.error(message, {}, error);
  yield put(
    statusActions.POST({
      source: "worklist",
      key: "worklistFailed",
      tone: "error",
    }),
  );
}

/** The view, search and list a read is for. */
interface ReadTarget {
  key: string;
  tab: WorklistView["tab"];
  sort: WorklistSort;
  /** Normalized search text. */
  query: string;
  /** The list loaded for them, if any. */
  list: WorklistList | undefined;
}

/**
 * Takes what a read is for from the state when it starts.
 *
 * @param state - Root state.
 * @returns See {@link ReadTarget}.
 */
const readTarget = (state: RootState): ReadTarget => {
  const { tab, sort, query } = state.worklist.ui;
  const key = listKey({ tab, sort }, query);
  return {
    key,
    tab,
    sort,
    query: normalizeQuery(query),
    list: selectCurrentList(state),
  };
};

/**
 * Reads the current list from its start: one batch, or on a refresh as many batches as were loaded.
 *
 * @param refresh - True to read as far as the list was loaded and drop every other loaded list.
 */
export function* readListSaga(refresh: boolean): SagaIterator {
  const target: ReadTarget = yield select(readTarget);
  const wanted = refresh ? (target.list?.ids.length ?? 0) : 0;
  yield put(worklistActions.GET_CASES_STARTED());
  try {
    const cases: WorklistCase[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    let last: WorklistPage;
    do {
      last = yield call(fetchPageSaga, {
        statuses: tabStatuses(target.tab),
        query: target.query,
        sort: target.sort,
        cursor,
        limit: WORKLIST_CONFIG.pageSize,
      });
      for (const item of last.cases)
        if (!seen.has(item.id)) {
          seen.add(item.id);
          cases.push(item);
        }
      cursor = last.nextCursor;
    } while (cursor && cases.length < wanted);
    const at = Date.now();
    yield put(
      worklistActions.GET_CASES_SUCCESS({
        ...last,
        cases,
        key: target.key,
        query: target.query,
        refresh,
        at,
      }),
    );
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
    yield call(readFailedSaga, error, "worklist load failed");
  } finally {
    if (yield cancelled()) yield put(worklistActions.GET_CASES_CANCELLED());
  }
}

/** Reads the current list's next batch; a page from a new dataset reads the list again instead. */
export function* readMoreSaga(): SagaIterator {
  const target: ReadTarget = yield select(readTarget);
  const cursor = target.list?.nextCursor;
  if (!cursor) return;
  yield put(worklistActions.GET_MORE_CASES_STARTED());
  try {
    const page: WorklistPage = yield call(fetchPageSaga, {
      statuses: tabStatuses(target.tab),
      query: target.query,
      sort: target.sort,
      cursor,
      limit: WORKLIST_CONFIG.pageSize,
    });
    const epoch: number | null = yield select(selectWorklistEpoch);
    if (page.datasetEpoch !== epoch) {
      yield put(worklistActions.GET_MORE_CASES_CANCELLED());
      yield put(worklistActions.GET_CASES());
      return;
    }
    yield put(
      worklistActions.GET_MORE_CASES_SUCCESS({
        ...page,
        key: target.key,
        query: target.query,
      }),
    );
  } catch (error) {
    yield put(worklistActions.GET_MORE_CASES_FAILURE(toRequestError(error)));
    yield call(readFailedSaga, error, "worklist next batch failed");
  } finally {
    if (yield cancelled())
      yield put(worklistActions.GET_MORE_CASES_CANCELLED());
  }
}

/**
 * Shows the list of a new view or search: after the search delay for a search, then its first batch
 * unless it was loaded before.
 *
 * @param action - The view or search change.
 */
export function* showListSaga(action: { type: string }): SagaIterator {
  if (worklistActions.SET_QUERY.match(action))
    yield delay(WORKLIST_CONFIG.searchDelayMs);
  const list: WorklistList | undefined = yield select(selectCurrentList);
  if (!list) yield call(readListSaga, false);
}

/** Actions that start a list task. */
const LIST_TRIGGERS = [
  worklistActions.GET_CASES.type,
  worklistActions.GET_MORE_CASES.type,
  worklistActions.SET_TAB.type,
  worklistActions.SORT_BY.type,
  worklistActions.SET_QUERY.type,
  worklistActions.VIEW_READ.type,
];

/**
 * Runs one list task at a time: a refresh, view or search cancels the running task; a request for
 * the next batch is dropped while one runs.
 */
export function* listTasksSaga(): SagaIterator {
  let task: Task | undefined;
  while (true) {
    const action: { type: string } = yield take(LIST_TRIGGERS);
    const running = task?.isRunning() ?? false;
    if (worklistActions.GET_MORE_CASES.match(action) && running) continue;
    if (task && running) yield cancel(task);
    task = yield fork(
      worklistActions.GET_CASES.match(action)
        ? () => readListSaga(true)
        : worklistActions.GET_MORE_CASES.match(action)
          ? readMoreSaga
          : () => showListSaga(action),
    );
  }
}

/** Fetches again every `refreshMs` while the window is shown, and at once when it is shown again. */
function* refreshSaga() {
  yield call(
    pollSaga,
    () => worklistActions.GET_CASES(),
    WORKLIST_CONFIG.refreshMs,
  );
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

/** Keeps the view (tab, sort, chosen columns) and syncs it. */
export function* writeViewSaga() {
  const { tab, sort, columns } = yield select(
    (state: RootState) => state.worklist.ui,
  );
  if (!isIndexedDbAvailable()) return;
  try {
    yield call(writeSyncedSaga, VIEW_SETTING_KEY, { tab, sort, columns });
  } catch (error) {
    logger.error("worklist view write failed", {}, error);
  }
}

/** Actions that end a list task. */
const LIST_TASK_ENDS = [
  worklistActions.GET_CASES_SUCCESS.type,
  worklistActions.GET_CASES_FAILURE.type,
  worklistActions.GET_CASES_CANCELLED.type,
  worklistActions.GET_MORE_CASES_SUCCESS.type,
  worklistActions.GET_MORE_CASES_FAILURE.type,
  worklistActions.GET_MORE_CASES_CANCELLED.type,
];

/**
 * Moves the cursor over the visible rows; past the last loaded row it waits for the next batch.
 *
 * @param action - `worklist/MOVE_CURSOR`.
 */
export function* moveCursorSaga(
  action: ReturnType<typeof worklistActions.MOVE_CURSOR>,
): SagaIterator {
  let visible: WorklistCase[] = yield select(selectVisibleCases);
  const cursorId: string | null = yield select(selectWorklistCursorId);
  const atLast =
    visible.length > 0 && visible.at(-1)?.id === cursorId && action.payload > 0;
  const hasMore: boolean = yield select(selectHasMoreCases);
  if (atLast && hasMore) {
    yield put(worklistActions.GET_MORE_CASES());
    yield take(LIST_TASK_ENDS);
    visible = yield select(selectVisibleCases);
  }
  if (!visible.length) return;
  const at = visible.findIndex((item) => item.id === cursorId);
  const next =
    at < 0
      ? action.payload > 0
        ? 0
        : visible.length - 1
      : Math.min(visible.length - 1, Math.max(0, at + action.payload));
  yield put(worklistActions.SET_CURSOR(visible[next].id));
}

/** Actions after which the loaded cases' holds may differ. */
const HOLD_TRIGGERS = [
  worklistActions.GET_CASES_SUCCESS.type,
  worklistActions.GET_MORE_CASES_SUCCESS.type,
  worklistActions.CASE_RECEIVED.type,
  worklistActions.CASE_STATE_CHANGED.type,
];

/**
 * Ends holds as they run out: sleeps until the earliest `holdUntil` among the loaded cases on hold
 * (or until the loaded cases change), then ends every hold that has passed.
 */
export function* holdExpirySaga(): SagaIterator {
  while (true) {
    const cases: Record<string, WorklistCase> = yield select(
      (state: RootState) => state.worklist.data.cases,
    );
    const ends = Object.values(cases)
      .filter((item) => item.status === "on_hold" && item.holdUntil)
      .map((item) => ({ id: item.id, at: Date.parse(item.holdUntil ?? "") }));
    if (!ends.length) {
      yield take(HOLD_TRIGGERS);
      continue;
    }
    const next = Math.min(...ends.map(({ at }) => at));
    const { changed } = yield race({
      due: delay(Math.max(0, next - Date.now())),
      changed: take(HOLD_TRIGGERS),
    });
    if (changed) continue;
    const now = Date.now();
    yield put(
      worklistActions.HOLDS_ENDED(
        ends.filter(({ at }) => at <= now).map(({ id }) => id),
      ),
    );
  }
}

/**
 * A press on a case: opens it, or closes it back to the welcome when it is the open one.
 *
 * @param action - `worklist/TOGGLE_CASE` with the case id.
 */
export function* toggleCaseSaga(
  action: ReturnType<typeof worklistActions.TOGGLE_CASE>,
) {
  const openId: string | null = yield select(selectOpenCaseId);
  if (openId !== action.payload) {
    yield put(worklistActions.OPEN_CASE(action.payload));
    return;
  }
  const go: boolean = yield call(confirmLeaveSaga);
  if (go) yield put(caseActions.CLOSED());
}

/**
 * Asks the reader before the open case is switched or closed with work left behind
 * (`modules/leave/confirm`); passes at once when nothing would be left.
 *
 * @returns `true` when the move may run.
 */
export function* confirmLeaveSaga(): SagaIterator<boolean> {
  const work: AbandonedWork | null = yield select(readAbandonedWork);
  if (!work) return true;
  const go: boolean = yield call(requestLeave);
  return go;
}

/**
 * Checks that an id the worklist has not listed names a case of the reader's, once, before any
 * pane asks for it.
 *
 * @param id - The case id.
 * @returns `true` when the case is the reader's, or when the check failed for another reason (the
 *   panes then report that failure themselves); `false` when the id is malformed, or the server
 *   answers that the case is absent or someone else's.
 */
export function* checkCaseSaga(id: string): SagaIterator<boolean> {
  if (!isCaseId(id)) {
    logger.warn("case address is malformed", { caseId: id });
    return false;
  }
  try {
    yield call(apiRequest<unknown>, `/api/cases/${encodeURIComponent(id)}`);
    return true;
  } catch (error) {
    if (error instanceof ApiRequestError && isMissingCaseStatus(error.status)) {
      logger.warn("case address names no case of the reader's", {
        caseId: id,
        status: error.status,
      });
      return false;
    }
    return true;
  }
}

/**
 * Opens a case, asking first when the open one would be left with work behind
 * ({@link confirmLeaveSaga}). A case the worklist has listed opens at once; any other (an address typed, pasted
 * or bookmarked) is checked first, and one that is not the reader's is marked missing instead.
 *
 * @param action - `worklist/OPEN_CASE`.
 */
export function* openCaseSaga(
  action: ReturnType<typeof worklistActions.OPEN_CASE>,
): SagaIterator {
  const openId: string | null = yield select(selectOpenCaseId);
  if (openId && openId !== action.payload) {
    const go: boolean = yield call(confirmLeaveSaga);
    if (!go) return;
  }
  const item: WorklistCase | undefined = yield select(
    (state: RootState) => state.worklist.data.cases[action.payload],
  );
  if (!item) {
    const found: boolean = yield call(checkCaseSaga, action.payload);
    if (!found) {
      yield put(caseActions.MISSING({ id: action.payload }));
      return;
    }
  }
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

/** Leaves a missing case's address: clears it and brings the worklist back if it was closed. */
export function* backToListSaga(): SagaIterator {
  const missing: string | null = yield select(selectMissingCaseId);
  if (missing) yield put(caseActions.CLOSED());
  const closed: readonly string[] = yield select(
    (state: RootState) => state.workstation.data.closed,
  );
  if (closed.includes("worklist"))
    yield put(workstationActions.FOCUS_PANE("worklist"));
}

/** Opens the first unread case in the worklist's sort, asking the server so an unloaded one opens too. */
export function* openFirstUnreadSaga(): SagaIterator {
  const sort: WorklistSort = yield select(selectWorklistSort);
  try {
    const page: WorklistPage = yield call(fetchPageSaga, {
      statuses: ["unread"],
      query: "",
      sort,
      cursor: null,
      limit: 1,
    });
    const [first] = page.cases;
    if (!first) return;
    yield put(worklistActions.CASE_RECEIVED(first));
    yield put(worklistActions.OPEN_CASE(first.id));
  } catch (error) {
    yield call(readFailedSaga, error, "worklist first unread failed");
  }
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const worklistEffects = () => [
  takeLatest(worklistActions.START.type, startSaga),
  fork(listTasksSaga),
  takeLatest(
    [
      worklistActions.SET_TAB.type,
      worklistActions.SORT_BY.type,
      worklistActions.SET_COLUMN_VISIBLE.type,
    ],
    writeViewSaga,
  ),
  takeEvery(worklistActions.MOVE_CURSOR.type, moveCursorSaga),
  takeEvery(worklistActions.OPEN_CASE.type, openCaseSaga),
  takeEvery(worklistActions.BACK_TO_LIST.type, backToListSaga),
  takeEvery(worklistActions.TOGGLE_CASE.type, toggleCaseSaga),
  fork(holdExpirySaga),
  takeLatest(worklistActions.OPEN_FIRST_UNREAD.type, openFirstUnreadSaga),
];
