/**
 * The `assist` slice: the report's helpers in the bottom bar — Generate conclusion and Review with
 * AI (language model), Download PDF — and the review's suggestions shown as cards in the Checks
 * panel.
 *
 * Generate conclusion makes the report read-only while it runs (`requests.conclusion` pending);
 * the new version comes back from the server and replaces the editor's text. Review keeps its
 * suggestions per case until applied or dismissed.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { RequestError, RequestState } from "@/store/types";

/** One AI review suggestion: an exact quote of the report, the problem and a replacement. */
export interface AssistSuggestion {
  /** Stable id within the case (`review-<seq>-<index>`). */
  id: string;
  /** `fix` and `delete` can be applied; a `remark` only points at a place. */
  kind: "fix" | "delete" | "remark";
  quote: string;
  problem: string;
  replacement: string;
  /** The top-level block of a repeated stray paragraph (the whole block is deleted), or omitted. */
  blockIndex?: number;
}

/**
 * Why a feature cannot run now: `offline` (needs a connection), `unavailable` (the server does not
 * offer it yet or has no model), or `null`.
 */
export type AssistBlock = "offline" | "unavailable" | null;

/** The automatic review's last state: `idle` before any run, then running, done or failed. */
export interface AutoCheckState {
  status: "idle" | "running" | "done" | "failed";
  /** Suggestions the last finished run found. */
  count: number;
  /** When the last run finished (ISO time), or `null`. */
  at: string | null;
}

/** State of the `assist` slice. */
export interface AssistState {
  data: {
    caseId: string | null;
    suggestions: AssistSuggestion[];
    /** How many suggestions the reader applied in this case (sent with the sign). */
    accepted: number;
  };
  ui: {
    /** Features the server answered 404, 501 or 503 for, so their buttons say so. */
    unavailable: { conclusion: boolean; review: boolean; pdf: boolean };
    /** The automatic review (see `modules/assist/sagas/autocheck.ts`). */
    auto: AutoCheckState;
  };
  requests: {
    conclusion: RequestState;
    review: RequestState;
    pdf: RequestState;
  };
  errors: { conclusion: RequestError; review: RequestError; pdf: RequestError };
}

/** Initial state. */
export const ASSIST_INITIAL_STATE: AssistState = {
  data: { caseId: null, suggestions: [], accepted: 0 },
  ui: {
    unavailable: { conclusion: false, review: false, pdf: false },
    auto: { status: "idle", count: 0, at: null },
  },
  requests: { conclusion: "idle", review: "idle", pdf: "idle" },
  errors: { conclusion: null, review: null, pdf: null },
};

