/**
 * Sagas of the `user` slice: load the profile, sign out.
 *
 * A lapsed session never reaches here: the request waits for the sign-in cover (`modules/reauth`).
 * Sign-out revokes the
 * session on the server and goes to the sign-in page whatever the answer (the cookie is cleared by
 * the server; a failed request leaves nothing usable behind either).
 */
import { call, put, takeLatest } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { navigateTo } from "@/modules/navigation";
import { noticesActions } from "@/modules/notices/reducer";
import { LOGIN_PATH } from "@/modules/routes";
import { readClientTimezone } from "@/modules/timezone";
import {
  userActions,
  type MeResponse,
  type UserProfile,
} from "@/modules/user/reducer";
import rawStrings from "@/modules/user/strings.yaml";
import { DEFAULT_LOCALE, defineStrings } from "@/modules/i18n";
import type { RequestError } from "@/store/types";

/** Copy of the profile save notices. */
const resolveProfileStrings = defineStrings<{ profileSaveFailed: string }>(
  rawStrings,
  "modules/user/strings.yaml",
);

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
 * Loads `GET /api/me`; when the stored time zone differs from the browser's, stores the browser's
 * (`PATCH /api/me`), so statistics and read facts use the clock the reader sees.
 */
export function* getMeSaga() {
  try {
    const me: MeResponse = yield call(apiRequest<MeResponse>, "/api/me");
    const timezone = readClientTimezone();
    const profile: MeResponse["user"] =
      !timezone || me.user.timezone === timezone
        ? me.user
        : yield call(apiRequest<MeResponse["user"]>, "/api/me", {
            method: "PATCH",
            body: { timezone },
            idempotencyKey: uuidv7(),
          });
    yield put(userActions.GET_ME_SUCCESS({ ...me, user: profile }));
  } catch (error) {
    yield put(userActions.GET_ME_FAILURE(toRequestError(error)));
    logger.error("profile load failed", {}, error);
  }
}

/**
 * Stores profile fields (`PATCH /api/me`) and takes the profile the server answers with; a refusal
 * or a lost connection keeps the stored profile, shows a notice and is logged.
 *
 * @param action - `PATCH_PROFILE` with the fields to store.
 */
export function* patchProfileSaga(
  action: ReturnType<typeof userActions.PATCH_PROFILE>,
) {
  try {
    const profile: UserProfile = yield call(
      apiRequest<UserProfile>,
      "/api/me",
      { method: "PATCH", body: action.payload, idempotencyKey: uuidv7() },
    );
    yield put(userActions.PATCH_PROFILE_SUCCESS(profile));
  } catch (error) {
    yield put(userActions.PATCH_PROFILE_FAILURE(toRequestError(error)));
    yield put(
      noticesActions.SHOW({
        kind: "error",
        message: resolveProfileStrings(DEFAULT_LOCALE).profileSaveFailed,
      }),
    );
    logger.error(
      "profile save failed",
      { fields: Object.keys(action.payload).join(",") },
      error,
    );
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
  takeLatest(userActions.PATCH_PROFILE.type, patchProfileSaga),
  takeLatest(userActions.DELETE_SESSION.type, deleteSessionSaga),
];
