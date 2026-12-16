/**
 * The `keyImage` slice: capture requests in flight between the report and the viewer.
 *
 * `CAPTURE_REQUESTED` records the request; `CAPTURED` or `CAPTURE_FAILED` settles it. The report's
 * sagas consume `CAPTURED` (insert and upload) and the OHIF extension consumes `CAPTURE_REQUESTED`.
 *
 * Across windows (a viewer popped out to a second monitor): the report asks with `CAPTURE_ASKED`,
 * which becomes a local `CAPTURE_REQUESTED` when the viewer is in this window, else a
 * `CAPTURE_FORWARDED` the window family carries to the window that hosts it (see `sagas/index.ts`);
 * `CAPTURED` and `CAPTURE_FAILED` travel back to every window. The window that shows the report
 * editor announces whether a key image would be inserted now (`AVAILABILITY_CHANGED`), so a viewer
 * in another window enables its button by it.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type {
  CaptureFailedPayload,
  CapturedPayload,
  CaptureRequestedPayload,
  KeyImageTarget,
} from "@/modules/keyimage/types";
import type { RequestError, RequestState } from "@/store/types";

/** State of the `keyImage` slice. */
export interface KeyImageState {
  data: Record<string, never>;
  ui: {
    /** Requests awaiting the viewer, by request id. */
    pending: Record<string, { target: KeyImageTarget; at: number }>;
    /** The last failure, for the report strip. */
    lastFailure: CaptureFailedPayload | null;
    /**
     * Whether the report editor of another window would insert a key image now: `{ block }` as
     * that window announced it (`null` block = it would), or `null` when no other window hosts it.
     */
    remote: { block: string | null } | null;
  };
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const KEY_IMAGE_INITIAL_STATE: KeyImageState = {
  data: {},
  ui: { pending: {}, lastFailure: null, remote: null },
  requests: {},
  errors: {},
};

/** The slice. */
export const keyImageSlice = createSlice({
  name: "keyImage",
  initialState: KEY_IMAGE_INITIAL_STATE,
  reducers: {
    CAPTURE_REQUESTED: (
      state,
      action: PayloadAction<CaptureRequestedPayload>,
    ) => {
      state.ui.pending[action.payload.requestId] = {
        target: action.payload.target,
        at: Date.now(),
      };
    },
    /** The report asks for a frame; the key-image saga routes it to the window of the viewer. */
    CAPTURE_ASKED: (_state, _action: PayloadAction<CaptureRequestedPayload>) =>
      undefined,
    /** A request sent to another window (mirrored); that window turns it into a local request. */
    CAPTURE_FORWARDED: (
      state,
      action: PayloadAction<CaptureRequestedPayload>,
    ) => {
      state.ui.pending[action.payload.requestId] = {
        target: action.payload.target,
        at: Date.now(),
      };
    },
    /**
     * The window showing the report editor says whether a key image would be inserted now
     * (mirrored); `hosted: false` when its editor went away.
     */
    AVAILABILITY_CHANGED: (
      state,
      action: PayloadAction<{ hosted: boolean; block: string | null }>,
    ) => {
      state.ui.remote = action.payload.hosted
        ? { block: action.payload.block }
        : null;
    },
    /** A window that just started asks the editor's window to announce its availability. */
    AVAILABILITY_ASKED: () => undefined,
    CAPTURED: (state, action: PayloadAction<CapturedPayload>) => {
      delete state.ui.pending[action.payload.requestId];
    },
    CAPTURE_FAILED: (state, action: PayloadAction<CaptureFailedPayload>) => {
      delete state.ui.pending[action.payload.requestId];
      state.ui.lastFailure = action.payload;
    },
  },
});

/** Actions of the slice. */
export const keyImageActions = keyImageSlice.actions;
