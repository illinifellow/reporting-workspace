/**
 * The `report` slice: the open case's report — the version it was loaded from, how its saving
 * goes, and the editor facts other modules read (editable, caret remembered).
 *
 * The live document lives in the editor; every change arrives here as `CHANGED { document }` and
 * the autosave saga turns the settled one into a new version (`baseSeq` → `baseSeq + 1`).
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { DocumentNode } from "@/modules/report/schema";
import type { StripRowId } from "@/modules/report/stripStack";
import type { RequestError, RequestState } from "@/store/types";

/** Stored status of a case's report. */
export type ReportCaseStatus = "unread" | "draft" | "on_hold" | "signed";

/** Kind of a stored version. */
export type ReportVersionKind =
  | "prefill"
  | "edit"
  | "restore"
  | "conflict"
  | "conclusion"
  | "signed"
  | "reopened";

/**
 * Saving state, shown in the report strip and, when nothing newer is on show, the status bar's status line:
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
  /** `warn` and `done` belong to the check status (see `modules/report/checkStatus.ts`). */
  tone: "default" | "busy" | "error" | "warn" | "done";
  params?: Record<string, string | number>;
}

/** The latest server version a conflict answered with (merged against, or offered in the dialog). */
export interface ConflictingVersion {
  seq: number;
  document: DocumentNode;
  createdAt: string;
}

/**
 * Who edits the open case in this browser profile (the single-editor lock, see `sagas/tasklock`):
 * `owner` — this window edits the case; `shadowed` — another tab edits it (it opened the case first
 * or took it over), this one is read-only until that tab lets go or the reader takes the case over
 * here; `none` — no lock held (no editor mounted here).
 */
export type ReportLockState = "none" | "owner" | "shadowed";

/** A side panel inside the report pane (one at a time). */
export type ReportPanel = "checks" | "history";

/** A sign check the server refused the sign with. */
export interface SignIssue {
  code: string;
  /** Index of the section heading among the document's top-level nodes, or `null`. */
  blockIndex: number | null;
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
    /** The version a 409 answered with, kept for the merge and the choice dialog. */
    conflict: ConflictingVersion | null;
    /** End of the hold after signing (ISO time), or `null`. */
    holdUntil: string | null;
    /** A sign waits in the outbound journal for the connection (the report reads as signed). */
    signQueued: boolean;
    /** When the report was signed (ISO time), or `null`. */
    signedAt: string | null;
    /** The patient's clinical history (the laterality check reads its side). */
    clinicalHistory: string;
    /** Raised whenever the editor must start over from the store's document (reload, choice). */
    loadId: number;
    /** The version the case was opened on: the changes toggle measures against it, kept across reloads
     *  of the same case (lock regained, another tab saved), reset when a case is opened. */
    diffBaseline: DocumentNode | null;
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
    /** Signatures of strip rows the reader closed, by row id (`modules/report/stripStack.ts`). */
    stripDismissed: Partial<Record<StripRowId, string>>;
    /** Whether the Latin-only hint was shown for this case already. */
    latinHintShown: boolean;
    /** Why "Set as caption" cannot apply to the selection now (reason key), or `null`. */
    captionBlock: string | null;
    lock: ReportLockState;
    /** Whether this window shows the report editor now. */
    mounted: boolean;
    /** Whether the choice dialog of an unmergeable conflict is open. */
    conflictDialog: boolean;
    panel: ReportPanel | null;
    /** The side panel's size the reader dragged it to, per axis (px), or `null` for the default. */
    panelSize: { x: number | null; y: number | null };
    /** Sign checks the server refused the last sign with. */
    signIssues: SignIssue[];
    /** The check the reader clicked in the text (highlight id), shown in the Checks panel. */
    focusedCheck: string | null;
    /** The latest toast a saga asked for (copy key in `strings.yaml` → `toasts`), or `null`. */
    notice: { key: string; at: number } | null;
    /** When the sign the reader pressed landed (ms), or `null`: Reopen sits under the same pointer. */
    signLandedAt: number | null;
  };
  requests: {
    load: RequestState;
    save: RequestState;
    sign: RequestState;
    reopen: RequestState;
  };
  errors: {
    load: RequestError;
    save: RequestError;
    sign: RequestError;
    reopen: RequestError;
  };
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
    holdUntil: null,
    signQueued: false,
    signedAt: null,
    clinicalHistory: "",
    loadId: 0,
    diffBaseline: null,
  },
  ui: {
    save: "idle",
    saveReason: null,
    hasCaret: false,
    focused: false,
    strip: null,
    stripDismissed: {},
    latinHintShown: false,
    captionBlock: "captionNoImage",
    lock: "none",
    mounted: false,
    conflictDialog: false,
    panel: null,
    panelSize: { x: null, y: null },
    signIssues: [],
    notice: null,
    signLandedAt: null,
    focusedCheck: null,
  },
  requests: { load: "idle", save: "idle", sign: "idle", reopen: "idle" },
  errors: { load: null, save: null, sign: null, reopen: null },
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
  holdUntil: string | null;
  /** A sign of this case waits in the outbound journal (absent: none). */
  signQueued?: boolean;
  signedAt: string | null;
  clinicalHistory: string;
}

