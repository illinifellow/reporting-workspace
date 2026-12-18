/**
 * Sagas of the report: load, autosave, the unsaved copy in IndexedDB, key images, editor commands.
 *
 * - load: `case/OPENED` → `GET /api/cases/{id}`; the unsaved text kept in IndexedDB for that case
 *   (same dataset epoch) is laid over the loaded version and saved at once; key images still in the
 *   outbox show from their kept bytes and are uploaded;
 * - autosave: changes settle for `changeDebounceMs` (a burst of typing becomes one save),
 *   saves run one after another, each a new version from `baseSeq` handed to the outbound journal
 *   (`modules/outbox`), which sends it after the case's key images (the server refuses a document
 *   naming an unknown image) and retries it while the network or the server is away. The journal's
 *   events settle the state (`sagas/outbox.ts`): a failure keeps the text and says why in the strip
 *   and the status bar; a 409 keeps the local text and stops saving until the conflict is resolved
 *   (`report/VERSION_CONFLICT` carries the server's latest version to the merge in `conflict.ts`);
 *   a 423 turns the report read-only;
 * - unsaved copy: written `draftWriteDebounceMs` after the last change, removed once saved;
 * - key images: `keyImage/CAPTURED` inserts the frame at the remembered caret, the drop position or,
 *   with no caret placed, after the `keyImageSection` section (else at the end), once per request,
 *   with its caption, keeps its bytes and hands the upload to the journal; a request unanswered for
 *   `CAPTURE_TIMEOUT_MS` fails;
 * - editor commands: `report/EDITOR_COMMAND { name }` runs on the registered editor;
 * - the single-editor lock (`tasklock.ts`), the merge and the choice after a 409 plus the notice
 *   to other tabs (`conflict.ts`), sign, hold and reopen (`sign.ts`), the journal's events
 *   (`outbox.ts`).
 */
import type { Channel } from "redux-saga";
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
import {
  appendWrite,
  discardRows,
  listRows,
  outboxActions,
  waitForWriteSaga,
  type WriteFate,
} from "@/modules/outbox";
import { buildCaption } from "@/modules/caption";
import { writeTextToClipboard } from "@/modules/clipboard";
import { caseActions } from "@/modules/case/reducer";
import { ApiRequestError } from "@/modules/http";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { isRemoteAction } from "@/modules/winsync/mirrored";
import { logger } from "@/modules/logger";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { noticesActions } from "@/modules/notices/reducer";
import { resolveReportStrings } from "@/modules/report/strings";
import { REPORT_CONFIG } from "@/modules/report/config";
import {
  conflictSaga,
  reportChannelSaga,
  resolveConflictSaga,
} from "@/modules/report/sagas/conflict";
import { plainTextOf } from "@/modules/report/merge";
import { checksPanelSaga } from "@/modules/report/sagas/checksPanel";
import {
  applyAllChecksSaga,
  dismissAllChecksSaga,
} from "@/modules/report/sagas/checksBulk";
import { reportOutboxEffects } from "@/modules/report/sagas/outbox";
import { reopenSaga, signSaga } from "@/modules/report/sagas/sign";
import { caseLockSaga } from "@/modules/report/sagas/tasklock";
import {
  forgetDrop,
  claimKeyImageRequest,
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
  KEY_IMAGE_PATH,
  keyImageWrite,
  pendingKeyImages,
  queueKeyImage,
  readCapturedPng,
  readDraft,
  REPORT_WRITE_KINDS,
  reportLane,
  uploadMeta,
  versionWrite,
  writeDraft,
  type CaseDetailResponse,
} from "@/modules/report/services";
import { toRequestError } from "@/modules/user/sagas";
import type {
  KeyImageOutboxRow,
  OutboxRow,
  ReportDraftRow,
} from "@/modules/storage";
import type { RootState } from "@/store/state";

/** A capture request the viewer has not answered within this long fails. */
export const CAPTURE_TIMEOUT_MS = REPORT_CONFIG.timings.captureTimeoutMs;

/** Strip reason (`strings.yaml` `reasons`) for each viewer capture failure code; others read generic. */
export const CAPTURE_FAILURE_REASONS: Readonly<Record<string, string>> = {
  NO_VIEWER: "captureNoViewer",
  NO_VIEWPORT: "captureNoViewer",
  NO_IMAGE: "captureNoImage",
  RENDER_FAILED: "captureRenderFailed",
  ENCODE_FAILED: "captureRenderFailed",
  TIMEOUT: "captureTimeout",
};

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
 * @param caseId - Case.
 * @returns A selector of what the reader knows the case by (its accession), or `null`.
 */
