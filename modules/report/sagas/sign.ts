/**
 * Sign, hold and reopen (sign puts the report on hold for a while, Reopen brings
 * it back to draft until the hold ends, then it is signed for good).
 *
 * - sign: waits for the pending save to land (a failed or conflicting save stops the sign and says
 *   why; an offline one does not), then hands `POST …/report/sign` to the outbound journal with the
 *   seq the last version gets, the SHA-256 of that document and what the client knows about the read
 *   (open laterality remarks, applied AI suggestions). The server signs only when the hash matches
 *   its latest version, so the signed report says exactly what the reader signed. Without a network
 *   the sign waits in the journal: the report reads "Signed — waiting for connection" and the hold
 *   starts when the server takes it. A 422 lists the sign checks the report breaks (shown red by
 *   Sign and in the Checks panel); a 409 with the server's latest goes through the conflict flow; a
 *   423 or any other 409 reloads (signed or reopened elsewhere). After a sign the worklist
 *   refreshes and, when the reader was waiting for it with Auto Next on, the signed case stays on
 *   screen with its hold for `autoNextDelayMs`, then the next unread case opens; a Reopen, a reload
 *   or another case opened in that pause cancels the move;
 * - reopen: a sign still waiting in the journal is withdrawn from it; otherwise
 *   `POST …/report/reopen` goes through the journal and needs the connection (a hold has a deadline);
 *   a 409 HOLD_EXPIRED means the hold ran out: the report is signed.
 */
import { call, delay, put, race, select, take } from "redux-saga/effects";
import { caseGuard } from "@/modules/guard";
import { ApiRequestError } from "@/modules/http";
import { logger } from "@/modules/logger";
import { selectPriorsShown } from "@/modules/ohifext/selectors";
import {
  appendWrite,
  discardRows,
  outboxActions,
  waitForWriteSaga,
  type WriteFate,
} from "@/modules/outbox";
import {
  reportActions,
  type ConflictingVersion,
  type ReportState,
  type SignIssue,
} from "@/modules/report/reducer";
import {
  documentHash,
  REPORT_WRITE_KINDS,
  reopenWrite,
  reportLane,
  signWrite,
  type CaseStateResponse,
} from "@/modules/report/services";
import { isEpochStale, selectCaseSubject } from "@/modules/report/sagas";
import type { OutboxRow } from "@/modules/storage";
import { selectAutoNext } from "@/modules/settings/selectors";
import { SIGN_CHECK_CONFIG } from "@/modules/signcheck";
import { statusActions } from "@/modules/status/reducer";
import { toRequestError } from "@/modules/user/sagas";
import { worklistActions } from "@/modules/worklist/reducer";
import type { RootState } from "@/store/state";
import { REPORT_CONFIG } from "@/modules/report/config";

/** How long a signed case stays on screen with its hold before Auto Next opens the next one. */
export const AUTO_NEXT_DELAY_MS = REPORT_CONFIG.timings.autoNextDelayMs;

/** How long after a sign lands a Reopen is ignored (a repeated press meant for Sign). */
export const REOPEN_GUARD_MS = REPORT_CONFIG.timings.reopenGuardMs;

/** How long a sign waits for the pending save to land. */
export const SIGN_FLUSH_TIMEOUT_MS = REPORT_CONFIG.timings.signFlushTimeoutMs;

/** @returns The report slice. */
const selectReportState = (state: RootState): ReportState => state.report;

/**
 * Waits until the report has nothing left to save.
 *
 * @returns `null` once saved, else the reason key the sign stops with (`conflict`, `network`,
 *   `server`, `rejected`, `unknown`).
 */
export function* flushSaga() {
  const started: ReportState = yield select(selectReportState);
  if (started.data.unsavedDocument && started.ui.save !== "saving")
    yield put(reportActions.RETRY_SAVE());
  const deadline = Date.now() + SIGN_FLUSH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const report: ReportState = yield select(selectReportState);
    if (report.ui.save === "conflict") return "conflict";
    if (report.ui.save === "failed" || report.ui.save === "offline")
      return report.ui.saveReason ?? "unknown";
    if (
      !report.data.unsavedDocument &&
      report.ui.save !== "saving" &&
      report.ui.save !== "pending"
    )
      return null;
    yield race({
      settled: take([
        reportActions.POST_VERSION_SUCCEEDED.type,
        reportActions.POST_VERSION_FAILED.type,
        reportActions.VERSION_CONFLICT.type,
        reportActions.UNCHANGED.type,
      ]),
      tick: delay(REPORT_CONFIG.timings.signFlushPollMs),
    });
  }
  return "unknown";
}

/**
 * Reads the sign checks a 422 named.
 *
 * @param error - The failed request.
 * @returns The issues: each code with its section heading's block index when the path names one.
 */
