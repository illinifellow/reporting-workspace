/**
 * The report's side of the outbound journal: settles the report's state from what happened to its
 * writes, whether the reader waits for them or the journal sends them later (after an outage, a
 * reload, from another case).
 *
 * - sent: a version becomes the saved one (or, for a case not open, its kept text is forgotten when
 *   it is the text sent); a key image forgets its kept bytes; a sign or reopen settles the hold;
 *   whenever the answer moves the case to another status (the first save makes it a draft, a sign
 *   puts it on hold) the worklist row shows it at once and the list and its totals are read again;
 * - refused: a version goes through the save failure (conflict, locked, rejected; a conflict's write
 *   leaves the journal, the conflict flow owns the text); a sign through the sign failure; a reopen
 *   leaves the journal with its reason; a key image says so in the strip;
 * - retrying: the save reads "not saved yet", the journal tries again;
 * - deferred (no network): the save reads offline; a sign waits ("Signed — waiting for connection"
 *   and its notice); a reopen leaves the journal, it needs the connection;
 * - dropped (dataset reset): the open case's kept text goes and the report is read again;
 * - back online with the report not loaded (opened offline): it is read again.
 */
import {
  call,
  put,
  select,
  takeEvery,
  type ForkEffect,
} from "redux-saga/effects";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { ApiRequestError } from "@/modules/http";
import { noticesActions } from "@/modules/notices/reducer";
import {
  discardRows,
  outboxActions,
  type OutboxFailure,
  type OutboxItem,
} from "@/modules/outbox";
import { reportActions, type ReportState } from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import { failSaveSaga, sameDocument } from "@/modules/report/sagas";
import {
  reopenFailedSaga,
  reopenLandedSaga,
  signFailedSaga,
  signLandedSaga,
} from "@/modules/report/sagas/sign";
import {
  deleteDraft,
  forgetKeyImage,
  KEY_IMAGE_PATH,
  readDraft,
  REPORT_WRITE_KINDS,
  type AppendVersionResponse,
  type CaseStateResponse,
} from "@/modules/report/services";
import { resolveReportStrings } from "@/modules/report/strings";
import type { ReportDraftRow } from "@/modules/storage";
import { worklistActions } from "@/modules/worklist/reducer";
import type { RootState } from "@/store/state";

/** Kinds of writes this module owns. */
const KINDS: readonly string[] = Object.values(REPORT_WRITE_KINDS);

/** @returns The report slice. */
const selectReportState = (state: RootState): ReportState => state.report;

/**
 * @param failure - A failure as the journal's event carries it.
 * @returns The same failure as the error the report's failure sagas read.
 */
const toError = (failure: OutboxFailure): ApiRequestError =>
  new ApiRequestError(
    failure.status,
    failure.code as ApiRequestError["code"],
    failure.requestId,
    null,
    failure.body,
  );

/**
 * Shows a case's new state in the worklist at once and reads the list and its totals again, when a
 * write's answer moved the case to another status.
 *
 * @param caseId - Case.
 * @param answer - The case state the server answered with.
 */
export function* caseStateSaga(
  caseId: string,
  answer: Pick<CaseStateResponse, "status" | "holdUntil" | "signedAt">,
) {
  const known: string | undefined = yield select(
    (state: RootState) => state.worklist.data.cases[caseId]?.status,
  );
  if (known === answer.status) return;
  yield put(
    worklistActions.CASE_STATE_CHANGED({
      id: caseId,
      status: answer.status,
      ...(answer.holdUntil !== undefined && { holdUntil: answer.holdUntil }),
      ...(answer.signedAt !== undefined && { signedAt: answer.signedAt }),
    }),
  );
  yield put(worklistActions.GET_CASES());
}

/**
 * Settles a write the server took.
 *
 * @param action - `outbox/SENT`.
 */
export function* writeSentSaga(action: ReturnType<typeof outboxActions.SENT>) {
  const { item, body, result } = action.payload;
  if (!item.caseId || !KINDS.includes(item.kind)) return;
  const report: ReportState = yield select(selectReportState);
  const open = report.data.caseId === item.caseId;
  switch (item.kind) {
    case REPORT_WRITE_KINDS.version: {
      const document = (body as { document: DocumentNode }).document;
      const saved = result as AppendVersionResponse;
      yield call(caseStateSaga, item.caseId, { status: saved.status });
      if (open) {
        yield put(
          reportActions.POST_VERSION_SUCCEEDED({
            caseId: item.caseId,
            seq: saved.version.seq,
            caseStatus: saved.status,
            document,
            stillDirty: !sameDocument(report.data.unsavedDocument, document),
            at: Date.now(),
          }),
        );
        return;
      }
      const draft: ReportDraftRow | undefined = yield call(
        readDraft,
        item.caseId,
      );
      if (draft && sameDocument(draft.document as DocumentNode, document))
        yield call(deleteDraft, item.caseId);
      return;
    }
    case REPORT_WRITE_KINDS.keyImage:
      yield call(forgetKeyImage, item.path.slice(KEY_IMAGE_PATH.length));
      return;
    case REPORT_WRITE_KINDS.sign:
      yield call(caseStateSaga, item.caseId, result as CaseStateResponse);
      yield call(signLandedSaga, item.caseId, result as CaseStateResponse);
      return;
    case REPORT_WRITE_KINDS.reopen:
      yield call(caseStateSaga, item.caseId, result as CaseStateResponse);
      if (open)
        yield call(reopenLandedSaga, item.caseId, result as CaseStateResponse);
      return;
  }
}

