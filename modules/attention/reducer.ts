/**
 * @file The `attention` slice: which panes ask the reader to look at them, and why.
 *
 * A producer dispatches `RAISE_ATTENTION` when something happened that concerns a pane the reader
 * may not see (the report's background check found something). The saga marks the pane only when
 * it is out of sight — collapsed to a rail or closed; a pane in sight, docked open or in its own
 * window, is never marked. The dock pulses a marked pane's rail; the side bar puts a dot on a
 * marked closed pane's icon. The mark goes once the pane is in sight again or the reader focuses
 * it. Nothing persists across reloads.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { PaneId } from "@/modules/workstation/panes";
import type { RequestError, RequestState } from "@/store/types";

/** Why a pane asks for attention; each reason has its words in the workstation strings. */
export type AttentionReason = "checkFindings";

/** One request for attention: the pane and the reason. */
export interface AttentionRequest {
  pane: PaneId;
  reason: AttentionReason;
}

/** State of the `attention` slice. */
export interface AttentionState {
  data: {
    /** The reason each marked pane asks for attention; an absent pane is not marked. */
    marks: Partial<Record<PaneId, AttentionReason>>;
  };
  ui: Record<string, never>;
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state: no pane marked. */
export const ATTENTION_INITIAL_STATE: AttentionState = {
  data: { marks: {} },
  ui: {},
  requests: {},
  errors: {},
};

/** The slice. */
export const attentionSlice = createSlice({
  name: "attention",
  initialState: ATTENTION_INITIAL_STATE,
  reducers: {
    /**
     * Something concerns a pane. The saga marks it ({@link MARK_ATTENTION}) only when the pane is
     * out of sight; for a pane in sight this changes nothing.
     */
    RAISE_ATTENTION: (_state, _action: PayloadAction<AttentionRequest>) =>
      undefined,
    /** Marks a pane out of sight; a newer reason replaces the older one. */
    MARK_ATTENTION: (state, action: PayloadAction<AttentionRequest>) => {
      state.data.marks[action.payload.pane] = action.payload.reason;
    },
    /** Drops a pane's mark; an unmarked pane stays unmarked. */
    CLEAR_ATTENTION: (state, action: PayloadAction<{ pane: PaneId }>) => {
      delete state.data.marks[action.payload.pane];
    },
  },
});

/** Actions of the slice. */
export const attentionActions = attentionSlice.actions;