export const signIssuesOf = (error: ApiRequestError): SignIssue[] => {
  const issues =
    (error.body as { error?: { issues?: { path?: string; code?: string }[] } })
      ?.error?.issues ?? [];
  return issues
    .filter((issue) => typeof issue.code === "string")
    .map((issue) => {
      const match = /content\.(\d+)$/.exec(issue.path ?? "");
      return {
        code: String(issue.code),
        blockIndex: match ? Number(match[1]) : null,
      };
    });
};

/** Signs the open report. */
export function* signSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId } = report.data;
  if (!caseId || report.requests.sign === "pending" || report.data.signQueued)
    return;
  if (
    report.data.caseStatus &&
    !caseGuard("report.edit", { status: report.data.caseStatus })
  )
    return;
  yield put(reportActions.POST_SIGN());
  const stop: string | null = yield call(flushSaga);
  const flushed: ReportState = yield select(selectReportState);
  // Offline the text waits in the journal, and the sign waits behind it.
  if (stop && flushed.ui.save !== "offline") {
    yield put(
      reportActions.POST_SIGN_FAILED({ caseId, error: null, issues: [] }),
    );
    yield put(
      reportActions.SET_STRIP({
        key: "signBlocked",
        tone: "error",
        params: { reasonKey: stop },
      }),
    );
    return;
  }
  const saved: ReportState = yield select(selectReportState);
  const document = saved.data.unsavedDocument ?? saved.data.savedDocument;
  if (!document) return;
  const state: RootState = yield select((root: RootState) => root);
  // A version still waiting in the journal lands as `baseSeq + 1`: the sign names that one.
  const versionWaiting = state.outbox.data.items.some(
    (item) =>
      item.caseId === caseId &&
      item.kind === REPORT_WRITE_KINDS.version &&
      item.state !== "failed",
  );
  try {
    const hash: string = yield call(documentHash, document);
    const row: OutboxRow = yield call(
      appendWrite,
      signWrite(caseId, selectCaseSubject(caseId)(state), {
        seq: saved.data.baseSeq + (versionWaiting ? 1 : 0),
        epoch: saved.data.epoch,
        documentHash: hash,
        signals: {
          lateralityFlags: state.laterality.data.issues.filter(
            (issue) => !state.laterality.data.dismissed.includes(issue.id),
          ).length,
          aiSuggestionsAccepted: state.assist.data.accepted,
          priorsViewed: selectPriorsShown(state),
        },
      }),
    );
    yield put(outboxActions.KICK());
    const fate: WriteFate = yield call(waitForWriteSaga, row.id);
    if (fate === "held") {
      yield put(
        reportActions.POST_SIGN_FAILED({ caseId, error: null, issues: [] }),
      );
      yield put(
        reportActions.SET_STRIP({
          key: "signBlocked",
          tone: "error",
          params: { reasonKey: "held" },
        }),
      );
    }
  } catch (error) {
    logger.error("report sign could not be queued", { caseId }, error);
    yield call(signFailedSaga, caseId, error);
  }
}

/**
 * Settles a sign the server took.
 *
 * @param caseId - Case.
 * @param answer - The case state (`on_hold`, `holdUntil`).
 */
export function* signLandedSaga(caseId: string, answer: CaseStateResponse) {
  const report: ReportState = yield select(selectReportState);
  yield put(worklistActions.GET_CASES());
  if (report.data.caseId !== caseId) return;
  // The reader pressed Sign and is waiting for it (not a sign sent later from the journal).
  const waited = report.requests.sign === "pending";
  yield put(
    reportActions.POST_SIGN_SUCCEEDED({
      caseId,
      caseStatus: answer.status,
      holdUntil: answer.holdUntil ?? null,
      signedAt: answer.signedAt ?? null,
      ...(answer.seq !== undefined && { seq: answer.seq }),
      ...(waited && { landedAt: Date.now() }),
    }),
  );
  yield put(
    statusActions.POST({ source: "report", key: "reportSigned", tone: "ok" }),
  );
  const autoNext: boolean = yield select(selectAutoNext);
  if (!waited || !autoNext) return;
  // The reader sees the sign land (the hold and its Reopen) before the next case replaces it.
  const { cancelled } = yield race({
    pause: delay(AUTO_NEXT_DELAY_MS),
    cancelled: take([
      reportActions.POST_REOPEN.type,
      reportActions.GET_REPORT.type,
    ]),
  });
  if (cancelled) return;
  const now: ReportState = yield select(selectReportState);
  if (now.data.caseId !== caseId || now.data.caseStatus !== "on_hold") return;
  yield put(worklistActions.OPEN_FIRST_UNREAD());
}

/**
 * Turns a refused sign into its state.
 *
 * @param caseId - Case.
 * @param error - Why the sign failed.
 */
