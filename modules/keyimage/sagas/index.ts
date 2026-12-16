/**
 * Sagas of the key-image contract across the window family (a viewer popped out to its own window).
 *
 * - routing: `keyImage/CAPTURE_ASKED` becomes a local `CAPTURE_REQUESTED` when the viewer it names
 *   (or, without a name, an active viewer) is in this window, else a `CAPTURE_FORWARDED` the window
 *   family mirrors; a window receiving a forwarded request it hosts the viewer of turns it into a
 *   local `CAPTURE_REQUESTED`. The answers (`CAPTURED`, `CAPTURE_FAILED`) are mirrored back to every
 *   window, so the report's window inserts the frame;
 * - availability: the window that shows the report editor announces whether a key image would be
 *   inserted now (`AVAILABILITY_CHANGED`, mirrored) whenever that changes, when its editor goes away,
 *   and when a window that just started asks (`AVAILABILITY_ASKED`).
 *
 * Echo loops cannot form: the window family posts only actions dispatched in the window itself, and
 * a mirrored action arrives marked remote.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  delay,
  put,
  select,
  takeEvery,
  type ForkEffect,
} from "redux-saga/effects";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { selectActiveInstanceId } from "@/modules/ohifext/selectors";
import type { CaptureRequestedPayload } from "@/modules/keyimage/types";
import { selectLocalKeyImageBlock } from "@/modules/report/selectors";
import { isRemoteAction } from "@/modules/winsync/mirrored";
import { winsyncActions, type WindowRole } from "@/modules/winsync/reducer";
import type { PaneId } from "@/modules/workstation/panes";
import type { RootState } from "@/store/state";

/**
 * Whether a pane is shown in this window.
 *
 * @param state - Root state.
 * @param pane - Pane id (a viewer instance id is its pane id).
 * @returns For a pane window, whether it is that pane; for the main window, whether the pane is not
 *   popped out.
 */
export const hostsPane = (state: RootState, pane: string): boolean => {
  const role: WindowRole | null = state.winsync.data.role;
  if (role?.kind === "pane") return role.pane === pane;
  return !state.workstation.data.popped.includes(pane as PaneId);
};

/**
 * Whether this window captures a request itself.
 *
 * @param state - Root state.
 * @param request - The request.
 * @returns True when the named viewer is here, or, without a name, when an active viewer is here.
 */
export const capturesHere = (
  state: RootState,
  request: CaptureRequestedPayload,
): boolean => {
  const instanceId =
    request.viewport?.instanceId ?? selectActiveInstanceId(state) ?? null;
  return instanceId !== null && hostsPane(state, instanceId);
};

/**
 * Routes a capture the report asked for.
 *
 * @param action - `keyImage/CAPTURE_ASKED`.
 */
export function* askedSaga(
  action: ReturnType<typeof keyImageActions.CAPTURE_ASKED>,
) {
  const state: RootState = yield select((root: RootState) => root);
  yield put(
    capturesHere(state, action.payload)
      ? keyImageActions.CAPTURE_REQUESTED(action.payload)
      : keyImageActions.CAPTURE_FORWARDED(action.payload),
  );
}

/**
 * Takes on a request another window forwarded, when its viewer is here.
 *
 * @param action - `keyImage/CAPTURE_FORWARDED`.
 */
export function* forwardedSaga(
  action: ReturnType<typeof keyImageActions.CAPTURE_FORWARDED>,
) {
  if (!isRemoteAction(action)) return;
  const state: RootState = yield select((root: RootState) => root);
  if (capturesHere(state, action.payload))
    yield put(keyImageActions.CAPTURE_REQUESTED(action.payload));
}

let announced: { hosted: boolean; block: string | null } | null = null;

/**
 * Announces this window's availability when it changed (or when asked).
 *
 * @param action - Any action.
 */
export function* availabilitySaga(action: UnknownAction) {
  if (
    isRemoteAction(action) &&
    action.type !== keyImageActions.AVAILABILITY_ASKED.type
  )
    return;
  if (action.type === keyImageActions.AVAILABILITY_CHANGED.type) return;
  const state: RootState = yield select((root: RootState) => root);
  const hosted = state.report.ui.mounted;
  const block = hosted ? selectLocalKeyImageBlock(state) : null;
  const asked = action.type === keyImageActions.AVAILABILITY_ASKED.type;
  // A window that never hosted the editor stays silent; one that lost it says so once.
  if (!hosted && !announced?.hosted) return;
  if (!asked && announced?.hosted === hosted && announced?.block === block)
    return;
  if (asked && !hosted) return;
  announced = { hosted, block };
  yield put(keyImageActions.AVAILABILITY_CHANGED({ hosted, block }));
}

/** Once the window family runs, asks the editor's window for its availability. */
function* startSaga() {
  // The window family starts its mirroring in the same tick; ask once it listens.
  yield delay(0);
  yield put(keyImageActions.AVAILABILITY_ASKED());
}

/** @returns The key-image watchers. */
export const keyImageEffects = (): ForkEffect[] => [
  takeEvery(keyImageActions.CAPTURE_ASKED.type, askedSaga),
  takeEvery(keyImageActions.CAPTURE_FORWARDED.type, forwardedSaga),
  takeEvery("*", availabilitySaga),
  takeEvery(winsyncActions.START.type, startSaga),
];