/**
 * Settles a write the server refused.
 *
 * @param action - `outbox/REFUSED`.
 */
export function* writeRefusedSaga(
  action: ReturnType<typeof outboxActions.REFUSED>,
) {
  const { item, error } = action.payload;
  if (!item.caseId || !KINDS.includes(item.kind)) return;
  const report: ReportState = yield select(selectReportState);
  const open = report.data.caseId === item.caseId;
  switch (item.kind) {
    case REPORT_WRITE_KINDS.version:
      if (!open) return;
      if (error.code === "REPORT_VERSION_CONFLICT")
        yield call(discardRows, (row) => row.seq === item.seq);
      yield call(failSaveSaga, item.caseId, toError(error));
      return;
    case REPORT_WRITE_KINDS.keyImage:
      if (open)
        yield put(
          reportActions.SET_STRIP({ key: "uploadFailed", tone: "error" }),
        );
      return;
    case REPORT_WRITE_KINDS.sign:
      if (open) yield call(signFailedSaga, item.caseId, toError(error));
      return;
    case REPORT_WRITE_KINDS.reopen:
      yield call(discardRows, (row) => row.seq === item.seq);
      if (open)
        yield call(
          reopenFailedSaga,
          item.caseId,
          toError(error),
          "reopenFailed",
        );
      return;
  }
}

/**
 * The save reads "not saved yet" while the journal retries a version the server failed on.
 *
 * @param action - `outbox/RETRYING`.
 */
export function* writeRetryingSaga(
  action: ReturnType<typeof outboxActions.RETRYING>,
) {
  const { item, error } = action.payload;
  if (item.kind !== REPORT_WRITE_KINDS.version || !item.caseId) return;
  yield put(
    reportActions.POST_VERSION_FAILED({
      caseId: item.caseId,
      error: error.code as ReportState["errors"]["save"],
      save: "failed",
      reason: "server",
    }),
  );
}

/**
 * Settles the open case's writes left waiting when the network went.
 *
 * @param action - `outbox/DEFERRED`.
 */
export function* writesDeferredSaga(
  action: ReturnType<typeof outboxActions.DEFERRED>,
) {
  const report: ReportState = yield select(selectReportState);
  const { caseId } = report.data;
  const mine = action.payload.items.filter(
    (item: OutboxItem) => item.caseId === caseId,
  );
  if (!caseId || !mine.length) return;
  const has = (kind: string) => mine.some((item) => item.kind === kind);
  if (has(REPORT_WRITE_KINDS.version) && report.ui.save !== "conflict")
    yield put(
      reportActions.POST_VERSION_FAILED({
        caseId,
        error: "NETWORK",
        save: "offline",
        reason: "network",
      }),
    );
  if (has(REPORT_WRITE_KINDS.sign) && !report.data.signQueued) {
    yield put(reportActions.SIGN_QUEUED({ caseId }));
    yield put(
      noticesActions.SHOW({
        kind: "info",
        message: resolveReportStrings(DEFAULT_LOCALE).toasts.signQueued,
      }),
    );
  }
  if (has(REPORT_WRITE_KINDS.reopen)) {
    yield call(
      discardRows,
      (row) => row.caseId === caseId && row.kind === REPORT_WRITE_KINDS.reopen,
    );
    yield call(reopenFailedSaga, caseId, null, "reopenOffline");
  }
}

/**
 * Reads the open report again when the dataset it belongs to was reset.
 *
 * @param action - `outbox/DROPPED`.
 */
export function* writesDroppedSaga(
  action: ReturnType<typeof outboxActions.DROPPED>,
) {
  const caseId: string | null = yield select(
    (state: RootState) => state.report.data.caseId,
  );
  if (!caseId || !action.payload.items.some((item) => item.caseId === caseId))
    return;
  yield call(deleteDraft, caseId);
  yield put(reportActions.SIGN_WITHDRAWN({ caseId }));
  yield put(reportActions.RELOAD({ caseId }));
}

/**
 * Reads the report again once the server answers, when it could not be read before.
 *
 * @param action - `outbox/CONNECTION_CHANGED`.
 */
export function* connectionSaga(
  action: ReturnType<typeof outboxActions.CONNECTION_CHANGED>,
) {
  if (action.payload !== "online") return;
  const report: ReportState = yield select(selectReportState);
  if (report.data.caseId && report.requests.load === "failure")
    yield put(reportActions.RELOAD({ caseId: report.data.caseId }));
}

/** @returns The watchers of the journal's events. */
export const reportOutboxEffects = (): ForkEffect[] => [
  takeEvery(outboxActions.SENT.type, writeSentSaga),
  takeEvery(outboxActions.REFUSED.type, writeRefusedSaga),
  takeEvery(outboxActions.RETRYING.type, writeRetryingSaga),
  takeEvery(outboxActions.DEFERRED.type, writesDeferredSaga),
  takeEvery(outboxActions.DROPPED.type, writesDroppedSaga),
  takeEvery(outboxActions.CONNECTION_CHANGED.type, connectionSaga),
];
