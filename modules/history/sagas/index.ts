/**
 * Sagas of the version history.
 *
 * - list: opening the History panel (and every new version while it is open) loads the newest page
 *   of `GET …/report/versions`; "Show older versions" loads the next. A server without the route
 *   (404) leaves the list empty, and the panel says the history is not available yet;
 * - view: picking a version loads it and the one before it (`GET …/versions/{seq}`), shown read-only
 *   with their difference;
 * - restore: waits for the pending save, then saves the picked document as a new `restore` version on
 *   top of the latest; the editor takes it;
 * - continue from a past version: an edit tried on the version on view is held and the reader asked
 *   (`EDIT_ATTEMPTED`); "Yes" makes that version, with the held edit on top, the live text, which the
 *   autosave saves as a new version through the outbound journal (offline and 409 included). A
 *   toolbar action on the version on view asks nothing: undo and redo take the version before and
 *   after it, Clear an empty document, any other action the version itself, then run on it.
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
import {
  applyHeldEdit,
  baseForCommand,
  EMPTY_DOCUMENT,
  runsOnBase,
} from "@/modules/history/adopt";
import { diffBaselineOf } from "@/modules/history/baseline";
import { HISTORY_CONFIG } from "@/modules/history/config";
import { historyActions, type HistoryState } from "@/modules/history/reducer";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { logger } from "@/modules/logger";
import { outboxActions } from "@/modules/outbox/reducer";
import { reportActions, type ReportState } from "@/modules/report/reducer";
import { flushSaga } from "@/modules/report/sagas/sign";
import {
  adoptDocument,
  editorSchema,
  setEditorDiffBaseline,
  previewSelection,
  runEditorCommand,
} from "@/modules/report/editor/bridge";
import type { DocumentNode } from "@/modules/report/schema";
import { selectReportEditable } from "@/modules/report/selectors";
import {
  fetchVersion,
  fetchVersionPage,
  postVersion,
  type AppendVersionResponse,
  type VersionPage,
  type VersionResponse,
} from "@/modules/report/services";
import { statusActions } from "@/modules/status/reducer";
import type { UserProfile } from "@/modules/user/reducer";
import { toRequestError } from "@/modules/user/sagas";
import { selectProfile } from "@/modules/user/selectors";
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

/**
 * @param action - Any action.
 * @returns `true` for the outbox's word that the connection is back.
 */
const isBackOnline = (action: { type: string; payload?: unknown }): boolean =>
  action.type === outboxActions.CONNECTION_CHANGED.type &&
  action.payload === "online";

/**
 * Measures the report's changes from the version before the reader's current editing sitting
 * ({@link diffBaselineOf}): a reload inside the sitting finds the same version again. The editor
 * takes it as its diff baseline; nothing changes when it is the loaded version itself. A report
 * opened without a connection is measured once the connection returns (a newer report load
 * cancels the wait).
 *
 * @param action - `report/GET_REPORT_SUCCEEDED`.
 */
export function* diffBaselineSaga(
  action: ReturnType<typeof reportActions.GET_REPORT_SUCCEEDED>,
) {
  const { caseId, seq } = action.payload;
  if (!navigator.onLine) yield take(isBackOnline);
  try {
    const page: VersionPage = yield call(fetchVersionPage, caseId);
    const profile: UserProfile | null = yield select(selectProfile);
    const anchor = diffBaselineOf(
      page.versions,
      profile?.id ?? null,
      HISTORY_CONFIG.sittingGapMinutes * 60_000,
      Date.now(),
    );
    if (!anchor || anchor.seq === seq) return;
    const version: VersionResponse = yield call(
      fetchVersion,
      caseId,
      anchor.seq,
    );
    // The pictures of key images removed since then are shown as ghosts, so their URLs come first.
    yield put(reportActions.KEY_IMAGE_URLS_SET(version.keyImageUrls));
    yield put(
      reportActions.DIFF_BASELINE_SET({ caseId, document: version.document }),
    );
    yield call(setEditorDiffBaseline, caseId, version.document);
  } catch (error) {
    logger.error("history: diff baseline failed", { caseId }, error);
  }
}

/** Reloads the list when the panel opens or a version lands while it is open. */
export function* refreshSaga() {
  const report: ReportState = yield select((state: RootState) => state.report);
  if (report.ui.panel !== "history" || !report.data.caseId) return;
  yield put(historyActions.GET_VERSIONS({ caseId: report.data.caseId }));
}

/**
 * Loads a version and the one before it, which its difference is drawn against.
 *
 * @param action - `history/SELECT`.
 */
