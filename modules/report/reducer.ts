/**
 * The `report` slice: the open case's report — the version it was loaded from, how its saving
 * goes, and the editor facts other modules read (editable, caret remembered).
 *
 * The live document lives in the editor; every change arrives here as `CHANGED { document }` and
 * the autosave saga turns the settled one into a new version (`baseSeq` → `baseSeq + 1`).
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { DocumentNode } from "@/modules/report/schema";
import type { RequestError, RequestState } from "@/store/types";

/** Stored status of a case's report. */
export type ReportCaseStatus = "unread" | "draft" | "on_hold" | "signed";

/** Kind of a stored version. */
export type ReportVersionKind =
  "prefill" | "edit" | "restore" | "conflict" | "conclusion" | "signed";

/**
 * Saving state, shown in the report strip and the status bar's report segment:
 * `prefilled` (only the prefill exists), `saved`, `pending` (changes typed, waiting for the
 * settle), `saving`, `failed` (with a reason), `offline` (kept locally, waiting for the network),
 * `conflict` (the server moved ahead; the local text is kept).
 */
export type ReportSaveState =
  | "idle"
  | "prefilled"
  | "saved"
  | "pending"
  | "saving"
  | "failed"
  | "offline"
  | "conflict";

/** A transient line in the strip over the pane footer. */
export interface ReportStripMessage {
  /** Copy key in `modules/report/strings.yaml` → `strip`. */
  key: string;
  tone: "default" | "busy" | "error";
  params?: Record<string, string | number>;
}

/** The latest server version a conflict answered with (part B merges against it). */
export interface ConflictingVersion {
  seq: number;
  document: DocumentNode;
  createdAt: string;
}

/** State of the `report` slice. */
export interface ReportState {
  data: {
    caseId: string | null;
    caseStatus: ReportCaseStatus | null;
    /** The server version the editor's text grew from. */
    baseSeq: number;
    /** Dataset epoch the case was read in (every write carries it). */
    epoch: number;
    /** Kind of the version `baseSeq` names. */
    baseKind: ReportVersionKind | null;
    /** The document as loaded or last saved. */
    savedDocument: DocumentNode | null;
    /** Local text that grew from `baseSeq` and is not saved yet, or `null`. */
    unsavedDocument: DocumentNode | null;
    /** Key image id → URL the editor shows it from. */
    keyImageUrls: Record<string, string>;
    /** When the last save landed, ms since epoch. */
    savedAt: number | null;
    /** The version a 409 answered with, kept for the merge of part B. */
    conflict: ConflictingVersion | null;
  };
  ui: {
    save: ReportSaveState;
    /** Copy key of the failure reason when `save` is `failed`. */
    saveReason: string | null;
    /** Whether the reader has placed a caret in this report (survives focus moving away). */
    hasCaret: boolean;
    /** Whether the editor has focus now. */
    focused: boolean;
    strip: ReportStripMessage | null;
    /** Whether the Latin-only hint was shown for this case already. */
    latinHintShown: boolean;
    /** Why "Set as caption" cannot apply to the selection now (reason key), or `null`. */
    captionBlock: string | null;
  };
  requests: { load: RequestState; save: RequestState };
  errors: { load: RequestError; save: RequestError };
}

/** Initial state. */
export const REPORT_INITIAL_STATE: ReportState = {
  data: {
    caseId: null,
    caseStatus: null,
    baseSeq: 0,
    epoch: 0,
    baseKind: null,
    savedDocument: null,
    unsavedDocument: null,
    keyImageUrls: {},
    savedAt: null,
    conflict: null,
  },
  ui: {
    save: "idle",
    saveReason: null,
    hasCaret: false,
    focused: false,
    strip: null,
    latinHintShown: false,
    captionBlock: "captionNoImage",
  },
  requests: { load: "idle", save: "idle" },
  errors: { load: null, save: null },
};

/** A loaded case report. */
export interface ReportLoadedPayload {
  caseId: string;
  caseStatus: ReportCaseStatus;
  seq: number;
  kind: ReportVersionKind;
  epoch: number;
  document: DocumentNode;
  keyImageUrls: Record<string, string>;
  /** Local text from IndexedDB that grew from this same `seq`, laid over the loaded one. */
  unsavedDocument: DocumentNode | null;
}

