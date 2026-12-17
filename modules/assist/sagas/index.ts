/**
 * Sagas of the report's helpers in the bottom bar.
 *
 * - Generate conclusion: waits for the pending save, then `POST …/report/conclusion` with the saved
 *   seq; the report is read-only meanwhile. The new version comes back from the server, replaces
 *   the editor's text and its Conclusion section gets the fading "added" tint.
 * - Review with AI: waits for the pending save, then `POST …/report/review`; each remark becomes a
 *   card in the Checks panel and a check's mark on its quote. Apply replaces the quote
 *   in one editor transaction (the autosave stores it as a normal version); Dismiss drops it.
 * - Automatic review: after an idle pause following an edit (see `sagas/autocheck.ts`).
 * - Download PDF: `GET …/report/pdf?seq=` of the saved version, downloaded as a file.
 * A route the server does not offer yet (404, 501) or a missing model (503) marks the helper
 * unavailable, so its button says so; no connection says so in the strip.
 */
import {
  call,
  put,
  select,
  takeEvery,
  takeLatest,
  type ForkEffect,
} from "redux-saga/effects";
import { assistActions, type AssistSuggestion } from "@/modules/assist/reducer";
import {
  autoCheckSaga,
  plainTextOf,
  rememberChecked,
} from "@/modules/assist/sagas/autocheck";
import { caseActions } from "@/modules/case/reducer";
import { ApiRequestError } from "@/modules/http";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import {
  getEditorDocument,
  highlight,
  highlightBlocks,
  rangeOfQuote,
  removeHighlights,
  removeStrayBlock,
  replaceQuote,
} from "@/modules/report/editor/bridge";
import {
  reportActions,
  type ConflictingVersion,
  type ReportState,
} from "@/modules/report/reducer";
import { CHECK_ID_PREFIX } from "@/modules/report/checkIds";
import { splitPlace, suggestionMarkOf } from "@/modules/report/checkKinds";
import type { DocumentNode } from "@/modules/report/schema";
import {
  postConclusion,
  postReview,
  type ConclusionResponse,
  type ReviewResponse,
} from "@/modules/report/services";
import { sameDocument } from "@/modules/report/sagas";
import { flushSaga } from "@/modules/report/sagas/sign";
import { toRequestError } from "@/modules/user/sagas";
import type { RootState } from "@/store/state";

/** Section titles Generate conclusion writes under (case-insensitive). */
const CONCLUSION_TITLES = /^(conclusion|impression)[.:]?$/i;

/** @returns The report slice. */
const selectReportState = (state: RootState): ReportState => state.report;

/**
 * Whether an answer means the server does not offer a helper (yet).
 *
 * @param error - What the request threw.
 * @returns True for 404, 501 and 503.
 */
export const isUnavailable = (error: unknown): boolean =>
  error instanceof ApiRequestError && [404, 501, 503].includes(error.status);

/**
 * Finds the Conclusion section of a document.
 *
 * @param document - Document.
 * @returns `[first, end)` top-level block indexes of the last Conclusion section's body, or `null`.
 */
export const conclusionSectionOf = (
  document: DocumentNode,
): [number, number] | null => {
  const nodes = document.content ?? [];
  const textOf = (node: DocumentNode): string =>
    node.text ?? (node.content ?? []).map(textOf).join("");
  const headingIndex = nodes.findLastIndex(
    (node) =>
      node.type === "heading" && CONCLUSION_TITLES.test(textOf(node).trim()),
  );
  if (headingIndex < 0) return null;
  const start = headingIndex + 1;
  let end = nodes.length;
  for (let index = start; index < nodes.length; index += 1)
    if (nodes[index].type === "heading") {
      end = index;
      break;
    }
  return [start, end];
};

/**
 * Says why a helper failed, in the strip.
 *
 * @param error - What the request threw.
 * @param key - Strip copy key.
 */
function* failedStripSaga(error: unknown, key: string) {
  const status = error instanceof ApiRequestError ? error.status : 0;
  const code =
    error instanceof ApiRequestError ? (error.code as string | null) : null;
  yield put(
    reportActions.SET_STRIP({
      key: isUnavailable(error) ? "notAvailableYet" : key,
      tone: "error",
      params: {
        reasonKey:
          status === 0
            ? "network"
            : code === "LLM_DAILY_CAP"
              ? "llmDailyCap"
              : code === "LLM_FAILED"
                ? "llmFailed"
                : code === "REPORT_VERSION_CONFLICT"
                  ? "conflict"
                  : code === "REPORT_LOCKED"
                    ? "locked"
                    : status === 429
                      ? "tooManyRequests"
                      : status >= 500
                        ? "server"
                        : "rejected",
      },
    }),
  );
}

