/**
 * @file The state sync sagas: hydrate the synced keys at start, keep the server's answers to
 * changes, settle conflicts between two computers, and forget the local drafts of signed cases.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { eventChannel, type EventChannel, type SagaIterator } from "redux-saga";
import {
  call,
  delay,
  fork,
  put,
  race,
  select,
  take,
  takeEvery,
} from "redux-saga/effects";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { DEFAULT_LOCALE, defineStrings, formatUiString } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { listRows, outboxActions } from "@/modules/outbox";
import { settingsActions } from "@/modules/settings/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import {
  baseKeyOf,
  changedAtKeyOf,
  historyKeyOf,
  queueStateChangeSaga,
  revisionKeyOf,
  STATE_PATH,
  STATE_WRITE_KIND,
} from "@/modules/statesync";
import { STATESYNC_CONFIG } from "@/modules/statesync/config";
import { mergeFields, sameValue } from "@/modules/statesync/merge";
import { stateSyncActions } from "@/modules/statesync/reducer";
import rawStrings from "@/modules/statesync/strings.yaml";
import {
  deleteSettings,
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
  merged: string;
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

/**
 * Tells the module owning a key that its value changed under it: the owner's re-read, and
 * `statesync/KEY_CHANGED` for any module that follows the key generically.
 *
 * @param key - A synced key.
 * @param value - Its value now (`undefined` once forgotten).
 */
function* announceSaga(key: string, value: unknown) {
  const reread = REREAD[key];
  if (reread) yield put(reread(value));
  yield put(stateSyncActions.KEY_CHANGED({ key, value }));
}

/**
 * The server revision of each key this window last showed its modules, so a pull tells a window
 * whose modules still show an older value even when another window of this browser already stored
 * the newer one.
 */
const shownRevisions = new Map<string, number>();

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
  yield call(writeSetting, baseKeyOf(entry.key), entry.value);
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
 * Brings every synced key in line with the server, by one rule at start and on every later pull:
 * - a change of the key waits in the journal: it goes out from its revision, nothing else;
 * - the server holds the key: its value is taken when this computer's revision differs or it has
 *   no value, so an empty browser never overwrites the server;
 * - the server does not hold a key this computer took from it before (it has a revision): the
 *   server's settings were reset, so the key is forgotten here instead of being sent back up;
 * - only this computer holds it and it never reached the server: it is sent up.
 *
 * @param announce - Whether each key that changed is announced to its module (later pulls; at
 *   start the modules read after hydration anyway).
 * @returns The keys that changed here.
 */
export function* reconcileSaga(announce: boolean): SagaIterator<string[]> {
  const { entries }: { entries: ServerEntry[] } = yield call(
    apiRequest,
    STATE_PATH,
  );
  const server = new Map(entries.map((entry) => [entry.key, entry]));
  const waiting: Set<string> = yield call(waitingKeysSaga);
  const changed: string[] = [];
  for (const key of STATESYNC_CONFIG.keys) {
    if (waiting.has(key)) continue;
    const entry = server.get(key);
    const local: unknown = yield call(readSetting, key);
    const revision: unknown = yield call(readSetting, revisionKeyOf(key));
    if (entry) {
      const shown = shownRevisions.get(key);
      shownRevisions.set(key, entry.revision);
      if (revision === entry.revision && local !== undefined) {
        if (announce && shown !== entry.revision) changed.push(key);
        continue;
      }
      yield call(adoptSaga, entry);
      if (!sameValue(local, entry.value)) changed.push(key);
    } else if (typeof revision === "number" && revision > 0) {
      yield call(deleteSettings, [
        key,
        revisionKeyOf(key),
        changedAtKeyOf(key),
        baseKeyOf(key),
      ]);
      if (local !== undefined) changed.push(key);
    } else if (local !== undefined)
      yield call(queueStateChangeSaga, key, local);
  }
  if (announce)
    for (const key of changed) {
      const value: unknown = yield call(readSetting, key);
      yield call(announceSaga, key, value);
    }
  return changed;
}

/**
 * Brings every synced key in line with the server before the modules read them
 * ({@link reconcileSaga}). Without a connection the local values stand (`offline`).
 */
export function* hydrateSaga(): SagaIterator {
  yield put(stateSyncActions.HYDRATE());
  if (!isIndexedDbAvailable()) {
    yield put(stateSyncActions.HYDRATE_SUCCESS({ offline: false }));
    return;
  }
  try {
    yield call(reconcileSaga, false);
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
 * Reads the server's keys again while the app runs, so a change made on another computer (or a
 * settings reset) shows here without a reload. Failures leave the local values standing.
 *
 * @returns `false` when the server answered with an error (worth trying again); `true` when the read
 *   ran, was not due (no IndexedDB, not hydrated yet) or found no connection (the `online` event
 *   brings the next one).
 */
export function* pullSaga(): SagaIterator<boolean> {
  if (!isIndexedDbAvailable()) return true;
  const hydrated: boolean = yield select(
    (state: { statesync?: { data: { hydrated: boolean } } }) =>
      state.statesync?.data.hydrated ?? false,
  );
  if (!hydrated) return true;
  try {
    yield call(reconcileSaga, true);
    return true;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 0) return true;
    logger.error("state pull failed", {}, error);
    return false;
  }
}

