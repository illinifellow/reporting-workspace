/**
 * Sagas of the outbound journal: send it in order whenever the server may answer, keep the store's
 * copy current, tell the reader about outages and refusals.
 *
 * - drain loop: one pass at boot, on every `outbox/KICK`, on the browser's `online` event and on a
 *   timer while something waits: after a failed pass the timer grows from `retry.firstMs` by
 *   `retry.factor` up to `retry.maxMs` (or the server's `Retry-After`); while offline the timer only
 *   asks `probePath` and starts a pass once it answers. A pass runs under a Web Lock, so one tab of
 *   the browser sends at a time; writes a closed tab left `sending` go back to waiting first.
 * - store copy: the journal without bodies (`outbox/LOADED`) after every event of a pass and when
 *   another tab says on `channelName` that it changed the journal.
 * - notices: "You're offline…" stays from the first unanswered write (or an offline start) until the
 *   network returns and a pass empties the journal; then "Back online" says how many changes (and
 *   whether the signature) were sent, or that nothing was waiting; a refused write and a reset
 *   dataset get one notice each.
 * - "Retry all" turns failed writes back into waiting ones and starts a pass, a row's "Retry" does
 *   it for one; "Discard" removes one, "Discard all refused" every failed one; each removal is
 *   logged with what the write was.
 * - background writes (`backgroundKinds`) the server refused as invalid leave without a notice and
 *   with one error line (the logger carries it to error tracking); failed ones a pass meets from an
 *   older version leave the same way before it sends.
 */
import {
  buffers,
  eventChannel,
  type Channel,
  type EventChannel,
} from "redux-saga";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  actionChannel,
  call,
  delay,
  fork,
  put,
  race,
  select,
  take,
  takeEvery,
  type ForkEffect,
} from "redux-saga/effects";
import { ApiRequestError, apiRequest } from "@/modules/http";
import { DEFAULT_LOCALE, formatUiString } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";
import { isBackgroundKind, OUTBOX_CONFIG } from "@/modules/outbox/config";
import {
  drainJournal,
  type DrainEvent,
  type DrainOutcome,
  type DrainStore,
} from "@/modules/outbox/drain";
import {
  discardRows,
  dropEpoch,
  listRows,
  removeRow,
  rewindRows,
  toItem,
  updateRow,
} from "@/modules/outbox/journal";
import {
  outboxActions,
  type OutboxConnection,
  type OutboxFailure,
} from "@/modules/outbox/reducer";
import { resolveOutboxStrings } from "@/modules/outbox/strings";
import { isIndexedDbAvailable, type OutboxRow } from "@/modules/storage";
import { workstationActions } from "@/modules/workstation/reducer";
import type { RootState } from "@/store/state";

/** Key of the notice that stays while the client is offline. */
const OFFLINE_NOTICE_KEY = "outbox.offline";

/**
 * Sends one write.
 *
 * @param row - The write.
 * @returns The parsed answer.
 * @throws ApiRequestError for a non-2xx answer or no answer.
 */
export const sendRow = (row: OutboxRow): Promise<unknown> =>
  apiRequest(row.request.path, {
    method: row.request.method,
    body: row.request.body,
    idempotencyKey: row.request.idempotencyKey,
    epoch: row.epoch ?? undefined,
  });

/**
 * Runs a task while holding the browser-wide drain lock (where Web Locks exist).
 *
 * @param run - The task.
 * @returns What the task returns.
 */
export const withDrainLock = <TResult>(
  run: () => Promise<TResult>,
): Promise<TResult> =>
  typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request(OUTBOX_CONFIG.lockName, run)
    : run();

/** The journal in IndexedDB as a pass sees it. */
const JOURNAL_STORE: DrainStore = {
  list: () => listRows(),
  update: (seq, changes) => updateRow(seq, changes),
  remove: (seq) => removeRow(seq),
  dropEpoch: (epoch) => dropEpoch(epoch),
};

/**
 * @param row - A write.
 * @returns What a log line says of it: never its body.
 */
