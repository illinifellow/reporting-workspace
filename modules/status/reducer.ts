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

/** State of the `status` slice. */
export interface StatusState {
  data: { messages: StatusMessage[] };
  ui: { leaderHint: string | null };
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const STATUS_INITIAL_STATE: StatusState = {
  data: { messages: [] },
  ui: { leaderHint: null },
  requests: {},
  errors: {},
};

/** The slice. */
export const statusSlice = createSlice({
  name: "status",
  initialState: STATUS_INITIAL_STATE,
  reducers: {
    POST: {
      reducer: (state, action: PayloadAction<StatusMessage>) => {
        state.data.messages.push(action.payload);
        if (state.data.messages.length > STATUS_HISTORY)
          state.data.messages.splice(
            0,
            state.data.messages.length - STATUS_HISTORY,
          );
      },
      prepare: (post: StatusPost) => ({
        payload: {
          source: post.source,
          key: post.key,
          params: post.params ?? {},
          tone: post.tone ?? "default",
          at: Date.now(),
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