/** The slice. */
export const assistSlice = createSlice({
  name: "assist",
  initialState: ASSIST_INITIAL_STATE,
  reducers: {
    /** A case opened: its suggestions start empty. */
    RESET: (state, action: PayloadAction<{ caseId: string | null }>) => {
      state.data = {
        caseId: action.payload.caseId,
        suggestions: [],
        accepted: 0,
      };
      state.requests = { ...ASSIST_INITIAL_STATE.requests };
      state.errors = { ...ASSIST_INITIAL_STATE.errors };
      state.ui.auto = { ...ASSIST_INITIAL_STATE.ui.auto };
    },
    /** The automatic review started on the idle report. */
    AUTO_CHECK_STARTED: (state) => {
      state.ui.auto.status = "running";
    },
    /** The automatic review finished: its suggestions replace the open ones. */
    AUTO_CHECK_SUCCEEDED: (
      state,
      action: PayloadAction<{
        caseId: string;
        suggestions: AssistSuggestion[];
        at: string;
      }>,
    ) => {
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.suggestions = action.payload.suggestions;
      state.ui.auto = {
        status: "done",
        count: action.payload.suggestions.length,
        at: action.payload.at,
      };
    },
    /** The automatic review failed or was skipped mid-way (nothing is shown as an error). */
    AUTO_CHECK_FAILED: (state, action: PayloadAction<{ at: string }>) => {
      state.ui.auto = {
        status: "failed",
        count: state.ui.auto.count,
        at: action.payload.at,
      };
    },
    /** Generate conclusion: flush the pending save, then `POST …/report/conclusion`. */
    POST_CONCLUSION: (state) => {
      state.requests.conclusion = "pending";
      state.errors.conclusion = null;
    },
    POST_CONCLUSION_SUCCEEDED: (state) => {
      state.requests.conclusion = "success";
    },
    POST_CONCLUSION_FAILED: (
      state,
      action: PayloadAction<{ error: RequestError; unavailable: boolean }>,
    ) => {
      state.requests.conclusion = "failure";
      state.errors.conclusion = action.payload.error;
      if (action.payload.unavailable) state.ui.unavailable.conclusion = true;
    },
    /** Review with AI: flush the pending save, then `POST …/report/review`. */
    POST_REVIEW: (state) => {
      state.requests.review = "pending";
      state.errors.review = null;
    },
    POST_REVIEW_SUCCEEDED: (
      state,
      action: PayloadAction<{
        caseId: string;
        suggestions: AssistSuggestion[];
      }>,
    ) => {
      state.requests.review = "success";
      if (action.payload.caseId !== state.data.caseId) return;
      state.data.suggestions = action.payload.suggestions;
    },
    POST_REVIEW_FAILED: (
      state,
      action: PayloadAction<{ error: RequestError; unavailable: boolean }>,
    ) => {
      state.requests.review = "failure";
      state.errors.review = action.payload.error;
      if (action.payload.unavailable) state.ui.unavailable.review = true;
    },
    /** Download PDF: `GET …/report/pdf?seq=` of the saved version. */
    GET_PDF: (state) => {
      state.requests.pdf = "pending";
      state.errors.pdf = null;
    },
    GET_PDF_SUCCEEDED: (state) => {
      state.requests.pdf = "success";
    },
    GET_PDF_FAILED: (
      state,
      action: PayloadAction<{ error: RequestError; unavailable: boolean }>,
    ) => {
      state.requests.pdf = "failure";
      state.errors.pdf = action.payload.error;
      if (action.payload.unavailable) state.ui.unavailable.pdf = true;
    },
    /** The reader pressed a bottom-bar helper (the sagas run it). */
    CONCLUSION_REQUESTED: () => undefined,
    REVIEW_REQUESTED: () => undefined,
    PDF_REQUESTED: () => undefined,
    /** The reader pressed Apply: one editor transaction replacing its quote (the saga runs it). */
    APPLY_SUGGESTION: (_state, _action: PayloadAction<{ id: string }>) =>
      undefined,
    /** The suggestion's replacement is in the text: it leaves the list and counts as accepted. */
    SUGGESTION_APPLIED: (state, action: PayloadAction<{ id: string }>) => {
      const index = state.data.suggestions.findIndex(
        (suggestion) => suggestion.id === action.payload.id,
      );
      if (index < 0) return;
      state.data.suggestions.splice(index, 1);
      state.data.accepted += 1;
    },
    /** A top-level block was deleted: suggestions addressed to blocks after it move up one. */
    BLOCK_REMOVED: (state, action: PayloadAction<{ blockIndex: number }>) => {
      for (const suggestion of state.data.suggestions)
        if (
          suggestion.blockIndex !== undefined &&
          suggestion.blockIndex > action.payload.blockIndex
        )
          suggestion.blockIndex -= 1;
    },
    /** Several suggestions applied in one transaction (Fix all): each counts as accepted. */
    SUGGESTIONS_APPLIED: (state, action: PayloadAction<{ ids: string[] }>) => {
      const before = state.data.suggestions.length;
      state.data.suggestions = state.data.suggestions.filter(
        (suggestion) => !action.payload.ids.includes(suggestion.id),
      );
      state.data.accepted += before - state.data.suggestions.length;
    },
    /** Dismisses several suggestions at once (Dismiss all of the report strip). */
    DISMISS_SUGGESTIONS: (state, action: PayloadAction<{ ids: string[] }>) => {
      state.data.suggestions = state.data.suggestions.filter(
        (suggestion) => !action.payload.ids.includes(suggestion.id),
      );
    },
    DISMISS_SUGGESTION: (state, action: PayloadAction<{ id: string }>) => {
      state.data.suggestions = state.data.suggestions.filter(
        (suggestion) => suggestion.id !== action.payload.id,
      );
    },
  },
});

/** Actions of the slice. */
export const assistActions = assistSlice.actions;