/**
 * Calls a helper on the saved version; when the server holds a newer version with the same text
 * (the seq moved under the reader, nothing to merge), calls it once more on that version. A newer
 * version with other text goes to the conflict flow and the error is rethrown.
 *
 * @param caseId - Case.
 * @param request - The call, given the version number to work from.
 * @returns What the call answered.
 * @throws ApiRequestError of the call (after a second failure, or a real conflict).
 */
export function* onLatestSeqSaga<TAnswer>(
  caseId: string,
  request: (baseSeq: number, epoch: number) => Promise<TAnswer>,
) {
  const saved: ReportState = yield select(selectReportState);
  try {
    const answer: TAnswer = yield call(
      request,
      saved.data.baseSeq,
      saved.data.epoch,
    );
    return answer;
  } catch (error) {
    const latest =
      error instanceof ApiRequestError &&
      error.code === "REPORT_VERSION_CONFLICT"
        ? (error.body as { error?: { latest?: ConflictingVersion } })?.error
            ?.latest
        : undefined;
    if (!latest) throw error;
    if (!sameDocument(latest.document, saved.data.savedDocument)) {
      yield put(reportActions.VERSION_CONFLICT({ caseId, latest }));
      throw error;
    }
    const answer: TAnswer = yield call(request, latest.seq, saved.data.epoch);
    return answer;
  }
}

/** Generates the Conclusion. */
export function* conclusionSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId } = report.data;
  if (!caseId) return;
  yield put(assistActions.POST_CONCLUSION());
  yield put(
    reportActions.SET_STRIP({ key: "writingConclusion", tone: "busy" }),
  );
  const stop: string | null = yield call(flushSaga);
  if (stop) {
    yield put(
      assistActions.POST_CONCLUSION_FAILED({ error: null, unavailable: false }),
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
  try {
    const answer: ConclusionResponse = yield call(
      onLatestSeqSaga<ConclusionResponse>,
      caseId,
      (baseSeq, epoch) => postConclusion(caseId, { baseSeq, epoch }, uuidv7()),
    );
    yield put(assistActions.POST_CONCLUSION_SUCCEEDED());
    yield put(
      reportActions.REPLACED({
        caseId,
        seq: answer.version.seq,
        kind: "conclusion",
        document: answer.version.document,
        caseStatus: answer.status,
      }),
    );
    const section = conclusionSectionOf(answer.version.document);
    if (section) yield call(highlightBlocks, "added", section[0], section[1]);
    yield put(
      reportActions.SET_STRIP({ key: "conclusionWritten", tone: "default" }),
    );
  } catch (error) {
    if (!isUnavailable(error))
      logger.error("report: conclusion failed", { caseId }, error);
    yield put(
      assistActions.POST_CONCLUSION_FAILED({
        error: toRequestError(error),
        unavailable: isUnavailable(error),
      }),
    );
    yield call(failedStripSaga, error, "conclusionFailed");
  }
}

/** Highlight ids of the suggestions shown now. */
let shown: string[] = [];

/**
 * Marks every open suggestion in the text (and takes off the old marks): `fixable` for a fix or a
 * deletion, `warning` for a remark, in the colour of the suggestion's kind.
 *
 * @param suggestions - Open suggestions.
 */
export const syncSuggestionHighlights = (
  suggestions: AssistSuggestion[],
): void => {
  removeHighlights(shown);
  shown = [];
  for (const suggestion of suggestions) {
    const range = rangeOfQuote(suggestion.quote, suggestion.blockIndex);
    if (!range) continue;
    const mark = suggestionMarkOf({
      kind: suggestion.kind,
      explanation: splitPlace(suggestion.problem).text,
    });
    const id = highlight(
      mark.highlight,
      range.from,
      range.to,
      `${CHECK_ID_PREFIX.assist}${suggestion.id}`,
      mark.color,
    );
    if (id) shown.push(id);
  }
};

/**
 * Reviews the report with the language model; opens the Checks panel only when the review found
 * something, otherwise the strip says the report is clean and the side panel stays as it was.
 */
export function* reviewSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId } = report.data;
  if (!caseId) return;
  yield put(assistActions.POST_REVIEW());
  yield put(reportActions.SET_STRIP({ key: "reviewing", tone: "busy" }));
  const stop: string | null = yield call(flushSaga);
  if (stop) {
    yield put(
      assistActions.POST_REVIEW_FAILED({ error: null, unavailable: false }),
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
    yield put(assistActions.POST_REVIEW_SUCCEEDED({ caseId, suggestions }));
    if (suggestions.length) yield put(reportActions.SET_PANEL("checks"));
    yield put(
      reportActions.SET_STRIP({
        key: suggestions.length ? "reviewDone" : "reviewClean",
        tone: "default",
        params: { count: suggestions.length },
      }),
    );
    yield call(syncSuggestionHighlights, suggestions);
    yield call(rememberChecked, caseId, plainTextOf(getEditorDocument()));
  } catch (error) {
    if (!isUnavailable(error))
      logger.error("report: review failed", { caseId }, error);
    yield put(
      assistActions.POST_REVIEW_FAILED({
        error: toRequestError(error),
        unavailable: isUnavailable(error),
      }),
    );
    yield call(failedStripSaga, error, "reviewFailed");
  }
}

