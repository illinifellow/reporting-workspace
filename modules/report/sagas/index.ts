/**
 * Sagas of the report: load, autosave, the unsaved copy in IndexedDB, key images, editor commands.
 *
 * - load: `case/OPENED` → `GET /api/cases/{id}`; the unsaved text kept in IndexedDB for that case
 *   (same dataset epoch) is laid over the loaded version and saved at once; key images still in the
 *   outbox show from their kept bytes and are uploaded;
 * - autosave: changes settle for `changeDebounceMs` (a burst of typing becomes one save),
 *   saves run one after another, each a new version from `baseSeq`; key images queued for the case
 *   are uploaded first, since the server refuses a document naming an unknown image. A failure keeps
 *   the text, says why in the strip and the status bar, and is retried after `retryMs` or when the
 *   network returns; a 409 keeps the local text and stops saving until the conflict is resolved
 *   (`report/VERSION_CONFLICT` carries the server's latest version to the merge in `conflict.ts`);
 *   a 423 turns the report read-only;
 * - unsaved copy: written `draftWriteDebounceMs` after the last change, removed once saved;
 * - key images: `keyImage/CAPTURED` inserts the frame at the remembered caret or the drop position
 *   with its caption, queues its bytes and uploads them; a request unanswered for
 *   `CAPTURE_TIMEOUT_MS` fails;
 * - editor commands: `report/EDITOR_COMMAND { name }` runs on the registered editor;
 * - the single-editor lock (`tasklock.ts`), the merge and the choice after a 409 plus the notice
 *   to other tabs (`conflict.ts`), sign, hold and reopen (`sign.ts`).
 */
import { eventChannel, type Channel, type EventChannel } from "redux-saga";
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
  takeLatest,
  type ForkEffect,
} from "redux-saga/effects";
import { buildCaption } from "@/modules/caption";
import { caseActions } from "@/modules/case/reducer";
import { ApiRequestError } from "@/modules/http";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { isRemoteAction } from "@/modules/winsync/mirrored";
import { logger } from "@/modules/logger";
import { REPORT_CONFIG } from "@/modules/report/config";
import {
  conflictSaga,
  reportChannelSaga,
  resolveConflictSaga,
} from "@/modules/report/sagas/conflict";
import { reopenSaga, signSaga } from "@/modules/report/sagas/sign";
import { caseLockSaga } from "@/modules/report/sagas/tasklock";
import {
  forgetDrop,
  insertKeyImage,
  replaceDocument,
  runEditorCommand,
} from "@/modules/report/editor/bridge";
import {
  reportActions,
  type ConflictingVersion,
  type ReportState,
} from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import { selectReportEditBlock } from "@/modules/report/selectors";
import {
  deleteDraft,
  fetchCaseDetail,
  pendingKeyImages,
  postVersion,
  queueKeyImage,
  readCapturedPng,
  readDraft,
  uploadKeyImage,
  uploadMeta,
  writeDraft,
  type AppendVersionResponse,
  type CaseDetailResponse,
} from "@/modules/report/services";
import { toRequestError } from "@/modules/user/sagas";
import type { ReportDraftRow, KeyImageOutboxRow } from "@/modules/storage";
import type { RootState } from "@/store/state";

/** A capture request the viewer has not answered within this long fails. */
export const CAPTURE_TIMEOUT_MS = 15_000;

/**
 * Compares two documents by content.
 *
 * @param left - A document or `null`.
 * @param right - A document or `null`.
 * @returns Whether both serialize the same.
 */
export const sameDocument = (
  left: DocumentNode | null,
  right: DocumentNode | null,
): boolean => JSON.stringify(left) === JSON.stringify(right);

/** @returns The report slice. */
const selectReportState = (state: RootState): ReportState => state.report;

/**
 * Loads the open case's report and lays the unsaved local text over it.
 *
 * @param action - `case/OPENED`, or `report/RELOAD` (the same case again: the lock came back, another
 *   tab saved or signed); a reload keeps the editor on screen until the new text arrives.
 */
