/**
 * The boot slice: what every page needs before it may paint at all — the app is mounted in the
 * browser (the server render is only the preloader's first frame) and the fonts are loaded (text set
 * in a fallback face would reflow when they arrive).
 */
import { createSlice } from "@reduxjs/toolkit";
import type { RequestError, RequestState } from "@/store/types";

/** State of the boot slice. */
export interface BootState {
  data: Record<string, never>;
  ui: {
    /** Whether the app has mounted in the browser. */
    mounted: boolean;
    /** Whether the fonts the pages draw with are loaded (or failed to load, then the fallback stays). */
    fontsLoaded: boolean;
  };
  requests: Record<string, RequestState>;
  errors: Record<string, RequestError>;
}

const initialState: BootState = {
  data: {},
  ui: { mounted: false, fontsLoaded: false },
  requests: {},
  errors: {},
};

/** The boot slice: two one-way flags raised once per page load. */
export const bootSlice = createSlice({
  name: "boot",
  initialState,
  reducers: {
    MOUNTED: (state) => {
      state.ui.mounted = true;
    },
    FONTS_LOADED: (state) => {
      state.ui.fontsLoaded = true;
    },
  },
});

/** Actions of the slice. */
export const bootActions = bootSlice.actions;
