/**
 * Log sessions: which session the Voice pane shows and new phrases join.
 *
 * When a case opens (or closes), the sessions of that case are read; the newest one continues when
 * it ended less than `sessionGapMinutes` ago, else a new session starts (stored with its first
 * phrase). A phrase after such a pause also starts a new session. Picking a session in the pane's
 * switcher reads its log and makes it current.
 */
import type { SagaIterator } from "redux-saga";
import { call, put, select, take, takeLatest } from "redux-saga/effects";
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
import { toRequestError } from "@/modules/user/sagas";
import type { RequestState } from "@/store/types";
import { selectCases } from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import { reasonOf } from "@/modules/voice/codes";
import { VOICE_CONFIG, type VoiceMode } from "@/modules/voice/config";
import { voiceActions } from "@/modules/voice/reducer";
import { selectVoiceSession } from "@/modules/voice/selectors";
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
 * Whether a session is recent enough to continue.
 *
 * @param session - The session.
 * @param at - Now (ISO time).
 * @returns True when it ended (or started) less than `sessionGapMinutes` before `at`.
 */
export const isSessionRecent = (session: VoiceSession, at: string): boolean =>
  Date.parse(at) - Date.parse(session.endedAt ?? session.startedAt) <
  VOICE_CONFIG.sessionGapMinutes * 60_000;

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
    title: patient ?? resolveVoiceStrings(DEFAULT_LOCALE).session.noCase,
    startedAt: at,
    endedAt: null,
  };
  return session;
}

/**
 * Makes sure a phrase joins the right session: the open case's, not paused too long, with its whole
 * log known (so the next seq is free); else a new one.
 *
 * @param at - When the phrase ended (ISO time).
 */
export function* ensureSessionSaga(at: string): SagaIterator {
  const session: VoiceSession | null = yield select(selectVoiceSession);
  const caseId: string | null = yield select(selectOpenCaseId);
  const complete: boolean = yield select(
    (state: { voice: { data: { nextCursor: number | null } } }) =>
      state.voice.data.nextCursor === null,
  );
  if (
    session &&
    session.caseId === caseId &&
    complete &&
    isSessionRecent(session, at)
  )
    return;
  yield put(
    voiceActions.SESSION_STARTED(yield call(freshSessionSaga, caseId, at)),
  );
}

/**
 * Reads the sessions of the open case; continues the newest when it is recent.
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
    const now = new Date().toISOString();
    if (own[0] && isSessionRecent(own[0], now))
      yield put(voiceActions.GET_SESSION({ id: own[0].id }));
    else
      yield put(
        voiceActions.SESSION_STARTED(yield call(freshSessionSaga, caseId, now)),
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
 * Reads a session's log and makes it current.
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
      nextCursor: number | null;
    } = yield call(
      apiRequest<typeof answer>,
      `/api/voice/sessions/${encodeURIComponent(action.payload.id)}`,
    );
    const { userId: _userId, ...session } = answer.session;
    yield put(
      voiceActions.GET_SESSION_SUCCEEDED({
        session,
        utterances: answer.utterances.map((utterance) => ({
          ...utterance,
          steps: utterance.steps.map((step) => ({
            ...step,
            errorCode: step.errorCode ? reasonOf(step.errorCode) : null,
          })),
        })),
        nextCursor: answer.nextCursor,
      }),
    );
  } catch (error) {
    logger.warn("voice session not read", { id: action.payload.id });
    yield put(voiceActions.GET_SESSION_FAILED(toRequestError(error)));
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

/** @returns The session watchers. */
export const sessionEffects = () => [
  takeLatest(
    [caseActions.OPENED.type, caseActions.CLOSED.type],
    caseChangedSaga,
  ),
  takeLatest(voiceActions.GET_SESSIONS.type, getSessionsSaga),
  takeLatest(voiceActions.GET_SESSION.type, getSessionSaga),
];
