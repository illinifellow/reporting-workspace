/**
 * The "?" of the voice plate (`voice.help`): shows or hides the list of what voice understands in
 * the Voice pane. A closed pane is shown and a folded one unfolded first, with the list open; when
 * the list closes again (by "?", Esc or its own close) the pane goes back to closed or folded,
 * unless the reader closed or folded it by hand meanwhile.
 */
import type { SagaIterator } from "redux-saga";
import { put, select, takeEvery } from "redux-saga/effects";
import { voiceActions, type VoiceHelpFrom } from "@/modules/voice/reducer";
import {
  selectVoiceHelpFrom,
  selectVoiceHelpOpen,
} from "@/modules/voice/selectors";
import type { PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import {
  selectClosedPanes,
  selectFoldedPanes,
} from "@/modules/workstation/selectors";

/**
 * Brings the Voice pane into view when it is closed or folded and opens the list there,
 * remembering how the pane stood; toggles the list when the pane already shows.
 */
export function* helpPressedSaga(): SagaIterator {
  const closed: readonly PaneId[] = yield select(selectClosedPanes);
  const folded: readonly PaneId[] = yield select(selectFoldedPanes);
  const from: VoiceHelpFrom | null = closed.includes("voice")
    ? "closed"
    : folded.includes("voice")
      ? "folded"
      : null;
  if (!from) {
    yield put(voiceActions.SET_HELP(undefined));
    return;
  }
  yield put(
    from === "closed"
      ? workstationActions.SHOW_PANE("voice")
      : workstationActions.FOLD_PANE({ pane: "voice", kind: "expand" }),
  );
  yield put(voiceActions.SET_HELP(true));
  yield put(voiceActions.SET_HELP_FROM(from));
}

/** Once the list closes, puts the Voice pane back the way "?" found it. */
export function* helpClosedSaga(): SagaIterator {
  const open: boolean = yield select(selectVoiceHelpOpen);
  const from: VoiceHelpFrom | null = yield select(selectVoiceHelpFrom);
  if (open || !from) return;
  yield put(voiceActions.SET_HELP_FROM(null));
  yield put(
    from === "closed"
      ? workstationActions.CLOSE_PANE("voice")
      : workstationActions.FOLD_PANE({ pane: "voice", kind: "collapse" }),
  );
}

/**
 * The reader closed or folded the Voice pane by hand while "?" held it up: nothing is restored.
 *
 * @param action - `workstation/CLOSE_PANE` or `workstation/SET_FOLDED`.
 */
export function* paneChangedSaga(
  action:
    | ReturnType<typeof workstationActions.CLOSE_PANE>
    | ReturnType<typeof workstationActions.SET_FOLDED>,
): SagaIterator {
  const from: VoiceHelpFrom | null = yield select(selectVoiceHelpFrom);
  const hidden = workstationActions.CLOSE_PANE.match(action)
    ? action.payload === "voice"
    : action.payload.includes("voice");
  if (from && hidden) yield put(voiceActions.SET_HELP_FROM(null));
}

/** @returns The help watchers. */
export const helpEffects = () => [
  takeEvery(voiceActions.HELP_PRESSED.type, helpPressedSaga),
  takeEvery(voiceActions.SET_HELP.type, helpClosedSaga),
  takeEvery(
    [workstationActions.CLOSE_PANE.type, workstationActions.SET_FOLDED.type],
    paneChangedSaga,
  ),
];