const fieldsOf = (
  row: Pick<OutboxRow, "kind" | "caseId" | "error"> & {
    seq?: number;
  },
) => ({
  seq: row.seq ?? null,
  kind: row.kind,
  caseId: row.caseId,
  status: row.error?.status ?? null,
  code: row.error?.code ?? null,
  requestId: row.error?.requestId ?? null,
});

/**
 * @param error - A failed request.
 * @returns The failure as an event carries it.
 */
const toFailure = (error: ApiRequestError): OutboxFailure => ({
  status: error.status,
  code: error.code,
  requestId: error.requestId,
  body: error.body,
});

/**
 * @param event - What a pass reported.
 * @returns The action telling the store.
 */
export const eventAction = (event: DrainEvent): UnknownAction => {
  switch (event.type) {
    case "sending":
      return outboxActions.SENDING({ item: toItem(event.row) });
    case "sent":
      return outboxActions.SENT({
        item: toItem(event.row),
        body: event.row.request.body,
        result: event.result ?? null,
      });
    case "refused":
      return outboxActions.REFUSED({
        item: toItem(event.row),
        error: toFailure(event.error),
      });
    case "retrying":
      return outboxActions.RETRYING({
        item: toItem(event.row),
        error: toFailure(event.error),
      });
    case "offline":
      return outboxActions.DEFERRED({ items: event.rows.map(toItem) });
    case "dropped":
      return outboxActions.DROPPED({ items: event.rows.map(toItem) });
    case "abandoned":
      return outboxActions.ABANDONED({
        item: toItem(event.row),
        error: toFailure(event.error),
      });
  }
};

/** The end of a pass as the channel emits it. */
interface PassEnd {
  type: "outbox/PASS_ENDED";
  outcome: DrainOutcome;
}

/**
 * Runs one pass under the lock, emitting its events as actions and its outcome last (buffered:
 * the saga stores each event before it takes the next).
 *
 * @returns The channel.
 */
const passChannel = (): EventChannel<UnknownAction | PassEnd> =>
  eventChannel((emit) => {
    withDrainLock(async () => {
      await rewindRows(["sending"]);
      const stale = await discardRows(
        (row) => row.state === "failed" && isBackgroundKind(row.kind),
      );
      stale.forEach((row) =>
        logger.warn("outbox: refused background write dropped", fieldsOf(row)),
      );
      return drainJournal(JOURNAL_STORE, sendRow, (event) =>
        emit(eventAction(event)),
      );
    })
      .catch((error: unknown): DrainOutcome => {
        logger.error("outbox pass failed", {}, error);
        return {
          offline: false,
          unauthorized: false,
          retry: true,
          retryAfterMs: null,
        };
      })
      .then((outcome) => emit({ type: "outbox/PASS_ENDED", outcome }));
    return () => undefined;
  }, buffers.expanding());

/** The cross-tab channel, or `null` where BroadcastChannel does not exist. */
let tabChannel: BroadcastChannel | null = null;

/** Tells the other tabs that the journal changed. */
const announceChange = (): void => tabChannel?.postMessage("changed");

/** Reads the journal into the store. */
export function* refreshSaga() {
  try {
    const rows: OutboxRow[] = yield call(listRows);
    yield put(outboxActions.LOADED(rows.map(toItem)));
  } catch (error) {
    logger.error("outbox read failed", {}, error);
  }
}

/**
 * Runs one pass.
 *
 * @returns How it ended.
 */
export function* passSaga() {
  yield put(outboxActions.DRAIN());
  const channel: EventChannel<UnknownAction | PassEnd> =
    yield call(passChannel);
  let outcome: DrainOutcome;
  for (;;) {
    const action: UnknownAction | PassEnd = yield take(channel);
    if (action.type === "outbox/PASS_ENDED") {
      outcome = (action as PassEnd).outcome;
      break;
    }
    yield put(action);
    yield call(refreshSaga);
  }
  channel.close();
  yield call(refreshSaga);
  yield call(announceChange);
  yield put(outboxActions.DRAINED({ offline: outcome.offline }));
  return outcome;
}

/**
 * Asks the server whether it answers.
 *
 * @returns True on any HTTP answer.
 */
export const probe = async (): Promise<boolean> => {
  try {
    await apiRequest(OUTBOX_CONFIG.probePath);
    return true;
  } catch (error) {
    return !(error instanceof ApiRequestError && error.status === 0);
  }
};

