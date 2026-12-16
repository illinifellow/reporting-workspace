/**
 * The `winsync` slice: which window of the family this is.
 *
 * `main` is the workspace; `pane` is a pane popped out into its own browser window, and names
 * that pane. The page sets it once with `winsync/START`; the winsync saga then runs that role. The
 * main window also keeps where each pane's window was last time and what it knows of the screens.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type {
  PanePlacements,
  ScreenArea,
  WindowBounds,
} from "@/modules/winsync/placement";
import type { ScreensPermission } from "@/modules/winsync/screens";
import type { PaneId } from "@/modules/workstation/panes";
import type { RequestError, RequestState } from "@/store/types";

/** This window's role. */
export type WindowRole = { kind: "main" } | { kind: "pane"; pane: PaneId };

/** State of the `winsync` slice. */
export interface WinsyncState {
  data: {
    role: WindowRole | null;
    /** Where each pane's window was last time (this computer only). */
    placements: PanePlacements;
    /** The screens, once the reader allowed the browser to tell; `null` until then. */
    screens: ScreenArea[] | null;
    /** The `window-management` permission as last read; `null` before the first read. */
    screensPermission: ScreensPermission | null;
  };
  ui: Record<string, never>;
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const WINSYNC_INITIAL_STATE: WinsyncState = {
  data: {
    role: null,
    placements: {},
    screens: null,
    screensPermission: null,
  },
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
    /** The remembered placements, read from IndexedDB at start. */
    PLACEMENTS_READ: (state, action: PayloadAction<PanePlacements>) => {
      state.data.placements = action.payload;
    },
    /** A pane window moved or was resized (reported by that window). */
    PLACEMENT_CHANGED: (
      state,
      action: PayloadAction<{ pane: PaneId; bounds: WindowBounds }>,
    ) => {
      state.data.placements[action.payload.pane] = action.payload.bounds;
    },
    /** "Reset detached panes": every pane window opens at the default size again. */
    FORGET_PLACEMENTS: (state) => {
      state.data.placements = {};
    },
    /** What the browser says about the screens and the permission to read them. */
    SCREENS_READ: (
      state,
      action: PayloadAction<{
        permission: ScreensPermission;
        screens: ScreenArea[] | null;
      }>,
    ) => {
      state.data.screensPermission = action.payload.permission;
      state.data.screens = action.payload.screens;
    },
  },
});

/** Actions of the slice. */
export const winsyncActions = winsyncSlice.actions;
