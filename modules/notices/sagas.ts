/**
 * @file The life of one notice: added, shown for a while (or until its key settles, or until hidden
 * when sticky; `longestMs` at the latest), faded, removed.
 */
import type { SagaIterator } from "redux-saga";
import { delay, put, race, take } from "redux-saga/effects";
import { NOTICES_CONFIG } from "@/modules/notices/config";
import { noticesActions } from "@/modules/notices/reducer";

/** Running number in notice ids. */
let lastNoticeNumber = 0;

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
  const settles = (action: { type: string; payload?: unknown }) =>
    key !== undefined &&
    noticesActions.SETTLE.match(action) &&
    action.payload.key === key;
  const hides = (action: { type: string; payload?: unknown }) =>
    noticesActions.HIDE.match(action) &&
    (!action.payload?.id || action.payload.id === id);
  if (notice.sticky || key !== undefined) {
    // Closed, settled or, at the latest, timed out: no notice stays forever.
    const { ending } = yield race({
      ending: take(
        (action: { type: string; payload?: unknown }) =>
          (notice.sticky && hides(action)) || settles(action),
      ),
      timeout: delay(NOTICES_CONFIG.longestMs),
    });
    if (!ending || !noticesActions.HIDE.match(ending))
      yield put(noticesActions.HIDE({ id }));
  } else {
    yield delay(NOTICES_CONFIG.shownMs);
    yield put(noticesActions.HIDE({ id }));
  }
  yield delay(NOTICES_CONFIG.fadeMs);
  yield put(noticesActions.REMOVE({ id }));
}
