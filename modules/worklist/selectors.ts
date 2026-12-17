/**
 * Selectors of the worklist: the current list (its loaded rows, the pinned open case first), its
 * totals, how many placeholder rows stand for the batch being loaded, the per-status counts behind
 * the tabs and the status bar, and the cursor.
 */
import { createSelector } from "@reduxjs/toolkit";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { selectPreferences } from "@/modules/settings/selectors";
import {
  CASE_STATUSES,
  COLUMN_ORDER,
  WORKLIST_COLUMNS,
  WORKLIST_CONFIG,
  type SortKey,
  type WorklistTab,
} from "@/modules/worklist/config";
import {
  listKey,
  normalizeQuery,
  type WorklistList,
  type WorklistState,
} from "@/modules/worklist/reducer";
import type {
  CaseStatus,
  StatusTotals,
  WorklistCase,
} from "@/modules/worklist/types";
import type { RootState } from "@/store/state";

/** Every loaded case, by id. */
const selectCaseMap = (state: RootState): WorklistState["data"]["cases"] =>
  state.worklist.data.cases;

/** Every loaded list, by key. */
const selectLists = (state: RootState): WorklistState["data"]["lists"] =>
  state.worklist.data.lists;

/**
 * @param state - Root state.
 * @returns Per status, every case of the reader; `null` before the first page.
 */
export const selectUnfilteredTotals = (state: RootState): StatusTotals | null =>
  state.worklist.data.unfilteredTotals;

/**
 * @param state - Root state.
 * @returns The dataset epoch of the loaded pages, or `null`.
 */
export const selectWorklistEpoch = (state: RootState): number | null =>
  state.worklist.data.epoch;

/** Every loaded case, in no particular order. */
export const selectCases = createSelector([selectCaseMap], (cases) =>
  Object.values(cases),
);

/**
 * @param state - Root state.
 * @returns The open tab.
 */
export const selectWorklistTab = (state: RootState) => state.worklist.ui.tab;

/**
 * @param state - Root state.
 * @returns The search text.
 */
export const selectWorklistQuery = (state: RootState) =>
  state.worklist.ui.query;

/**
 * @param state - Root state.
 * @returns The sort.
 */
export const selectWorklistSort = (state: RootState) => state.worklist.ui.sort;

/**
 * @param state - Root state.
 * @returns The columns the reader turned on or off (absent ones follow the config).
 */
export const selectColumnChoices = (state: RootState) =>
  state.worklist.ui.columns;

/**
 * The table's shown columns, in `config.yaml` order: a `fixed` column always, any other as the
 * reader chose it, else as its `visible` default says.
 */
export const selectShownColumns = createSelector(
  [selectColumnChoices],
  (choices): SortKey[] =>
    COLUMN_ORDER.filter((column) => {
      const declared = WORKLIST_COLUMNS[column];
      return declared.fixed || (choices[column] ?? declared.visible);
    }),
);

/**
 * @param state - Root state.
 * @returns The state of the request that reads a list from its start.
 */
export const selectGetCasesRequest = (state: RootState) =>
  state.worklist.requests.getCases;

/**
 * @param state - Root state.
 * @returns The state of the request that reads the next batch.
 */
export const selectGetMoreCasesRequest = (state: RootState) =>
  state.worklist.requests.getMoreCases;

/**
 * @param state - Root state.
 * @returns When a list was last fetched from its start, or `null`.
 */
export const selectFetchedAt = (state: RootState) =>
  state.worklist.data.fetchedAt;

/** The key of the list the view shows now. */
export const selectCurrentListKey = createSelector(
  [selectWorklistTab, selectWorklistSort, selectWorklistQuery],
  (tab, sort, query) => listKey({ tab, sort }, query),
);

/**
 * @param state - Root state.
 * @returns The list the view shows now, or `undefined` before its first batch arrives.
 */
export const selectCurrentList = (state: RootState): WorklistList | undefined =>
  selectLists(state)[selectCurrentListKey(state)];

/**
 * Statuses a tab shows.
 *
 * @param tab - Tab id.
 * @returns Its statuses.
 */
export const tabStatuses = (tab: WorklistTab): readonly CaseStatus[] =>
  WORKLIST_CONFIG.tabs.find((entry) => entry.id === tab)?.statuses ?? [];

