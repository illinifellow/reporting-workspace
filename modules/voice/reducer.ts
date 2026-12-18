/**
 * The `voice` slice: the mode, the listening state, the live partial text, the log of the current
 * session and the question waiting for an answer.
 *
 * `HEARD` is the one signal of a finished phrase: the voice saga answers it (fast path, planner,
 * executor) and fills the log through `UTTERANCE_ADDED`, `STEP_UPDATED` and `QUESTION_ASKED`.
 * Listening itself is started and stopped by the `voice.listen` command (the workstation's
 * microphone state); this slice reports how far it got (`ui.listen`).
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { VOICE_CONFIG, type VoiceMode } from "@/modules/voice/config";
import type { RecognitionErrorCode } from "@/modules/voice/recognition";
import type {
  VoiceQuestion,
  VoiceSession,
  VoiceStep,
  VoiceMissReason,
  VoiceUtterance,
} from "@/modules/voice/types";
import type { RequestError, RequestState } from "@/store/types";
import { uuidv7 } from "@/modules/keyimage/uuid";
import type { PaneId } from "@/modules/workstation/panes";

/** How far listening got. */
export type VoiceListenState = "idle" | "starting" | "listening" | "error";

/** A finished phrase as the recogniser delivered it. */
export interface HeardPayload {
  /** The phrase's own id, made where it was heard: one phrase is carried out once by it. */
  id: string;
  /** The pane of the window that heard it when that is a pane's own window, else `null`. */
  from: PaneId | null;
  text: string;
  confidence: number | null;
  /** ISO times. */
  startedAt: string;
  endedAt: string;
}

/** How the Voice pane stood before the help brought it up: closed or folded. */
export type VoiceHelpFrom = "closed" | "folded";

/** State of the `voice` slice. */
export interface VoiceState {
  data: {
    mode: VoiceMode;
    /** The sessions of the open case (or of no case), newest first. */
    sessions: VoiceSession[];
    /** The session new utterances join; `null` until the first case or phrase. */
    session: VoiceSession | null;
    /** Whether the session is stored on the server (its first utterance was sent). */
    sessionStored: boolean;
    utterances: VoiceUtterance[];
    /** Whether phrases said before the loaded window remain on the server. */
    hasMore: boolean;
    question: VoiceQuestion | null;
    /** The phrase being said, live. */
    partial: string;
  };
  ui: {
    listen: VoiceListenState;
    listenError: RecognitionErrorCode | null;
    /** When listening started (epoch ms), for the status-bar timer. */
    listeningSince: number | null;
    /** Steps unfolded in the log. */
    expanded: string[];
    /** Whether the Voice pane shows the "What can I say?" list instead of the log. */
    helpOpen: boolean;
    /** How the Voice pane stood before "?" brought it up for the help (restored when the help closes), or `null`. */
    helpFrom: VoiceHelpFrom | null;
    /** Where the floating transcript was dropped (px from the window's top-left), or `null`. */
    floating: { x: number; y: number } | null;
    /** When "cancel" was last heard (ISO), so phrases said before it and not yet run are dropped. */
    cancelledAt: string | null;
  };
  requests: {
    sessions: RequestState;
    session: RequestState;
    older: RequestState;
    plan: RequestState;
  };
  errors: {
    sessions: RequestError;
    session: RequestError;
    older: RequestError;
    plan: RequestError;
  };
}

/** Initial state. */
export const VOICE_INITIAL_STATE: VoiceState = {
  data: {
    mode: VOICE_CONFIG.defaultMode,
    sessions: [],
    session: null,
    sessionStored: false,
    utterances: [],
    hasMore: false,
    question: null,
    partial: "",
  },
  ui: {
    listen: "idle",
    listenError: null,
    listeningSince: null,
    expanded: [],
    helpOpen: false,
    helpFrom: null,
    floating: null,
    cancelledAt: null,
  },
  requests: { sessions: "idle", session: "idle", older: "idle", plan: "idle" },
  errors: { sessions: null, session: null, older: null, plan: null },
};

/**
 * @param state - Slice state.
 * @param utteranceId - Utterance id.
 * @returns The utterance of the current log, or `undefined`.
 */
