/**
 * The `viewer` slice: what the rest of the workspace needs to know about the viewers.
 *
 * `data` holds the open case's studies and level maps (caption data of key images), and per
 * running viewer instance its studies,
 * loaded series, active viewport and the image it shows; `activeInstanceId` is the viewer that had
 * the last focus (the one the toolbar, the viewer chords, the palette and voice act on; the "Add key image" button over a viewport acts on its own viewport). `ui` holds
 * each viewer's mouse tool. Actions in `viewer/*` come from the OHIF bridge
 * (`sagas/`) and from the `viewer.*` commands (`RUN`).
 */
import { createSlice, type Draft, type PayloadAction } from "@reduxjs/toolkit";
import type {
  ViewerAction,
  ViewerSeries,
  ViewerTool,
} from "@/modules/ohifext/handle";
import type { LevelMap } from "@/modules/ohifext/levelmap";
import type { RequestError, RequestState } from "@/store/types";

/** A study of the open case. */
export interface ViewerStudy {
  studyInstanceUid: string;
  /** The study's accession number. */
  accession: string;
  /** ISO date. */
  studyDate: string;
  description: string;
  role: "target" | "prior";
}

/** The image a viewport shows. */
export interface ViewerImage {
  viewportId: string;
  seriesInstanceUid: string;
  /** 0-based. */
  imageIndex: number;
  imageCount: number;
}

/** One running viewer instance. */
export interface ViewerInstanceState {
  series: ViewerSeries[];
  activeViewportId: string | null;
  /** The image of the active viewport. */
  image: ViewerImage | null;
  /**
   * Whether the viewer has something to show the reader: the first image of its hanging is drawn,
   * or it reported a failure. Until then its pane draws the viewer's sketch over it.
   */
  settled: boolean;
}

/** State of the `viewer` slice. */
export interface ViewerState {
  data: {
    /** The case the studies and maps belong to. */
    caseId: string | null;
    studies: ViewerStudy[];
    /** Level maps by SeriesInstanceUID: the level labels on the images and the disc of an axial key image. */
    levelMaps: Record<string, LevelMap>;
    instances: Record<string, ViewerInstanceState>;
    activeInstanceId: string | null;
  };
  ui: {
    /** Whether the level labels are drawn on the images (`viewer.levels`). */
    levelsVisible: boolean;
    /** Mouse tool by instance id; an instance without an entry uses window/level. */
    tools: Record<string, ViewerTool>;
    /**
     * The prior the reader asked to compare with (`viewer.compare { prior }`); `null` means the
     * newest prior of the target's region (`comparison.ts`). Cleared with the case.
     */
    comparePriorUid: string | null;
  };
  requests: { case: RequestState };
  errors: { case: RequestError; viewer: string | null };
}

/** Initial state. */
export const VIEWER_INITIAL_STATE: ViewerState = {
  data: {
    caseId: null,
    studies: [],
    levelMaps: {},
    instances: {},
    activeInstanceId: null,
  },
  ui: { levelsVisible: true, tools: {}, comparePriorUid: null },
  requests: { case: "idle" },
  errors: { case: null, viewer: null },
};

const EMPTY_INSTANCE: ViewerInstanceState = {
  series: [],
  activeViewportId: null,
  image: null,
  settled: false,
};

