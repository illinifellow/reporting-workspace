/**
 * @file Sagas of the `attention` slice.
 *
 * - raise: a request for attention marks its pane only while the pane is out of sight;
 * - clear: after every change of what the reader sees (a pane shown, folded or unfolded, popped
 *   out, the layout read or reset) a marked pane now in sight loses its mark; focusing a pane
 *   clears it at once, before the focus saga has revealed it.
 */
import { put, select, takeEvery } from "redux-saga/effects";
import {
  attentionActions,
  type AttentionReason,
} from "@/modules/attention/reducer";
import {
  selectAttentionMarks,
  selectPaneInSight,
} from "@/modules/attention/selectors";
import type { PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import type { RootState } from "@/store/state";

/**
 * Marks the pane of a request for attention when the reader cannot see it.
 *
 * @param action - `attention/RAISE_ATTENTION`.
 */
export function* raiseAttentionSaga(
  action: ReturnType<typeof attentionActions.RAISE_ATTENTION>,
) {
  const inSight: boolean = yield select((state: RootState) =>
    selectPaneInSight(state, action.payload.pane),
  );
  if (!inSight) yield put(attentionActions.MARK_ATTENTION(action.payload));
}

/** Drops the mark of every marked pane the reader can see now. */
export function* clearInSightSaga() {
  const marks: Partial<Record<PaneId, AttentionReason>> =
    yield select(selectAttentionMarks);
  for (const pane of Object.keys(marks) as PaneId[]) {
    const inSight: boolean = yield select((state: RootState) =>
      selectPaneInSight(state, pane),
    );
    if (inSight) yield put(attentionActions.CLEAR_ATTENTION({ pane }));
  }
}

/**
 * Drops the mark of the pane the reader focuses.
 *
 * @param action - `workstation/FOCUS_PANE`.
 */
export function* clearFocusedSaga(
  action: ReturnType<typeof workstationActions.FOCUS_PANE>,
) {
  const marks: Partial<Record<PaneId, AttentionReason>> =
    yield select(selectAttentionMarks);
  if (marks[action.payload])
    yield put(attentionActions.CLEAR_ATTENTION({ pane: action.payload }));
}

/** Workstation actions after which a marked pane may have come into sight. */
export const SIGHT_CHANGES = [
  workstationActions.SET_FOLDED.type,
  workstationActions.SHOW_PANE.type,
  workstationActions.PANE_POPPED.type,
  workstationActions.PANE_RETURNED.type,
  workstationActions.READ_SHELL_SUCCESS.type,
  workstationActions.RESET_LAYOUT.type,
];

/** @returns The watchers of the attention module. */
export const attentionEffects = () => [
  takeEvery(attentionActions.RAISE_ATTENTION.type, raiseAttentionSaga),
  takeEvery(workstationActions.FOCUS_PANE.type, clearFocusedSaga),
  takeEvery(SIGHT_CHANGES, clearInSightSaga),
];