export function* loadReportSaga(
  action:
    | ReturnType<typeof caseActions.OPENED>
    | ReturnType<typeof reportActions.RELOAD>,
) {
  const reload = reportActions.RELOAD.match(action);
  const caseId = reload ? action.payload.caseId : action.payload.id;
  if (reload) {
    const openId: string | null = yield select(
      (state: RootState) => state.report.data.caseId,
    );
    if (openId !== caseId) return;
  }
  yield put(reportActions.GET_REPORT({ caseId, reload }));
  try {
    const detail: CaseDetailResponse = yield call(fetchCaseDetail, caseId);
    if (!detail.report) throw new Error(`Case ${caseId} has no report version`);
    let draft: ReportDraftRow | undefined;
    try {
      draft = yield call(readDraft, caseId);
    } catch (error) {
      logger.error("report draft read failed", { caseId }, error);
    }
    let unsavedDocument: DocumentNode | null = null;
    let seq = detail.report.seq;
    if (draft && draft.epoch !== detail.datasetEpoch)
      yield call(deleteDraft, caseId);
    else if (
      draft &&
      sameDocument(draft.document as DocumentNode, detail.report.document)
    )
      yield call(deleteDraft, caseId);
    else if (draft) {
      unsavedDocument = draft.document as DocumentNode;
      // Text that grew from an older version keeps its base: the save meets the newer version as
      // a conflict, and the local text is never overwritten.
      seq = draft.baseSeq;
    }
    yield put(
      reportActions.GET_REPORT_SUCCEEDED({
        caseId,
        caseStatus: detail.case.status,
        seq,
        kind: detail.report.kind,
        epoch: detail.datasetEpoch,
        document: detail.report.document,
        keyImageUrls: detail.keyImageUrls,
        unsavedDocument,
        holdUntil: detail.case.holdUntil,
        signedAt: detail.case.signedAt,
        clinicalHistory: detail.patient.clinicalHistory,
      }),
    );
    // Frames still waiting for their upload show from their kept bytes.
    const queued: KeyImageOutboxRow[] = yield call(pendingKeyImages, caseId);
    for (const row of queued)
      if (!detail.keyImageUrls[row.id])
        yield put(
          reportActions.KEY_IMAGE_URL_SET({
            id: row.id,
            url: URL.createObjectURL(row.bytes),
          }),
        );
    if (unsavedDocument || queued.length) yield put(reportActions.RETRY_SAVE());
  } catch (error) {
    logger.error("report load failed", { caseId }, error);
    yield put(
      reportActions.GET_REPORT_FAILED({ caseId, error: toRequestError(error) }),
    );
  }
}

/**
 * Uploads every key image queued for a case.
 *
 * @param caseId - Case.
 * @throws ApiRequestError of the first failed upload.
 */
export function* flushKeyImagesSaga(caseId: string) {
  const rows: KeyImageOutboxRow[] = yield call(pendingKeyImages, caseId);
  for (const row of rows) yield call(uploadKeyImage, row);
}

/**
 * Whether a write was refused because the dataset moved on (a demo reset).
 *
 * @param error - What the request threw.
 * @returns True for 409 DATASET_EPOCH_STALE.
 */
export const isEpochStale = (error: unknown): boolean =>
  error instanceof ApiRequestError &&
  (error.code as string | null) === "DATASET_EPOCH_STALE";

/**
 * Turns a failed save into its state: offline, conflict, locked, a stale dataset (the local text is
 * dropped and the report read again) or failed with a reason; schedules the retry when one makes
 * sense.
 *
 * @param caseId - Case.
 * @param error - What the save threw.
 */