/** The slice. */
export const reportSlice = createSlice({
  name: "report",
  initialState: REPORT_INITIAL_STATE,
  reducers: {
    GET_REPORT: (state, action: PayloadAction<{ caseId: string }>) => {
      Object.assign(state, structuredClone(REPORT_INITIAL_STATE));
      state.data.caseId = action.payload.caseId;
      state.requests.load = "pending";
    },
    GET_REPORT_SUCCEEDED: (
      state,
      action: PayloadAction<ReportLoadedPayload>,
    ) => {
      const loaded = action.payload;
      if (loaded.caseId !== state.data.caseId) return;
      state.data.caseStatus = loaded.caseStatus;
      state.data.baseSeq = loaded.seq;
      state.data.baseKind = loaded.kind;
      state.data.epoch = loaded.epoch;
      state.data.savedDocument = loaded.document;
      state.data.unsavedDocument = loaded.unsavedDocument;
      state.data.keyImageUrls = loaded.keyImageUrls;
      state.requests.load = "success";
      state.errors.load = null;
      state.ui.save = loaded.unsavedDocument
        ? "pending"
        : loaded.kind === "prefill"
          ? "prefilled"
          : "saved";
    },
    GET_REPORT_FAILED: (
      state,
      action: PayloadAction<{ caseId: string; error: RequestError }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.requests.load = "failure";
      state.errors.load = action.payload.error;
    },
    CLOSED: () => structuredClone(REPORT_INITIAL_STATE),
    /** The editor's document changed by the reader (or a command acting for them). */
    CHANGED: (
      state,
      action: PayloadAction<{ caseId: string; document: DocumentNode }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.unsavedDocument = action.payload.document;
      if (state.ui.save !== "conflict" && state.ui.save !== "offline")
        state.ui.save = "pending";
    },
    /** The local text equals the saved version again (an edit undone): nothing to save. */
    UNCHANGED: (state, action: PayloadAction<{ caseId: string }>) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.unsavedDocument = null;
      if (state.ui.save === "pending")
        state.ui.save =
          state.data.baseKind === "prefill" ? "prefilled" : "saved";
    },
    POST_VERSION: (state) => {
      state.requests.save = "pending";
      if (state.ui.save !== "conflict") state.ui.save = "saving";
    },
    POST_VERSION_SUCCEEDED: (
      state,
      action: PayloadAction<{
        caseId: string;
        seq: number;
        caseStatus: ReportCaseStatus;
        document: DocumentNode;
        /** Whether the editor changed again while this save was in flight. */
        stillDirty: boolean;
        at: number;
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.baseSeq = action.payload.seq;
      state.data.baseKind = "edit";
      state.data.caseStatus = action.payload.caseStatus;
      state.data.savedDocument = action.payload.document;
      state.data.savedAt = action.payload.at;
      if (!action.payload.stillDirty) state.data.unsavedDocument = null;
      state.requests.save = "success";
      state.errors.save = null;
      state.ui.save = action.payload.stillDirty ? "pending" : "saved";
      state.ui.saveReason = null;
    },
    POST_VERSION_FAILED: (
      state,
      action: PayloadAction<{
        caseId: string;
        error: RequestError;
        save: Extract<ReportSaveState, "failed" | "offline">;
        reason: string;
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.requests.save = "failure";
      state.errors.save = action.payload.error;
      state.ui.save = action.payload.save;
      state.ui.saveReason = action.payload.reason;
    },
    /** 409: the server holds a newer version; the local text stays, part B resolves it. */
    VERSION_CONFLICT: (
      state,
      action: PayloadAction<{ caseId: string; latest: ConflictingVersion }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.conflict = action.payload.latest;
      state.requests.save = "failure";
      state.errors.save = "REPORT_VERSION_CONFLICT";
      state.ui.save = "conflict";
      state.ui.saveReason = "conflict";
    },
    /** 423: the report was signed elsewhere; it turns read-only. */
    LOCKED: (
      state,
      action: PayloadAction<{ caseId: string; caseStatus: ReportCaseStatus }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.caseStatus = action.payload.caseStatus;
      state.requests.save = "failure";
      state.errors.save = "REPORT_LOCKED";
      state.ui.save = "failed";
      state.ui.saveReason = "locked";
    },
    /** Retry a failed or offline save now (the strip's "Retry"). */
    RETRY_SAVE: (state) => {
      state.ui.saveReason = null;
    },
    CARET_PLACED: (state) => {
      state.ui.hasCaret = true;
    },
    FOCUS_CHANGED: (state, action: PayloadAction<boolean>) => {
      state.ui.focused = action.payload;
      if (action.payload) state.ui.hasCaret = true;
    },
    SET_STRIP: (state, action: PayloadAction<ReportStripMessage | null>) => {
      state.ui.strip = action.payload;
    },
    LATIN_REJECTED: (state) => {
      state.ui.latinHintShown = true;
    },
    CAPTION_BLOCK_CHANGED: (state, action: PayloadAction<string | null>) => {
      state.ui.captionBlock = action.payload;
    },
    /** Runs a named editor command (toolbar, chord, palette, voice); see `editor/bridge`. */
    EDITOR_COMMAND: {
      reducer: () => {},
      prepare: (payload: { name: string; args?: unknown }) => ({ payload }),
    },
    KEY_IMAGE_URL_SET: (
      state,
      action: PayloadAction<{ id: string; url: string }>,
    ) => {
      state.data.keyImageUrls[action.payload.id] = action.payload.url;
    },
  },
});

/** Actions of the slice. */
export const reportActions = reportSlice.actions;
