/**
 * From a finished phrase to steps in the log, and the steps carried out one by one.
 *
 * While a phrase is being said (`voice/PARTIAL`), each of its clauses closed by a joiner that the
 * matcher knows runs at once (`partialSaga`). Each `voice/HEARD` (and each click on a question's
 * choice) is handled in order: the phrase joins
 * the current session's log, the fast path or the planner turns it into steps, and the steps go to
 * the executor's queue. The executor runs while the next phrase is still being understood, so
 * commands happen as they are said. Each step goes through `command/INVOKE` with `source: "voice"`,
 * exactly as a click would: the command's own schema and availability decide, and the step records
 * whether it ran or why not. The pane a step acts on gets the focus and its focus ring, which fades
 * a moment after the last step. A step that fails cancels the rest of its phrase. When a phrase's
 * steps are settled, the phrase is written to the outbound journal (`POST /api/voice/utterances`),
 * so the log reaches the server even after a time offline.
 *
 * A step whose command cannot be taken back (`config.yaml` → `confirm`) is not run on the first
 * word: the phrase becomes a yes/no question. "Cancel" said while a series runs stops it at once
 * (`bargeInSaga`), the step waiting to start included. "Undo that" takes back the last phrase that
 * changed something (`modules/voice/undo.ts`). Without the planner (offline, or the assistant not
 * answering) the local phrases keep working and a phrase only the planner knows is marked not
 * understood, with the reason in the status bar. Retry on a refused step (`voice/STEP_RETRIED`)
 * puts its phrase back in the executor's queue, which runs the step again. User Timing marks (`voice:heard`,
 * `voice:step`) measure how soon the first step starts after the phrase ended.
 */
