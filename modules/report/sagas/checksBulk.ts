/**
 * Fix all and Dismiss all of the report strip's check row: resolve every check without opening
 * the Checks panel. Fix all puts every clear edit (`planApplyAll`) into the text as one editor
 * transaction, so one undo takes them all back; a check whose quote is no longer in the text is
 * skipped and stays. Dismiss all closes every open laterality remark and AI suggestion. Each says
 * what it did in a transient strip notice; the Checks panel closes by itself when nothing is left
 * (`checksPanel.ts`).
 */
import { call, put, select } from "redux-saga/effects";
import { assistActions, type AssistSuggestion } from "@/modules/assist/reducer";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import { lateralityActions } from "@/modules/laterality/reducer";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import { planApplyAll, type BulkEdit } from "@/modules/report/checksBulk";
import { applyEdits } from "@/modules/report/editor/bridge";
import { reportActions } from "@/modules/report/reducer";
import { selectOpenChecks } from "@/modules/report/selectors";
import type { RootState } from "@/store/state";

/** Applies every open check with one clear edit, then says how many were applied and how many are left. */
export function* applyAllChecksSaga() {
  const laterality: LateralityIssue[] = yield select(
    selectOpenLateralityIssues,
  );
  const suggestions: AssistSuggestion[] = yield select(
    (state: RootState) => state.assist.data.suggestions,
  );
  const { count }: { count: number } = yield select(selectOpenChecks);
  const plan: BulkEdit[] = planApplyAll(laterality, suggestions);
  const applied: boolean[] = plan.length
    ? yield call(
        applyEdits,
        plan.map((entry) => entry.edit),
      )
    : [];
  const done = plan.filter((_entry, index) => applied[index]);
  const assistIds = done
    .filter((entry) => entry.source === "assist")
    .map((entry) => entry.id);
  // Laterality remarks leave once the check reads the new text; dismissing them now keeps the count
  // honest until it does.
  const lateralityIds = done
    .filter((entry) => entry.source === "laterality")
    .map((entry) => entry.id);
  if (assistIds.length)
    yield put(assistActions.SUGGESTIONS_APPLIED({ ids: assistIds }));
  if (lateralityIds.length)
    yield put(lateralityActions.DISMISS_ALL({ ids: lateralityIds }));
  // Removed stray blocks move the blocks after them up: the suggestions left follow, last first.
  const removed = done
    .filter((entry) => entry.edit.wholeBlock)
    .map((entry) => entry.edit.blockIndex as number)
    .sort((first, second) => second - first);
  for (const blockIndex of removed)
    yield put(assistActions.BLOCK_REMOVED({ blockIndex }));
  const left = Math.max(0, count - done.length);
  yield put(
    reportActions.SET_STRIP({
      key: left ? "checksAppliedLeft" : "checksApplied",
      tone: "default",
      params: { applied: done.length, left },
    }),
  );
}

/** Dismisses every open laterality remark and AI suggestion, then says how many. */
export function* dismissAllChecksSaga() {
  const laterality: LateralityIssue[] = yield select(
    selectOpenLateralityIssues,
  );
  const suggestions: AssistSuggestion[] = yield select(
    (state: RootState) => state.assist.data.suggestions,
  );
  if (laterality.length)
    yield put(
      lateralityActions.DISMISS_ALL({
        ids: laterality.map((issue) => issue.id),
      }),
    );
  if (suggestions.length)
    yield put(
      assistActions.DISMISS_SUGGESTIONS({
        ids: suggestions.map((suggestion) => suggestion.id),
      }),
    );
  yield put(
    reportActions.SET_STRIP({
      key: "checksDismissed",
      tone: "default",
      params: { count: laterality.length + suggestions.length },
    }),
  );
}
