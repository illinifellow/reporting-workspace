/**
 * The `case` slice: which case is open in the workstation.
 *
 * `case/OPENED { id }` is the one signal every module consuming the open case listens to (the
 * viewer loads its studies, the report its document); `case/CLOSED` empties the workstation back
 * to the welcome screen. `case/MISSING { id }` records an address whose case does not exist or is
 * not the reader's: nothing opens, and the welcome screen says so until another case opens or the
 * reader goes back to the worklist.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { RequestError, RequestState } from "@/store/types";

/** State of the `case` slice. */
export interface CaseState {
  data: {
    openId: string | null;
    openedAt: number | null;
    /** The id of an address that named no case of the reader's, or `null`. */
    missingId: string | null;
  };
  ui: Record<string, never>;
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const CASE_INITIAL_STATE: CaseState = {
  data: { openId: null, openedAt: null, missingId: null },
  ui: {},
  requests: {},
  errors: {},
};

/** The slice. */
export const caseSlice = createSlice({
  name: "case",
  initialState: CASE_INITIAL_STATE,
  reducers: {
    OPENED: {
      reducer: (state, action: PayloadAction<{ id: string; at: number }>) => {
        state.data.openId = action.payload.id;
        state.data.openedAt = action.payload.at;
        state.data.missingId = null;
      },
      prepare: (payload: { id: string }) => ({
        payload: { id: payload.id, at: Date.now() },
      }),
    },
    CLOSED: (state) => {
      state.data.openId = null;
      state.data.openedAt = null;
      state.data.missingId = null;
    },
    /** An address named a case that is malformed, absent or not the reader's. */
    MISSING: (state, action: PayloadAction<{ id: string }>) => {
      state.data.openId = null;
      state.data.openedAt = null;
      state.data.missingId = action.payload.id;
    },
  },
});

/** Actions of the slice. */
export const caseActions = caseSlice.actions;