export const selectCaseSubject =
  (caseId: string) =>
  (state: RootState): string | null =>
    state.worklist.data.cases[caseId]?.accession ?? null;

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
    // A sign the server refused has nothing left to send and would hold the lane: it leaves.
    const refusedSigns: OutboxRow[] = yield call(
      discardRows,
      (row: OutboxRow) =>
        row.lane === reportLane(caseId) &&
        row.kind === REPORT_WRITE_KINDS.sign &&
        row.state === "failed",
    );
    if (refusedSigns.length) yield put(outboxActions.KICK());
    const journal: OutboxRow[] = yield call(listRows);
    const lane = journal.filter((row) => row.lane === reportLane(caseId));
    const signQueued = lane.some(
      (row) => row.kind === REPORT_WRITE_KINDS.sign && row.state !== "failed",
    );
    yield put(
      reportActions.GET_REPORT_SUCCEEDED({
        caseId,
        signQueued,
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
    // Frames still waiting for their upload show from their kept bytes; one the journal lost
    // (kept before the journal existed) is handed to it again.
    const queued: KeyImageOutboxRow[] = yield call(pendingKeyImages, caseId);
    const subject: string | null = yield select(selectCaseSubject(caseId));
    for (const row of queued) {
      if (!detail.keyImageUrls[row.id])
        yield put(
          reportActions.KEY_IMAGE_URL_SET({
            id: row.id,
            url: URL.createObjectURL(row.bytes),
          }),
        );
      if (!lane.some((write) => write.request.path === KEY_IMAGE_PATH + row.id))
        yield call(appendWrite, yield call(keyImageWrite, row, subject));
    }
    // A queued sign names the text waiting ahead of it in the journal (edits are locked since); saving
    // it again would put a newer version behind the sign, which the server then refuses as stale.
    if (unsavedDocument && !signQueued) yield put(reportActions.RETRY_SAVE());
    else if (queued.length) yield put(outboxActions.KICK());
  } catch (error) {
    logger.error("report load failed", { caseId }, error);
    yield put(
      reportActions.GET_REPORT_FAILED({ caseId, error: toRequestError(error) }),
    );
  }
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
 * dropped and the report read again) or failed with a reason. The journal retries what is worth
 * retrying.
 *
 * @param caseId - Case.
 * @param error - Why the save failed.
 */
export function* failSaveSaga(caseId: string, error: unknown) {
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
  // A key image the server does not know yet is still on its way up: the journal sends the save
  // again once it has arrived, so this is an expected retry, not a failure.
  if (error instanceof ApiRequestError && error.code === "UNKNOWN_KEY_IMAGE") {
    logger.info("report save waits for a key image upload", { caseId });
    return;
  }
  const offline = error instanceof ApiRequestError && error.status === 0;
  const status = error instanceof ApiRequestError ? error.status : 0;
  const reason = offline
    ? "network"
    : status >= 500 || status === 429
      ? "server"
      : status >= 400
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
}

/**
 * Waits until no version of the case is on its way to the server (the next one grows from it).
 *
 * @param caseId - Case.
 */
function* versionInFlightSaga(caseId: string) {
  for (;;) {
    const sending: boolean = yield select((state: RootState) =>
      state.outbox.data.items.some(
        (item) =>
          item.caseId === caseId &&
          item.kind === REPORT_WRITE_KINDS.version &&
          item.state === "sending",
      ),
    );
    if (!sending) return;
    yield take(outboxActions.LOADED.type);
  }
}

/**
 * Saves the settled local text as a new version.
 *
 * @param options - `force`: save even though another tab took the case (its takeover flush).
 */
export function* saveSaga(options: { force?: boolean } = {}) {
  const report: ReportState = yield select(selectReportState);
  const { caseId, unsavedDocument, savedDocument } = report.data;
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
    yield call(versionInFlightSaga, caseId);
    const current: ReportState = yield select(selectReportState);
    if (current.data.caseId !== caseId) return;
    const document = current.data.unsavedDocument ?? unsavedDocument;
    // A new text makes a sign or reopen the server refused moot: they leave the lane.
    yield call(
      discardRows,
      (row: OutboxRow) =>
        row.lane === reportLane(caseId) &&
        row.state === "failed" &&
        (row.kind === REPORT_WRITE_KINDS.sign ||
          row.kind === REPORT_WRITE_KINDS.reopen),
    );
    // The same text already waiting in the journal is not written again: a newer write of the
    // text joins the end of the lane and would go out after a sign queued behind the waiting one.
    const journal: OutboxRow[] = yield call(listRows);
    const waiting = journal.find(
      (row) =>
        row.lane === reportLane(caseId) &&
        row.kind === REPORT_WRITE_KINDS.version &&
        row.state !== "failed" &&
        sameDocument(
          (row.request.body as { document: DocumentNode }).document,
          document,
        ),
    );
    const subject: string | null = yield select(selectCaseSubject(caseId));
    const row: OutboxRow =
      waiting ??
      (yield call(
        appendWrite,
        versionWrite(caseId, subject, {
          baseSeq: current.data.baseSeq,
          epoch: current.data.epoch,
          document,
        }),
      ));
    yield put(outboxActions.KICK());
    const fate: WriteFate = yield call(waitForWriteSaga, row.id);
    if (fate === "held")
      yield put(
        reportActions.POST_VERSION_FAILED({
          caseId,
          error: null,
          save: "failed",
          reason: "held",
        }),
      );
  } catch (error) {
    logger.error("report save could not be queued", { caseId }, error);
    yield put(
      reportActions.POST_VERSION_FAILED({
        caseId,
        error: null,
        save: "failed",
        reason: "unknown",
      }),
    );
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
  const block = selectReportEditBlock(state);
  if (!caseId || block) {
    if (target.kind === "drop") yield call(forgetDrop, requestId);
    logger.warn("key image refused", {
      caseId,
      requestId,
      target: target.kind,
      reason: block ?? "noCase",
    });
    yield put(
      reportActions.SET_STRIP({
        key: "captureRefused",
        tone: "error",
        params: { reasonKey: block ?? "noCase" },
      }),
    );
    return;
  }
  const claimed: boolean = yield call(claimKeyImageRequest, requestId);
  if (!claimed) {
    logger.warn("key image request answered again", {
      caseId,
      requestId,
      target: target.kind,
    });
    return;
  }
  const id = uuidv7();
  yield put(reportActions.KEY_IMAGE_URL_SET({ id, url: image.blobUrl }));
  let inserted = false;
  try {
    inserted = yield call(insertKeyImage, {
      caseId,
      id,
      caption: buildCaption(meta),
      target,
      requestId,
      caretPlaced: state.report.ui.hasCaret,
    });
  } catch (error) {
    logger.error(
      "key image insert failed",
      { caseId, requestId, id, target: target.kind },
      error,
    );
  }
  if (!inserted) {
    logger.warn("key image not inserted", {
      caseId,
      requestId,
      id,
      target: target.kind,
      reason: "editorUnavailable",
    });
    yield put(
      reportActions.SET_STRIP({
        key: "captureRefused",
        tone: "error",
        params: { reasonKey: "editorUnavailable" },
      }),
    );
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
    const subject: string | null = yield select(selectCaseSubject(caseId));
    yield call(appendWrite, yield call(keyImageWrite, row, subject));
    yield put(outboxActions.KICK());
  } catch (error) {
    logger.error("key image queue failed", { caseId, requestId, id }, error);
    yield put(reportActions.SET_STRIP({ key: "uploadFailed", tone: "error" }));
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
  const caseId: string | null = yield select(
    (state: RootState) => state.case.data.openId,
  );
  const reasonKey = CAPTURE_FAILURE_REASONS[action.payload.code];
  logger.warn("key image capture failed", {
    caseId,
    requestId: action.payload.requestId,
    code: action.payload.code,
    debug: action.payload.debug,
  });
  yield put(
    reasonKey
      ? reportActions.SET_STRIP({
          key: "captureRefused",
          tone: "error",
          params: { reasonKey },
        })
      : reportActions.SET_STRIP({ key: "captureFailed", tone: "error" }),
  );
}

/**
 * Runs a named editor command. While a past version is on view the history saga runs it instead
 * (on that version taken as the new base, see `modules/history/sagas`).
 *
 * @param action - `report/EDITOR_COMMAND`.
 */
export function* editorCommandSaga(
  action: ReturnType<typeof reportActions.EDITOR_COMMAND>,
) {
  const viewingPast: boolean = yield select((state: RootState) =>
    Boolean(state.history.data.preview),
  );
  if (viewingPast) return;
  yield call(runEditorCommand, action.payload.name, action.payload.args);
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

/**
 * Copies the open report's text as the reader sees it (unsaved typing included) and tells the reader
 * whether it worked; a refused copy is logged with its reason.
 */
export function* copySaga() {
  const { toasts } = resolveReportStrings(DEFAULT_LOCALE);
  const { savedDocument, unsavedDocument } = yield select(
    (state: RootState) => state.report.data,
  );
  const document: DocumentNode | null = unsavedDocument ?? savedDocument;
  try {
    yield call(writeTextToClipboard, document ? plainTextOf(document) : "");
    yield put(noticesActions.SHOW({ kind: "success", message: toasts.copied }));
  } catch (error) {
    logger.warn("report: the text could not be copied", {}, error);
    yield put(
      noticesActions.SHOW({ kind: "error", message: toasts.copyFailed }),
    );
  }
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
  ...reportOutboxEffects(),
  takeEvery(reportActions.EDITOR_MOUNTED.type, caseLockSaga),
  takeEvery(reportActions.REPLACED.type, replacedSaga),
  takeLatest(reportActions.VERSION_CONFLICT.type, conflictSaga),
  takeLatest(reportActions.RESOLVE_CONFLICT.type, resolveConflictSaga),
  fork(reportChannelSaga),
  fork(checksPanelSaga),
  takeLatest(reportActions.APPLY_ALL_CHECKS.type, applyAllChecksSaga),
  takeLatest(reportActions.DISMISS_ALL_CHECKS.type, dismissAllChecksSaga),
  takeLatest(reportActions.POST_SIGN_REQUESTED.type, signSaga),
  takeLatest(reportActions.POST_REOPEN_REQUESTED.type, reopenSaga),
  takeLatest(reportActions.COPY_REQUESTED.type, copySaga),
];
