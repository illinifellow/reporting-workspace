/**
 * @file The `statesync` slice: whether this computer's synced keys have been brought in line with
 * the server since the page loaded (`hydrated`), and whether that ran without a connection, on the
 * local values alone (`offline`).
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { RequestError, RequestState } from "@/store/types";

/** State of the slice. */
export interface StateSyncState {
  data: { hydrated: boolean; offline: boolean };
  ui: Record<string, never>;
  requests: { hydrate: RequestState };
  errors: { hydrate: RequestError };
}

/** Initial state. */
export const STATESYNC_INITIAL_STATE: StateSyncState = {
  data: { hydrated: false, offline: false },
  ui: {},
  requests: { hydrate: "idle" },
  errors: { hydrate: null },
};

/** The slice. */
export const stateSyncSlice = createSlice({
  name: "statesync",
  initialState: STATESYNC_INITIAL_STATE,
  reducers: {
    HYDRATE: (state) => {
      state.requests.hydrate = "pending";
      state.errors.hydrate = null;
    },
    /** The synced keys are in line with the server, or (offline) the local ones stand. */
    HYDRATE_SUCCESS: (state, action: PayloadAction<{ offline: boolean }>) => {
      state.requests.hydrate = "success";
      state.data.hydrated = true;
      state.data.offline = action.payload.offline;
    },
    /** A synced key changed under the modules (another computer, a merge, a settings reset). */
    KEY_CHANGED: (
      _state,
      _action: PayloadAction<{ key: string; value: unknown }>,
    ) => {},
    /** The server could not be read; the local values stand. */
    HYDRATE_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.hydrate = "failure";
      state.errors.hydrate = action.payload;
      state.data.hydrated = true;
    },
  },
});

/** Actions of the slice. */
export const stateSyncActions = stateSyncSlice.actions;
