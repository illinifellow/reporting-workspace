/**
 * Effects of the live screen map: each `uimap/ACT` is carried out on the page; one that cannot be
 * done is recorded, logged and told in the status bar.
 */
import type { SagaIterator } from "redux-saga";
import { call, put, takeEvery } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { statusActions } from "@/modules/status/reducer";
import { performUiAction } from "@/modules/uimap/perform";
import { uimapActions } from "@/modules/uimap/reducer";

/**
 * Carries out one generic action.
 *
 * @param action - `uimap/ACT`.
 */
export function* actSaga(
  action: ReturnType<typeof uimapActions.ACT>,
): SagaIterator {
  const reason: string | null = yield call(performUiAction, action.payload);
  if (!reason) return;
  logger.warn("generic action not done", { kind: action.payload.kind, reason });
  yield put(uimapActions.FAILED({ action: action.payload, reason }));
  yield put(
    statusActions.POST({
      source: "voice",
      key: "uiActionFailed",
      tone: "warn",
    }),
  );
}

/**
 * The module's watchers, registered once by the root saga.
 *
 * @returns The forked watchers.
 */
export const uimapEffects = () => [takeEvery(uimapActions.ACT.type, actSaga)];