/**
 * The log with an earlier window put in front of it: phrases already in the log are not repeated,
 * and the order stays by seq.
 *
 * @param current - The loaded log.
 * @param older - The phrases said before it.
 * @returns The joined log.
 */
export const prependOlder = (
  current: readonly VoiceUtterance[],
  older: readonly VoiceUtterance[],
): VoiceUtterance[] => {
  const known = new Set(current.map((utterance) => utterance.id));
  return [
    ...older
      .filter((utterance) => !known.has(utterance.id))
      .sort((first, second) => first.seq - second.seq),
    ...current,
  ];
};

/**
 * The log of a new session: its stored utterances, then the phrases still being carried out —
 * one that opened another case keeps running and is logged in that case's session, numbered after
 * its stored phrases. A phrase both live and stored appears once, as its live copy.
 *
 * @param current - The log being left.
 * @param incoming - The new session's stored utterances.
 * @returns The new log.
 */
const carryLive = (
  current: readonly VoiceUtterance[],
  incoming: readonly VoiceUtterance[],
): VoiceUtterance[] => {
  const live = current.filter((utterance) => utterance.live);
  const liveIds = new Set(live.map((utterance) => utterance.id));
  // A live phrase the server already stores comes back in `incoming`; the live copy, which still
  // follows its running steps, is the one kept.
  const stored = incoming.filter(
    (utterance, index) =>
      !liveIds.has(utterance.id) &&
      incoming.findIndex((other) => other.id === utterance.id) === index,
  );
  let next = stored.reduce((top, entry) => Math.max(top, entry.seq + 1), 0);
  return [
    ...stored,
    ...live.map((utterance) => ({ ...utterance, seq: next++ })),
  ];
};

const utteranceOf = (state: VoiceState, utteranceId: string) =>
  state.data.utterances.find((utterance) => utterance.id === utteranceId);

