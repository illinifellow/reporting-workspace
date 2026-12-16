/**
 * @file The chunk saga: turns the first chunk that will not load into one sticky notice offering to
 * reload the page, and reloads it when the reader asks. Raised once per page: later failures have
 * the same cure.
 */
import { createAction } from "@reduxjs/toolkit";
import { eventChannel, type EventChannel } from "redux-saga";
import { call, fork, put, take, takeEvery } from "redux-saga/effects";
import { listenForChunkLoadFailures } from "@/modules/chunk";
import rawStrings from "@/modules/chunk/strings.yaml";
import { DEFAULT_LOCALE, defineStrings } from "@/modules/i18n";
import { logger } from "@/modules/logger";
import { noticesActions } from "@/modules/notices/reducer";

/** Reloads the page; the button of the reload offer dispatches it. */
export const RELOAD_PAGE = createAction("chunk/RELOAD_PAGE");

const resolveChunkStrings = defineStrings<{ failed: string; reload: string }>(
  rawStrings,
  "modules/chunk/strings.yaml",
);

/**
 * @returns A channel of chunk load failures, each wrapped in an object: a saga `take` throws a bare
 *   `Error` taken from a channel instead of returning it.
 */
const failureChannel = (): EventChannel<{ error: Error }> =>
  eventChannel((emit) =>
    listenForChunkLoadFailures((error) => emit({ error })),
  );

/** Offers the reload once, on the first chunk that will not load. */
export function* offerReloadSaga() {
  const channel: EventChannel<{ error: Error }> = yield call(failureChannel);
  const { error }: { error: Error } = yield take(channel);
  channel.close();
  logger.error("a part of the application could not be loaded", {}, error);
  const strings = resolveChunkStrings(DEFAULT_LOCALE);
  yield put(
    noticesActions.SHOW({
      kind: "error",
      message: strings.failed,
      button: { label: strings.reload, action: RELOAD_PAGE() },
      sticky: true,
    }),
  );
}

/** Reloads the page. */
function* reloadPageSaga() {
  yield call([window.location, window.location.reload]);
}

/** @returns The chunk module's watchers. */
export const chunkEffects = () => [
  fork(offerReloadSaga),
  takeEvery(RELOAD_PAGE.type, reloadPageSaga),
];
