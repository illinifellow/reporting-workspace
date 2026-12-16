/**
 * @file The state sync sagas: hydrate the synced keys at start, keep the server's answers to
 * changes, settle conflicts between two computers, and forget the local drafts of signed cases.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import type { SagaIterator } from "redux-saga";
import { call, put, select, takeEvery } from "redux-saga/effects";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { DEFAULT_LOCALE, defineStrings, formatUiString } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { listRows, outboxActions } from "@/modules/outbox";
import { settingsActions } from "@/modules/settings/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import {
  changedAtKeyOf,
  historyKeyOf,
  queueStateChangeSaga,
  revisionKeyOf,
  STATE_PATH,
  STATE_WRITE_KIND,
} from "@/modules/statesync";
import { STATESYNC_CONFIG } from "@/modules/statesync/config";
import { stateSyncActions } from "@/modules/statesync/reducer";
import rawStrings from "@/modules/statesync/strings.yaml";
import {
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { worklistActions } from "@/modules/worklist/reducer";
import { parseView } from "@/modules/worklist/sagas";
import { workstationActions } from "@/modules/workstation/reducer";

/** One key as the server holds it. */
interface ServerEntry {
  key: string;
  value: unknown;
  revision: number;
  updatedAt: string;
}

/** One result of `POST /api/state/batch`. */
type StateResult =
  | { id: string; key: string; status: "applied"; revision: number }
  | {
      id: string;
      key: string;
      status: "stale";
      revision: number;
      value: unknown;
      updatedAt: string;
    };

const resolveStateSyncStrings = defineStrings<{
  keys: Record<string, string>;
  serverWon: string;
  localWon: string;
}>(rawStrings, "modules/statesync/strings.yaml");

/**
 * What makes the owning module read a key again after its value changed under it, by key.
 */
const REREAD: Readonly<Record<string, (value: unknown) => UnknownAction>> = {
  "settings.preferences": () => settingsActions.READ_PREFERENCES(),
  "workstation.shell": () => workstationActions.READ_SHELL(),
  "shortcuts.overrides": () => shortcutsActions.READ_OVERRIDES(),
  "worklist.view": (value) => worklistActions.VIEW_READ(parseView(value)),
};

/** @returns The keys a state change waits for in the journal. */
function* waitingKeysSaga(): SagaIterator<Set<string>> {
  const rows: { kind: string; supersedeKey: string | null }[] =
    yield call(listRows);
  return new Set(
    rows
      .filter((row) => row.kind === STATE_WRITE_KIND && row.supersedeKey)
      .map((row) => row.supersedeKey as string),
  );
}

/**
 * Takes the server's value of a key: stored here with its revision and time.
 *
 * @param entry - The key as the server holds it.
 */
function* adoptSaga(entry: Omit<ServerEntry, "key"> & { key: string }) {
  yield call(writeSetting, entry.key, entry.value);
  yield call(writeSetting, revisionKeyOf(entry.key), entry.revision);
  yield call(
    writeSetting,
    changedAtKeyOf(entry.key),
    Date.parse(entry.updatedAt) || 0,
  );
}

/**
 * Keeps a value a conflict set aside, newest first, at most `historySize`.
 *
 * @param key - The key.
 * @param value - The value set aside.
 * @param changedAt - When it was made (epoch ms).
 */
function* keepInHistorySaga(key: string, value: unknown, changedAt: number) {
  if (value === undefined || STATESYNC_CONFIG.historySize === 0) return;
  const stored: unknown = yield call(readSetting, historyKeyOf(key));
  const history = Array.isArray(stored) ? stored : [];
  yield call(
    writeSetting,
    historyKeyOf(key),
    [{ value, changedAt }, ...history].slice(0, STATESYNC_CONFIG.historySize),
  );
}

/**
 * Brings every synced key in line with the server before the modules read them:
 * - a change of the key waits in the journal: it goes out from its revision, nothing else;
 * - the server holds the key: its value is taken when this computer's revision differs or it has
 *   no value, so an empty browser never overwrites the server;
 * - only this computer holds it: it is sent up.
 * Without a connection the local values stand (`offline`).
 */
