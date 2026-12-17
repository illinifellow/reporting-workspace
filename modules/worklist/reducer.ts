/**
 * The `worklist` slice: the reader's cases, loaded in batches, and how the list is viewed.
 *
 * `data` holds every loaded case by id, the loaded lists (one per tab, search and sort, each its
 * case ids in server order, the next batch's cursor and the per-status totals of its search), the
 * per-status totals of all the reader's cases, the dataset epoch and when the list was last
 * fetched. `ui` holds the open tab, the search text, the sort and the keyboard cursor (the row ↑ ↓
 * move and Enter opens). The view (tab, sort and the columns the reader turned on or off) is kept
 * and synced.
 *
 * A refresh replaces the current list and drops the others (statuses may have moved between them);
 * a first batch of another list keeps them, so switching back to a tab shows it at once. A page from
 * a new dataset epoch drops everything loaded before it.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import {
  WORKLIST_COLUMNS,
  WORKLIST_CONFIG,
  type SortKey,
  type WorklistTab,
} from "@/modules/worklist/config";
import type {
  StatusTotals,
  WorklistCase,
  WorklistPage,
} from "@/modules/worklist/types";
import type { RequestError, RequestState } from "@/store/types";

/** A sort. */
export interface WorklistSort {
  key: SortKey;
  direction: "asc" | "desc";
}

/** The view kept and synced. */
export interface WorklistView {
  tab: WorklistTab;
  sort: WorklistSort;
  /**
   * Columns the reader turned on (`true`) or off (`false`); a column absent here shows as
   * `config.yaml` → `columns.<id>.visible` says.
   */
  columns: Partial<Record<SortKey, boolean>>;
}

/** One loaded list: the cases of a tab under a search and a sort. */
export interface WorklistList {
  /** Case ids in the server's order. */
  ids: string[];
  /** Cursor of the next batch; `null` once every case is loaded. */
  nextCursor: string | null;
  /** Per status: the cases matching the list's search. */
  totals: StatusTotals;
  /** The list's search text, as {@link normalizeQuery} leaves it. */
  query: string;
}

/** State of the `worklist` slice. */
export interface WorklistState {
  data: {
    /** Every loaded case, by id. */
    cases: Record<string, WorklistCase>;
    /** Loaded lists, by {@link listKey}. */
    lists: Record<string, WorklistList>;
    /** Per status: every case of the reader; `null` before the first page. */
    unfilteredTotals: StatusTotals | null;
    /** Dataset epoch of the loaded pages; `null` before the first page. */
    epoch: number | null;
    /** When a list was last fetched from its start, ms since epoch; `null` before. */
    fetchedAt: number | null;
  };
  /**
   * `cursorShown`: whether the keyboard cursor is outlined — only while the reader moves it with the
   * keyboard; pointer use hides it (the cursor itself stays, so ↑ ↓ continue from it).
   */
  ui: WorklistView & {
    query: string;
    cursorId: string | null;
    cursorShown: boolean;
  };
  requests: { getCases: RequestState; getMoreCases: RequestState };
  errors: { getCases: RequestError; getMoreCases: RequestError };
}

/** A received list: its key and the pages read for it, merged. */
export interface ReceivedList extends WorklistPage {
  key: string;
  query: string;
}

/**
 * The search text as a list key and the server read it: trimmed, single spaces, lower case.
 *
 * @param query - Search text as typed.
 * @returns The normalized text.
 */
export const normalizeQuery = (query: string): string =>
  query.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Names the list of a view and a search.
 *
 * @param view - Tab and sort.
 * @param query - Search text, as typed.
 * @returns A key unique per tab, sort column, direction and normalized search.
 */
export const listKey = (
  view: Pick<WorklistView, "tab" | "sort">,
  query: string,
): string =>
  JSON.stringify([
    view.tab,
    view.sort.key,
    view.sort.direction,
    normalizeQuery(query),
  ]);

