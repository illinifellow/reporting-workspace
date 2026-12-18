/**
 * @file The life of one notice: added, shown for a while (or until its key settles, or until hidden
 * when sticky or closed), faded, removed. The countdown stands still while the pointer is over the
 * notice; a notice with a button counts twice as long; no notice outlives `longestMs` of countdown.
 */
import type { SagaIterator } from "redux-saga";
import { call, delay, put, race, take } from "redux-saga/effects";
import { NOTICES_CONFIG } from "@/modules/notices/config";
import { noticesActions } from "@/modules/notices/reducer";

/** Running number in notice ids. */
let lastNoticeNumber = 0;

/** A dispatched action as a saga `take` sees it. */
type AnyAction = { type: string; payload?: unknown };

/**
 * Counts `ms` down for one notice, standing still from its `PAUSE` until its `RESUME`.
 *
 * @param id - The notice.
 * @param ms - The countdown, in milliseconds.
 * @returns The saga; it ends when the countdown reaches zero.
 */
export function* countDown(id: string, ms: number): SagaIterator {
  let remaining = ms;
  const isOwn =
    (creator: typeof noticesActions.PAUSE | typeof noticesActions.RESUME) =>
    (action: AnyAction) =>
      creator.match(action) && action.payload.id === id;
  while (remaining > 0) {
    const startedAt = Date.now();
    const { paused } = yield race({
      elapsed: delay(remaining),
      paused: take(isOwn(noticesActions.PAUSE)),
    });
    if (!paused) return;
    remaining -= Date.now() - startedAt;
    yield take(isOwn(noticesActions.RESUME));
  }
}

/**
 * Runs one notice from post to removal.
 *
 * @param action - `notices/SHOW`; a post without kind or message is ignored.
 * @returns The saga.
 */
export function* runNotice({
  payload,
}: ReturnType<typeof noticesActions.SHOW>): SagaIterator {
  const { key, ...notice } = payload;
  if (!notice.kind || !notice.message) return;
  const id = `notice-${Date.now()}-${(lastNoticeNumber += 1)}`;
  yield put(noticesActions.ADD({ ...notice, id, shown: true }));
  const settles = (action: AnyAction) =>
    key !== undefined &&
    noticesActions.SETTLE.match(action) &&
    action.payload.key === key;
  const hides = (action: AnyAction) =>
    noticesActions.HIDE.match(action) &&
    (!action.payload?.id || action.payload.id === id);
  const waits = notice.sticky || key !== undefined;
  const ms = waits
    ? NOTICES_CONFIG.longestMs
    : Math.min(
        NOTICES_CONFIG.shownMs * (notice.button ? 2 : 1),
        NOTICES_CONFIG.longestMs,
      );
  // Closed, settled or timed out: no notice stays forever.
  const { ending } = yield race({
    ending: take((action: AnyAction) => hides(action) || settles(action)),
    timeout: call(countDown, id, ms),
  });
  if (!ending || !noticesActions.HIDE.match(ending))
    yield put(noticesActions.HIDE({ id }));
  yield delay(NOTICES_CONFIG.fadeMs);
  yield put(noticesActions.REMOVE({ id }));
}
