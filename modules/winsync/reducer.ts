/**
 * The `winsync` slice: which window of the family this is.
 *
 * `main` is the workspace; `pane` is a pane popped out into its own browser window, and names
 * that pane. The page sets it once with `winsync/START`; the winsync saga then runs that role.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { PaneId } from "@/modules/workstation/panes";
import type { RequestError, RequestState } from "@/store/types";

/** This window's role. */
export type WindowRole = { kind: "main" } | { kind: "pane"; pane: PaneId };

/** State of the `winsync` slice. */
export interface WinsyncState {
  data: { role: WindowRole | null };
  ui: Record<string, never>;
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const WINSYNC_INITIAL_STATE: WinsyncState = {
  data: { role: null },
  ui: {},
  requests: {},
  errors: {},
};

/** The slice. */
export const winsyncSlice = createSlice({
  name: "winsync",
  initialState: WINSYNC_INITIAL_STATE,
  reducers: {
    START: (state, action: PayloadAction<WindowRole>) => {
      state.data.role = action.payload;
    },
  },
});

/** Actions of the slice. */
export const winsyncActions = winsyncSlice.actions;