/** Initial state. */
export const WORKLIST_INITIAL_STATE: WorklistState = {
  data: {
    cases: {},
    lists: {},
    unfilteredTotals: null,
    epoch: null,
    fetchedAt: null,
  },
  ui: {
    tab: WORKLIST_CONFIG.tabs[0].id,
    sort: WORKLIST_CONFIG.defaultSort,
    columns: {},
    query: "",
    cursorId: null,
    cursorShown: false,
  },
  requests: { getCases: "idle", getMoreCases: "idle" },
  errors: { getCases: null, getMoreCases: null },
};

/**
 * Stores a received page's cases, totals and epoch; a new epoch first drops everything loaded.
 *
 * @param data - The slice's data (draft).
 * @param page - The page.
 */
const takePage = (data: WorklistState["data"], page: ReceivedList) => {
  if (data.epoch !== null && data.epoch !== page.datasetEpoch) {
    data.cases = {};
    data.lists = {};
  }
  data.epoch = page.datasetEpoch;
  data.unfilteredTotals = page.unfilteredTotals;
  for (const item of page.cases) data.cases[item.id] = item;
};

/**
 * Forgets a failed next-batch read, so the list asks again once it is shown anew.
 *
 * @param state - The slice (draft).
 */
const forgetMoreFailure = (state: WorklistState) => {
  if (state.requests.getMoreCases === "failure")
    state.requests.getMoreCases = "idle";
};

