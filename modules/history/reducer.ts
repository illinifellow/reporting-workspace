/**
 * The `history` slice: the version list of the open report (pages of metadata) and the version the
 * reader is looking at in the history view (with the one before it, for the difference).
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { DocumentNode } from "@/modules/report/schema";
import type { VersionMeta } from "@/modules/report/services";
import type { RequestError, RequestState } from "@/store/types";

/** The version on view. */
export interface HistoryPreview {
  seq: number;
  createdAt: string;
  document: DocumentNode;
  /** The version before it, or `null` for the first one. */
  previous: DocumentNode | null;
  keyImageUrls: Record<string, string>;
}

/**
 * An edit the reader tried on the version on view, held while the reader is asked whether to take
 * that version as the base: the ProseMirror steps (as JSON) and the selection after them.
 */
export interface HistoryHeldEdit {
  seq: number;
  steps: unknown[];
  selection: { anchor: number; head: number };
}

/** State of the `history` slice. */
export interface HistoryState {
  data: {
    caseId: string | null;
    versions: VersionMeta[];
    /** Cursor of the next (older) page, or `null` when the list is complete. */
    nextCursor: number | null;
    preview: HistoryPreview | null;
  };
  ui: {
    /** The version the reader picked (shown once loaded). */
    selectedSeq: number | null;
    /** Sessions the reader expanded, by their latest seq. */
    expanded: number[];
    /** The edit held while "continue from this version?" is asked, or `null`. */
    heldEdit: HistoryHeldEdit | null;
  };
  requests: {
    list: RequestState;
    preview: RequestState;
    restore: RequestState;
  };
  errors: { list: RequestError; preview: RequestError; restore: RequestError };
}

/** Initial state. */
export const HISTORY_INITIAL_STATE: HistoryState = {
  data: { caseId: null, versions: [], nextCursor: null, preview: null },
  ui: { selectedSeq: null, expanded: [], heldEdit: null },
  requests: { list: "idle", preview: "idle", restore: "idle" },
  errors: { list: null, preview: null, restore: null },
};

/** The slice. */
export const historySlice = createSlice({
  name: "history",
  initialState: HISTORY_INITIAL_STATE,
  reducers: {
    /** Loads the newest page (`more`: the next older one). */
    GET_VERSIONS: (
      state,
      action: PayloadAction<{ caseId: string; more?: boolean }>,
    ) => {
      if (state.data.caseId !== action.payload.caseId)
        Object.assign(state, structuredClone(HISTORY_INITIAL_STATE));
      state.data.caseId = action.payload.caseId;
      state.requests.list = "pending";
    },
    GET_VERSIONS_SUCCEEDED: (
      state,
      action: PayloadAction<{
        caseId: string;
        versions: VersionMeta[];
        nextCursor: number | null;
        more: boolean;
      }>,
    ) => {
      if (state.data.caseId !== action.payload.caseId) return;
      state.data.versions = action.payload.more
        ? [...state.data.versions, ...action.payload.versions]
        : action.payload.versions;
      state.data.nextCursor = action.payload.nextCursor;
      state.requests.list = "success";
    },
    GET_VERSIONS_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.list = "failure";
      state.errors.list = action.payload;
    },
    /** Opens a version in the history view. */
    /**
     * Opens a version. `baseSeq` is the version its difference is drawn against: the one before
     * the row's whole session for a session row, so the marks show what the row's summary counts;
     * omitted, the version just before it.
     */
    SELECT: (
      state,
      action: PayloadAction<{ seq: number; baseSeq?: number }>,
    ) => {
      state.ui.selectedSeq = action.payload.seq;
      state.requests.preview = "pending";
    },
    PREVIEW_LOADED: (state, action: PayloadAction<HistoryPreview>) => {
      if (state.ui.selectedSeq !== action.payload.seq) return;
      state.data.preview = action.payload;
      state.requests.preview = "success";
    },
    PREVIEW_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.preview = "failure";
      state.errors.preview = action.payload;
    },
    /**
     * The reader typed, pasted or deleted in the version on view: the edit is held and the reader
     * is asked whether to continue from that version. Ignored while a question is already open.
     */
    EDIT_ATTEMPTED: (state, action: PayloadAction<HistoryHeldEdit>) => {
      if (state.ui.heldEdit || state.data.preview?.seq !== action.payload.seq)
        return;
      state.ui.heldEdit = action.payload;
    },
    /** "No": the held edit is dropped, the version stays on view read-only. */
    EDIT_DECLINED: (state) => {
      state.ui.heldEdit = null;
    },
    /** "Yes": the saga makes the version on view, with the held edit on top, the live text. */
    EDIT_CONFIRMED: () => undefined,
    /** Back to the live report. */
    CLOSE_PREVIEW: (state) => {
      state.ui.heldEdit = null;
      state.ui.selectedSeq = null;
      state.data.preview = null;
      state.requests.preview = "idle";
    },
    TOGGLE_SESSION: (state, action: PayloadAction<number>) => {
      state.ui.expanded = state.ui.expanded.includes(action.payload)
        ? state.ui.expanded.filter((seq) => seq !== action.payload)
        : [...state.ui.expanded, action.payload];
    },
    /** The reader pressed "Restore this version" (the saga runs it). */
    RESTORE_REQUESTED: () => undefined,
    /** Restore this version: a new `restore` version with its document. */
    POST_RESTORE: (state) => {
      state.requests.restore = "pending";
      state.errors.restore = null;
    },
    POST_RESTORE_SUCCEEDED: (state) => {
      state.requests.restore = "success";
      state.ui.heldEdit = null;
      state.ui.selectedSeq = null;
      state.data.preview = null;
    },
    POST_RESTORE_FAILED: (state, action: PayloadAction<RequestError>) => {
      state.requests.restore = "failure";
      state.errors.restore = action.payload;
    },
    CLEARED: () => HISTORY_INITIAL_STATE,
  },
});

/** Actions of the slice. */
export const historyActions = historySlice.actions;
