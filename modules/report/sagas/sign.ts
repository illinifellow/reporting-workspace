/**
 * Sign, hold and reopen (as the design's hold: sign puts the report on hold for a while, Reopen brings
 * it back to draft until the hold ends, then it is signed for good).
 *
 * - sign: waits for the pending save to land (a failed or conflicting save stops the sign and says
 *   why), then `POST …/report/sign` with the saved seq, the SHA-256 of the saved document and what
 *   the client knows about the read (open laterality remarks, applied AI suggestions). A 422 lists
 *   the sign checks the report breaks (shown red by Sign and in the Checks panel); a 409 with the
 *   server's latest goes through the conflict flow; a 423 reloads (signed elsewhere). After a sign
 *   the worklist refreshes and, with Auto Next on, the next unread case opens;
 * - reopen: `POST …/report/reopen`; a 409 HOLD_EXPIRED means the hold ran out: the report is signed.
 */
import { call, delay, put, race, select, take } from "redux-saga/effects";
import { ApiRequestError } from "@/modules/http";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import {
  reportActions,
  type ConflictingVersion,
  type ReportState,
  type SignIssue,
} from "@/modules/report/reducer";
import {
  documentHash,
  postReopen,
  postSign,
  type CaseStateResponse,
} from "@/modules/report/services";
import { isEpochStale } from "@/modules/report/sagas";
import { selectAutoNext } from "@/modules/settings/selectors";
import { SIGN_CHECK_CONFIG } from "@/modules/signcheck";
import { statusActions } from "@/modules/status/reducer";
import { toRequestError } from "@/modules/user/sagas";
import { worklistActions } from "@/modules/worklist/reducer";
import {
  selectCases,
  compareCases,
  selectWorklistSort,
} from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import type { RootState } from "@/store/state";

/** How long a sign waits for the pending save to land. */
export const SIGN_FLUSH_TIMEOUT_MS = 15_000;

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
      tick: delay(250),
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

/**
 * Picks the case Auto Next opens after a sign.
 *
 * @param cases - The worklist.
 * @param sort - Its order.
 * @param signedId - The case just signed.
 * @returns The first unread case other than `signedId` in the worklist's order, or `null`.
 */
export const nextUnreadCase = (
  cases: readonly WorklistCase[],
  sort: ReturnType<typeof selectWorklistSort>,
  signedId: string,
): string | null =>
  [...cases]
    .sort(compareCases(sort))
    .find((item) => item.status === "unread" && item.id !== signedId)?.id ??
  null;

/** Signs the open report. */
export function* signSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId } = report.data;
  if (!caseId || report.requests.sign === "pending") return;
  if (
    report.data.caseStatus === "on_hold" ||
    report.data.caseStatus === "signed"
  )
    return;
  yield put(reportActions.POST_SIGN());
  const stop: string | null = yield call(flushSaga);
  if (stop) {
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
  const document = saved.data.savedDocument;
  if (!document) return;
  const state: RootState = yield select((root: RootState) => root);
  try {
    const hash: string = yield call(documentHash, document);
    const answer: CaseStateResponse = yield call(
      postSign,
      caseId,
      {
        seq: saved.data.baseSeq,
        epoch: saved.data.epoch,
        documentHash: hash,
        signals: {
          lateralityFlags: state.laterality.data.issues.filter(
            (issue) => !state.laterality.data.dismissed.includes(issue.id),
          ).length,
          aiSuggestionsAccepted: state.assist.data.accepted,
        },
      },
      uuidv7(),
    );
    yield put(
      reportActions.POST_SIGN_SUCCEEDED({
        caseId,
        caseStatus: answer.status,
        holdUntil: answer.holdUntil ?? null,
        signedAt: answer.signedAt ?? null,
      }),
    );
    yield put(
      statusActions.POST({ source: "report", key: "reportSigned", tone: "ok" }),
    );
    yield put(worklistActions.GET_CASES());
    const autoNext: boolean = yield select(selectAutoNext);
    if (autoNext) {
      const after: RootState = yield select((root: RootState) => root);
      const next = nextUnreadCase(
        selectCases(after),
        selectWorklistSort(after),
        caseId,
      );
      if (next) yield put(worklistActions.OPEN_CASE(next));
    }
  } catch (error) {
    yield call(signFailedSaga, caseId, error);
  }
}

/**
 * Turns a refused sign into its state.
 *
 * @param caseId - Case.
 * @param error - What the sign threw.
 */
function* signFailedSaga(caseId: string, error: unknown) {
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
  if (status === 423 || code === "REPORT_LOCKED" || isEpochStale(error)) {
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

/** Reopens the open report while it is on hold. */
export function* reopenSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId, epoch } = report.data;
  if (!caseId || report.data.caseStatus !== "on_hold") return;
  if (report.requests.reopen === "pending") return;
  yield put(reportActions.POST_REOPEN());
  try {
    const answer: CaseStateResponse = yield call(
      postReopen,
      caseId,
      epoch,
      uuidv7(),
    );
    yield put(
      reportActions.POST_REOPEN_SUCCEEDED({
        caseId,
        caseStatus: answer.status,
        holdUntil: answer.holdUntil ?? null,
        signedAt: answer.signedAt ?? null,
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
  } catch (error) {
    const expired =
      error instanceof ApiRequestError &&
      (error.code as string | null) === "HOLD_EXPIRED";
    if (!expired) logger.error("report reopen failed", { caseId }, error);
    yield put(
      reportActions.POST_REOPEN_FAILED({
        caseId,
        error: toRequestError(error),
        caseStatus: expired ? "signed" : null,
      }),
    );
    yield put(
      reportActions.SET_STRIP({
        key: expired ? "holdExpired" : "reopenFailed",
        tone: "error",
      }),
    );
  }
}
