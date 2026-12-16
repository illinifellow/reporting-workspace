/**
 * Sagas of the `user` slice: load the profile, sign out.
 *
 * A 401 on load means the session ended: the browser goes to the sign-in page. Sign-out revokes the
 * session on the server and goes to the sign-in page whatever the answer (the cookie is cleared by
 * the server; a failed request leaves nothing usable behind either).
 */
import { call, put, takeLatest } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { navigateTo } from "@/modules/navigation";
import { userActions, type MeResponse } from "@/modules/user/reducer";
import type { RequestError } from "@/store/types";

/** Sign-in page path. */
const LOGIN_PATH = "/login";

/**
 * Maps a thrown value to the slice's error.
 *
 * @param error - Thrown value.
 * @returns Contract code, `NETWORK`, or `null`.
 */
export const toRequestError = (error: unknown): RequestError =>
  error instanceof ApiRequestError
    ? (error.code ?? (error.status === 0 ? "NETWORK" : null))
    : null;

/**
 * The browser's time zone: every local day, hour and "now" of the statistics is cut in it.
 *
 * @returns IANA zone name.
 */
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Loads `GET /api/me`; when the stored time zone differs from the browser's, stores the browser's
 * (`PATCH /api/me`), so statistics and read facts use the clock the reader sees.
 */
export function* getMeSaga() {
  try {
    const me: MeResponse = yield call(apiRequest<MeResponse>, "/api/me");
    const timezone = browserTimeZone();
    const profile: MeResponse["user"] =
      me.user.timezone === timezone
        ? me.user
        : yield call(apiRequest<MeResponse["user"]>, "/api/me", {
            method: "PATCH",
            body: { timezone },
            idempotencyKey: uuidv7(),
          });
    yield put(userActions.GET_ME_SUCCESS({ ...me, user: profile }));
  } catch (error) {
    yield put(userActions.GET_ME_FAILURE(toRequestError(error)));
    if (error instanceof ApiRequestError && error.status === 401)
      yield call(navigateTo, LOGIN_PATH);
    else logger.error("profile load failed", {}, error);
  }
}

/** Signs out. */
export function* deleteSessionSaga() {
  try {
    yield call(apiRequest<void>, "/api/session", { method: "DELETE" });
    yield put(userActions.DELETE_SESSION_SUCCESS());
  } catch (error) {
    yield put(userActions.DELETE_SESSION_FAILURE(toRequestError(error)));
    logger.warn("sign-out request failed", {}, error);
  }
  yield call(navigateTo, LOGIN_PATH);
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const userEffects = () => [
  takeLatest(userActions.GET_ME.type, getMeSaga),
  takeLatest(userActions.DELETE_SESSION.type, deleteSessionSaga),
];
