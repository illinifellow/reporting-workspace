/**
 * The automatic AI review: once the reader leaves the report idle for `config.yaml` → `autoCheck.idleMs`
 * after an edit, the report is reviewed in the background, exactly as "Review with AI" does it, and its
 * remarks become Checks cards and "please re-check" highlights.
 *
 * Every edit restarts the wait (one run per pause, never per keystroke or per saved version); a run
 * is skipped when the automatic review is off, the report is not editable here, another review or a
 * conclusion is in flight, or the text is the same as at the last check. A background run never
 * raises an error toast or strip message of its own: its outcome shows only in the strip's one check
 * status, together with the rule-based checks (`modules/report/checkStatus.ts`). When a
 * run finds remarks, the report pane asks for attention (a no-op while it is in sight). When the
 * server says reviews are used up (429, the daily cap) the next run waits `autoCheck.backoffMs`.
 */
import { call, delay, put, select } from "redux-saga/effects";
import { attentionActions } from "@/modules/attention/reducer";
import { assistActions, type AssistSuggestion } from "@/modules/assist/reducer";
import {
  onLatestSeqSaga,
  syncSuggestionHighlights,
} from "@/modules/assist/sagas";
import { ApiRequestError } from "@/modules/http";
import { logger } from "@/modules/logger";
import { REPORT_CONFIG } from "@/modules/report/config";
import { getEditorDocument } from "@/modules/report/editor/bridge";
import type { DocumentNode } from "@/modules/report/schema";
import { selectReportEditable } from "@/modules/report/selectors";
import { postReview, type ReviewResponse } from "@/modules/report/services";
import { flushSaga } from "@/modules/report/sagas/sign";
import type { RootState } from "@/store/state";

/** What decides whether an automatic review may run now. */
export interface AutoCheckGate {
  enabled: boolean;
  editable: boolean;
  /** A review or a conclusion is in flight. */
  busy: boolean;
  /** Text of the report now. */
  text: string;
  /** Text at the last check, or `null` before any. */
  lastText: string | null;
  now: number;
  /** Time before which no run may start (rate limit back-off), or 0. */
  backoffUntil: number;
}

/**
 * @param gate - {@link AutoCheckGate}.
 * @returns Whether the automatic review runs: on, editable, idle, past any back-off, with non-empty
 *   text that differs from the last checked one.
 */
export const shouldAutoCheck = (gate: AutoCheckGate): boolean =>
  gate.enabled &&
  gate.editable &&
  !gate.busy &&
  gate.now >= gate.backoffUntil &&
  gate.text.trim() !== "" &&
  gate.text !== gate.lastText;

/**
 * @param document - A report document, or `null`.
 * @returns Its text, blocks joined by newlines (`""` for `null`).
 */
export const plainTextOf = (document: DocumentNode | null): string => {
  if (!document) return "";
  const blocks: string[] = [];
  const visit = (node: DocumentNode): string =>
    node.type === "text"
      ? (node.text ?? "")
      : node.type === "hardBreak"
        ? "\n"
        : (node.content ?? []).map(visit).join("");
  const walk = (node: DocumentNode) => {
    if (node.content?.some((child) => child.type === "text"))
      blocks.push(visit(node));
    else node.content?.forEach(walk);
  };
  walk(document);
  return blocks.join("\n");
};

/**
 * @param error - What a review threw.
 * @returns Whether the server said reviews are used up for now.
 */
const isRateLimited = (error: unknown): boolean =>
  error instanceof ApiRequestError &&
  (error.status === 429 || error.code === "LLM_DAILY_CAP");

/** Text at the last finished automatic or manual review, per case. */
let lastChecked: { caseId: string; text: string } | null = null;
/** No automatic run starts before this time. */
let backoffUntil = 0;

/**
 * Remembers the text a review covered, so an unchanged text is not checked again.
 *
 * @param caseId - Case.
 * @param text - Its text at the review.
 */
export const rememberChecked = (caseId: string, text: string): void => {
  lastChecked = { caseId, text };
};

/** Clears the remembered text and back-off (tests). */
export const resetAutoCheck = (): void => {
  lastChecked = null;
  backoffUntil = 0;
};

/**
 * Waits for the idle pause after an edit, then runs the review in the background when the gate
 * allows it. Run under `takeLatest` on `report/CHANGED`: a new edit during the wait or the run
 * cancels this one.
 */
export function* autoCheckSaga() {
  const { enabled, idleMs, backoffMs } = REPORT_CONFIG.autoCheck;
  if (!enabled) return;
  yield delay(idleMs);
  const state: RootState = yield select();
  const caseId = state.report.data.caseId;
  if (!caseId) return;
  const text = plainTextOf(getEditorDocument());
  const allowed = shouldAutoCheck({
    enabled,
    editable: selectReportEditable(state),
    busy:
      state.assist.requests.review === "pending" ||
      state.assist.requests.conclusion === "pending",
    text,
    lastText: lastChecked?.caseId === caseId ? lastChecked.text : null,
    now: Date.now(),
    backoffUntil,
  });
  if (!allowed) return;
  const stop: string | null = yield call(flushSaga);
  if (stop) return;
  yield put(assistActions.AUTO_CHECK_STARTED());
  try {
    const answer: ReviewResponse = yield call(
      onLatestSeqSaga<ReviewResponse>,
      caseId,
      (baseSeq, epoch) => postReview(caseId, { baseSeq, epoch }),
    );
    const suggestions: AssistSuggestion[] = answer.suggestions.map(
      (suggestion, index) => ({
        ...suggestion,
        id: `review-${answer.seq}-${index}`,
      }),
    );
    rememberChecked(caseId, text);
    yield put(
      assistActions.AUTO_CHECK_SUCCEEDED({
        caseId,
        suggestions,
        at: new Date().toISOString(),
      }),
    );
    yield call(syncSuggestionHighlights, suggestions);
    if (suggestions.length)
      yield put(
        attentionActions.RAISE_ATTENTION({
          pane: "report",
          reason: "checkFindings",
        }),
      );
  } catch (error) {
    if (isRateLimited(error)) backoffUntil = Date.now() + backoffMs;
    else logger.warn("report: automatic review failed", { caseId }, error);
    yield put(
      assistActions.AUTO_CHECK_FAILED({ at: new Date().toISOString() }),
    );
  }
}
