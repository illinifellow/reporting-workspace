/**
 * The `status` slice: the status bar's message bus.
 *
 * Every module posts what it did (`status/POST`) with its own source; the status bar shows the
 * latest message of the focused pane or open screen, else the latest message of any source.
 * Messages carry a copy key and parameters, never text, so the bar resolves them in the reader's
 * locale. The leader hint (the mono line after a leader key) lives here too: it belongs to the
 * bar, not to a pane.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { RequestError, RequestState } from "@/store/types";
import { STATUS_CONFIG } from "@/modules/status/config";

/** Tone of a message: the dot beside it (never the only carrier of meaning). */
export type StatusTone = "default" | "ok" | "warn" | "error" | "busy";

/** A message as posted. */
export interface StatusPost {
  /** Module that posted it: `worklist`, `settings`, `shortcuts`, `command`, `case`, … */
  source: string;
  /** Key in `modules/status/strings.yaml` → `messages`. */
  key: string;
  /** Values of the copy's `{placeholders}`. */
  params?: Record<string, string | number>;
  /** Tone; `default` when absent. */
  tone?: StatusTone;
}

/** A message as kept. */
export interface StatusMessage extends Required<Omit<StatusPost, "params">> {
  params: Record<string, string | number>;
  /** When it was posted, ms since epoch. */
  at: number;
}

/** How many messages the bus keeps (newest last). */
export const STATUS_HISTORY = STATUS_CONFIG.historySize;

/** An activity as started: something that runs now (a review, an upload, a load). */
export interface StatusActivityStart {
  /** Identity of the activity: a second start of the same id runs alongside the first. */
  id: string;
  /** Key in `modules/status/strings.yaml` → `activities`. */
  key: string;
  /** Values of the copy's `{placeholders}`. */
  params?: Record<string, string | number>;
  /** Share done, 0…1, or absent while unknown. */
  progress?: number | null;
}

/** An activity as kept in the registry. */
export interface StatusActivity {
  id: string;
  key: string;
  params: Record<string, string | number>;
  /** Share done, 0…1, or `null` while unknown. */
  progress: number | null;
  /** How many runs of this id are under way: it ends when the last one finishes. */
  runs: number;
  /** When it last started a run or reported progress, ms since epoch: the freshest shows. */
  at: number;
}

/** How an activity ends. */
export interface StatusActivityFinish {
  id: string;
  /** Ends every run of the id at once (a reset, a closed case), not just one. */
  all?: boolean;
  /** The message that takes over its place, posted as it ends (`Report saved` style). */
  handover?: StatusPost;
}

/** State of the `status` slice. */
export interface StatusState {
  data: { messages: StatusMessage[]; activities: StatusActivity[] };
  ui: { leaderHint: string | null };
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const STATUS_INITIAL_STATE: StatusState = {
  data: { messages: [], activities: [] },
  ui: { leaderHint: null },
  requests: {},
  errors: {},
};

/**
 * Keeps a message, dropping the oldest past the history size.
 *
 * @param state - The slice state (draft).
 * @param message - The message.
 */
const keepMessage = (state: StatusState, message: StatusMessage) => {
  state.data.messages.push(message);
  if (state.data.messages.length > STATUS_HISTORY)
    state.data.messages.splice(0, state.data.messages.length - STATUS_HISTORY);
};

/**
 * @param post - A message as posted.
 * @returns The message as kept, stamped now.
 */
const messageOf = (post: StatusPost): StatusMessage => ({
  source: post.source,
  key: post.key,
  params: post.params ?? {},
  tone: post.tone ?? "default",
  at: Date.now(),
});

/** The slice. */
export const statusSlice = createSlice({
  name: "status",
  initialState: STATUS_INITIAL_STATE,
  reducers: {
    POST: {
      reducer: (state, action: PayloadAction<StatusMessage>) => {
        keepMessage(state, action.payload);
      },
      prepare: (post: StatusPost) => ({ payload: messageOf(post) }),
    },
    /**
     * An activity starts. A running id gains one more run (its copy and progress follow the newest
     * start); a new id joins the registry, newest last.
     */
    START_ACTIVITY: {
      reducer: (
        state,
        action: PayloadAction<StatusActivityStart & { at: number }>,
      ) => {
        const { id, key, params, progress, at } = action.payload;
        const running = state.data.activities.find(
          (activity) => activity.id === id,
        );
        if (running) {
          running.runs += 1;
          running.at = at;
          running.key = key;
          running.params = params ?? {};
          running.progress = progress ?? null;
          return;
        }
        state.data.activities.push({
          id,
          key,
          params: params ?? {},
          progress: progress ?? null,
          runs: 1,
          at,
        });
      },
      prepare: (start: StatusActivityStart) => ({
        payload: { ...start, at: Date.now() },
      }),
    },
    /** A running activity reports how far it got (0…1); an id not running is ignored. */
    PROGRESS_ACTIVITY: (
      state,
      action: PayloadAction<{ id: string; progress: number | null }>,
    ) => {
      const running = state.data.activities.find(
        (activity) => activity.id === action.payload.id,
      );
      if (!running) return;
      running.at = Date.now();
      running.progress =
        action.payload.progress === null
          ? null
          : Math.min(1, Math.max(0, action.payload.progress));
    },
    /**
     * One run of an activity ends (every run with `all`); the last run takes it out of the registry.
     * A handover message is posted as it ends, whether or not the id was running.
     */
    FINISH_ACTIVITY: {
      reducer: (
        state,
        action: PayloadAction<{
          id: string;
          all: boolean;
          handover: StatusMessage | null;
        }>,
      ) => {
        const { id, all, handover } = action.payload;
        const index = state.data.activities.findIndex(
          (activity) => activity.id === id,
        );
        if (index >= 0) {
          const running = state.data.activities[index];
          running.runs = all ? 0 : running.runs - 1;
          if (running.runs <= 0) state.data.activities.splice(index, 1);
        }
        if (handover) keepMessage(state, handover);
      },
      prepare: (finish: StatusActivityFinish) => ({
        payload: {
          id: finish.id,
          all: finish.all ?? false,
          handover: finish.handover ? messageOf(finish.handover) : null,
        },
      }),
    },
    SET_LEADER_HINT: (state, action: PayloadAction<string | null>) => {
      state.ui.leaderHint = action.payload;
    },
  },
});

/** Actions of the slice. */
export const statusActions = statusSlice.actions;
