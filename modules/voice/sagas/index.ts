/**
 * The voice sagas: listening (`sagas/listen`), understanding and carrying out phrases
 * (`sagas/understand`), log sessions (`sagas/sessions`), the default mode from Settings → Voice,
 * and the floating transcript's spot, kept on this computer and in the synced state.
 */
import type { SagaIterator } from "redux-saga";
import {
  call,
  fork,
  put,
  select,
  takeEvery,
  takeLatest,
} from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { settingsActions } from "@/modules/settings/reducer";
import { writeSyncedSaga } from "@/modules/statesync";
import { stateSyncActions } from "@/modules/statesync/reducer";
import { readSetting } from "@/modules/storage";
import { workstationActions } from "@/modules/workstation/reducer";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { voiceActions } from "@/modules/voice/reducer";
import { selectVoiceListen } from "@/modules/voice/selectors";
import { listenWatcherSaga } from "@/modules/voice/sagas/listen";
import { helpEffects } from "@/modules/voice/sagas/help";
import { sessionEffects } from "@/modules/voice/sagas/sessions";
import {
  bargeInSaga,
  understandWatcherSaga,
} from "@/modules/voice/sagas/understand";

/**
 * Whether a value is a stored spot of the floating transcript.
 *
 * @param value - A stored value.
 * @returns True for `{ x, y }` of finite numbers.
 */
export const isFloatingSpot = (
  value: unknown,
): value is { x: number; y: number } =>
  typeof value === "object" &&
  value !== null &&
  Number.isFinite((value as { x?: unknown }).x) &&
  Number.isFinite((value as { y?: unknown }).y);

/**
 * Reads the floating transcript's spot kept on this computer.
 *
 * @returns Saga iterator.
 */
function* readFloatingSaga(): SagaIterator {
  try {
    const stored: unknown = yield call(
      readSetting,
      VOICE_CONFIG.floating.stateKey,
    );
    if (isFloatingSpot(stored)) yield put(voiceActions.SET_FLOATING(stored));
  } catch (error) {
    logger.error("voice floating spot not read", {}, error);
  }
}

/**
 * Keeps a dropped spot of the floating transcript.
 *
 * @param action - `voice/FLOATING_DROPPED`.
 */
function* writeFloatingSaga(
  action: ReturnType<typeof voiceActions.FLOATING_DROPPED>,
): SagaIterator {
  try {
    yield call(writeSyncedSaga, VOICE_CONFIG.floating.stateKey, action.payload);
  } catch (error) {
    logger.error("voice floating spot not written", {}, error);
  }
}

/**
 * Follows the default mode of Settings → Voice while not listening (a listening session keeps the
 * mode it was switched to).
 *
 * @param action - Preferences read, or one preference set.
 */
function* followModeSaga(
  action:
    | ReturnType<typeof settingsActions.READ_PREFERENCES_SUCCESS>
    | ReturnType<typeof settingsActions.SET_PREFERENCE>,
): SagaIterator {
  const mode = settingsActions.READ_PREFERENCES_SUCCESS.match(action)
    ? action.payload.voice.mode
    : action.payload.section === "voice" && action.payload.key === "mode"
      ? action.payload.value
      : null;
  if (!mode) return;
  const listen: ReturnType<typeof selectVoiceListen> =
    yield select(selectVoiceListen);
  if (listen !== "listening") yield put(voiceActions.SET_MODE(mode));
}

/** @returns The voice watchers. */
export const voiceEffects = () => [
  fork(listenWatcherSaga),
  fork(understandWatcherSaga),
  takeEvery(voiceActions.HEARD.type, bargeInSaga),
  // Read again once the synced keys are in line with the server, and whenever the spot changed on
  // another computer.
  takeLatest(
    (action: { type: string; payload?: { key?: string } }) =>
      action.type === workstationActions.START.type ||
      action.type === stateSyncActions.HYDRATE_SUCCESS.type ||
      (action.type === stateSyncActions.KEY_CHANGED.type &&
        action.payload?.key === VOICE_CONFIG.floating.stateKey),
    readFloatingSaga,
  ),
  ...sessionEffects(),
  ...helpEffects(),
  takeLatest(voiceActions.FLOATING_DROPPED.type, writeFloatingSaga),
  takeEvery(
    [
      settingsActions.READ_PREFERENCES_SUCCESS.type,
      settingsActions.SET_PREFERENCE.type,
    ],
    followModeSaga,
  ),
];
