/**
 * Sagas of the version history.
 *
 * - list: opening the History panel (and every new version while it is open) loads the newest page
 *   of `GET …/report/versions`; "Show older versions" loads the next. A server without the route
 *   (404) leaves the list empty, and the panel says the history is not available yet;
 * - view: picking a version loads it and the one before it (`GET …/versions/{seq}`), shown read-only
 *   with their difference;
 * - restore: waits for the pending save, then saves the picked document as a new `restore` version on
 * *   top of the latest; the editor takes it.
 */
import {
  all,
  call,
  put,
  select,
  take,
  takeEvery,
  takeLatest,
  type ForkEffect,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { HISTORY_CONFIG } from "@/modules/history/config";
import { historyActions, type HistoryState } from "@/modules/history/reducer";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { logger } from "@/modules/logger";
import { reportActions, type ReportState } from "@/modules/report/reducer";
import { flushSaga } from "@/modules/report/sagas/sign";
import {
  fetchVersion,
  postVersion,
  type AppendVersionResponse,
  type VersionPage,
  type VersionResponse,
} from "@/modules/report/services";
import { statusActions } from "@/modules/status/reducer";
import { toRequestError } from "@/modules/user/sagas";
import type { RootState } from "@/store/state";
import { formatDateTime } from "@/modules/datetime";

/**
 * Loads a page of versions.
 *
 * @param action - `history/GET_VERSIONS`.
 */
export function* getVersionsSaga(
  action: ReturnType<typeof historyActions.GET_VERSIONS>,
) {
  const { caseId, more = false } = action.payload;
  const history: HistoryState = yield select(
    (state: RootState) => state.history,
  );
  const cursor = more ? history.data.nextCursor : null;
  try {
    const page: VersionPage = yield call(
      apiRequest<VersionPage>,
      `/api/cases/${caseId}/report/versions?limit=${HISTORY_CONFIG.pageSize}${
        cursor ? `&cursor=${cursor}` : ""
      }`,
    );
    yield put(
      historyActions.GET_VERSIONS_SUCCEEDED({
        caseId,
        versions: page.versions,
        nextCursor: page.nextCursor,
        more,
      }),
    );
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.status === 404))
      logger.error("history: versions failed", { caseId }, error);
    yield put(historyActions.GET_VERSIONS_FAILED(toRequestError(error)));
  }
}

/** Reloads the list when the panel opens or a version lands while it is open. */
export function* refreshSaga() {
  const report: ReportState = yield select((state: RootState) => state.report);
  if (report.ui.panel !== "history" || !report.data.caseId) return;
  yield put(historyActions.GET_VERSIONS({ caseId: report.data.caseId }));
}

/**
 * Loads a version and the one its difference is drawn against (`baseSeq`, else the one before it).
 *
 * @param action - `history/SELECT`.
 */
export function* selectSaga(action: ReturnType<typeof historyActions.SELECT>) {
  const caseId: string | null = yield select(
    (state: RootState) => state.report.data.caseId,
  );
  if (!caseId) return;
  const { seq, baseSeq = seq - 1 } = action.payload;
  try {
    const [version, previous]: [VersionResponse, VersionResponse | null] =
      yield all([
        call(fetchVersion, caseId, seq),
        baseSeq >= 1 ? call(fetchVersion, caseId, baseSeq) : null,
      ]);
    yield put(
      reportActions.KEY_IMAGE_URLS_SET({
        ...previous?.keyImageUrls,
        ...version.keyImageUrls,
      }),
    );
    yield put(
      historyActions.PREVIEW_LOADED({
        seq,
        createdAt: version.createdAt,
        document: version.document,
        previous: previous?.document ?? null,
        keyImageUrls: { ...previous?.keyImageUrls, ...version.keyImageUrls },
      }),
    );
  } catch (error) {
    logger.error("history: version failed", { caseId, seq }, error);
    yield put(historyActions.PREVIEW_FAILED(toRequestError(error)));
  }
}

/**
 * Restores the version the reader picked. Pressed while that version still loads, it waits for
 * the version to arrive, so the one restored is the one picked, never the one on view before.
 */
export function* restoreSaga() {
  while (
    (yield select(
      (state: RootState) => state.history.requests.preview === "pending",
    )) as boolean
  ) {
    yield take([
      historyActions.PREVIEW_LOADED.type,
      historyActions.PREVIEW_FAILED.type,
      historyActions.CLOSE_PREVIEW.type,
    ]);
  }
  const { history, report }: RootState = yield select(
    (state: RootState) => state,
  );
  const preview = history.data.preview;
  const { caseId } = report.data;
  if (!preview || preview.seq !== history.ui.selectedSeq || !caseId) return;
  yield put(historyActions.POST_RESTORE());
  const stop: string | null = yield call(flushSaga);
  if (stop) {
    yield put(historyActions.POST_RESTORE_FAILED(null));
    yield put(
      reportActions.SET_STRIP({
        key: "signBlocked",
        tone: "error",
        params: { reasonKey: stop },
      }),
    );
    return;
  }
  const saved: ReportState = yield select((state: RootState) => state.report);
  try {
    const answer: AppendVersionResponse = yield call(postVersion, caseId, {
      baseSeq: saved.data.baseSeq,
      epoch: saved.data.epoch,
      document: preview.document,
      kind: "restore",
    });
    yield put(historyActions.POST_RESTORE_SUCCEEDED());
    yield put(
      reportActions.REPLACED({
        caseId,
        seq: answer.version.seq,
        kind: "restore",
        document: preview.document,
        caseStatus: answer.status,
      }),
    );
    yield put(
      statusActions.POST({
        source: "report",
        key: "reportRestored",
        params: {
          time: formatDateTime(preview.createdAt, "clock"),
        },
        tone: "ok",
      }),
    );
  } catch (error) {
    logger.error("history: restore failed", { caseId }, error);
    yield put(historyActions.POST_RESTORE_FAILED(toRequestError(error)));
    yield put(
      reportActions.SET_STRIP({
        key: "failed",
        tone: "error",
        params: { reasonKey: "network" },
      }),
    );
  }
}

/** @returns The history watchers. */
export const historyEffects = (): ForkEffect[] => [
  takeLatest(historyActions.GET_VERSIONS.type, getVersionsSaga),
  takeLatest(
    [
      reportActions.TOGGLE_PANEL.type,
      reportActions.SET_PANEL.type,
      reportActions.POST_VERSION_SUCCEEDED.type,
      reportActions.REPLACED.type,
      reportActions.POST_SIGN_SUCCEEDED.type,
      reportActions.POST_REOPEN_SUCCEEDED.type,
    ],
    refreshSaga,
  ),
  takeLatest(historyActions.SELECT.type, selectSaga),
  takeLatest(historyActions.RESTORE_REQUESTED.type, restoreSaga),
  takeEvery([caseActions.OPENED.type, caseActions.CLOSED.type], function* () {
    yield put(historyActions.CLEARED());
  }),
];