export function* hydrateSaga(): SagaIterator {
  yield put(stateSyncActions.HYDRATE());
  if (!isIndexedDbAvailable()) {
    yield put(stateSyncActions.HYDRATE_SUCCESS({ offline: false }));
    return;
  }
  try {
    const { entries }: { entries: ServerEntry[] } = yield call(
      apiRequest,
      STATE_PATH,
    );
    const server = new Map(entries.map((entry) => [entry.key, entry]));
    const waiting: Set<string> = yield call(waitingKeysSaga);
    for (const key of STATESYNC_CONFIG.keys) {
      if (waiting.has(key)) continue;
      const entry = server.get(key);
      const local: unknown = yield call(readSetting, key);
      if (entry) {
        const revision: unknown = yield call(readSetting, revisionKeyOf(key));
        if (revision !== entry.revision || local === undefined)
          yield call(adoptSaga, entry);
      } else if (local !== undefined)
        yield call(queueStateChangeSaga, key, local);
    }
    yield put(stateSyncActions.HYDRATE_SUCCESS({ offline: false }));
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 0) {
      yield put(stateSyncActions.HYDRATE_SUCCESS({ offline: true }));
      return;
    }
    logger.error("state hydrate failed", {}, error);
    yield put(stateSyncActions.HYDRATE_FAILURE(null));
  }
}

/**
 * Settles a change the server refused as stale: the newer of the two by time stands, the other is
 * kept in the key's history, and a notice says which.
 *
 * @param result - The stale answer, with the server's value and time.
 */
function* settleConflictSaga(
  result: Extract<StateResult, { status: "stale" }>,
): SagaIterator {
  const { key } = result;
  const localValue: unknown = yield call(readSetting, key);
  const localChangedAt: unknown = yield call(readSetting, changedAtKeyOf(key));
  const serverChangedAt = Date.parse(result.updatedAt) || 0;
  const localTime = typeof localChangedAt === "number" ? localChangedAt : 0;
  const strings = resolveStateSyncStrings(DEFAULT_LOCALE);
  const what = strings.keys[key] ?? key;
  if (serverChangedAt >= localTime) {
    yield call(keepInHistorySaga, key, localValue, localTime);
    yield call(adoptSaga, result);
    const reread = REREAD[key];
    if (reread) yield put(reread(result.value));
    yield put(
      noticesActions.SHOW({
        kind: "info",
        message: formatUiString(strings.serverWon, { what }),
      }),
    );
    return;
  }
  yield call(keepInHistorySaga, key, result.value, serverChangedAt);
  yield call(writeSetting, revisionKeyOf(key), result.revision);
  yield call(queueStateChangeSaga, key, localValue);
  yield put(
    noticesActions.SHOW({
      kind: "info",
      message: formatUiString(strings.localWon, { what }),
    }),
  );
}

/**
 * Keeps the server's answer to a state change: the new revision, or for a stale change the settled
 * conflict.
 *
 * @param action - `outbox/SENT`.
 */
export function* stateSentSaga(action: ReturnType<typeof outboxActions.SENT>) {
  if (action.payload.item.kind !== STATE_WRITE_KIND) return;
  const { results } = action.payload.result as { results: StateResult[] };
  try {
    for (const result of results)
      if (result.status === "stale") yield call(settleConflictSaga, result);
      else yield call(writeSetting, revisionKeyOf(result.key), result.revision);
  } catch (error) {
    logger.error("user state answer could not be kept", {}, error);
  }
}

/**
 * Forgets the local report drafts of cases the server reports signed: their text is final and on the
 * server, so a draft would only be stale. The open case's draft stays while it is open.
 *
 * @param ids - Cases reported signed.
 */
function* forgetSignedDraftsSaga(ids: string[]): SagaIterator {
  if (!ids.length || !isIndexedDbAvailable()) return;
  const openId: string | null = yield select(selectOpenCaseId);
  const closed = ids.filter((id) => id !== openId);
  if (!closed.length) return;
  try {
    const database = yield call(getWorkspaceDatabase);
    yield call(() => database.reportDrafts.bulkDelete(closed));
  } catch (error) {
    logger.error("signed case drafts could not be forgotten", {}, error);
  }
}

/**
 * @param action - A worklist answer or a case's state change.
 */
function* signedCasesSaga(
  action:
    | ReturnType<typeof worklistActions.GET_CASES_SUCCESS>
    | ReturnType<typeof worklistActions.GET_MORE_CASES_SUCCESS>
    | ReturnType<typeof worklistActions.CASE_STATE_CHANGED>,
) {
  const cases =
    "cases" in action.payload ? action.payload.cases : [action.payload];
  yield call(
    forgetSignedDraftsSaga,
    cases.filter((item) => item.status === "signed").map((item) => item.id),
  );
}

/** @returns The module's watchers. */
export const stateSyncEffects = () => [
  takeEvery(outboxActions.SENT.type, stateSentSaga),
  takeEvery(
    [
      worklistActions.GET_CASES_SUCCESS.type,
      worklistActions.GET_MORE_CASES_SUCCESS.type,
      worklistActions.CASE_STATE_CHANGED.type,
    ],
    signedCasesSaga,
  ),
];