/** The slice. */
export const viewerSlice = createSlice({
  name: "viewer",
  initialState: VIEWER_INITIAL_STATE,
  reducers: {
    /** The open case's studies and level maps are being read. */
    GET_CASE: (state, action: PayloadAction<{ caseId: string }>) => {
      state.data.caseId = action.payload.caseId;
      state.data.studies = [];
      state.data.levelMaps = {};
      state.ui.comparePriorUid = null;
      state.requests.case = "pending";
      state.errors.case = null;
    },
    GET_CASE_SUCCESS: (
      state,
      action: PayloadAction<{
        caseId: string;
        studies: ViewerStudy[];
        levelMaps: LevelMap[];
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.studies = action.payload.studies;
      state.data.levelMaps = Object.fromEntries(
        action.payload.levelMaps.map((map) => [
          map.seriesInstanceUid,
          map as Draft<LevelMap>,
        ]),
      );
      state.requests.case = "success";
    },
    GET_CASE_FAILURE: (
      state,
      action: PayloadAction<{ caseId: string; error: RequestError }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.requests.case = "failure";
      state.errors.case = action.payload.error;
    },
    /** The case closed: no studies, no maps. Instances stay until their viewers unmount. */
    CLEARED: (state) => {
      state.data.caseId = null;
      state.data.studies = [];
      state.data.levelMaps = {};
      state.ui.comparePriorUid = null;
      state.requests.case = "idle";
    },
    INSTANCE_STARTED: (
      state,
      action: PayloadAction<{ instanceId: string }>,
    ) => {
      state.data.instances[action.payload.instanceId] = { ...EMPTY_INSTANCE };
      state.data.activeInstanceId ??= action.payload.instanceId;
    },
    /** OHIF ran its own hanging protocol in an instance; the sagas lay the reader's hanging again. */
    PROTOCOL_APPLIED: (
      _state,
      _action: PayloadAction<{ instanceId: string }>,
    ) => undefined,
    /** The reader pressed a compare toggle; the reader's compare preference flips (sagas). */
    COMPARE_TOGGLED: (_state, _action: PayloadAction<{ instanceId: string }>) =>
      undefined,
    /**
     * The reader asked to compare (`on`, with a chosen prior or the default one) or to stop; the
     * saga stores the compare preference and hangs the viewers again.
     */
    COMPARE_REQUESTED: (
      state,
      action: PayloadAction<{ on: boolean; priorUid: string | null }>,
    ) => {
      if (action.payload.on) state.ui.comparePriorUid = action.payload.priorUid;
    },
    INSTANCE_STOPPED: (
      state,
      action: PayloadAction<{ instanceId: string }>,
    ) => {
      const { instanceId } = action.payload;
      delete state.data.instances[instanceId];
      delete state.ui.tools[instanceId];
      if (state.data.activeInstanceId === instanceId)
        state.data.activeInstanceId =
          Object.keys(state.data.instances)[0] ?? null;
    },
    /** A viewer got the reader's focus (pointer press, its pane focused). */
    INSTANCE_FOCUSED: (
      state,
      action: PayloadAction<{ instanceId: string }>,
    ) => {
      if (state.data.instances[action.payload.instanceId])
        state.data.activeInstanceId = action.payload.instanceId;
    },
    SERIES_LOADED: (
      state,
      action: PayloadAction<{ instanceId: string; series: ViewerSeries[] }>,
    ) => {
      const instance = state.data.instances[action.payload.instanceId];
      if (!instance) return;
      const known = new Set(
        instance.series.map((entry) => entry.displaySetInstanceUid),
      );
      instance.series.push(
        ...action.payload.series.filter(
          (entry) => !known.has(entry.displaySetInstanceUid),
        ),
      );
    },
    VIEWPORT_ACTIVATED: (
      state,
      action: PayloadAction<{ instanceId: string; viewportId: string }>,
    ) => {
      const instance = state.data.instances[action.payload.instanceId];
      if (!instance) return;
      instance.activeViewportId = action.payload.viewportId;
      if (instance.image?.viewportId !== action.payload.viewportId)
        instance.image = null;
    },
    IMAGE_CHANGED: (
      state,
      action: PayloadAction<{ instanceId: string } & ViewerImage>,
    ) => {
      const { instanceId, ...image } = action.payload;
      const instance = state.data.instances[instanceId];
      if (!instance) return;
      instance.activeViewportId ??= image.viewportId;
      if (instance.activeViewportId === image.viewportId)
        instance.image = image;
    },
    /** The first image of an instance's hanging is drawn. */
    INSTANCE_PAINTED: (
      state,
      action: PayloadAction<{ instanceId: string }>,
    ) => {
      const instance = state.data.instances[action.payload.instanceId];
      if (instance) instance.settled = true;
    },
    /**
     * OHIF reported a failure; the saga posts it to the status bar and the log. A failure (not a
     * warning) settles the instance, so the reader sees the viewer rather than a sketch that never
     * lifts.
     */
    ERROR: (
      state,
      action: PayloadAction<{
        instanceId: string;
        code: string;
        debug: string;
      }>,
    ) => {
      state.errors.viewer = action.payload.code;
      const instance = state.data.instances[action.payload.instanceId];
      if (instance && action.payload.code !== "OHIF_WARNING")
        instance.settled = true;
    },
    /** Runs an action on a viewer (the active one when no instance is named). */
    RUN: (
      state,
      action: PayloadAction<{ action: ViewerAction; instanceId?: string }>,
    ) => {
      const instanceId =
        action.payload.instanceId ?? state.data.activeInstanceId;
      if (instanceId && action.payload.action.kind === "tool")
        state.ui.tools[instanceId] = action.payload.action.tool;
    },
    /** The button of a viewer toast shown as a notice was pressed (`toastBridge`). */
    TOAST_ACTION_PRESSED: (_state, _action: PayloadAction<{ id: string }>) =>
      undefined,
    /** Shows or hides the level labels of every viewer. */
    SET_LEVELS_VISIBLE: (state, action: PayloadAction<boolean>) => {
      state.ui.levelsVisible = action.payload;
    },
    /** Flips the level labels of every viewer. */
    TOGGLE_LEVELS: (state) => {
      state.ui.levelsVisible = !state.ui.levelsVisible;
    },
  },
});

/** Actions of the slice. */
export const viewerActions = viewerSlice.actions;
