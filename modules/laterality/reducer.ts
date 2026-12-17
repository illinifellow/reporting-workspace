/**
 * The `laterality` slice: the remarks of the deterministic laterality check on the open report and
 * the ones the reader dismissed.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import type { RequestError, RequestState } from "@/store/types";

/** State of the `laterality` slice. */
export interface LateralityState {
  data: {
    caseId: string | null;
    issues: LateralityIssue[];
    /** Ids of remarks the reader dismissed (kept while their text stays). */
    dismissed: string[];
  };
  ui: Record<string, never>;
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const LATERALITY_INITIAL_STATE: LateralityState = {
  data: { caseId: null, issues: [], dismissed: [] },
  ui: {},
  requests: {},
  errors: {},
};

/** The slice. */
export const lateralitySlice = createSlice({
  name: "laterality",
  initialState: LATERALITY_INITIAL_STATE,
  reducers: {
    /** The check ran on the current text of a case. */
    ANALYZED: (
      state,
      action: PayloadAction<{ caseId: string; issues: LateralityIssue[] }>,
    ) => {
      if (state.data.caseId !== action.payload.caseId)
        state.data.dismissed = [];
      state.data.caseId = action.payload.caseId;
      state.data.issues = action.payload.issues;
      // A dismissal ends with the text it was about.
      state.data.dismissed = state.data.dismissed.filter((id) =>
        action.payload.issues.some((issue) => issue.id === id),
      );
    },
    /** Applies fix `index` of a remark (one editor transaction; the saga runs it). */
    FIX: (_state, _action: PayloadAction<{ id: string; index: number }>) =>
      undefined,
    DISMISS: (state, action: PayloadAction<{ id: string }>) => {
      if (!state.data.dismissed.includes(action.payload.id))
        state.data.dismissed.push(action.payload.id);
    },
    /** Dismisses several remarks at once (Dismiss all of the report strip). */
    DISMISS_ALL: (state, action: PayloadAction<{ ids: string[] }>) => {
      for (const id of action.payload.ids)
        if (!state.data.dismissed.includes(id)) state.data.dismissed.push(id);
    },
    CLEARED: () => LATERALITY_INITIAL_STATE,
  },
});

/** Actions of the slice. */
export const lateralityActions = lateralitySlice.actions;