/**
 * The next wait after a failed pass.
 *
 * @param previousMs - The previous wait, `0` after a good pass.
 * @returns The wait in ms.
 */
export const nextBackoff = (previousMs: number): number =>
  previousMs
    ? Math.min(
        previousMs * OUTBOX_CONFIG.retry.factor,
        OUTBOX_CONFIG.retry.maxMs,
      )
    : OUTBOX_CONFIG.retry.firstMs;

/** Sends the journal whenever it may go. */
export function* drainLoopSaga() {
  const kicks: Channel<UnknownAction> = yield actionChannel(
    outboxActions.KICK.type,
    buffers.sliding(1),
  );
  let backoffMs = 0;
  for (;;) {
    const outcome: DrainOutcome = yield call(passSaga);
    const failed = outcome.offline || outcome.retry;
    backoffMs = failed ? nextBackoff(backoffMs) : 0;
    for (;;) {
      if (!failed) {
        yield take(kicks);
        break;
      }
      const { kick } = yield race({
        kick: take(kicks),
        timer: delay(Math.max(backoffMs, outcome.retryAfterMs ?? 0)),
      });
      if (kick) {
        backoffMs = 0;
        break;
      }
      if (!outcome.offline) break;
      const answers: boolean = yield call(probe);
      if (answers) {
        yield put(outboxActions.CONNECTION_CHANGED("online"));
        break;
      }
      backoffMs = nextBackoff(backoffMs);
    }
  }
}

/**
 * @returns A channel of the browser's connectivity events and of other tabs' journal changes.
 */
const pageChannel = (): EventChannel<OutboxConnection | "changed"> =>
  eventChannel((emit) => {
    const onOnline = () => emit("online");
    const onOffline = () => emit("offline");
    const onMessage = () => emit("changed");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    tabChannel?.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      tabChannel?.removeEventListener("message", onMessage);
    };
  });

/** Follows the browser's connectivity and the other tabs. */
export function* pageSaga() {
  const channel: EventChannel<OutboxConnection | "changed"> =
    yield call(pageChannel);
  for (;;) {
    const event: OutboxConnection | "changed" = yield take(channel);
    if (event === "changed") {
      yield call(refreshSaga);
      continue;
    }
    yield put(outboxActions.CONNECTION_CHANGED(event));
    if (event === "online") yield put(outboxActions.KICK());
  }
}

/** Sends every failed write again now. */
export function* retryAllSaga() {
  try {
    yield call(rewindRows, ["failed"]);
  } catch (error) {
    logger.error("outbox retry failed", {}, error);
  }
  yield call(refreshSaga);
  yield call(announceChange);
  yield put(outboxActions.KICK());
}

/**
 * Sends one refused write again now.
 *
 * @param action - `outbox/RETRY`.
 */
export function* retrySaga(action: ReturnType<typeof outboxActions.RETRY>) {
  try {
    yield call(updateRow, action.payload.seq, { state: "waiting" });
  } catch (error) {
    logger.error("outbox retry failed", { seq: action.payload.seq }, error);
  }
  yield call(refreshSaga);
  yield call(announceChange);
  yield put(outboxActions.KICK());
}

/**
 * Removes the writes the reader gave up on: one (`outbox/DISCARD`) or every refused one
 * (`outbox/DISCARD_REFUSED`), logging each.
 *
 * @param action - `outbox/DISCARD` or `outbox/DISCARD_REFUSED`.
 */
export function* discardSaga(
  action:
    | ReturnType<typeof outboxActions.DISCARD>
    | ReturnType<typeof outboxActions.DISCARD_REFUSED>,
) {
  const match = outboxActions.DISCARD.match(action)
    ? (row: OutboxRow) => row.seq === action.payload.seq
    : (row: OutboxRow) => row.state === "failed";
  try {
    const removed: OutboxRow[] = yield call(discardRows, match);
    removed.forEach((row) =>
      logger.warn("outbox: write discarded by the reader", fieldsOf(row)),
    );
  } catch (error) {
    logger.error("outbox discard failed", {}, error);
  }
  yield call(refreshSaga);
  yield call(announceChange);
  yield put(outboxActions.KICK());
}

