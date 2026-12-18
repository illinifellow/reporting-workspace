/**
 * Log sessions: which session the Voice pane shows and new phrases join. Sessions switch by
 * themselves: every case has one session of its own, kept for good and continued each time the case
 * opens again; with no case open the user's one General session (no case) is active. Loading the
 * page (once the reader is known), opening or closing a case reads that session's whole log; a
 * session never stored yet starts empty and is stored with its first phrase. The server keeps one
 * session per case and one General session per user, so a session made while the server holds
 * one would be refused, and every phrase logged in it with it.
 */
import type { SagaIterator } from "redux-saga";
import {
  call,
  put,
  select,
  take,
  takeLatest,
  takeLeading,
} from "redux-saga/effects";
import { caseActions } from "@/modules/case/reducer";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { apiRequest } from "@/modules/http";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import { patientActions } from "@/modules/patient/reducer";
import {
  selectCaseInfo,
  selectCaseInfoRequest,
} from "@/modules/patient/selectors";
import type { CaseInfo } from "@/modules/patient/types";
import { userActions } from "@/modules/user/reducer";
import { toRequestError } from "@/modules/user/sagas";
import type { RequestState } from "@/store/types";
import { selectCases } from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import { reasonOf } from "@/modules/voice/codes";
import type { VoiceMode } from "@/modules/voice/config";
import { voiceActions } from "@/modules/voice/reducer";
import {
  selectVoiceSession,
  selectVoiceSessions,
  selectVoiceUtterances,
} from "@/modules/voice/selectors";
import { resolveVoiceStrings } from "@/modules/voice/strings";
import type {
  VoiceSession,
  VoiceStep,
  VoiceUtterance,
} from "@/modules/voice/types";

/** A step as the log API returns it (error codes stored upper-case). */
type StoredStep = Omit<VoiceStep, "errorCode"> & { errorCode: string | null };

/** An utterance as the log API returns it. */
type StoredUtterance = Omit<VoiceUtterance, "steps" | "mode"> & {
  mode: VoiceMode;
  steps: StoredStep[];
};

/**
 * A stored phrase as the log keeps it (error codes back to reasons).
 *
 * @param utterance - As the API returns it.
 * @returns The log's phrase.
 */
const fromStored = (utterance: StoredUtterance): VoiceUtterance => ({
  ...utterance,
  steps: utterance.steps.map((step) => ({
    ...step,
    errorCode: step.errorCode ? reasonOf(step.errorCode) : null,
  })),
});

/**
 * The stored session of a case.
 *
 * @param sessions - Stored sessions, newest first.
 * @param caseId - The case, or `null` for the General session.
 * @returns The newest session of that case (there is one per case), or `undefined` when none is
 *   stored yet.
 */
export const sessionOf = (
  sessions: readonly VoiceSession[],
  caseId: string | null,
): VoiceSession | undefined =>
  sessions.find((session) => session.caseId === caseId);

/**
 * The patient's name from the case's details, waiting for their read when it is still running. A
 * case opened by its address is opened before the worklist arrives, so the worklist alone cannot
 * name it.
 *
 * @param caseId - The open case.
 * @returns The name, or `undefined` when the details could not be read.
 */
export function* patientNameSaga(
  caseId: string,
): SagaIterator<string | undefined> {
  const known: CaseInfo | undefined = yield select(selectCaseInfo(caseId));
  if (known) return known.patient.displayName;
  const request: RequestState = yield select(selectCaseInfoRequest(caseId));
  if (request === "failure") return undefined;
  const settled:
    | ReturnType<typeof patientActions.GET_INFO_SUCCESS>
    | ReturnType<typeof patientActions.GET_INFO_FAILURE> = yield take(
    (action: { type: string; payload?: { caseId?: string } }) =>
      (patientActions.GET_INFO_SUCCESS.match(action) ||
        patientActions.GET_INFO_FAILURE.match(action)) &&
      action.payload?.caseId === caseId,
  );
  return patientActions.GET_INFO_SUCCESS.match(settled)
    ? settled.payload.info.patient.displayName
    : undefined;
}

/**
 * A new session for a case.
 *
 * @param caseId - The open case, or `null`.
 * @param at - Start (ISO time).
 * @returns The session, titled by the case's patient.
 */
function* freshSessionSaga(caseId: string | null, at: string) {
  const cases: WorklistCase[] = yield select(selectCases);
  const patient =
    cases.find((row) => row.id === caseId)?.patientName ??
    (caseId ? yield call(patientNameSaga, caseId) : undefined);
  const session: VoiceSession = {
    id: uuidv7(),
    caseId,
    title: patient ?? resolveVoiceStrings(DEFAULT_LOCALE).session.general,
    startedAt: at,
    endedAt: null,
  };
  return session;
}

/**
 * Makes sure a phrase joins the open case's session (the General one with no case open): the one
 * already current, else its stored session with its whole log, else a new one.
 *
 * @param at - When the phrase ended (ISO time).
 */
export function* ensureSessionSaga(at: string): SagaIterator {
  const session: VoiceSession | null = yield select(selectVoiceSession);
  const caseId: string | null = yield select(selectOpenCaseId);
  if (session && session.caseId === caseId) return;
  const stored = sessionOf(
    (yield select(selectVoiceSessions)) as VoiceSession[],
    caseId,
  );
  if (stored)
    yield call(getSessionSaga, voiceActions.GET_SESSION({ id: stored.id }));
  else
    yield put(
      voiceActions.SESSION_STARTED(yield call(freshSessionSaga, caseId, at)),
    );
}

