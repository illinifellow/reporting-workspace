/**
 * The `shortcuts` slice: the reader's overrides of the keymap.
 *
 * Overrides are read from IndexedDB at start and written back on every change (later synced
 * through `user_state`). The leader sequence in progress is the keyboard saga's own state; its
 * hint lives in the status bar.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type {
  BindingOverride,
  ShortcutOverrides,
} from "@/modules/shortcuts/keymap";
import type { RequestError, RequestState } from "@/store/types";

/** State of the `shortcuts` slice. */
export interface ShortcutsState {
  data: { overrides: ShortcutOverrides };
  ui: { view: "keyboard" | "leader" | "list" };
  requests: { readOverrides: RequestState; writeOverrides: RequestState };
  errors: { readOverrides: RequestError; writeOverrides: RequestError };
}

/** Initial state. */
export const SHORTCUTS_INITIAL_STATE: ShortcutsState = {
  data: { overrides: {} },
  ui: { view: "keyboard" },
  requests: { readOverrides: "idle", writeOverrides: "idle" },
  errors: { readOverrides: null, writeOverrides: null },
};

/** The slice. */
export const shortcutsSlice = createSlice({
  name: "shortcuts",
  initialState: SHORTCUTS_INITIAL_STATE,
  reducers: {
    READ_OVERRIDES: (state) => {
      state.requests.readOverrides = "pending";
    },
    READ_OVERRIDES_SUCCESS: (
      state,
      action: PayloadAction<ShortcutOverrides>,
    ) => {
      state.requests.readOverrides = "success";
      state.data.overrides = action.payload;
    },
    READ_OVERRIDES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.readOverrides = "failure";
      state.errors.readOverrides = action.payload;
    },
    SET_BINDING: (
      state,
      action: PayloadAction<{ command: string; binding: BindingOverride }>,
    ) => {
      state.data.overrides[action.payload.command] = {
        ...state.data.overrides[action.payload.command],
        ...action.payload.binding,
      };
    },
    RESET_BINDINGS: (state, action: PayloadAction<readonly string[]>) => {
      action.payload.forEach((command) => {
        delete state.data.overrides[command];
      });
    },
    RESET_ALL: (state) => {
      state.data.overrides = {};
    },
    WRITE_OVERRIDES_SUCCESS: (state) => {
      state.requests.writeOverrides = "success";
    },
    WRITE_OVERRIDES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.writeOverrides = "failure";
      state.errors.writeOverrides = action.payload;
    },
    SET_VIEW: (state, action: PayloadAction<ShortcutsState["ui"]["view"]>) => {
      state.ui.view = action.payload;
    },
  },
});

/** Actions of the slice. */
export const shortcutsActions = shortcutsSlice.actions;