/**
 * Logs a background write the server refused as invalid (no notice: the reader cannot act on it).
 *
 * @param action - `outbox/ABANDONED`.
 */
export function* abandonedSaga(
  action: ReturnType<typeof outboxActions.ABANDONED>,
) {
  const { item, error } = action.payload;
  yield call(
    [logger, logger.error],
    "outbox: background write refused by the server and dropped",
    fieldsOf({ ...item, error }),
  );
}

/** What happened during the current outage. */
interface Outage {
  sent: number;
  signed: boolean;
}

/** Tells the reader about outages, refusals and dropped writes. */
export function* noticesSaga() {
  const strings = resolveOutboxStrings(DEFAULT_LOCALE).toasts;
  let outage: Outage | null = null;
  for (;;) {
    const action: UnknownAction = yield take([
      outboxActions.CONNECTION_CHANGED.type,
      outboxActions.DEFERRED.type,
      outboxActions.SENT.type,
      outboxActions.REFUSED.type,
      outboxActions.DROPPED.type,
      outboxActions.DRAINED.type,
    ]);
    if (
      !outage &&
      (outboxActions.DEFERRED.match(action) ||
        (outboxActions.CONNECTION_CHANGED.match(action) &&
          action.payload === "offline"))
    ) {
      outage = { sent: 0, signed: false };
      yield put(
        noticesActions.SHOW({
          kind: "warning",
          message: strings.offline,
          key: OFFLINE_NOTICE_KEY,
          sticky: true,
        }),
      );
      continue;
    }
    if (outboxActions.SENT.match(action) && outage) {
      outage.sent += 1;
      if (action.payload.item.kind === OUTBOX_CONFIG.signatureKind)
        outage.signed = true;
      continue;
    }
    if (outboxActions.REFUSED.match(action)) {
      const { subject } = action.payload.item;
      yield put(
        noticesActions.SHOW({
          kind: "error",
          message: subject
            ? formatUiString(strings.refused, { subject })
            : strings.refusedNoSubject,
          button: {
            label: strings.openSync,
            action: workstationActions.SET_SYNC_OPEN(true),
          },
        }),
      );
      continue;
    }
    if (outboxActions.DROPPED.match(action) && action.payload.items.length) {
      yield put(
        noticesActions.SHOW({
          kind: "warning",
          message: formatUiString(strings.dropped, {
            count: action.payload.items.length,
          }),
        }),
      );
      continue;
    }
    if (!outage) continue;
    const connection: OutboxConnection = yield select(
      (state: RootState) => state.outbox.ui.connection,
    );
    const waiting: number = yield select(
      (state: RootState) =>
        state.outbox.data.items.filter((item) => item.state !== "failed")
          .length,
    );
    if (connection !== "online" || waiting > 0) continue;
    yield put(noticesActions.SETTLE({ key: OFFLINE_NOTICE_KEY }));
    yield put(
      noticesActions.SHOW({
        kind: "success",
        message: outage.sent
          ? formatUiString(
              outage.signed ? strings.backOnlineSigned : strings.backOnline,
              { count: outage.sent },
            )
          : strings.backOnlineNothingSent,
      }),
    );
    outage = null;
  }
}

/** Starts the journal: the store copy, the page listeners, the notices and the drain loop. */
export function* outboxSaga() {
  if (typeof window === "undefined" || !isIndexedDbAvailable()) return;
  tabChannel =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel(OUTBOX_CONFIG.channelName);
  if (!navigator.onLine) yield put(outboxActions.CONNECTION_CHANGED("offline"));
  yield fork(pageSaga);
  yield fork(noticesSaga);
  yield fork(drainLoopSaga);
}

/** @returns The journal's watchers. */
export const outboxEffects = (): ForkEffect[] => [
  fork(outboxSaga),
  takeEvery(outboxActions.RETRY_ALL.type, retryAllSaga),
  takeEvery(outboxActions.RETRY.type, retrySaga),
  takeEvery(
    [outboxActions.DISCARD.type, outboxActions.DISCARD_REFUSED.type],
    discardSaga,
  ),
  takeEvery(outboxActions.ABANDONED.type, abandonedSaga),
];
