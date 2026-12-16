/**
 * Sagas of the Stats screen.
 *
 * - load: opening Stats (the screen mounts), switching the sub-screen or the period, and a sign in this session while
 *   Stats is open read every answer the open sub-screen draws, all at once; answers already held
 *   for the same period stay on screen while they refresh. When all are in, the status bar says
 *   when; a failed one is logged, kept as that chart's error and announced once in the status bar.
 */
import {
  all,
  call,
  put,
  select,
  takeLatest,
  type ForkEffect,
} from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { reportActions } from "@/modules/report/reducer";
import { STATS_CONFIG } from "@/modules/stats/config";
import { statsActions, type StatsState } from "@/modules/stats/reducer";
import {
  fetchStats,
  type StatsData,
  type StatsKind,
} from "@/modules/stats/services";
import {
  localDate,
  sectionRequests,
  type KindRequest,
} from "@/modules/stats/transforms";
import { statusActions } from "@/modules/status/reducer";
import { toRequestError } from "@/modules/user/sagas";
import { clockTime } from "@/modules/worklist/sagas";
import type { RootState } from "@/store/state";

/**
 * Reads one answer.
 *
 * @param request - Kind and key.
 * @returns Whether it arrived.
 */
export function* getSaga({ kind, key }: KindRequest) {
  yield put(statsActions.GET({ kind, key }));
  try {
    const value: StatsData[StatsKind] = yield call(fetchStats, kind, key);
    yield put(
      statsActions.GET_SUCCEEDED({ kind, key, value } as Parameters<
        typeof statsActions.GET_SUCCEEDED
      >[0]),
    );
    return true;
  } catch (error) {
    logger.error("stats: read failed", { kind, key }, error);
    yield put(statsActions.GET_FAILED({ kind, error: toRequestError(error) }));
    return false;
  }
}

/** Reads everything the open sub-screen draws. */
export function* loadSaga() {
  const stats: StatsState = yield select((state: RootState) => state.stats);
  const requests = sectionRequests(
    stats.ui.section,
    stats.ui.section === "today" ? "today" : stats.ui.range,
    localDate(new Date()),
    STATS_CONFIG.typicalRange,
  );
  const results: boolean[] = yield all(
    requests.map((request) => call(getSaga, request)),
  );
  const at = Date.now();
  yield put(statsActions.LOADED(at));
  yield put(
    results.every(Boolean)
      ? statusActions.POST({
          source: "stats",
          key: "statsUpdated",
          params: { time: clockTime(at) },
          tone: "ok",
        })
      : statusActions.POST({
          source: "stats",
          key: "statsFailed",
          tone: "error",
        }),
  );
}

/** Reloads after a sign while Stats is open (a sign from a popped-out report window). */
export function* signedSaga() {
  const screen: string = yield select(
    (state: RootState) => state.workstation.ui.screen,
  );
  if (screen === "stats") yield put(statsActions.LOAD());
}

/** Watchers of the Stats module. */
export const statsEffects = (): ForkEffect[] => [
  takeLatest(statsActions.LOAD.type, loadSaga),
  takeLatest(
    [statsActions.OPEN_SECTION.type, statsActions.SET_RANGE.type],
    loadSaga,
  ),
  takeLatest(reportActions.POST_SIGN_SUCCEEDED.type, signedSaga),
];