/**
 * Per-status totals of the current search: the current list's, else any loaded list's of the same
 * search (another tab's), else the unfiltered totals when the search is blank.
 *
 * @returns The totals, or `null` while nothing of this search has arrived.
 */
export const selectSearchTotals = createSelector(
  [selectCurrentList, selectLists, selectWorklistQuery, selectUnfilteredTotals],
  (current, lists, query, unfiltered): StatusTotals | null => {
    if (current) return current.totals;
    const normalized = normalizeQuery(query);
    return (
      Object.values(lists).find((list) => list.query === normalized)?.totals ??
      (normalized ? null : unfiltered)
    );
  },
);

/**
 * Sums the totals of a tab's statuses.
 *
 * @param totals - Per-status totals.
 * @param tab - Tab id.
 * @returns The tab's case count.
 */
export const tabTotal = (totals: StatusTotals, tab: WorklistTab): number =>
  tabStatuses(tab).reduce((sum, status) => sum + totals[status], 0);

/** The cases the list shows now, in order; the open case first while it is pinned. */
export const selectVisibleCases = createSelector(
  [
    selectCurrentList,
    selectCaseMap,
    selectOpenCaseId,
    (state: RootState) => selectPreferences(state).workflow.pinActiveCase,
  ],
  (list, cases, openCaseId, pin): WorklistCase[] => {
    const shown = (list?.ids ?? []).map((id) => cases[id]);
    const open = pin ? shown.findIndex((item) => item.id === openCaseId) : -1;
    return open > 0
      ? [shown[open], ...shown.slice(0, open), ...shown.slice(open + 1)]
      : shown;
  },
);

/**
 * How many placeholder rows stand for the batch being loaded: as many cases as will arrive, at most
 * one batch. A list with no batch yet counts as loading unless its fetch failed; while the totals of
 * its search are unknown, a whole batch is assumed.
 *
 * @returns The count; 0 while nothing loads.
 */
export const selectPlaceholderCount = createSelector(
  [
    selectCurrentList,
    selectSearchTotals,
    selectWorklistTab,
    selectGetCasesRequest,
    selectGetMoreCasesRequest,
  ],
  (list, totals, tab, getCases, getMoreCases): number => {
    const loading = list
      ? getMoreCases === "pending" && list.nextCursor !== null
      : getCases !== "failure";
    if (!loading) return 0;
    if (!totals) return WORKLIST_CONFIG.pageSize;
    const left = tabTotal(totals, tab) - (list?.ids.length ?? 0);
    return Math.max(0, Math.min(WORKLIST_CONFIG.pageSize, left));
  },
);

/**
 * @param state - Root state.
 * @returns Whether the current list has more cases than are loaded.
 */
export const selectHasMoreCases = (state: RootState): boolean =>
  Boolean(selectCurrentList(state)?.nextCursor);

/** How many cases each status holds among all the reader's cases (zeros before the first page). */
export const selectStatusCounts = createSelector(
  [selectUnfilteredTotals],
  (totals): StatusTotals =>
    totals ??
    (Object.fromEntries(
      CASE_STATUSES.map((status) => [status, 0]),
    ) as StatusTotals),
);

/** How many cases each tab holds under the current search (zeros until known). */
export const selectTabCounts = createSelector(
  [selectSearchTotals],
  (totals): Record<WorklistTab, number> =>
    Object.fromEntries(
      WORKLIST_CONFIG.tabs.map((tab) => [
        tab.id,
        totals ? tabTotal(totals, tab.id) : 0,
      ]),
    ) as Record<WorklistTab, number>,
);

/**
 * @param state - Root state.
 * @returns Whether the keyboard cursor is outlined: only while the reader moves it with the keyboard.
 */
export const selectWorklistCursorShown = (state: RootState) =>
  state.worklist.ui.cursorShown;

/** The row under the keyboard cursor, if it is visible. */
export const selectWorklistCursorId = createSelector(
  [(state: RootState) => state.worklist.ui.cursorId, selectVisibleCases],
  (cursorId, visible) =>
    cursorId && visible.some((item) => item.id === cursorId) ? cursorId : null,
);

/**
 * Builds a selector of one case.
 *
 * @param id - Case id.
 * @returns The selector; `undefined` for an unknown id.
 */
export const selectCaseById = (id: string | null) => (state: RootState) =>
  id ? selectCaseMap(state)[id] : undefined;