export function* signFailedSaga(caseId: string, error: unknown) {
  const issues = error instanceof ApiRequestError ? signIssuesOf(error) : [];
  yield put(
    reportActions.POST_SIGN_FAILED({
      caseId,
      error: toRequestError(error),
      issues,
    }),
  );
  const code: string | null =
    error instanceof ApiRequestError ? error.code : null;
  const status = error instanceof ApiRequestError ? error.status : 0;
  if (status === 422 && issues.length) {
    yield put(reportActions.SET_PANEL("checks"));
    yield put(
      reportActions.SET_STRIP({
        key: "signChecks",
        tone: "error",
        params: {
          rule:
            SIGN_CHECK_CONFIG.rules.find((rule) => rule.code === issues[0].code)
              ?.description ?? issues[0].code,
        },
      }),
    );
    return;
  }
  if (status === 409) {
    const latest = (error as ApiRequestError).body as {
      error?: { latest?: ConflictingVersion };
    };
    if (latest?.error?.latest) {
      yield put(
        reportActions.VERSION_CONFLICT({ caseId, latest: latest.error.latest }),
      );
      return;
    }
  }
  // Any other 409 means the case moved on the server (signed or reopened elsewhere): read it again.
  if (
    status === 409 ||
    status === 423 ||
    code === "REPORT_LOCKED" ||
    isEpochStale(error)
  ) {
    yield put(reportActions.RELOAD({ caseId }));
    return;
  }
  if (status !== 0)
    logger.error("report sign failed", { caseId, status, code }, error);
  yield put(
    reportActions.SET_STRIP({
      key: "signFailed",
      tone: "error",
      params: {
        reasonKey:
          status === 0 ? "network" : status >= 500 ? "server" : "rejected",
      },
    }),
  );
}

/** Reopens the open report while it is on hold, or withdraws a sign still waiting to be sent. */
export function* reopenSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId, epoch } = report.data;
  if (!caseId) return;
  if (report.data.signQueued) {
    const withdrawn: OutboxRow[] = yield call(
      discardRows,
      (row: OutboxRow) =>
        row.lane === reportLane(caseId) && row.kind === REPORT_WRITE_KINDS.sign,
    );
    if (!withdrawn.length) return;
    yield put(reportActions.SIGN_WITHDRAWN({ caseId }));
    yield put(
      reportActions.SET_STRIP({ key: "signCancelled", tone: "default" }),
    );
    yield put(outboxActions.KICK());
    return;
  }
  if (report.data.caseStatus !== "on_hold") return;
  if (report.requests.reopen === "pending") return;
  // Reopen takes Sign's place in the footer: a press right after the sign landed was meant for Sign.
  if (
    report.ui.signLandedAt !== null &&
    Date.now() - report.ui.signLandedAt < REOPEN_GUARD_MS
  )
    return;
  yield put(reportActions.POST_REOPEN());
  try {
    const subject: string | null = yield select(selectCaseSubject(caseId));
    const row: OutboxRow = yield call(
      appendWrite,
      reopenWrite(caseId, subject, epoch),
    );
    yield put(outboxActions.KICK());
    const fate: WriteFate = yield call(waitForWriteSaga, row.id);
    if (fate === "held")
      yield call(reopenFailedSaga, caseId, null, "reopenFailed");
  } catch (error) {
    logger.error("report reopen could not be queued", { caseId }, error);
    yield call(reopenFailedSaga, caseId, error, "reopenFailed");
  }
}

/**
 * Settles a reopen the server took.
 *
 * @param caseId - Case.
 * @param answer - The case state (`draft`).
 */
export function* reopenLandedSaga(caseId: string, answer: CaseStateResponse) {
  yield put(
    reportActions.POST_REOPEN_SUCCEEDED({
      caseId,
      caseStatus: answer.status,
      holdUntil: answer.holdUntil ?? null,
      signedAt: answer.signedAt ?? null,
      ...(answer.seq !== undefined && { seq: answer.seq }),
    }),
  );
  yield put(
    statusActions.POST({
      source: "report",
      key: "reportReopened",
      tone: "ok",
    }),
  );
  yield put(worklistActions.GET_CASES());
}

/**
 * Turns a reopen that did not happen into its state.
 *
 * @param caseId - Case.
 * @param error - Why it failed, or `null`.
 * @param stripKey - Strip copy when the hold has not ended (`reopenFailed`, `reopenOffline`).
 */
export function* reopenFailedSaga(
  caseId: string,
  error: unknown,
  stripKey: "reopenFailed" | "reopenOffline",
) {
  const expired =
    error instanceof ApiRequestError &&
    (error.code as string | null) === "HOLD_EXPIRED";
  if (error && !expired)
    logger.error("report reopen failed", { caseId }, error);
  yield put(
    reportActions.POST_REOPEN_FAILED({
      caseId,
      error: toRequestError(error),
      caseStatus: expired ? "signed" : null,
    }),
  );
  yield put(
    reportActions.SET_STRIP({
      key: expired ? "holdExpired" : stripKey,
      tone: "error",
    }),
  );
}
