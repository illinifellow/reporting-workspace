/**
 * The `uimap` slice: the generic actions on the live screen map, and the last one that could not
 * be done.
 *
 * `ACT` is the one order: the uimap saga carries it out on the page (`perform.ts`) and records a
 * refusal here and in the log, so a generic step that found its control gone is not lost.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { UiAction } from "@/modules/uimap/perform";

/** State of the slice. */
export interface UimapState {
  data: Record<string, never>;
  ui: Record<string, never>;
  requests: Record<string, never>;
  errors: {
    /** The last action that could not be done, with its reason key. */
    lastFailure: { action: UiAction; reason: string } | null;
  };
}

/** Initial state. */
export const UIMAP_INITIAL_STATE: UimapState = {
  data: {},
  ui: {},
  requests: {},
  errors: { lastFailure: null },
};

/** The slice. */
export const uimapSlice = createSlice({
  name: "uimap",
  initialState: UIMAP_INITIAL_STATE,
  reducers: {
    /** Carries out a generic action on the page. */
    ACT: (_state, _action: PayloadAction<UiAction>) => undefined,
    /** A generic action could not be done. */
    FAILED: (
      state,
      action: PayloadAction<{ action: UiAction; reason: string }>,
    ) => {
      state.errors.lastFailure = action.payload;
    },
  },
});

/** Action creators. */
export const uimapActions = uimapSlice.actions;