/** @returns A channel of the moments the keys are read again: focus, visible page, network back. */
const pullTriggers = (): EventChannel<true> =>
  eventChannel((emit) => {
    const onTrigger = () => emit(true);
    const onVisibility = () => {
      if (document.visibilityState === "visible") emit(true);
    };
    window.addEventListener("focus", onTrigger);
    window.addEventListener("online", onTrigger);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onTrigger);
      window.removeEventListener("online", onTrigger);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  });

/**
 * Pulls on every trigger, at most once per `pullIntervalMs`, one pull at a time. A pull the server
 * failed is tried again after `pullIntervalMs` (or at the next trigger, if sooner), up to
 * `pullRetries` times, so a change made elsewhere is not missed until the next focus.
 */
export function* pullLoopSaga(): SagaIterator {
  if (typeof window === "undefined") return;
  const channel: EventChannel<true> = yield call(pullTriggers);
  let lastPullAt = 0;
  try {
    while (true) {
      yield take(channel);
      if (Date.now() - lastPullAt < STATESYNC_CONFIG.pullIntervalMs) continue;
      for (let attempt = 0; ; attempt += 1) {
        lastPullAt = Date.now();
        const pulled: boolean = yield call(pullSaga);
        if (pulled || attempt >= STATESYNC_CONFIG.pullRetries) break;
        yield race({
          trigger: take(channel),
          wait: delay(STATESYNC_CONFIG.pullIntervalMs),
        });
      }
    }
  } finally {
    channel.close();
  }
}

/**
 * Settles a change the server refused as stale: the key is merged field by field against the server
 * value this computer last held ({@link mergeFields}); the merge is stored here, sent from the
 * server's revision when it differs from the server's value, the losing value of a field changed on
 * both computers is kept in the key's history, and a notice says what happened.
 *
 * @param result - The stale answer, with the server's value and time.
 */
export function* settleConflictSaga(
  result: Extract<StateResult, { status: "stale" }>,
): SagaIterator {
  const { key } = result;
  const localValue: unknown = yield call(readSetting, key);
  const localChangedAt: unknown = yield call(readSetting, changedAtKeyOf(key));
  const base: unknown = yield call(readSetting, baseKeyOf(key));
  const serverChangedAt = Date.parse(result.updatedAt) || 0;
  const localTime = typeof localChangedAt === "number" ? localChangedAt : 0;
  const merge = mergeFields(
    base,
    localValue,
    result.value,
    localTime,
    serverChangedAt,
  );
  if (merge.ourLoss) yield call(keepInHistorySaga, key, localValue, localTime);
  if (merge.theirLoss)
    yield call(keepInHistorySaga, key, result.value, serverChangedAt);
  yield call(writeSetting, key, merge.value);
  yield call(writeSetting, revisionKeyOf(key), result.revision);
  yield call(writeSetting, baseKeyOf(key), result.value);
  shownRevisions.set(key, result.revision);
  if (!sameValue(merge.value, result.value))
    yield call(queueStateChangeSaga, key, merge.value);
  else
    yield call(
      writeSetting,
      changedAtKeyOf(key),
      Math.max(localTime, serverChangedAt),
    );
  if (!sameValue(merge.value, localValue))
    yield call(announceSaga, key, merge.value);
  const strings = resolveStateSyncStrings(DEFAULT_LOCALE);
  const what = strings.keys[key] ?? key;
  const message = merge.ourLoss
    ? strings.serverWon
    : merge.theirLoss
      ? strings.localWon
      : strings.merged;
  yield put(
    noticesActions.SHOW({
      kind: "info",
      message: formatUiString(message, { what }),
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
  const { changes } = action.payload.body as {
    changes: { id: string; value: unknown }[];
  };
  const sent = new Map(changes.map((change) => [change.id, change.value]));
  try {
    for (const result of results)
      if (result.status === "stale") yield call(settleConflictSaga, result);
      else {
        shownRevisions.set(result.key, result.revision);
        yield call(writeSetting, revisionKeyOf(result.key), result.revision);
        if (sent.has(result.id))
          yield call(writeSetting, baseKeyOf(result.key), sent.get(result.id));
      }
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
  fork(pullLoopSaga),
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
