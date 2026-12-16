/**
 * The `keyImage` slice: capture requests in flight between the report and the viewer.
 *
 * `CAPTURE_REQUESTED` records the request; `CAPTURED` or `CAPTURE_FAILED` settles it. The report's
 * sagas consume `CAPTURED` (insert and upload) and the OHIF extension consumes `CAPTURE_REQUESTED`.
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
  };
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

/** Initial state. */
export const KEY_IMAGE_INITIAL_STATE: KeyImageState = {
  data: {},
  ui: { pending: {}, lastFailure: null },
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
