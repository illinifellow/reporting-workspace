/**
 * Sagas of the laterality check: it runs `debounceMs` after the report's text settles (and when a
 * report loads or is replaced), keeps check marks on the phrases it flags (removed
 * when the remark is dismissed or gone), and applies a remark's fix as one editor transaction that
 * the normal autosave stores.
 */
import {
  call,
  delay,
  put,
  select,
  takeEvery,
  takeLatest,
  type ForkEffect,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import {
  analyzeLaterality,
  LATERALITY_CONFIG,
  type LateralityIssue,
} from "@/modules/laterality/analyze";
import { lateralityActions } from "@/modules/laterality/reducer";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import { CHECK_ID_PREFIX } from "@/modules/report/checkIds";
import { lateralityMarkOf } from "@/modules/report/checkKinds";
import {
  highlight,
  rangeOfQuote,
  removeHighlights,
  replaceQuote,
  selectByQuote,
} from "@/modules/report/editor/bridge";
import { reportActions } from "@/modules/report/reducer";
import type { RootState } from "@/store/state";

/** Highlight ids of the remarks shown now. */
let shown: string[] = [];

/**
 * Marks every open remark in the text in the side's colour (and takes off the old marks):
 * `fixable` when it proposes a replacement, `warning` for an advisory with none.
 *
 * @param issues - Open remarks.
 */
export const syncHighlights = (issues: LateralityIssue[]): void => {
  removeHighlights(shown);
  shown = [];
  for (const issue of issues) {
    if (!issue.quote) continue;
    const range = rangeOfQuote(issue.quote, issue.blockIndex);
    if (!range) continue;
    const mark = lateralityMarkOf(issue);
    const id = highlight(
      mark.highlight,
      range.from,
      range.to,
      `${CHECK_ID_PREFIX.laterality}${issue.id}`,
      mark.color,
    );
    if (id) shown.push(id);
  }
};

/** Runs the check after the text settles. */
export function* analyzeSaga() {
  yield delay(LATERALITY_CONFIG.debounceMs);
  const { report }: RootState = yield select((state: RootState) => state);
  const document = report.data.unsavedDocument ?? report.data.savedDocument;
  if (!report.data.caseId || !document) return;
  const issues = analyzeLaterality({
    document,
    clinicalHistory: report.data.clinicalHistory,
  });
  yield put(lateralityActions.ANALYZED({ caseId: report.data.caseId, issues }));
  if (report.ui.mounted)
    yield call(syncHighlights, yield select(selectOpenLateralityIssues));
}

/**
 * Applies a remark's fix.
 *
 * @param action - `laterality/FIX`.
 */
export function* fixSaga(action: ReturnType<typeof lateralityActions.FIX>) {
  const issues: LateralityIssue[] = yield select(
    (state: RootState) => state.laterality.data.issues,
  );
  const fix = issues.find((candidate) => candidate.id === action.payload.id)
    ?.fixes?.[action.payload.index];
  if (!fix) return;
  const replaced: boolean = yield call(
    replaceQuote,
    fix.quote,
    fix.replacement,
    undefined,
    fix.blockIndex,
  );
  if (replaced && fix.select)
    yield call(selectByQuote, fix.select, fix.blockIndex);
}

/** Takes the highlight off a dismissed remark. */
export function* dismissSaga() {
  yield call(syncHighlights, yield select(selectOpenLateralityIssues));
}

/** @returns The laterality watchers. */
export const lateralityEffects = (): ForkEffect[] => [
  takeLatest(
    [
      reportActions.CHANGED.type,
      reportActions.GET_REPORT_SUCCEEDED.type,
      reportActions.REPLACED.type,
      reportActions.MERGED.type,
      reportActions.EDITOR_MOUNTED.type,
    ],
    analyzeSaga,
  ),
  takeEvery(lateralityActions.FIX.type, fixSaga),
  takeEvery(
    [lateralityActions.DISMISS.type, lateralityActions.DISMISS_ALL.type],
    dismissSaga,
  ),
  takeEvery(caseActions.CLOSED.type, function* () {
    shown = [];
    yield put(lateralityActions.CLEARED());
  }),
];