function* failSaveSaga(caseId: string, error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.code === "REPORT_VERSION_CONFLICT") {
      const latest = (error.body as { error?: { latest?: ConflictingVersion } })
        ?.error?.latest;
      if (latest) {
        yield put(reportActions.VERSION_CONFLICT({ caseId, latest }));
        return;
      }
    }
    // The demo data was reset: this text belongs to a dataset that no longer exists.
    if (isEpochStale(error)) {
      yield call(deleteDraft, caseId);
      yield put(reportActions.RELOAD({ caseId }));
      return;
    }
    if (error.code === "REPORT_LOCKED") {
      yield put(reportActions.LOCKED({ caseId, caseStatus: "on_hold" }));
      return;
    }
  }
  const offline = error instanceof ApiRequestError && error.status === 0;
  // A key image the server does not know yet is still on its way up: the save comes back.
  const waitingForImage =
    error instanceof ApiRequestError && error.code === "UNKNOWN_KEY_IMAGE";
  const status = error instanceof ApiRequestError ? error.status : 0;
  const reason = offline
    ? "network"
    : status >= 500 || status === 429
      ? "server"
      : status >= 400 && !waitingForImage
        ? "rejected"
        : "unknown";
  if (!offline) logger.error("report save failed", { caseId, status }, error);
  yield put(
    reportActions.POST_VERSION_FAILED({
      caseId,
      error: toRequestError(error),
      save: offline ? "offline" : "failed",
      reason,
    }),
  );
  // A refused document (422) stays refused until it changes; everything else is tried again.
  if (reason !== "rejected") yield fork(retryLaterSaga, caseId);
}

/**
 * Tries a failed save again after `retryMs`, if it is still failed for the same case.
 *
 * @param caseId - Case.
 */
function* retryLaterSaga(caseId: string) {
  yield delay(REPORT_CONFIG.autosave.retryMs);
  const report: ReportState = yield select(selectReportState);
  if (
    report.data.caseId === caseId &&
    (report.ui.save === "failed" || report.ui.save === "offline")
  )
    yield put(reportActions.RETRY_SAVE());
}

/**
 * Saves the settled local text as a new version.
 *
 * @param options - `force`: save even though another tab took the case (its takeover flush).
 */
export function* saveSaga(options: { force?: boolean } = {}) {
  const report: ReportState = yield select(selectReportState);
  const { caseId, unsavedDocument, baseSeq, epoch, savedDocument } =
    report.data;
  if (!caseId || !unsavedDocument) return;
  if (report.ui.save === "conflict") return;
  // A tab that just lost the case to another tab still saves what it typed (`force`).
  const block: string | null = yield select(selectReportEditBlock);
  if (block && !(options.force && block === "reportOpenElsewhere")) return;
  if (sameDocument(unsavedDocument, savedDocument)) {
    yield put(reportActions.UNCHANGED({ caseId }));
    return;
  }
  yield put(reportActions.POST_VERSION());
  try {
    yield call(flushKeyImagesSaga, caseId);
    const saved: AppendVersionResponse = yield call(postVersion, caseId, {
      baseSeq,
      epoch,
      document: unsavedDocument,
    });
    const after: ReportState = yield select(selectReportState);
    yield put(
      reportActions.POST_VERSION_SUCCEEDED({
        caseId,
        seq: saved.version.seq,
        caseStatus: saved.status,
        document: unsavedDocument,
        stillDirty: after.data.unsavedDocument !== unsavedDocument,
        at: Date.now(),
      }),
    );
  } catch (error) {
    yield call(failSaveSaga, caseId, error);
  }
}

/**
 * The autosave loop: settle a burst of changes, then save; one save at a time.
 */
export function* autosaveSaga() {
  const channel: Channel<UnknownAction> = yield actionChannel([
    reportActions.CHANGED.type,
    reportActions.RETRY_SAVE.type,
  ]);
  while (true) {
    yield take(channel);
    while (true) {
      const { next } = yield race({
        next: take(channel),
        settled: delay(REPORT_CONFIG.autosave.changeDebounceMs),
      });
      if (!next) break;
    }
    yield call(saveSaga);
  }
}

/**
 * Keeps the unsaved text in IndexedDB: written after a change settles, removed once saved.
 *
 * @param action - `report/CHANGED` or `report/POST_VERSION_SUCCEEDED`.
 */