/** The slice. */
export const worklistSlice = createSlice({
  name: "worklist",
  initialState: WORKLIST_INITIAL_STATE,
  reducers: {
    /** Starts the list: reads the kept view, fetches, refreshes on a timer. */
    START: () => undefined,
    /** Fetches the current list again from its start, as far as it was loaded (the saga runs it). */
    GET_CASES: () => undefined,
    GET_CASES_STARTED: (state) => {
      state.requests.getCases = "pending";
      state.errors.getCases = null;
    },
    /**
     * The current list read from its start: `refresh` replaces every list by this one, otherwise
     * (a first batch) the other lists stay.
     */
    GET_CASES_SUCCESS: (
      state,
      action: PayloadAction<ReceivedList & { refresh: boolean; at: number }>,
    ) => {
      const { key, query, cases, nextCursor, totals, refresh, at } =
        action.payload;
      state.requests.getCases = "success";
      forgetMoreFailure(state);
      takePage(state.data, action.payload);
      if (refresh) state.data.lists = {};
      state.data.lists[key] = {
        ids: cases.map((item) => item.id),
        nextCursor,
        totals,
        query,
      };
      state.data.fetchedAt = at;
    },
    GET_CASES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.getCases = "failure";
      state.errors.getCases = action.payload;
    },
    /** A newer view or refresh took over before the answer. */
    GET_CASES_CANCELLED: (state) => {
      state.requests.getCases = "idle";
    },
    /** Asks for the current list's next batch (the saga ignores it while a fetch runs). */
    GET_MORE_CASES: () => undefined,
    GET_MORE_CASES_STARTED: (state) => {
      state.requests.getMoreCases = "pending";
      state.errors.getMoreCases = null;
    },
    /** The next batch of a list, appended without repeating a case. */
    GET_MORE_CASES_SUCCESS: (state, action: PayloadAction<ReceivedList>) => {
      const { key, query, cases, nextCursor, totals } = action.payload;
      state.requests.getMoreCases = "success";
      takePage(state.data, action.payload);
      const list = state.data.lists[key] ?? { ids: [], query };
      const known = new Set(list.ids);
      state.data.lists[key] = {
        ids: [
          ...list.ids,
          ...cases.map((item) => item.id).filter((id) => !known.has(id)),
        ],
        nextCursor,
        totals,
        query,
      };
    },
    GET_MORE_CASES_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.getMoreCases = "failure";
      state.errors.getMoreCases = action.payload;
    },
    GET_MORE_CASES_CANCELLED: (state) => {
      state.requests.getMoreCases = "idle";
    },
    VIEW_READ: (state, action: PayloadAction<WorklistView>) => {
      state.ui.tab = action.payload.tab;
      state.ui.sort = action.payload.sort;
      state.ui.columns = action.payload.columns;
      forgetMoreFailure(state);
    },
    /** Shows or hides a table column (a `fixed` column ignores it). */
    SET_COLUMN_VISIBLE: (
      state,
      action: PayloadAction<{ column: SortKey; visible: boolean }>,
    ) => {
      const { column, visible } = action.payload;
      if (WORKLIST_COLUMNS[column].fixed) return;
      state.ui.columns[column] = visible;
    },
    SET_TAB: (state, action: PayloadAction<WorklistTab>) => {
      state.ui.tab = action.payload;
      forgetMoreFailure(state);
    },
    SET_QUERY: (state, action: PayloadAction<string>) => {
      state.ui.query = action.payload;
      forgetMoreFailure(state);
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
      forgetMoreFailure(state);
    },
    /** Sorts by a column in a given direction ("oldest patients first"). */
    SET_SORT: (
      state,
      action: PayloadAction<{ key: SortKey; direction: "asc" | "desc" }>,
    ) => {
      state.ui.sort = action.payload;
      forgetMoreFailure(state);
    },
    SET_CURSOR: (state, action: PayloadAction<string | null>) => {
      state.ui.cursorId = action.payload;
    },
    /**
     * Moves the cursor by `step` rows over the visible list (the saga resolves the row, loading the
     * next batch first when the cursor would pass the last loaded row).
     */
    MOVE_CURSOR: (state, _action: PayloadAction<1 | -1>) => {
      state.ui.cursorShown = true;
    },
    /** Stops outlining the keyboard cursor (the reader turned to the pointer). */
    HIDE_CURSOR: (state) => {
      state.ui.cursorShown = false;
    },
    /** Opens a case (the saga announces `case/OPENED`). */
    OPEN_CASE: (state, action: PayloadAction<string>) => {
      state.ui.cursorId = action.payload;
    },
    /** Opens a case, or closes it when it is the open one (the saga decides which). */
    TOGGLE_CASE: (state, action: PayloadAction<string>) => {
      state.ui.cursorId = action.payload;
    },
    /** Opens the first unread case in the worklist's sort, loaded or not (the saga asks the server). */
    OPEN_FIRST_UNREAD: () => undefined,
    /** Leaves a missing case's address for the workspace, the worklist on screen (the saga does it). */
    BACK_TO_LIST: () => undefined,
    /** Keeps a case read outside a list (the first unread case), so it can be named and opened. */
    CASE_RECEIVED: (state, action: PayloadAction<WorklistCase>) => {
      state.data.cases[action.payload.id] = action.payload;
    },
    /**
     * Holds that ran out: each case on hold whose `holdUntil` has passed is signed at that moment
     * (the server treats it so), and every count that held it moves from On hold to Signed.
     */
    HOLDS_ENDED: (state, action: PayloadAction<string[]>) => {
      for (const id of action.payload) {
        const known = state.data.cases[id];
        if (!known || known.status !== "on_hold") continue;
        known.status = "signed";
        known.signedAt = known.holdUntil;
        known.holdUntil = null;
        const move = (totals: StatusTotals | null) => {
          if (!totals || totals.on_hold <= 0) return;
          totals.on_hold -= 1;
          totals.signed += 1;
        };
        move(state.data.unfilteredTotals);
        for (const list of Object.values(state.data.lists))
          if (list.ids.includes(id)) move(list.totals);
      }
    },
    /**
     * A write the server took changed a case's state (first save, sign, reopen): the row shows it at
     * once; the saga reads the totals again.
     */
    CASE_STATE_CHANGED: (
      state,
      action: PayloadAction<
        Pick<WorklistCase, "id" | "status"> &
          Partial<Pick<WorklistCase, "holdUntil" | "signedAt">>
      >,
    ) => {
      const known = state.data.cases[action.payload.id];
      if (known) Object.assign(known, action.payload);
    },
  },
});

/** Actions of the slice. */
export const worklistActions = worklistSlice.actions;