import type { Action } from "@reduxjs/toolkit";
import type { SagaIterator, Task } from "redux-saga";
import { buffers, channel, type Channel } from "redux-saga";
import {
  actionChannel,
  call,
  cancel,
  delay,
  fork,
  getContext,
  put,
  race,
  select,
  setContext,
  take,
} from "redux-saga/effects";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { findCommand } from "@/modules/command/catalog";
import { commandActions, type CommandOutcome } from "@/modules/command/reducer";
import {
  commandBlockOf,
  selectCommandContext,
  selectLastCommand,
} from "@/modules/command/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import type { CommandContext } from "@/modules/command/types";
import { apiRequest } from "@/modules/http";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { logger } from "@/modules/logger";
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import { selectViewerStudies } from "@/modules/ohifext/selectors";
import { appendWrite, outboxActions } from "@/modules/outbox";
import { hasQuote, textBeforeCaret } from "@/modules/report/editor/bridge";
import { statusActions } from "@/modules/status/reducer";
import { toRequestError } from "@/modules/user/sagas";
import { selectVisibleCases } from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import { isPaneId, type PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import {
  selectFocusedPane,
  selectPoppedPanes,
} from "@/modules/workstation/selectors";
import { isRemoteAction } from "@/modules/winsync/mirrored";
import { claimPhrase } from "@/modules/voice/claims";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { errorCodeOf } from "@/modules/voice/codes";
import {
  joinClauses,
  matchClause,
  splitClauses,
  suggestPhrases,
  type MatchSources,
} from "@/modules/voice/matcher";
import {
  matchSources,
  planContext,
  planTools,
  stepLabel,
} from "@/modules/voice/planner";
import { snapshotUi, type UiSnapshot } from "@/modules/uimap/snapshot";
import { voiceActions, type HeardPayload } from "@/modules/voice/reducer";
import { routeUtterance } from "@/modules/voice/route";
import { matchControl } from "@/modules/voice/grammar";
import { matchForm } from "@/modules/voice/matcher";
import { planUndo, readUndoPoint, type UndoPoint } from "@/modules/voice/undo";
import type { RootState } from "@/store/state";
import {
  selectVoiceCancelledAt,
  selectVoiceMode,
  selectVoicePlanFailed,
  selectVoiceQuestion,
  selectVoiceSession,
  selectVoiceUtterances,
} from "@/modules/voice/selectors";
import { ensureSessionSaga } from "@/modules/voice/sagas/sessions";
import { resolveVoiceStrings } from "@/modules/voice/strings";
import type {
  PlannedStep,
  VoicePlan,
  VoiceStep,
  VoiceMissReason,
  VoiceSession,
  VoiceStepSource,
  VoiceUtterance,
} from "@/modules/voice/types";

/** The pane the executor leaves voice alone in: steps never take the focus to it. */
const VOICE_PANE: PaneId = "voice";

/** How long a step waits for its command's outcome, ms. */
const OUTCOME_TIMEOUT_MS = 5000;

const commandStrings = resolveCommandStrings(DEFAULT_LOCALE);
const voiceStrings = resolveVoiceStrings(DEFAULT_LOCALE);

/** Commands asked about before they run. */
const CONFIRM = new Set(VOICE_CONFIG.confirm.commands);

/** Saga context key of the undo notes: one per phrase, newest last. */
export const UNDO_CONTEXT = "voiceUndo";

/** A phrase's undo note. */
interface UndoEntry {
  utteranceId: string;
  point: UndoPoint;
}

/** HTTP statuses that mean the planner was not reached (no network, gateway down). */
const UNREACHED = new Set([0, 502, 503, 504]);

/**
 * Sets a User Timing mark where the browser has them (none in tests without a DOM).
 *
 * @param name - The mark.
 * @param detail - What it marks.
 */
const mark = (name: string, detail: Record<string, unknown>) => {
  if (typeof performance !== "undefined" && "mark" in performance)
    performance.mark(name, { detail });
};

/**
 * @param text - A copy template.
 * @param params - Its `{name}` values.
 * @returns The text with the values in.
 */
const fill = (text: string, params: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => params[name] ?? whole);

/**
 * Notes what a new phrase may change, so "undo that" can put it back.
 *
 * @param utteranceId - The phrase.
 */
function* rememberSaga(utteranceId: string): SagaIterator {
  const history: UndoEntry[] | undefined = yield getContext(UNDO_CONTEXT);
  if (!history) return;
  const openCaseId: string | null = yield select(selectOpenCaseId);
  const point: UndoPoint = yield select((state: RootState) =>
    readUndoPoint(state, openCaseId),
  );
  history.push({ utteranceId, point });
  history.splice(0, Math.max(0, history.length - VOICE_CONFIG.undo.depth));
}

/**
 * What the local matcher reads now: the offered commands' schemas, their names, the listed cases.
 *
 * @returns Saga iterator yielding the sources.
 */
function* sourcesSaga() {
  const context: CommandContext = yield select(selectCommandContext);
  const cases: WorklistCase[] = yield select(selectVisibleCases);
  return matchSources(
    context,
    commandStrings,
    cases,
    () => readScreen()?.controls ?? [],
  ) as MatchSources;
}

/**
 * The map of the controls on screen, or `null` where there is no page (tests without a DOM).
 *
 * @returns The snapshot, or `null`.
 */
const readScreen = (): UiSnapshot | null => {
  if (typeof document === "undefined") return null;
  try {
    return snapshotUi(document);
  } catch (error) {
    logger.error("screen map not read", {}, error);
    return null;
  }
};

/**
 * Builds the log steps of planned steps.
 *
 * @param planned - The steps.
 * @param source - Fast path or planner.
 * @param cases - The listed cases (for labels).
 * @param firstSeq - Seq of the first step.
 * @returns Pending log steps.
 */
export const logSteps = (
  planned: readonly PlannedStep[],
  source: VoiceStepSource,
  cases: readonly WorklistCase[],
  firstSeq = 0,
): VoiceStep[] =>
  planned.map((step, index) => ({
    id: uuidv7(),
    seq: firstSeq + index,
    commandId: step.commandId,
    args: step.args ?? null,
    label: stepLabel(step, voiceStrings, commandStrings, cases),
    source,
    status: "pending",
    errorCode: null,
    startedAt: null,
    finishedAt: null,
  }));

/**
 * Asks the planner.
 *
 * @param text - The phrase, or the words of it still to be done.
 * @param utterance - Its log entry.
 * @returns The plan, or `null` when the planner was offline, failed (both told in the status bar)
 *   or the phrase was cancelled while it waited.
 */
function* requestPlanSaga(text: string, utterance: VoiceUtterance) {
  const context: CommandContext = yield select(selectCommandContext);
  if (!context.online) {
    yield put(voiceActions.PLAN_FAILED("NETWORK"));
    yield put(
      statusActions.POST({
        source: "voice",
        key: "voiceOffline",
        tone: "warn",
      }),
    );
    return null;
  }
  const cases: WorklistCase[] = yield select(selectVisibleCases);
  const openCaseId: string | null = yield select(selectOpenCaseId);
  const studies: ViewerStudy[] = yield select(selectViewerStudies);
  const mode = utterance.mode;
  const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
  const done = utterances
    .flatMap((entry) => entry.steps)
    .filter((step) => step.status === "done")
    .slice(-VOICE_CONFIG.planner.maxDone)
    .map((step) => ({ commandId: step.commandId, args: step.args ?? {} }));
  yield put(voiceActions.PLAN_STARTED());
  try {
    const { plan }: { plan?: VoicePlan } = yield race({
      plan: call(apiRequest<VoicePlan>, VOICE_CONFIG.planner.path, {
        method: "POST",
        body: {
          utterance: text,
          mode,
          tools: planTools(context, commandStrings),
          context: planContext({
            cases,
            openCaseId,
            studies,
            screen: context.screen,
            focusedPane: context.focusedPane,
            mode,
            reportText: textBeforeCaret(),
            ui: readScreen(),
          }),
          done,
        },
      }),
      cancelled: take(voiceActions.CANCEL.type),
    });
    yield put(voiceActions.PLAN_FINISHED());
    return plan ?? null;
  } catch (error) {
    const status = (error as { status?: number }).status;
    const failure = toRequestError(error);
    logger.warn("voice plan failed", { status });
    yield put(voiceActions.PLAN_FAILED(failure));
    yield put(
      statusActions.POST({
        source: "voice",
        key:
          failure === "NETWORK" || status === undefined || UNREACHED.has(status)
            ? "voiceOffline"
            : "voicePlanFailed",
        tone: "error",
      }),
    );
    return null;
  }
}

/**
 * Whether every step of an utterance has settled.
 *
 * @param utteranceId - The utterance.
 * @returns Saga iterator yielding true when all its steps are done (none failed or cancelled).
 */
function* settledSaga(utteranceId: string): SagaIterator<boolean> {
  while (true) {
    const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
    const steps =
      utterances.find((entry) => entry.id === utteranceId)?.steps ?? [];
    if (
      !steps.some(
        (step) => step.status === "pending" || step.status === "running",
      )
    )
      return steps.every((step) => step.status === "done");
    yield take([voiceActions.STEP_UPDATED.type, voiceActions.CANCEL.type]);
  }
}

/**
 * Adds planned steps to an utterance and queues them.
 *
 * @param utteranceId - The utterance.
 * @param planned - The steps.
 * @param source - Fast path or planner.
 * @param queue - The executor's queue.
 * @param confirmed - Whether the reader already confirmed them; when not and one of them cannot be
 *   taken back (`confirm`), they wait as a yes/no question instead.
 * @returns Saga iterator yielding whether the steps were queued (false: asked first).
 */
function* addStepsSaga(
  utteranceId: string,
  planned: readonly PlannedStep[],
  source: VoiceStepSource,
  queue: Channel<string>,
  confirmed = false,
): SagaIterator<boolean> {
  const risky = confirmed
    ? undefined
    : planned.find((step) => CONFIRM.has(step.commandId));
  if (risky) {
    const title = commandStrings.titles[risky.commandId] ?? risky.commandId;
    const action = title.charAt(0).toLowerCase() + title.slice(1);
    yield put(
      voiceActions.QUESTION_ASKED({
        utteranceId,
        text: fill(voiceStrings.confirm.text, { action: title }),
        choices: [
          {
            label: fill(voiceStrings.confirm.yes, { action }),
            steps: [...planned],
          },
          { label: voiceStrings.confirm.no, steps: [] },
        ],
        confirm: true,
      }),
    );
    return false;
  }
  const cases: WorklistCase[] = yield select(selectVisibleCases);
  const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
  const already =
    utterances.find((entry) => entry.id === utteranceId)?.steps.length ?? 0;
  yield put(
    voiceActions.STEPS_ADDED({
      utteranceId,
      steps: logSteps(planned, source, cases, already),
    }),
  );
  queue.put(utteranceId);
  return true;
}

/**
 * Asks the planner for words the fast path did not know, round after round: a plan whose later
 * part needs the state its steps make (a case not open yet) returns that part as `rest`, which is
 * planned again once the steps ran.
 *
 * @param words - The words to plan.
 * @param utterance - Their utterance.
 * @param queue - The executor's queue.
 * @returns Saga iterator yielding whether any step or question came (false too when the planner
 *   could not be asked: the phrase is then not understood, with the reason in the status bar).
 */
function* planRoundsSaga(
  words: string,
  utterance: VoiceUtterance,
  queue: Channel<string>,
): SagaIterator<boolean> {
  let left = words;
  let produced = false;
  for (
    let round = 0;
    left && round < VOICE_CONFIG.planner.maxRounds;
    round += 1
  ) {
    const plan: VoicePlan | null = yield call(requestPlanSaga, left, utterance);
    if (!plan) return produced;
    if (plan.question) {
      yield put(
        voiceActions.QUESTION_ASKED({
          utteranceId: utterance.id,
          ...plan.question,
        }),
      );
      return true;
    }
    if (!plan.steps.length) return produced;
    produced = true;
    const queued: boolean = yield call(
      addStepsSaga,
      utterance.id,
      plan.steps,
      "ai",
      queue,
    );
    if (!queued || !plan.rest) return true;
    const ran: boolean = yield call(settledSaga, utterance.id);
    if (!ran) return true;
    left = plan.rest;
  }
  return produced;
}

/**
 * Marks an utterance nothing was made of, with phrases close to what was said.
 *
 * @param utterance - The utterance.
 * @param tell - Whether to say so in the status bar (not when it already says why: offline).
 * @param reason - Why: `unreachable` when the planner was needed and could not be reached or
 *   refused, `nothingToUndo` when "undo" found nothing to take back, `noCase` / `manyCases` when a
 *   case named by its patient fits none or several; `unclear` by default.
 * @param candidates - Phrases to offer instead of the ones close to what was said (the fitting
 *   patients' "open <name>"); absent: the close phrases.
 */
function* notUnderstoodSaga(
  utterance: VoiceUtterance,
  tell = true,
  reason: VoiceMissReason = "unclear",
  candidates?: string[],
): SagaIterator {
  const sources: MatchSources = yield call(sourcesSaga);
  yield put(
    voiceActions.NOT_UNDERSTOOD({
      utteranceId: utterance.id,
      suggestions: candidates
        ? candidates
        : reason === "nothingToUndo"
          ? []
          : suggestPhrases(
              utterance.text,
              sources,
              VOICE_CONFIG.planner.suggestions,
            ),
      reason,
    }),
  );
  if (tell)
    yield put(
      statusActions.POST({
        source: "voice",
        key: "voiceNotUnderstood",
        params: { text: utterance.text },
        tone: "warn",
      }),
    );
}

/**
 * Turns one phrase into log steps and queues them: the fast path first, the planner for what it
 * does not know (all of it, or the rest after the steps it knew, once those ran). The utterance is
 * journalled when its steps settled.
 *
 * @param heard - The phrase.
 * @param queue - The executor's queue (utterance ids).
 */
export function* understandSaga(
  heard: HeardPayload,
  queue: Channel<string>,
  early: EarlyRun | null = null,
): SagaIterator {
  mark("voice:heard", { text: heard.text });
  yield call(ensureSessionSaga, heard.endedAt);
  const question: ReturnType<typeof selectVoiceQuestion> =
    yield select(selectVoiceQuestion);
  const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
  const started = early
    ? utterances.find((entry) => entry.id === early.utteranceId)
    : undefined;
  let utterance: VoiceUtterance;
  let words = heard.text;
  if (started && early) {
    utterance = { ...started, text: heard.text };
    yield put(
      voiceActions.UTTERANCE_UPDATED({
        utteranceId: started.id,
        text: heard.text,
        confidence: heard.confidence,
        endedAt: heard.endedAt,
      }),
    );
    words = joinClauses(splitClauses(heard.text).slice(early.clauses));
  } else {
    const mode: ReturnType<typeof selectVoiceMode> =
      yield select(selectVoiceMode);
    utterance = {
      id: heard.id,
      seq: utterances.reduce((top, entry) => Math.max(top, entry.seq + 1), 0),
      mode,
      text: heard.text,
      confidence: heard.confidence,
      startedAt: heard.startedAt,
      endedAt: heard.endedAt,
      steps: [],
      live: true,
    };
    yield put(voiceActions.UTTERANCE_ADDED(utterance));
    yield call(rememberSaga, utterance.id);
  }
  try {
    yield call(
      carryOutSaga,
      { ...heard, text: words },
      utterance,
      question,
      queue,
      Boolean(started),
    );
  } finally {
    yield call(sessionOfOpenCaseSaga);
    yield put(voiceActions.UTTERANCE_SETTLED(utterance.id));
  }
}

/**
 * Waits, up to `sessionWaitMs`, until the voice log is the session of the case open now: a phrase
 * that opened another case stays live (followed into the new session's log) until that session is
 * read, however slowly the case and its log load, so it shows in that case's log once.
 *
 * @returns Saga iterator; ends once the session fits, its reading failed, or the wait ran out.
 */
function* sessionOfOpenCaseSaga(): SagaIterator {
  const fits = (session: VoiceSession | null, caseId: string | null) =>
    (session?.caseId ?? null) === caseId;
  const caseId: string | null = yield select(selectOpenCaseId);
  if (fits((yield select(selectVoiceSession)) as VoiceSession | null, caseId))
    return;
  yield race({
    read: call(function* () {
      while (true) {
        const action: Action = yield take([
          voiceActions.SESSION_STARTED.type,
          voiceActions.GET_SESSION_SUCCEEDED.type,
          voiceActions.GET_SESSION_FAILED.type,
        ]);
        if (voiceActions.GET_SESSION_FAILED.match(action)) return;
        const open: string | null = yield select(selectOpenCaseId);
        if (
          fits((yield select(selectVoiceSession)) as VoiceSession | null, open)
        )
          return;
      }
    }),
    timeout: delay(VOICE_CONFIG.sessionWaitMs),
  });
}

/** A phrase whose first commands already run while it is still being said. */
export interface EarlyRun {
  utteranceId: string;
  /** Clauses of the phrase already carried out. */
  clauses: number;
  /** Whether a clause was met that waits for the whole phrase. */
  stopped: boolean;
}

/** Commands that wait for the whole phrase. */
const NEVER_EARLY = new Set(VOICE_CONFIG.earlyRun.never);

/**
 * Runs the commands of a phrase still being said: each clause closed by a joiner that the matcher
 * knows runs at once, until one it does not know (the rest then waits for the whole phrase).
 *
 * @param text - The phrase so far.
 * @param early - What already runs of it, or `null`.
 * @param queue - The executor's queue.
 * @returns Saga iterator yielding what runs of the phrase now, or `null`.
 */
export function* partialSaga(
  text: string,
  early: EarlyRun | null,
  queue: Channel<string>,
): SagaIterator<EarlyRun | null> {
  if (!VOICE_CONFIG.earlyRun.enabled || early?.stopped) return early;
  if ((yield select(selectVoiceMode)) !== "command") return early;
  if (yield select(selectVoiceQuestion)) return early;
  const closed = splitClauses(text).slice(0, -1);
  let state = early;
  if (closed.length <= (state?.clauses ?? 0)) return state;
  const sources: MatchSources = yield call(sourcesSaga);
  for (let index = state?.clauses ?? 0; index < closed.length; index += 1) {
    const step = matchClause(closed[index].clause, sources);
    if (!step || NEVER_EARLY.has(step.commandId))
      return state ? { ...state, stopped: true } : null;
    if (!state) {
      const at = new Date().toISOString();
      yield call(ensureSessionSaga, at);
      const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
      const mode: ReturnType<typeof selectVoiceMode> =
        yield select(selectVoiceMode);
      const utterance: VoiceUtterance = {
        id: uuidv7(),
        seq: utterances.reduce((top, entry) => Math.max(top, entry.seq + 1), 0),
        mode,
        text,
        confidence: null,
        startedAt: at,
        endedAt: at,
        steps: [],
        live: true,
      };
      yield put(voiceActions.UTTERANCE_ADDED(utterance));
      yield call(rememberSaga, utterance.id);
      state = { utteranceId: utterance.id, clauses: 0, stopped: false };
    }
    yield call(addStepsSaga, state.utteranceId, [step], "fast", queue);
    state = { ...state, clauses: index + 1 };
  }
  return state;
}

/**
 * Carries out one logged phrase: the fast path, the planner's rounds, the journal.
 *
 * @param heard - The phrase.
 * @param utterance - Its log entry.
 * @param question - The question waiting before it, or `null`.
 * @param queue - The executor's queue.
 * @param begun - Whether its first commands already ran while it was said (`heard.text` is then
 *   only the words after them, planned once those ran).
 */
function* carryOutSaga(
  heard: HeardPayload,
  utterance: VoiceUtterance,
  question: ReturnType<typeof selectVoiceQuestion>,
  queue: Channel<string>,
  begun = false,
): SagaIterator {
  const mode = utterance.mode;
  if (begun && !heard.text) {
    yield call(settledSaga, utterance.id);
    yield call(journalSaga, utterance.id);
    return;
  }
  if (begun) yield call(settledSaga, utterance.id);
  // "Cancel" said after this phrase, while it waited for its turn: it is dropped.
  const cancelledAt: string | null = yield select(selectVoiceCancelledAt);
  if (cancelledAt && cancelledAt > heard.endedAt && !begun) {
    yield call(journalSaga, utterance.id);
    return;
  }
  const sources: MatchSources = yield call(sourcesSaga);
  const route = routeUtterance({
    text: heard.text,
    mode,
    question,
    sources,
    textBefore: mode === "dictation" ? textBeforeCaret() : "",
    quoteExists: hasQuote,
  });
  if (route.kind === "cancel") {
    yield put(voiceActions.CANCEL(heard.endedAt));
    yield call(journalSaga, utterance.id);
    return;
  }
  // A confirmation is answered or dropped: any other phrase leaves it unanswered (no).
  if (question?.confirm && !(route.kind === "steps" && route.answered))
    yield put(voiceActions.QUESTION_CLEARED());
  if (route.kind === "undo") {
    yield call(undoSaga, utterance, queue);
    yield call(settledSaga, utterance.id);
    yield call(journalSaga, utterance.id);
    return;
  }
  let produced = false;
  let told = false;
  if (route.kind === "steps") {
    if (route.answered) yield put(voiceActions.QUESTION_CLEARED());
    const queued: boolean = yield call(
      addStepsSaga,
      utterance.id,
      route.steps,
      route.source,
      queue,
      route.answered,
    );
    produced = true;
    if (queued && route.rest) {
      const ran: boolean = yield call(settledSaga, utterance.id);
      if (ran) yield call(planRoundsSaga, route.rest, utterance, queue);
    }
  } else if (route.kind === "plan") {
    produced = yield call(planRoundsSaga, heard.text, utterance, queue);
    // The planner's failure is already in the status bar (offline, unreachable, refused).
    told = (yield select(selectVoicePlanFailed)) as boolean;
  }
  // A phrase "cancel" stopped while it was being planned was not misunderstood: it was cancelled.
  const stoppedAt: string | null = yield select(selectVoiceCancelledAt);
  const stopped = Boolean(stoppedAt && stoppedAt > heard.endedAt);
  if (route.kind === "miss")
    yield call(
      notUnderstoodSaga,
      utterance,
      true,
      route.reason,
      route.suggestions,
    );
  else if (!produced && !begun && !stopped && route.kind !== "nothing")
    yield call(
      notUnderstoodSaga,
      utterance,
      !told,
      told ? "unreachable" : "unclear",
    );
  if (yield select(selectVoiceQuestion)) return;
  yield call(settledSaga, utterance.id);
  yield call(journalSaga, utterance.id);
}

/**
 * Takes back the newest phrase that changed something: its undo note against the state now, and
 * the inverse of its steps, run as steps of the undo phrase. Phrases already undone, and undo
 * phrases themselves, are skipped, so saying it again reaches further back.
 *
 * @param utterance - The undo phrase.
 * @param queue - The executor's queue.
 */
function* undoSaga(
  utterance: VoiceUtterance,
  queue: Channel<string>,
): SagaIterator {
  const history: UndoEntry[] = (yield getContext(UNDO_CONTEXT)) ?? [];
  const own = history.findIndex((entry) => entry.utteranceId === utterance.id);
  if (own >= 0) history.splice(own, 1);
  const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
  while (history.length) {
    const entry = history.pop() as UndoEntry;
    const target = utterances.find((item) => item.id === entry.utteranceId);
    if (!target?.steps.some((step) => step.status === "done")) continue;
    const openCaseId: string | null = yield select(selectOpenCaseId);
    const now: UndoPoint = yield select((state: RootState) =>
      readUndoPoint(state, openCaseId),
    );
    const plan = planUndo(entry.point, now, target.steps);
    if (plan.steps.length)
      yield call(addStepsSaga, utterance.id, plan.steps, "fast", queue, true);
    if (plan.left.length)
      yield put(
        statusActions.POST({
          source: "voice",
          key: plan.steps.length ? "voiceUndoPartly" : "voiceNothingToUndo",
          params: {
            commands: plan.left
              .map((id) => commandStrings.titles[id] ?? id)
              .join(", "),
          },
          tone: "warn",
        }),
      );
    if (plan.steps.length || plan.left.length) return;
  }
  yield call(notUnderstoodSaga, utterance, false, "nothingToUndo");
  yield put(
    statusActions.POST({
      source: "voice",
      key: "voiceNothingToUndo",
      tone: "warn",
    }),
  );
}

/**
 * Barge-in: "cancel" (or "stop listening") stops what runs at once — the steps not started, the
 * one waiting to start, and phrases said before it still waiting their turn — without waiting for
 * its own turn in the queue.
 *
 * @param action - `voice/HEARD`.
 */
export function* bargeInSaga(
  action: ReturnType<typeof voiceActions.HEARD>,
): SagaIterator {
  const text = action.payload.text;
  const intent = matchControl(text) ?? matchControl(matchForm(text));
  if (intent !== "cancel" && intent !== "stopListening") return;
  if (!(yield call(carriesOutSaga, action, false))) return;
  yield put(voiceActions.CANCEL(action.payload.endedAt));
}

/**
 * Turns a clicked choice of the waiting question into steps of its utterance, journalled once
 * they settled.
 *
 * @param choice - Index of the choice.
 * @param queue - The executor's queue.
 */
export function* answerSaga(
  choice: number,
  queue: Channel<string>,
): SagaIterator {
  const question: ReturnType<typeof selectVoiceQuestion> =
    yield select(selectVoiceQuestion);
  if (!question) return;
  const picked = question.choices[choice];
  if (!picked) return;
  yield put(voiceActions.QUESTION_CLEARED());
  yield call(
    addStepsSaga,
    question.utteranceId,
    picked.steps,
    "ai",
    queue,
    true,
  );
  yield fork(function* () {
    yield call(settledSaga, question.utteranceId);
    yield call(journalSaga, question.utteranceId);
  });
}

/**
 * The pane a command acts on, from its own pane or its surface.
 *
 * @param commandId - Command id.
 * @param args - Its arguments.
 * @param context - Command context.
 * @returns The pane, or `null` (a command of no pane, or of the Voice pane itself).
 */
export const paneOfCommand = (
  commandId: string,
  args: unknown,
  context: CommandContext,
): PaneId | null => {
  const command = findCommand(commandId);
  if (!command) return null;
  const surface = command.surface?.(args, context) ?? null;
  const fromSurface = surface?.startsWith("pane.") ? surface.slice(5) : null;
  const pane =
    command.pane ?? (fromSurface && isPaneId(fromSurface) ? fromSurface : null);
  return pane && pane !== VOICE_PANE ? pane : null;
};

/**
 * Waits for the outcome of one invocation.
 *
 * @param requestId - The invocation's request id.
 * @returns Its outcome, or `null` when none came in time.
 */
function* outcomeSaga(requestId: string) {
  const last: CommandOutcome | null = yield select(selectLastCommand);
  if (last?.requestId === requestId) return last;
  const { outcome } = yield race({
    outcome: take(
      (action: Action): boolean =>
        (commandActions.INVOKED.match(action) ||
          commandActions.REFUSED.match(action)) &&
        action.payload.requestId === requestId,
    ),
    timeout: delay(OUTCOME_TIMEOUT_MS),
  });
  if (!outcome) return null;
  const action = outcome as
    | ReturnType<typeof commandActions.INVOKED>
    | ReturnType<typeof commandActions.REFUSED>;
  return commandActions.REFUSED.match(action)
    ? action.payload
    : { ...action.payload, reason: null };
}

/** Reasons a step waits out: the step before it is still taking effect. */
const WAIT_FOR = new Set(VOICE_CONFIG.executor.waitFor);

/**
 * Waits while a step cannot run for a reason the previous step is still removing (the case it
 * opened still loading), up to the configured time; the step then runs, or fails for its reason.
 *
 * @param step - The step.
 */
function* waitUntilPossibleSaga(step: VoiceStep): SagaIterator {
  const command = findCommand(step.commandId);
  if (!command) return;
  const { waitMs, pollMs } = VOICE_CONFIG.executor;
  for (let waited = 0; waited < waitMs; waited += pollMs) {
    const context: CommandContext = yield select(selectCommandContext);
    const block = commandBlockOf(command, context, step.args ?? undefined);
    if (!block || !WAIT_FOR.has(block)) return;
    yield delay(pollMs);
  }
}

/**
 * The command a step runs: its own, or — when that does not apply now — the first of its
 * alternatives (`executor.alternatives`) that does, written into the log step.
 *
 * @param utteranceId - Its utterance.
 * @param step - The step.
 * @returns Saga iterator yielding the command id to invoke.
 */
function* alternativeSaga(
  utteranceId: string,
  step: VoiceStep,
): SagaIterator<string> {
  const command = findCommand(step.commandId);
  const alternatives = VOICE_CONFIG.executor.alternatives[step.commandId];
  if (!command || !alternatives) return step.commandId;
  const context: CommandContext = yield select(selectCommandContext);
  const args = step.args ?? undefined;
  if (!commandBlockOf(command, context, args)) return step.commandId;
  const fits = alternatives.find((id) => {
    const other = findCommand(id);
    return other && !commandBlockOf(other, context, args);
  });
  if (!fits) return step.commandId;
  const cases: WorklistCase[] = yield select(selectVisibleCases);
  yield put(
    voiceActions.STEP_UPDATED({
      utteranceId,
      stepId: step.id,
      patch: {
        commandId: fits,
        label: stepLabel(
          { commandId: fits, args: step.args ?? undefined },
          voiceStrings,
          commandStrings,
          cases,
        ),
      },
    }),
  );
  return fits;
}

/**
 * What a step can change: the workspace's slices (the ones any running step touches left out) and
 * the controls on screen.
 *
 * @returns Saga iterator yielding the slices and the screen map's text.
 */
function* effectPrintSaga(): SagaIterator<{
  slices: unknown[];
  screen: string;
}> {
  const state: Record<string, unknown> = yield select();
  const ignored = new Set(VOICE_CONFIG.executor.effectIgnores);
  return {
    slices: [
      ...Object.keys(state)
        .filter((key) => !ignored.has(key))
        .map((key) => state[key]),
      ...VOICE_CONFIG.executor.effectAlso.map((path) =>
        path
          .split(".")
          .reduce<unknown>(
            (value, key) =>
              (value as Record<string, unknown> | undefined)?.[key],
            state,
          ),
      ),
    ],
    screen: JSON.stringify(readScreen()?.controls ?? null),
  };
}

/**
 * Whether a step changed anything within `effectMs` of its command's answer.
 *
 * @param before - The print taken before the step ran.
 * @returns Saga iterator yielding true once a slice or the screen changed.
 */
function* tookEffectSaga(before: {
  slices: unknown[];
  screen: string;
}): SagaIterator<boolean> {
  const { effectMs, pollMs } = VOICE_CONFIG.executor;
  for (let waited = 0; ; waited += pollMs) {
    const now: { slices: unknown[]; screen: string } =
      yield call(effectPrintSaga);
    if (
      now.slices.some((slice, index) => slice !== before.slices[index]) ||
      now.screen !== before.screen
    )
      return true;
    if (waited >= effectMs) return false;
    yield delay(pollMs);
  }
}

/**
 * Carries out one step.
 *
 * @param utteranceId - Its utterance.
 * @param step - The step.
 * @returns Whether it ran (false too when "cancel" came while it waited to start).
 */
function* runStepSaga(utteranceId: string, step: VoiceStep) {
  mark("voice:step", { commandId: step.commandId });
  yield put(
    voiceActions.STEP_UPDATED({
      utteranceId,
      stepId: step.id,
      patch: { status: "running", startedAt: new Date().toISOString() },
    }),
  );
  const context: CommandContext = yield select(selectCommandContext);
  const pane = paneOfCommand(step.commandId, step.args, context);
  if (pane) {
    const focused: PaneId = yield select(selectFocusedPane);
    if (focused !== pane) yield put(workstationActions.FOCUS_PANE(pane));
    yield put(workstationActions.SET_FOCUS_HIGHLIGHT(true));
  }
  const { cancelled } = yield race({
    ready: call(waitUntilPossibleSaga, step),
    cancelled: take(voiceActions.CANCEL.type),
  });
  const commandId: string = yield call(alternativeSaga, utteranceId, step);
  if (cancelled) {
    yield put(
      voiceActions.STEP_UPDATED({
        utteranceId,
        stepId: step.id,
        patch: { status: "cancelled", finishedAt: new Date().toISOString() },
      }),
    );
    return false;
  }
  const before: { slices: unknown[]; screen: string } =
    yield call(effectPrintSaga);
  yield put(
    commandActions.INVOKE({
      id: commandId,
      args: step.args ?? undefined,
      source: "voice",
      requestId: step.id,
    }),
  );
  const outcome: CommandOutcome | null = yield call(outcomeSaga, step.id);
  const popped: PaneId[] = yield select(
    (state: RootState) => state.workstation.data.popped,
  );
  // A step that answered but changed nothing did not do what was asked: it is refused, with why.
  const reason = !outcome
    ? "noAnswer"
    : (outcome.reason ??
      ((pane && popped.includes(pane)) || (yield call(tookEffectSaga, before))
        ? null
        : "noEffect"));
  yield put(
    voiceActions.STEP_UPDATED({
      utteranceId,
      stepId: step.id,
      patch: {
        status: reason ? "failed" : "done",
        errorCode: reason,
        finishedAt: new Date().toISOString(),
      },
    }),
  );
  return !reason;
}

/**
 * Carries out the pending steps of one utterance in order; a failed step cancels the rest.
 *
 * @param utteranceId - The utterance.
 */
function* runUtteranceSaga(utteranceId: string): SagaIterator {
  for (let index = 0; ; index += 1) {
    const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
    const steps =
      utterances.find((entry) => entry.id === utteranceId)?.steps ?? [];
    if (index >= steps.length) return;
    const step = steps[index];
    if (step.status !== "pending") continue;
    const ran: boolean = yield call(runStepSaga, utteranceId, step);
    if (!ran)
      for (const rest of steps.slice(index + 1))
        if (rest.status === "pending")
          yield put(
            voiceActions.STEP_UPDATED({
              utteranceId,
              stepId: rest.id,
              patch: {
                status: "cancelled",
                finishedAt: new Date().toISOString(),
              },
            }),
          );
  }
}

/**
 * Writes one settled utterance with its steps to the outbound journal.
 *
 * @param utteranceId - The utterance.
 */
export function* journalSaga(utteranceId: string): SagaIterator {
  const session: ReturnType<typeof selectVoiceSession> =
    yield select(selectVoiceSession);
  const utterances: VoiceUtterance[] = yield select(selectVoiceUtterances);
  const utterance = utterances.find((entry) => entry.id === utteranceId);
  if (!session || !utterance) return;
  try {
    yield call(appendWrite, {
      lane: VOICE_CONFIG.journal.lane,
      kind: VOICE_CONFIG.journal.kind,
      caseId: session.caseId,
      subject: utterance.text.slice(0, 80),
      epoch: null,
      request: {
        path: "/api/voice/utterances",
        method: "POST",
        body: {
          session: {
            id: session.id,
            caseId: session.caseId,
            title: session.title.slice(0, 200),
            startedAt: session.startedAt,
          },
          utterance: {
            id: utterance.id,
            seq: utterance.seq,
            mode: utterance.mode,
            text: utterance.text.slice(0, 5000),
            confidence: utterance.confidence,
            startedAt: utterance.startedAt,
            endedAt: utterance.endedAt,
          },
          steps: utterance.steps.map((step) => ({
            id: step.id,
            seq: step.seq,
            commandId: step.commandId,
            args: step.args ?? null,
            label: step.label.slice(0, 300),
            source: step.source,
            status: step.status,
            errorCode: step.errorCode ? errorCodeOf(step.errorCode) : null,
            startedAt: step.startedAt,
            finishedAt: step.finishedAt,
          })),
        },
      },
    });
    yield put(voiceActions.SESSION_STORED());
    yield put(outboxActions.KICK());
  } catch (error) {
    logger.error("voice utterance not journalled", { utteranceId }, error);
  }
}

/**
 * Fades the focus ring a moment after the last step.
 *
 * @returns Saga iterator.
 */
function* fadeFocusSaga(): SagaIterator {
  yield delay(VOICE_CONFIG.focusHighlightMs);
  yield put(workstationActions.SET_FOCUS_HIGHLIGHT(false));
}

/**
 * The executor: utterances from the queue, their steps in order (the understanding saga journals
 * an utterance once all its rounds settled).
 *
 * @param queue - Utterance ids.
 */
function* executorSaga(queue: Channel<string>): SagaIterator {
  let fade: Task | null = null;
  while (true) {
    const utteranceId: string = yield take(queue);
    if (fade?.isRunning()) yield cancel(fade);
    yield call(runUtteranceSaga, utteranceId);
    fade = yield fork(fadeFocusSaga);
  }
}

/**
 * Whether this window carries voice out: the main window does, a pane popped into its own window
 * only shows the log.
 */
const isMainWindow = (state: {
  winsync: { data: { role: { kind: string } | null } };
}) => state.winsync.data.role?.kind !== "pane";

/**
 * Whether this window carries out a phrase: a main window carries out what it heard itself, and
 * what a pane popped out of it into its own window heard; a phrase mirrored from another main
 * window (a second tab of the workspace) is that window's to carry out. Every window of the
 * computer shares the list of phrases already carried out ({@link claimPhrase}), so a phrase
 * delivered again runs once.
 *
 * @param action - `voice/HEARD`, possibly mirrored (`meta.remote`).
 * @param claim - Whether to claim the phrase (false for a look only, as barge-in does).
 * @returns Saga iterator yielding true when this window carries it out.
 */
function* carriesOutSaga(
  action: ReturnType<typeof voiceActions.HEARD>,
  claim: boolean,
): SagaIterator<boolean> {
  if (!(yield select(isMainWindow))) return false;
  if (isRemoteAction(action)) {
    const popped: PaneId[] = yield select(selectPoppedPanes);
    if (!action.payload.from || !popped.includes(action.payload.from))
      return false;
  }
  if (!claim) return true;
  const claimed: boolean = yield call(claimPhrase, action.payload.id);
  return claimed;
}

/**
 * Handles the phrase being said, finished phrases and clicked answers in the order they come,
 * feeding the executor: the commands at the start of a phrase run while it is still being said.
 *
 * @returns Saga iterator; never ends.
 */
export function* understandWatcherSaga(): SagaIterator {
  const incoming = yield actionChannel(
    [
      voiceActions.PARTIAL.type,
      voiceActions.HEARD.type,
      voiceActions.ANSWERED.type,
      voiceActions.STEP_RETRIED.type,
    ],
    buffers.expanding(32),
  );
  const queue: Channel<string> = channel(buffers.expanding(16));
  yield setContext({ [UNDO_CONTEXT]: [] as UndoEntry[] });
  yield fork(executorSaga, queue);
  let early: EarlyRun | null = null;
  while (true) {
    const action:
      | ReturnType<typeof voiceActions.PARTIAL>
      | ReturnType<typeof voiceActions.HEARD>
      | ReturnType<typeof voiceActions.ANSWERED>
      | ReturnType<typeof voiceActions.STEP_RETRIED> = yield take(incoming);
    if (!(yield select(isMainWindow))) continue;
    if (voiceActions.STEP_RETRIED.match(action)) {
      // The step is pending again (the reducer); the executor runs it in its turn.
      queue.put(action.payload.utteranceId);
      continue;
    }
    if (
      voiceActions.HEARD.match(action) &&
      !(yield call(carriesOutSaga, action, true))
    ) {
      // Another window's phrase, or one already carried out: the words being said are dropped too.
      early = null;
      continue;
    }
    // The words being said in another main window are that window's; a window with a pane in its
    // own window follows what that pane hears.
    if (
      voiceActions.PARTIAL.match(action) &&
      isRemoteAction(action) &&
      !((yield select(selectPoppedPanes)) as PaneId[]).length
    )
      continue;
    try {
      if (voiceActions.PARTIAL.match(action))
        early = yield call(partialSaga, action.payload, early, queue);
      else if (voiceActions.HEARD.match(action)) {
        const begun = early;
        early = null;
        yield call(understandSaga, action.payload, queue, begun);
      } else yield call(answerSaga, action.payload.choice, queue);
    } catch (error) {
      logger.error("voice phrase not handled", {}, error);
    }
  }
}

/**
 * Text of a failed step's reason, for the log.
 *
 * @param errorCode - The step's reason key.
 * @returns The command copy's reason (the key itself when the copy has none).
 */
export const failureText = (errorCode: string): string =>
  commandStrings.reasons[errorCode];