export function* draftSaga(
  action:
    | ReturnType<typeof reportActions.CHANGED>
    | ReturnType<typeof reportActions.POST_VERSION_SUCCEEDED>,
) {
  const { caseId } = action.payload;
  try {
    if (reportActions.CHANGED.match(action))
      yield delay(REPORT_CONFIG.autosave.draftWriteDebounceMs);
    const report: ReportState = yield select(selectReportState);
    if (report.data.caseId !== caseId) return;
    if (!report.data.unsavedDocument) {
      yield call(deleteDraft, caseId);
      return;
    }
    yield call(writeDraft, {
      caseId,
      baseSeq: report.data.baseSeq,
      epoch: report.data.epoch,
      document: report.data.unsavedDocument,
      updatedAt: Date.now(),
    });
  } catch (error) {
    logger.error("report draft write failed", { caseId }, error);
  }
}

/**
 * Inserts a captured frame and queues its upload.
 *
 * @param action - `keyImage/CAPTURED`.
 */
export function* capturedSaga(
  action: ReturnType<typeof keyImageActions.CAPTURED>,
) {
  const { requestId, target, image, meta } = action.payload;
  const state = (yield select((root: RootState) => root)) as RootState;
  // Every window hears a capture; the one showing the editor inserts it.
  if (!state.report.ui.mounted) return;
  const caseId = state.case.data.openId;
  const editBlock = selectReportEditBlock(state);
  const block =
    editBlock ??
    (target.kind === "caret" && !state.report.ui.hasCaret
      ? "placeCaretFirst"
      : null);
  if (!caseId || block) {
    if (target.kind === "drop") yield call(forgetDrop, requestId);
    yield put(
      reportActions.SET_STRIP({
        key: "captureRefused",
        tone: "error",
        params: { reasonKey: block ?? "noCase" },
      }),
    );
    return;
  }
  const id = uuidv7();
  yield put(reportActions.KEY_IMAGE_URL_SET({ id, url: image.blobUrl }));
  const inserted: boolean = yield call(insertKeyImage, {
    caseId,
    id,
    caption: buildCaption(meta),
    target,
    requestId,
  });
  if (!inserted) {
    yield put(reportActions.SET_STRIP({ key: "captureFailed", tone: "error" }));
    return;
  }
  try {
    const bytes: Blob = yield call(readCapturedPng, image.blobUrl);
    const row: KeyImageOutboxRow = {
      id,
      caseId,
      mime: "image/png",
      bytes,
      meta: uploadMeta(meta),
      createdAt: Date.now(),
    };
    yield call(queueKeyImage, row);
    yield fork(uploadNowSaga, row);
  } catch (error) {
    logger.error("key image queue failed", { caseId }, error);
    yield put(reportActions.SET_STRIP({ key: "uploadFailed", tone: "error" }));
  }
}

/**
 * Uploads a fresh capture at once (the next save would do it anyway).
 *
 * @param row - The outbox row.
 */
function* uploadNowSaga(row: KeyImageOutboxRow) {
  try {
    yield call(uploadKeyImage, row);
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.status === 0))
      logger.error("key image upload failed", { caseId: row.caseId }, error);
    yield put(
      reportActions.SET_STRIP({ key: "uploadFailed", tone: "default" }),
    );
  }
}

/**
 * Fails a capture request the viewer never answered.
 *
 * @param action - `keyImage/CAPTURE_REQUESTED`.
 */
export function* captureTimeoutSaga(
  action:
    | ReturnType<typeof keyImageActions.CAPTURE_REQUESTED>
    | ReturnType<typeof keyImageActions.CAPTURE_FORWARDED>,
) {
  // A request taken on from another window is timed by the window that asked.
  if (isRemoteAction(action)) return;
  const { requestId } = action.payload;
  const { settled } = yield race({
    settled: take(
      (candidate: { type: string; payload?: { requestId?: string } }) =>
        (candidate.type === keyImageActions.CAPTURED.type ||
          candidate.type === keyImageActions.CAPTURE_FAILED.type) &&
        candidate.payload?.requestId === requestId,
    ),
    timeout: delay(CAPTURE_TIMEOUT_MS),
  });
  if (!settled)
    yield put(
      keyImageActions.CAPTURE_FAILED({
        requestId,
        code: "TIMEOUT",
        debug: `No capture within ${CAPTURE_TIMEOUT_MS} ms`,
      }),
    );
}

