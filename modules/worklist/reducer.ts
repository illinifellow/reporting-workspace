/**
 * The `worklist` slice: the reader's cases and how the list is viewed.
 *
 * `data` holds the cases from `GET /api/cases` and when they were fetched; `ui` the open tab,
 * the search text, the sort and the keyboard cursor (the row ↑ ↓ move and Enter opens). The
 * view (tab and sort) is kept on this computer.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import {
  WORKLIST_CONFIG,
  type SortKey,
  type WorklistTab,
} from "@/modules/worklist/config";
import type { WorklistCase } from "@/modules/worklist/types";
import type { RequestError, RequestState } from "@/store/types";

/** A sort. */
export interface WorklistSort {
  key: SortKey;
  direction: "asc" | "desc";
}

/** The view kept on this computer. */
export interface WorklistView {
  tab: WorklistTab;
  sort: WorklistSort;
}

/** State of the `worklist` slice. */
export interface WorklistState {
  data: { cases: WorklistCase[]; fetchedAt: number | null };
  ui: WorklistView & { query: string; cursorId: string | null };
  requests: { getCases: RequestState };
  errors: { getCases: RequestError };
}

/** Initial state. */
export const WORKLIST_INITIAL_STATE: WorklistState = {
  data: { cases: [], fetchedAt: null },
  ui: {
    tab: WORKLIST_CONFIG.tabs[0].id,
    sort: WORKLIST_CONFIG.defaultSort,
    query: "",
    cursorId: null,
  },
  requests: { getCases: "idle" },
  errors: { getCases: null },
};

/** The slice. */
export const worklistSlice = createSlice({
  name: "worklist",
  initialState: WORKLIST_INITIAL_STATE,
  reducers: {
    /** Starts the list: reads the kept view, fetches, refreshes on a timer. */
    START: () => undefined,
    GET_CASES: (state) => {
      state.requests.getCases = "pending";
      state.errors.getCases = null;
    },
    GET_CASES_SUCCESS: (
      state,
      action: PayloadAction<{ cases: WorklistCase[]; at: number }>,
    ) => {
      state.requests.getCases = "success";
      state.data.cases = action.payload.cases;
      state.data.fetchedAt = action.payload.at;
    },
    GET_CASES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.getCases = "failure";
      state.errors.getCases = action.payload;
    },
    VIEW_READ: (state, action: PayloadAction<WorklistView>) => {
      state.ui.tab = action.payload.tab;
      state.ui.sort = action.payload.sort;
    },
    SET_TAB: (state, action: PayloadAction<WorklistTab>) => {
      state.ui.tab = action.payload;
    },
    SET_QUERY: (state, action: PayloadAction<string>) => {
      state.ui.query = action.payload;
    },
    /** Sorts by a column: the same column again flips the direction. */
    SORT_BY: (state, action: PayloadAction<SortKey>) => {
      state.ui.sort =
        state.ui.sort.key === action.payload
          ? {
              key: action.payload,
              direction: state.ui.sort.direction === "asc" ? "desc" : "asc",
            }
          : { key: action.payload, direction: "asc" };
    },
    SET_CURSOR: (state, action: PayloadAction<string | null>) => {
      state.ui.cursorId = action.payload;
    },
    /** Moves the cursor by `step` rows over the visible list (the saga resolves the row). */
    MOVE_CURSOR: (_state, _action: PayloadAction<1 | -1>) => undefined,
    /** Opens a case (the saga announces `case/OPENED`). */
    OPEN_CASE: (state, action: PayloadAction<string>) => {
      state.ui.cursorId = action.payload;
    },
  },
});

/** Actions of the slice. */
export const worklistActions = worklistSlice.actions;
