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
  put,
  race,
  select,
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
import { selectFocusedPane } from "@/modules/workstation/selectors";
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
import {
  selectVoiceMode,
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
  VoiceStepSource,
  VoiceUtterance,
} from "@/modules/voice/types";

/** The pane the executor leaves voice alone in: steps never take the focus to it. */
const VOICE_PANE: PaneId = "voice";

/** How long a step waits for its command's outcome, ms. */
const OUTCOME_TIMEOUT_MS = 5000;

const commandStrings = resolveCommandStrings(DEFAULT_LOCALE);
const voiceStrings = resolveVoiceStrings(DEFAULT_LOCALE);

/**
 * What the local matcher reads now: the offered commands' schemas, their names, the listed cases.
 *
 * @returns Saga iterator yielding the sources.
 */
function* sourcesSaga() {
  const context: CommandContext = yield select(selectCommandContext);
  const cases: WorklistCase[] = yield select(selectVisibleCases);
  return matchSources(context, commandStrings, cases) as MatchSources;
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
 * @returns The plan, or `null` when the planner failed (told in the status bar).
 */
function* requestPlanSaga(text: string, utterance: VoiceUtterance) {
  const context: CommandContext = yield select(selectCommandContext);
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
    const plan: VoicePlan = yield call(
      apiRequest<VoicePlan>,
      VOICE_CONFIG.planner.path,
      {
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
      },
    );
    yield put(voiceActions.PLAN_FINISHED());
    return plan;
  } catch (error) {
    logger.warn("voice plan failed", {
      status: (error as { status?: number }).status,
    });
    yield put(voiceActions.PLAN_FAILED(toRequestError(error)));
    yield put(
      statusActions.POST({
        source: "voice",
        key: "voicePlanFailed",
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
 */
function* addStepsSaga(
  utteranceId: string,
  planned: readonly PlannedStep[],
  source: VoiceStepSource,
  queue: Channel<string>,
): SagaIterator {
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
}

/**
 * Asks the planner for words the fast path did not know, round after round: a plan whose later
 * part needs the state its steps make (a case not open yet) returns that part as `rest`, which is
 * planned again once the steps ran.
 *
 * @param words - The words to plan.
 * @param utterance - Their utterance.
 * @param queue - The executor's queue.
 * @returns Saga iterator yielding whether any step or question came.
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
    if (!plan) return true;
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
    yield call(addStepsSaga, utterance.id, plan.steps, "ai", queue);
    if (!plan.rest) return true;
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
 */
function* notUnderstoodSaga(utterance: VoiceUtterance): SagaIterator {
  const sources: MatchSources = yield call(sourcesSaga);
  yield put(
    voiceActions.NOT_UNDERSTOOD({
      utteranceId: utterance.id,
      suggestions: suggestPhrases(
        utterance.text,
        sources,
        VOICE_CONFIG.planner.suggestions,
      ),
    }),
  );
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
      id: uuidv7(),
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
    yield put(voiceActions.UTTERANCE_SETTLED(utterance.id));
  }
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
    yield put(voiceActions.CANCEL());
    yield call(journalSaga, utterance.id);
    return;
  }
  let produced = false;
  if (route.kind === "steps") {
    if (route.answered) yield put(voiceActions.QUESTION_CLEARED());
    yield call(addStepsSaga, utterance.id, route.steps, route.source, queue);
    produced = true;
    if (route.rest) {
      const ran: boolean = yield call(settledSaga, utterance.id);
      if (ran) yield call(planRoundsSaga, route.rest, utterance, queue);
    }
  } else if (route.kind === "plan")
    produced = yield call(planRoundsSaga, heard.text, utterance, queue);
  if (!produced && !begun && route.kind !== "nothing")
    yield call(notUnderstoodSaga, utterance);
  if (yield select(selectVoiceQuestion)) return;
  yield call(settledSaga, utterance.id);
  yield call(journalSaga, utterance.id);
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
  yield call(addStepsSaga, question.utteranceId, picked.steps, "ai", queue);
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
 * Carries out one step.
 *
 * @param utteranceId - Its utterance.
 * @param step - The step.
 * @returns Whether it ran.
 */
function* runStepSaga(utteranceId: string, step: VoiceStep) {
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
  yield call(waitUntilPossibleSaga, step);
  yield put(
    commandActions.INVOKE({
      id: step.commandId,
      args: step.args ?? undefined,
      source: "voice",
      requestId: step.id,
    }),
  );
  const outcome: CommandOutcome | null = yield call(outcomeSaga, step.id);
  const reason = outcome ? outcome.reason : "noAnswer";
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
    ],
    buffers.expanding(32),
  );
  const queue: Channel<string> = channel(buffers.expanding(16));
  yield fork(executorSaga, queue);
  let early: EarlyRun | null = null;
  while (true) {
    const action:
      | ReturnType<typeof voiceActions.PARTIAL>
      | ReturnType<typeof voiceActions.HEARD>
      | ReturnType<typeof voiceActions.ANSWERED> = yield take(incoming);
    if (!(yield select(isMainWindow))) continue;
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