/** A new server version that replaces the editor's text (conclusion, restore, chosen side). */
export interface ReportReplacedPayload {
  caseId: string;
  seq: number;
  kind: ReportVersionKind;
  document: DocumentNode;
  caseStatus: ReportCaseStatus;
}

/** Case state a sign or reopen answered with. */
export interface ReportCaseStatePayload {
  caseId: string;
  caseStatus: ReportCaseStatus;
  holdUntil: string | null;
  signedAt: string | null;
  /** The `signed` version a sign appended: the base every later write of the report names. */
  seq?: number;
  /** When a sign the reader waited for landed (ms). */
  landedAt?: number;
}

/** The slice. */
export const reportSlice = createSlice({
  name: "report",
  initialState: REPORT_INITIAL_STATE,
  reducers: {
    GET_REPORT: (
      state,
      action: PayloadAction<{ caseId: string; reload?: boolean }>,
    ) => {
      if (action.payload.reload && state.data.caseId === action.payload.caseId)
        return;
      const { lock, panel, mounted } = state.ui;
      const sameCase = state.data.caseId === action.payload.caseId;
      Object.assign(state, structuredClone(REPORT_INITIAL_STATE));
      state.data.caseId = action.payload.caseId;
      state.requests.load = "pending";
      // The lock belongs to the window; the side panel stays only while the same case is open, so
      // a panel opened on one case never shows on the next as if that case had opened it.
      state.ui.lock = lock;
      state.ui.panel = sameCase ? panel : null;
      state.ui.mounted = mounted;
    },
    /** The document the report's changes are measured from (`diffBaselineSaga`). */
    DIFF_BASELINE_SET: (
      state,
      action: PayloadAction<{ caseId: string; document: DocumentNode }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.diffBaseline = action.payload.document;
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
      state.data.diffBaseline ??= loaded.document;
      state.data.keyImageUrls = {
        ...state.data.keyImageUrls,
        ...loaded.keyImageUrls,
      };
      state.data.holdUntil = loaded.holdUntil;
      state.data.signQueued = loaded.signQueued ?? false;
      state.data.signedAt = loaded.signedAt;
      state.data.clinicalHistory = loaded.clinicalHistory;
      state.data.conflict = null;
      state.data.loadId += 1;
      state.ui.conflictDialog = false;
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
    CLOSED: (state) => ({
      ...structuredClone(REPORT_INITIAL_STATE),
      ui: { ...REPORT_INITIAL_STATE.ui, mounted: state.ui.mounted },
    }),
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
    /** Saves the unsaved text again now (Sign before it signs, a settled conflict, `report.retrySave`). */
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
    /** Applies every open check with one clear edit, as one editor transaction (the saga runs it). */
    APPLY_ALL_CHECKS: () => undefined,
    /** Dismisses every open laterality remark and AI suggestion (the saga runs it). */
    DISMISS_ALL_CHECKS: () => undefined,
    /** Closes one strip row until what it says changes. */
    DISMISS_STRIP: (
      state,
      action: PayloadAction<{ id: StripRowId; signature: string }>,
    ) => {
      state.ui.stripDismissed[action.payload.id] = action.payload.signature;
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
    /** The single-editor lock moved (see `sagas/tasklock`). */
    LOCK_CHANGED: (state, action: PayloadAction<ReportLockState>) => {
      state.ui.lock = action.payload;
    },
    /** "Edit here instead": this window takes the case's lock from the tab editing it. */
    TAKE_LOCK: (_state, _action: PayloadAction<{ caseId: string }>) =>
      undefined,
    /** The editor of a case mounted in this window (it asks for the lock). */
    EDITOR_MOUNTED: (state, _action: PayloadAction<{ caseId: string }>) => {
      state.ui.mounted = true;
    },
    /** The editor unmounted (the lock is let go). */
    EDITOR_UNMOUNTED: (state, _action: PayloadAction<{ caseId: string }>) => {
      state.ui.mounted = false;
    },
    /** Reload the open report from the server, keeping the window's state (lock, panel). */
    RELOAD: (_state, _action: PayloadAction<{ caseId: string }>) => undefined,
    /** A 409 merged cleanly: the local text now grows from their version. */
    MERGED: (
      state,
      action: PayloadAction<{
        caseId: string;
        seq: number;
        theirs: DocumentNode;
        merged: DocumentNode;
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.baseSeq = action.payload.seq;
      state.data.baseKind = "edit";
      state.data.savedDocument = action.payload.theirs;
      state.data.unsavedDocument = action.payload.merged;
      state.data.conflict = null;
      state.ui.conflictDialog = false;
      state.ui.save = "pending";
      state.ui.saveReason = null;
      state.errors.save = null;
    },
    /** A 409 could not be merged: the reader chooses which text to continue with. */
    CONFLICT_UNRESOLVED: (state, action: PayloadAction<{ caseId: string }>) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.ui.conflictDialog = true;
    },
    /** The reader's choice in the conflict dialog. */
    RESOLVE_CONFLICT: (
      _state,
      _action: PayloadAction<{ choice: "ours" | "theirs" }>,
    ) => undefined,
    /**
     * A server version replaces the editor's text: Generate conclusion, Restore this version, or
     * the chosen side of a conflict (the report saga puts it into the editor).
     */
    REPLACED: (state, action: PayloadAction<ReportReplacedPayload>) => {
      const replaced = action.payload;
      if (replaced.caseId !== state.data.caseId) return;
      state.data.baseSeq = replaced.seq;
      state.data.baseKind = replaced.kind;
      state.data.savedDocument = replaced.document;
      state.data.unsavedDocument = null;
      state.data.caseStatus = replaced.caseStatus;
      state.data.conflict = null;
      state.data.savedAt = Date.now();
      state.ui.conflictDialog = false;
      state.ui.save = "saved";
      state.ui.saveReason = null;
      state.requests.save = "success";
      state.errors.save = null;
    },
    /** The reader pressed Sign (the saga starts `POST_SIGN`). */
    POST_SIGN_REQUESTED: () => undefined,
    /** The reader pressed Reopen. */
    POST_REOPEN_REQUESTED: () => undefined,
    /** Sign: flush the pending save, then `POST …/report/sign` (see `sagas/sign`). */
    POST_SIGN: (state) => {
      state.requests.sign = "pending";
      state.errors.sign = null;
      state.ui.signIssues = [];
    },
    POST_SIGN_SUCCEEDED: (
      state,
      action: PayloadAction<ReportCaseStatePayload>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.caseStatus = action.payload.caseStatus;
      state.data.holdUntil = action.payload.holdUntil;
      state.data.signedAt = action.payload.signedAt;
      state.data.signQueued = false;
      if (action.payload.seq !== undefined) {
        state.data.baseSeq = action.payload.seq;
        state.data.baseKind = "signed";
      }
      state.ui.signLandedAt = action.payload.landedAt ?? null;
      state.requests.sign = "success";
    },
    /** The sign waits in the outbound journal for the connection; the report reads as signed. */
    SIGN_QUEUED: (state, action: PayloadAction<{ caseId: string }>) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.signQueued = true;
      state.requests.sign = "idle";
    },
    /** The queued sign left the journal before it was sent (Reopen, or a refusal). */
    SIGN_WITHDRAWN: (state, action: PayloadAction<{ caseId: string }>) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.signQueued = false;
    },
    POST_SIGN_FAILED: (
      state,
      action: PayloadAction<{
        caseId: string;
        error: RequestError;
        issues: SignIssue[];
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.signQueued = false;
      state.requests.sign = "failure";
      state.errors.sign = action.payload.error;
      state.ui.signIssues = action.payload.issues;
    },
    /** Reopen a report on hold: `POST …/report/reopen`. */
    POST_REOPEN: (state) => {
      state.requests.reopen = "pending";
      state.errors.reopen = null;
    },
    POST_REOPEN_SUCCEEDED: (
      state,
      action: PayloadAction<ReportCaseStatePayload>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.caseStatus = action.payload.caseStatus;
      state.data.holdUntil = action.payload.holdUntil;
      state.data.signedAt = action.payload.signedAt;
      if (action.payload.seq !== undefined) {
        state.data.baseSeq = action.payload.seq;
        state.data.baseKind = "reopened";
      }
      state.requests.reopen = "success";
    },
    POST_REOPEN_FAILED: (
      state,
      action: PayloadAction<{
        caseId: string;
        error: RequestError;
        caseStatus: ReportCaseStatus | null;
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.requests.reopen = "failure";
      state.errors.reopen = action.payload.error;
      if (action.payload.caseStatus)
        state.data.caseStatus = action.payload.caseStatus;
    },
    /** Opens the Checks panel on the remark behind a highlight id. */
    FOCUS_CHECK: (state, action: PayloadAction<string | null>) => {
      state.ui.focusedCheck = action.payload;
      if (action.payload) state.ui.panel = "checks";
    },
    /** The reader asked to copy the report's text (`report.copy`); the saga writes the clipboard. */
    COPY_REQUESTED: () => undefined,
    /** Shows a toast (the report pane renders it). */
    NOTIFY: {
      reducer: (state, action: PayloadAction<{ key: string; at: number }>) => {
        state.ui.notice = action.payload;
      },
      prepare: (key: string) => ({ payload: { key, at: Date.now() } }),
    },
    /** Opens a side panel, or closes it when it is the open one. */
    TOGGLE_PANEL: (state, action: PayloadAction<ReportPanel>) => {
      state.ui.panel =
        state.ui.panel === action.payload ? null : action.payload;
    },
    SET_PANEL: (state, action: PayloadAction<ReportPanel | null>) => {
      state.ui.panel = action.payload;
    },
    /** The reader dragged the side panel's seam: its size on that axis, in pixels. */
    SET_PANEL_SIZE: (
      state,
      action: PayloadAction<{ axis: "x" | "y"; size: number }>,
    ) => {
      state.ui.panelSize[action.payload.axis] = action.payload.size;
    },
    KEY_IMAGE_URLS_SET: (
      state,
      action: PayloadAction<Record<string, string>>,
    ) => {
      Object.assign(state.data.keyImageUrls, action.payload);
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