/**
 * Applies a `fix` or `delete` suggestion: one editor transaction replacing or removing its quote (a
 * repeated stray block whole), tinted as added text; a `remark` has nothing to apply.
 *
 * @param action - `assist/APPLY_SUGGESTION`.
 */
export function* applySaga(
  action: ReturnType<typeof assistActions.APPLY_SUGGESTION>,
) {
  const suggestion: AssistSuggestion | undefined = yield select(
    (state: RootState) =>
      state.assist.data.suggestions.find(
        (candidate) => candidate.id === action.payload.id,
      ),
  );
  if (!suggestion || suggestion.kind === "remark") return;
  const { blockIndex } = suggestion;
  // A repeated stray paragraph goes whole; every other suggestion replaces its quote.
  const applied: boolean =
    blockIndex !== undefined
      ? yield call(removeStrayBlock, suggestion.quote, blockIndex)
      : yield call(
          replaceQuote,
          suggestion.quote,
          suggestion.replacement,
          "added",
        );
  if (applied) {
    yield put(assistActions.SUGGESTION_APPLIED({ id: suggestion.id }));
    if (blockIndex !== undefined)
      yield put(assistActions.BLOCK_REMOVED({ blockIndex }));
  } else {
    // The quoted text changed since the review: the remark no longer fits.
    yield put(assistActions.DISMISS_SUGGESTION({ id: suggestion.id }));
    yield put(
      reportActions.SET_STRIP({ key: "suggestionStale", tone: "default" }),
    );
  }
}

/** Re-highlights the open suggestions after one left the list. */
function* resyncSaga() {
  const suggestions: AssistSuggestion[] = yield select(
    (state: RootState) => state.assist.data.suggestions,
  );
  yield call(syncSuggestionHighlights, suggestions);
}

/** Downloads the PDF of the saved version. */
export function* pdfSaga() {
  const report: ReportState = yield select(selectReportState);
  const { caseId, baseSeq } = report.data;
  if (!caseId) return;
  yield put(assistActions.GET_PDF());
  try {
    const response: Response = yield call(
      fetch,
      `/api/cases/${caseId}/report/pdf?seq=${baseSeq}`,
      { headers: { Accept: "application/pdf" } },
    );
    if (!response.ok)
      throw new ApiRequestError(response.status, null, null, null, null);
    const blob: Blob = yield call([response, response.blob]);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `report-${caseId.slice(0, 8)}-v${baseSeq}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    yield put(assistActions.GET_PDF_SUCCEEDED());
  } catch (error) {
    const failure =
      error instanceof ApiRequestError
        ? error
        : new ApiRequestError(0, null, null, null, null);
    if (!isUnavailable(failure) && failure.status !== 0)
      logger.error(
        "report: pdf failed",
        { caseId, status: failure.status },
        error,
      );
    yield put(
      assistActions.GET_PDF_FAILED({
        error: toRequestError(failure),
        unavailable: isUnavailable(failure),
      }),
    );
    yield call(failedStripSaga, failure, "pdfFailed");
  }
}

/** @returns The assist watchers. */
export const assistEffects = (): ForkEffect[] => [
  takeLatest(assistActions.CONCLUSION_REQUESTED.type, conclusionSaga),
  takeLatest(assistActions.REVIEW_REQUESTED.type, reviewSaga),
  takeLatest(reportActions.CHANGED.type, autoCheckSaga),
  takeLatest(assistActions.PDF_REQUESTED.type, pdfSaga),
  takeEvery(assistActions.APPLY_SUGGESTION.type, applySaga),
  takeEvery(
    [
      assistActions.SUGGESTION_APPLIED.type,
      assistActions.DISMISS_SUGGESTION.type,
      assistActions.SUGGESTIONS_APPLIED.type,
      assistActions.DISMISS_SUGGESTIONS.type,
    ],
    resyncSaga,
  ),
  takeEvery(
    caseActions.OPENED.type,
    function* (action: ReturnType<typeof caseActions.OPENED>) {
      shown = [];
      yield put(assistActions.RESET({ caseId: action.payload.id }));
    },
  ),
];