export function* selectSaga(action: ReturnType<typeof historyActions.SELECT>) {
  const caseId: string | null = yield select(
    (state: RootState) => state.report.data.caseId,
  );
  if (!caseId) return;
  const { seq } = action.payload;
  const baseSeq = seq - 1;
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

/**
 * Makes a document the live text (a past version taken as the base) and says so in the status bar.
 *
 * @param document - The new live text.
 * @param createdAt - Time of the version it came from.
 * @param selection - Caret in `document`, or omitted.
 * @returns Whether the live editor took it.
 */
export function* takeAsBaseSaga(
  document: DocumentNode,
  createdAt: string,
  selection?: { anchor: number; head: number },
) {
  const caseId: string | null = yield select(
    (state: RootState) => state.report.data.caseId,
  );
  yield put(historyActions.CLOSE_PREVIEW());
  const taken: boolean = caseId
    ? yield call(adoptDocument, caseId, document, selection)
    : false;
  if (!taken) {
    logger.error("history: the live editor did not take the version", {
      caseId,
    });
    return false;
  }
  yield put(
    statusActions.POST({
      source: "report",
      key: "reportContinued",
      params: { time: formatDateTime(createdAt, "clock") },
      tone: "ok",
    }),
  );
  return true;
}

/** "Yes, continue from this version": the version on view plus the held edit becomes the live text. */
export function* editConfirmedSaga() {
  const history: HistoryState = yield select(
    (state: RootState) => state.history,
  );
  const { preview } = history.data;
  const held = history.ui.heldEdit;
  if (!preview || !held || held.seq !== preview.seq) {
    yield put(historyActions.EDIT_DECLINED());
    return;
  }
  const schema: ReturnType<typeof editorSchema> = yield call(editorSchema);
  let document = preview.document;
  try {
    if (schema) document = applyHeldEdit(schema, preview.document, held.steps);
  } catch (error) {
    // The version itself is still taken; only the keystroke is lost, and the log says so.
    logger.error(
      "history: the held edit did not apply",
      { seq: held.seq },
      error,
    );
  }
  yield call(
    takeAsBaseSaga,
    document,
    preview.createdAt,
    document === preview.document ? undefined : held.selection,
  );
}

/**
 * A toolbar or chord action while a past version is on view: the base it names becomes the live
 * text, then the action runs on it. Nothing is asked.
 *
 * @param action - `report/EDITOR_COMMAND`.
 */
export function* pastVersionCommandSaga(
  action: ReturnType<typeof reportActions.EDITOR_COMMAND>,
) {
  const state: RootState = yield select((root: RootState) => root);
  const { preview } = state.history.data;
  const { name, args } = action.payload;
  const { caseId } = state.report.data;
  // Selecting a phrase changes nothing; a read-only report takes nothing.
  if (!preview || !caseId || name === "text.select") return;
  if (!selectReportEditable(state)) return;
  const base = baseForCommand(name, preview.seq, state.report.data.baseSeq);
  let document: DocumentNode = preview.document;
  let createdAt = preview.createdAt;
  if (base.kind === "empty") document = EMPTY_DOCUMENT;
  if (base.kind === "version") {
    try {
      const version: VersionResponse = yield call(
        fetchVersion,
        caseId,
        base.seq,
      );
      yield put(reportActions.KEY_IMAGE_URLS_SET(version.keyImageUrls));
      document = version.document;
      createdAt = version.createdAt;
    } catch (error) {
      logger.error(
        "history: the version to step to failed",
        { caseId, seq: base.seq },
        error,
      );
      yield put(
        reportActions.SET_STRIP({
          key: "failed",
          tone: "error",
          params: { reasonKey: "network" },
        }),
      );
      return;
    }
  }
  const selection: ReturnType<typeof previewSelection> =
    base.kind === "shown" ? yield call(previewSelection) : null;
  const taken: boolean = yield call(
    takeAsBaseSaga,
    document,
    createdAt,
    selection ?? undefined,
  );
  if (taken && runsOnBase(name)) yield call(runEditorCommand, name, args);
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
  takeLatest(reportActions.GET_REPORT_SUCCEEDED.type, diffBaselineSaga),
  takeLatest(historyActions.RESTORE_REQUESTED.type, restoreSaga),
  takeLatest(historyActions.EDIT_CONFIRMED.type, editConfirmedSaga),
  takeEvery(reportActions.EDITOR_COMMAND.type, pastVersionCommandSaga),
  takeEvery([caseActions.OPENED.type, caseActions.CLOSED.type], function* () {
    yield put(historyActions.CLEARED());
  }),
];