/**
 * Tells the reader a capture failed and forgets its drop position.
 *
 * @param action - `keyImage/CAPTURE_FAILED`.
 */
export function* captureFailedSaga(
  action: ReturnType<typeof keyImageActions.CAPTURE_FAILED>,
) {
  yield call(forgetDrop, action.payload.requestId);
  const mounted: boolean = yield select(
    (state: RootState) => state.report.ui.mounted,
  );
  if (!mounted) return;
  logger.warn("key image capture failed", {
    code: action.payload.code,
    debug: action.payload.debug,
  });
  yield put(reportActions.SET_STRIP({ key: "captureFailed", tone: "error" }));
}

/**
 * Runs a named editor command.
 *
 * @param action - `report/EDITOR_COMMAND`.
 */
export function* editorCommandSaga(
  action: ReturnType<typeof reportActions.EDITOR_COMMAND>,
) {
  yield call(runEditorCommand, action.payload.name);
}

/**
 * @returns A channel emitting when the browser goes back online.
 */
const onlineChannel = (): EventChannel<true> =>
  eventChannel((emit) => {
    const onOnline = () => emit(true);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  });

/** Retries a waiting save the moment the network returns. */
export function* onlineSaga() {
  if (typeof window === "undefined") return;
  const channel: EventChannel<true> = yield call(onlineChannel);
  while (true) {
    yield take(channel);
    const report: ReportState = yield select(selectReportState);
    if (report.ui.save === "offline" || report.ui.save === "failed")
      yield put(reportActions.RETRY_SAVE());
  }
}

/**
 * Puts a server version that replaced the text into the editor.
 *
 * @param action - `report/REPLACED`.
 */
export function* replacedSaga(
  action: ReturnType<typeof reportActions.REPLACED>,
) {
  yield call(replaceDocument, action.payload.caseId, action.payload.document);
  yield call(deleteDraft, action.payload.caseId);
}

/** @returns The report watchers. */
export const reportEffects = (): ForkEffect[] => [
  takeLatest(
    [caseActions.OPENED.type, reportActions.RELOAD.type],
    loadReportSaga,
  ),
  takeEvery(caseActions.CLOSED.type, function* closeSaga() {
    yield put(reportActions.CLOSED());
  }),
  fork(autosaveSaga),
  takeLatest(
    [reportActions.CHANGED.type, reportActions.POST_VERSION_SUCCEEDED.type],
    draftSaga,
  ),
  takeEvery(keyImageActions.CAPTURED.type, capturedSaga),
  takeEvery(
    [
      keyImageActions.CAPTURE_REQUESTED.type,
      keyImageActions.CAPTURE_FORWARDED.type,
    ],
    captureTimeoutSaga,
  ),
  takeEvery(keyImageActions.CAPTURE_FAILED.type, captureFailedSaga),
  takeEvery(reportActions.EDITOR_COMMAND.type, editorCommandSaga),
  fork(onlineSaga),
  takeEvery(reportActions.EDITOR_MOUNTED.type, caseLockSaga),
  takeEvery(reportActions.REPLACED.type, replacedSaga),
  takeLatest(reportActions.VERSION_CONFLICT.type, conflictSaga),
  takeLatest(reportActions.RESOLVE_CONFLICT.type, resolveConflictSaga),
  fork(reportChannelSaga),
  takeLatest(reportActions.POST_SIGN_REQUESTED.type, signSaga),
  takeLatest(reportActions.POST_REOPEN_REQUESTED.type, reopenSaga),
];