/**
 * Reads the sessions of the open case (the General one with no case) and continues its session.
 *
 * @param action - `voice/GET_SESSIONS`.
 */
export function* getSessionsSaga(
  action: ReturnType<typeof voiceActions.GET_SESSIONS>,
): SagaIterator {
  const { caseId } = action.payload;
  try {
    const { sessions }: { sessions: VoiceSession[] } = yield call(
      apiRequest<{ sessions: VoiceSession[] }>,
      caseId
        ? `/api/voice/sessions?caseId=${encodeURIComponent(caseId)}`
        : "/api/voice/sessions",
    );
    const own = sessions.filter((session) => session.caseId === caseId);
    yield put(voiceActions.GET_SESSIONS_SUCCEEDED(own));
    const stored = sessionOf(own, caseId);
    if (stored)
      yield call(getSessionSaga, voiceActions.GET_SESSION({ id: stored.id }));
    else
      yield put(
        voiceActions.SESSION_STARTED(
          yield call(freshSessionSaga, caseId, new Date().toISOString()),
        ),
      );
  } catch (error) {
    logger.warn("voice sessions not read", { caseId });
    yield put(voiceActions.GET_SESSIONS_FAILED(toRequestError(error)));
    yield put(
      voiceActions.SESSION_STARTED(
        yield call(freshSessionSaga, caseId, new Date().toISOString()),
      ),
    );
  }
}

/**
 * Reads a session's latest phrases (one window, see `voice.pageSize` on the server) and makes it
 * current; earlier phrases are read when the reader scrolls back ({@link getOlderSaga}).
 *
 * @param action - `voice/GET_SESSION`.
 */
export function* getSessionSaga(
  action: ReturnType<typeof voiceActions.GET_SESSION>,
): SagaIterator {
  try {
    const answer: {
      session: VoiceSession & { userId?: string };
      utterances: StoredUtterance[];
      hasMore: boolean;
    } = yield call(
      apiRequest<typeof answer>,
      `/api/voice/sessions/${encodeURIComponent(action.payload.id)}`,
    );
    const { userId: _userId, ...session } = answer.session;
    yield put(
      voiceActions.GET_SESSION_SUCCEEDED({
        session,
        utterances: answer.utterances.map(fromStored),
        hasMore: answer.hasMore,
      }),
    );
  } catch (error) {
    logger.warn("voice session not read", { id: action.payload.id });
    yield put(voiceActions.GET_SESSION_FAILED(toRequestError(error)));
  }
}

/**
 * Reads the window of phrases said before the loaded log of the current session.
 */
export function* getOlderSaga(): SagaIterator {
  const session: VoiceSession | null = yield select(selectVoiceSession);
  const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
  const first = utterances.reduce<number | null>(
    (low, utterance) =>
      low === null ? utterance.seq : Math.min(low, utterance.seq),
    null,
  );
  if (!session || first === null) {
    yield put(
      voiceActions.GET_OLDER_SUCCEEDED({
        sessionId: session?.id ?? "",
        utterances: [],
        hasMore: false,
      }),
    );
    return;
  }
  try {
    const answer: { utterances: StoredUtterance[]; hasMore: boolean } =
      yield call(
        apiRequest<typeof answer>,
        `/api/voice/sessions/${encodeURIComponent(session.id)}?before=${first}`,
      );
    yield put(
      voiceActions.GET_OLDER_SUCCEEDED({
        sessionId: session.id,
        utterances: answer.utterances.map(fromStored),
        hasMore: answer.hasMore,
      }),
    );
  } catch (error) {
    logger.warn("earlier voice phrases not read", { id: session.id });
    yield put(voiceActions.GET_OLDER_FAILED(toRequestError(error)));
  }
}

/**
 * Reads the sessions of the case that opened or closed.
 *
 * @param action - `case/OPENED` or `case/CLOSED`.
 */
function* caseChangedSaga(
  action:
    | ReturnType<typeof caseActions.OPENED>
    | ReturnType<typeof caseActions.CLOSED>,
): SagaIterator {
  const caseId = caseActions.OPENED.match(action) ? action.payload.id : null;
  yield put(voiceActions.GET_SESSIONS({ caseId }));
}

/**
 * Reads the sessions of what is open once the reader is known. A page loaded with no case open
 * gets no `case/OPENED` or `case/CLOSED`, and without this read its General session stays
 * unknown, so the first phrase would start a second one.
 */
function* readerKnownSaga(): SagaIterator {
  const caseId: string | null = yield select(selectOpenCaseId);
  yield put(voiceActions.GET_SESSIONS({ caseId }));
}

/** @returns The session watchers. */
export const sessionEffects = () => [
  takeLatest(
    [caseActions.OPENED.type, caseActions.CLOSED.type],
    caseChangedSaga,
  ),
  takeLatest(userActions.GET_ME_SUCCESS.type, readerKnownSaga),
  takeLatest(voiceActions.GET_SESSIONS.type, getSessionsSaga),
  takeLatest(voiceActions.GET_SESSION.type, getSessionSaga),
  takeLeading(voiceActions.GET_OLDER.type, getOlderSaga),
];
