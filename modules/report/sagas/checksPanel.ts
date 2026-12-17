/**
 * Closes the Checks panel once the reader resolved everything in it: while the panel is open, the
 * count of open checks of the same case falling to zero (the last item applied, fixed or dismissed)
 * closes it. A panel opened on an empty list stays open: nothing fell to zero.
 */
import { put, select, take } from "redux-saga/effects";
import { reportActions, type ReportPanel } from "@/modules/report/reducer";
import { selectOpenChecks } from "@/modules/report/selectors";
import type { RootState } from "@/store/state";

/** What the saga compares between two actions. */
interface ChecksView {
  caseId: string | null;
  panel: ReportPanel | null;
  count: number;
}

/**
 * @param state - Root state.
 * @returns The open case, its side panel and its open checks count.
 */
export const selectChecksView = (state: RootState): ChecksView => ({
  caseId: state.report.data.caseId,
  panel: state.report.ui.panel,
  count: selectOpenChecks(state).count,
});

/**
 * @param previous - The view before an action.
 * @param next - The view after it.
 * @returns Whether the Checks panel closes: open on the same case, its last check just resolved.
 */
export const shouldCloseChecks = (
  previous: ChecksView,
  next: ChecksView,
): boolean =>
  next.panel === "checks" &&
  previous.panel === "checks" &&
  previous.caseId === next.caseId &&
  previous.count > 0 &&
  next.count === 0;

/** Watches every action for the last open check of the open Checks panel going away. */
export function* checksPanelSaga() {
  let previous: ChecksView = yield select(selectChecksView);
  for (;;) {
    yield take("*");
    const next: ChecksView = yield select(selectChecksView);
    if (shouldCloseChecks(previous, next)) {
      yield put(reportActions.SET_PANEL(null));
      previous = { ...next, panel: null };
      continue;
    }
    previous = next;
  }
}