/** The slice. */
export const voiceSlice = createSlice({
  name: "voice",
  initialState: VOICE_INITIAL_STATE,
  reducers: {
    /** Command or dictation. */
    SET_MODE: (state, action: PayloadAction<VoiceMode>) => {
      state.data.mode = action.payload;
    },
    /** The microphone and the recogniser are being opened. */
    LISTEN_STARTING: (state) => {
      state.ui.listen = "starting";
      state.ui.listenError = null;
    },
    /** Listening runs. */
    LISTEN_STARTED: (state, action: PayloadAction<number>) => {
      state.ui.listen = "listening";
      state.ui.listeningSince = action.payload;
    },
    /** Listening ended. */
    LISTEN_STOPPED: (state) => {
      state.ui.listen = "idle";
      state.ui.listeningSince = null;
      state.data.partial = "";
    },
    /** Listening could not start or broke off. */
    LISTEN_FAILED: (state, action: PayloadAction<RecognitionErrorCode>) => {
      state.ui.listen = "error";
      state.ui.listenError = action.payload;
      state.ui.listeningSince = null;
      state.data.partial = "";
    },
    /** The phrase being said so far. */
    PARTIAL: (state, action: PayloadAction<string>) => {
      state.data.partial = action.payload;
    },
    /** A phrase ended; the voice saga turns it into steps. */
    HEARD: {
      reducer: (state, _action: PayloadAction<HeardPayload>) => {
        state.data.partial = "";
      },
      /**
       * @param heard - The phrase; a new id and `from: null` (heard in this window's own pane
       *   layout) unless given.
       */
      prepare: (
        heard: Omit<HeardPayload, "id" | "from"> &
          Partial<Pick<HeardPayload, "id" | "from">>,
      ) => ({ payload: { id: uuidv7(), from: null, ...heard } }),
    },
    /** Cancels every step still waiting (said "cancel", or the Cancel command). */
    CANCEL: {
      reducer: (state, action: PayloadAction<{ at: string }>) => {
        for (const utterance of state.data.utterances)
          for (const step of utterance.steps)
            if (step.status === "pending") {
              step.status = "cancelled";
              step.finishedAt = action.payload.at;
            }
        state.data.question = null;
        state.ui.cancelledAt = action.payload.at;
      },
      /** @param at - When "cancel" was said (ISO); now by default. */
      prepare: (at?: string) => ({
        payload: { at: at ?? new Date().toISOString() },
      }),
    },
    /** A new session: new utterances join it; the log starts empty. */
    SESSION_STARTED: (state, action: PayloadAction<VoiceSession>) => {
      state.data.session = action.payload;
      state.data.sessionStored = false;
      state.data.utterances = carryLive(state.data.utterances, []);
      state.data.hasMore = false;
      state.data.question = null;
      state.ui.expanded = [];
    },
    /** The session's first utterance reached the journal. */
    SESSION_STORED: (state) => {
      state.data.sessionStored = true;
    },
    /** `GET /api/voice/sessions` for the open case (`null`: no case). */
    GET_SESSIONS: (
      state,
      _action: PayloadAction<{ caseId: string | null }>,
    ) => {
      state.requests.sessions = "pending";
      state.errors.sessions = null;
    },
    GET_SESSIONS_SUCCEEDED: (state, action: PayloadAction<VoiceSession[]>) => {
      state.requests.sessions = "success";
      state.data.sessions = action.payload;
    },
    GET_SESSIONS_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.sessions = "failure";
      state.errors.sessions = action.payload;
    },
    /** `GET /api/voice/sessions/{id}`: the session becomes the current one with its log. */
    GET_SESSION: (state, _action: PayloadAction<{ id: string }>) => {
      state.requests.session = "pending";
      state.errors.session = null;
    },
    GET_SESSION_SUCCEEDED: (
      state,
      action: PayloadAction<{
        session: VoiceSession;
        utterances: VoiceUtterance[];
        hasMore: boolean;
      }>,
    ) => {
      state.requests.session = "success";
      state.data.session = action.payload.session;
      state.data.sessionStored = true;
      state.data.utterances = carryLive(
        state.data.utterances,
        action.payload.utterances,
      );
      state.data.hasMore = action.payload.hasMore;
      state.data.question = null;
      state.ui.expanded = [];
    },
    /** `GET /api/voice/sessions/{id}?before=`: the phrases said before the loaded window. */
    GET_OLDER: (state) => {
      state.requests.older = "pending";
      state.errors.older = null;
    },
    GET_OLDER_SUCCEEDED: (
      state,
      action: PayloadAction<{
        sessionId: string;
        utterances: VoiceUtterance[];
        hasMore: boolean;
      }>,
    ) => {
      state.requests.older = "success";
      // An answer for a session no longer current is dropped.
      if (state.data.session?.id !== action.payload.sessionId) return;
      state.data.utterances = prependOlder(
        state.data.utterances,
        action.payload.utterances,
      );
      state.data.hasMore = action.payload.hasMore;
    },
    GET_OLDER_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.older = "failure";
      state.errors.older = action.payload;
    },
    GET_SESSION_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.session = "failure";
      state.errors.session = action.payload;
    },
    /** A phrase joined the log (its steps pending). */
    UTTERANCE_ADDED: (state, action: PayloadAction<VoiceUtterance>) => {
      // A phrase joins the log once, however often it is delivered (mirrored from another window).
      if (utteranceOf(state, action.payload.id)) return;
      state.data.utterances.push(action.payload);
      if (state.data.session)
        state.data.session.endedAt = action.payload.endedAt;
    },
    /**
     * A phrase whose start already runs grew to its final words: commands at its start run while
     * it is still being said, and its log entry joins the log with the words heard so far.
     */
    UTTERANCE_UPDATED: (
      state,
      action: PayloadAction<
        { utteranceId: string } & Pick<
          VoiceUtterance,
          "text" | "confidence" | "endedAt"
        >
      >,
    ) => {
      const { utteranceId, ...patch } = action.payload;
      const utterance = utteranceOf(state, utteranceId);
      if (utterance) Object.assign(utterance, patch);
    },
    /** A phrase is fully carried out (every round settled): it no longer follows a case change. */
    UTTERANCE_SETTLED: (state, action: PayloadAction<string>) => {
      const utterance = utteranceOf(state, action.payload);
      if (utterance) delete utterance.live;
    },
    /** Nothing was made of a phrase: the log says so, with phrases close to it. */
    NOT_UNDERSTOOD: (
      state,
      action: PayloadAction<{
        utteranceId: string;
        suggestions: string[];
        reason: VoiceMissReason;
      }>,
    ) => {
      const { utteranceId, suggestions, reason } = action.payload;
      const utterance = utteranceOf(state, utteranceId);
      if (utterance) utterance.notUnderstood = { suggestions, reason };
    },
    /** Steps the planner returned after the phrase joined the log. */
    STEPS_ADDED: (
      state,
      action: PayloadAction<{ utteranceId: string; steps: VoiceStep[] }>,
    ) => {
      const utterance = utteranceOf(state, action.payload.utteranceId);
      if (!utterance) return;
      // A step joins its phrase once, however often it is delivered (mirrored from another
      // window): a second copy would never be updated and would wait in the log forever.
      const known = new Set(utterance.steps.map((step) => step.id));
      utterance.steps.push(
        ...action.payload.steps.filter((step) => !known.has(step.id)),
      );
    },
    /** A step moved: running, done, failed or cancelled. */
    STEP_UPDATED: (
      state,
      action: PayloadAction<{
        utteranceId: string;
        stepId: string;
        patch: Partial<
          Pick<
            VoiceStep,
            | "status"
            | "errorCode"
            | "startedAt"
            | "finishedAt"
            | "commandId"
            | "label"
          >
        >;
      }>,
    ) => {
      const step = utteranceOf(state, action.payload.utteranceId)?.steps.find(
        (candidate) => candidate.id === action.payload.stepId,
      );
      if (step) Object.assign(step, action.payload.patch);
    },
    /** The reader pressed Retry on a refused step: it waits to run again (the executor takes it). */
    STEP_RETRIED: (
      state,
      action: PayloadAction<{ utteranceId: string; stepId: string }>,
    ) => {
      const step = utteranceOf(state, action.payload.utteranceId)?.steps.find(
        (candidate) => candidate.id === action.payload.stepId,
      );
      if (step?.status !== "failed") return;
      Object.assign(step, {
        status: "pending",
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      });
    },
    /** The planner asks which one was meant. */
    QUESTION_ASKED: (state, action: PayloadAction<VoiceQuestion>) => {
      state.data.question = action.payload;
    },
    /** A choice of the question was clicked; the voice saga runs its steps and clears it. */
    ANSWERED: (_state, _action: PayloadAction<{ choice: number }>) => undefined,
    /** The question was answered or dropped. */
    QUESTION_CLEARED: (state) => {
      state.data.question = null;
    },
    /** The planner request. */
    PLAN_STARTED: (state) => {
      state.requests.plan = "pending";
      state.errors.plan = null;
    },
    PLAN_FINISHED: (state) => {
      state.requests.plan = "success";
    },
    PLAN_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.plan = "failure";
      state.errors.plan = action.payload;
    },
    /** Folds or unfolds a step's details in the log. */
    /** Shows or hides the "What can I say?" list; without a payload, flips it. */
    SET_HELP: (state, action: PayloadAction<boolean | undefined>) => {
      state.ui.helpOpen = action.payload ?? !state.ui.helpOpen;
    },
    /** The plate's "?" was pressed (`voice.help`); the help saga decides what shows. */
    HELP_PRESSED: () => undefined,
    /** How the Voice pane stood before "?" brought it up, or `null` once that no longer matters. */
    SET_HELP_FROM: (state, action: PayloadAction<VoiceHelpFrom | null>) => {
      state.ui.helpFrom = action.payload;
    },
    TOGGLE_STEP: (state, action: PayloadAction<string>) => {
      state.ui.expanded = state.ui.expanded.includes(action.payload)
        ? state.ui.expanded.filter((id) => id !== action.payload)
        : [...state.ui.expanded, action.payload];
    },
    /** Where the floating transcript sits (`null`: its default spot). */
    SET_FLOATING: (
      state,
      action: PayloadAction<{ x: number; y: number } | null>,
    ) => {
      state.ui.floating = action.payload;
    },
    /** The floating transcript was dropped: the saga keeps the spot. */
    FLOATING_DROPPED: (
      state,
      action: PayloadAction<{ x: number; y: number }>,
    ) => {
      state.ui.floating = action.payload;
    },
  },
});

/** Actions of the slice. */
export const voiceActions = voiceSlice.actions;
