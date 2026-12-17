/**
 * Effects of the status bar: the activity registry follows the actions of the modules that run
 * something (`modules/status/activities.ts`), and `trackActivity` lets any saga show a run of its
 * own in the bar for as long as it lasts.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  call,
  put,
  select,
  takeEvery,
  takeLatest,
  type ForkEffect,
} from "redux-saga/effects";
import { reportActions } from "@/modules/report/reducer";
import { getSaga } from "@/modules/stats/sagas";
import { activityOpsOf } from "@/modules/status/activities";
import {
  statusActions,
  statusSlice,
  type StatusActivity,
  type StatusActivityStart,
  type StatusPost,
} from "@/modules/status/reducer";
import { selectActivities } from "@/modules/status/selectors";

/**
 * Applies the registry changes one action causes.
 *
 * @param action - Any dispatched action.
 */
function* followActivitySaga(action: UnknownAction) {
  // The registry's own actions start or end nothing.
  if (action.type.startsWith(`${statusSlice.name}/`)) return;
  const running: StatusActivity[] = yield select(selectActivities);
  const ops = activityOpsOf(action, running);
  for (const op of ops)
    yield put(
      op.op === "start"
        ? statusActions.START_ACTIVITY({ id: op.id, key: op.key })
        : statusActions.FINISH_ACTIVITY({
            id: op.id,
            all: op.all,
            handover: op.handover,
          }),
    );
}

/**
 * Runs a saga as an activity of the status bar: it shows from the start until the saga returns,
 * throws or is cancelled.
 *
 * @param start - The activity (its id, copy key, parameters and progress).
 * @param worker - The saga to run.
 * @param args - Its arguments.
 * @param handover - The message that takes the activity's place when the worker returns; none by
 *   default (the activity just leaves).
 * @returns What the worker returns; its error is rethrown.
 */
export function* trackActivity<Args extends unknown[], Result>(
  start: StatusActivityStart,
  worker: (...args: Args) => Generator<unknown, Result, unknown>,
  args: Args,
  handover?: StatusPost,
): Generator<unknown, Result, unknown> {
  yield put(statusActions.START_ACTIVITY(start));
  let succeeded = false;
  try {
    const result = (yield call(worker, ...args)) as Result;
    succeeded = true;
    return result;
  } finally {
    yield put(
      statusActions.FINISH_ACTIVITY({
        id: start.id,
        handover: succeeded ? handover : undefined,
      }),
    );
  }
}

/**
 * Reads today's pace again after a sign, so the bar's count of cases signed today and their median
 * read time follow the reader's work (a light read of today only).
 */
function* refreshTodaySaga() {
  yield call(getSaga, { kind: "pace", key: "today" });
}

/** @returns The status module's effects. */
export const statusEffects = (): ForkEffect[] => [
  takeEvery("*", followActivitySaga),
  takeLatest(reportActions.POST_SIGN_SUCCEEDED.type, refreshTodaySaga),
];
