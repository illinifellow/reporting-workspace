/**
 * The `workstation` slice: the shell's state — where the panes are and which one has the focus.
 *
 * `data` is what persists (IndexedDB, later `user_state`): the saved dock arrangement, which
 * panes are closed and which live in their own window. `ui` is the moment: the focused pane, the
 * open screen, the narrow-window mode, the expanded side bar, the sync centre, and the one-off
 * orders the host hands the dock (`command`, `layoutReset`). `folded` mirrors what the dock
 * reports as minified, so the side bar can say "collapsed" at once.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { DockCommand, DockOrder, DockState } from "@/modules/dock/types";
import { DEFAULT_CLOSED_PANES, type PaneId } from "@/modules/workstation/panes";
import type { RequestError, RequestState } from "@/store/types";

/** A full screen shown instead of the dock. */
export type WorkstationScreen = "workspace" | "settings" | "stats";

/** What is persisted for the shell. */
export interface SavedWorkstation {
  layout: DockState | null;
  closed: PaneId[];
  popped: PaneId[];
}

/** State of the `workstation` slice. */
export interface WorkstationState {
  data: SavedWorkstation & {
    /** Panes minified now, as the dock reports. */
    folded: PaneId[];
    /** Whether the saved shell has been read (the dock seeds only then). */
    hydrated: boolean;
  };
  ui: {
    focused: PaneId;
    screen: WorkstationScreen;
    railExpanded: boolean;
    narrow: boolean;
    syncOpen: boolean;
    command: DockCommand | null;
    layoutReset: number;
    /** The pane the reader points at in the side bar: it wears its outline as a preview. */
    previewPane: PaneId | null;
    /** Whether the focused pane wears its outline: set by voice when it moves the focus. */
    focusHighlight: boolean;
    /** Whether the workstation listens for a spoken command (the microphone, Space held). */
    listening: boolean;
  };
  requests: { readShell: RequestState; writeShell: RequestState };
  errors: { readShell: RequestError; writeShell: RequestError };
}

/** Initial state. */
export const WORKSTATION_INITIAL_STATE: WorkstationState = {
  data: {
    layout: null,
    closed: [...DEFAULT_CLOSED_PANES],
    popped: [],
    folded: [],
    hydrated: false,
  },
  ui: {
    focused: "worklist",
    screen: "workspace",
    railExpanded: false,
    narrow: false,
    syncOpen: false,
    previewPane: null,
    focusHighlight: false,
    listening: false,
    command: null,
    layoutReset: 0,
  },
  requests: { readShell: "idle", writeShell: "idle" },
  errors: { readShell: null, writeShell: null },
};

const without = (list: PaneId[], pane: PaneId) =>
  list.filter((item) => item !== pane);

/** The slice. */
export const workstationSlice = createSlice({
  name: "workstation",
  initialState: WORKSTATION_INITIAL_STATE,
  reducers: {
    /** The workspace page mounted: the start saga loads everything the shell needs. */
    START: () => undefined,
    READ_SHELL: (state) => {
      state.requests.readShell = "pending";
      state.errors.readShell = null;
    },
    READ_SHELL_SUCCESS: (
      state,
      action: PayloadAction<SavedWorkstation | null>,
    ) => {
      state.requests.readShell = "success";
      state.data.hydrated = true;
      if (!action.payload) return;
      state.data.layout = action.payload.layout;
      state.data.closed = action.payload.closed;
      state.data.popped = action.payload.popped;
    },
    READ_SHELL_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.readShell = "failure";
      state.errors.readShell = action.payload;
      state.data.hydrated = true;
    },
    WRITE_SHELL_SUCCESS: (state) => {
      state.requests.writeShell = "success";
    },
    WRITE_SHELL_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.writeShell = "failure";
      state.errors.writeShell = action.payload;
    },
    LAYOUT_CHANGED: (state, action: PayloadAction<DockState>) => {
      state.data.layout = action.payload;
    },
    SET_FOLDED: (state, action: PayloadAction<PaneId[]>) => {
      state.data.folded = action.payload;
    },
    /** Moves the focus; the focus saga first reveals the pane (shows, expands, raises). */
    FOCUS_PANE: (state, action: PayloadAction<PaneId>) => {
      state.ui.focused = action.payload;
      state.ui.screen = "workspace";
    },
    CLOSE_PANE: (state, action: PayloadAction<PaneId>) => {
      if (!state.data.closed.includes(action.payload))
        state.data.closed.push(action.payload);
    },
    SHOW_PANE: (state, action: PayloadAction<PaneId>) => {
      state.data.closed = without(state.data.closed, action.payload);
    },
    /** Orders the dock to fold or unfold a pane as the reader's own minify or restore. */
    FOLD_PANE: (
      state,
      action: PayloadAction<{ pane: PaneId; kind: "collapse" | "expand" }>,
    ) => {
      state.ui.command = {
        kind: action.payload.kind,
        panelId: action.payload.pane,
        nonce: (state.ui.command?.nonce ?? 0) + 1,
      };
    },
    /** Orders the dock to move, swap, resize, maximize or restore panes as the reader's gesture. */
    ORDER_DOCK: (state, action: PayloadAction<DockOrder>) => {
      state.ui.command = {
        ...action.payload,
        nonce: (state.ui.command?.nonce ?? 0) + 1,
      };
    },
    /** The pane's own window is asked for (the popout saga opens it). */
    POP_OUT: (_state, _action: PayloadAction<PaneId>) => undefined,
    PANE_POPPED: (state, action: PayloadAction<PaneId>) => {
      if (!state.data.popped.includes(action.payload))
        state.data.popped.push(action.payload);
    },
    /** The pane is asked back (the popout saga closes its window). */
    RETURN_PANE: (_state, _action: PayloadAction<PaneId>) => undefined,
    PANE_RETURNED: (state, action: PayloadAction<PaneId>) => {
      state.data.popped = without(state.data.popped, action.payload);
    },
    RESET_LAYOUT: (state) => {
      state.data.layout = null;
      state.data.closed = [...DEFAULT_CLOSED_PANES];
      state.ui.layoutReset += 1;
    },
    SET_NARROW: (state, action: PayloadAction<boolean>) => {
      state.ui.narrow = action.payload;
    },
    TOGGLE_RAIL: (state) => {
      state.ui.railExpanded = !state.ui.railExpanded;
    },
    OPEN_SCREEN: (state, action: PayloadAction<WorkstationScreen>) => {
      state.ui.screen = action.payload;
      state.ui.syncOpen = false;
    },
    SET_SYNC_OPEN: (state, action: PayloadAction<boolean>) => {
      state.ui.syncOpen = action.payload;
    },
    /** Opens the sync centre, or closes it when it is open. */
    TOGGLE_SYNC: (state) => {
      state.ui.syncOpen = !state.ui.syncOpen;
    },
    /** Outlines a pane while the reader points at it in the side bar; `null` ends the preview. */
    PREVIEW_PANE: (state, action: PayloadAction<PaneId | null>) => {
      state.ui.previewPane = action.payload;
    },
    /** Outlines the focused pane (voice moved the focus) or stops outlining it. */
    SET_FOCUS_HIGHLIGHT: (state, action: PayloadAction<boolean>) => {
      state.ui.focusHighlight = action.payload;
    },
    /** Starts or stops listening for a spoken command; voice fills in what listening does. */
    SET_LISTENING: (state, action: PayloadAction<boolean>) => {
      state.ui.listening = action.payload;
    },
  },
});

/** Actions of the slice. */
export const workstationActions = workstationSlice.actions;
