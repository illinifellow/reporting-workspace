/**
 * Selectors of the worklist: the visible list (tab, search, sort, the pinned open case), the
 * per-status counts behind the tabs and the welcome screen's chips, and the cursor.
 */
import { createSelector } from "@reduxjs/toolkit";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { selectPreferences } from "@/modules/settings/selectors";
import {
  CASE_STATUSES,
  WORKLIST_CONFIG,
  type WorklistTab,
} from "@/modules/worklist/config";
import type { WorklistSort } from "@/modules/worklist/reducer";
import type { CaseStatus, WorklistCase } from "@/modules/worklist/types";
import type { RootState } from "@/store/state";

/** @returns Every case. */
export const selectCases = (state: RootState) => state.worklist.data.cases;

/** @returns The open tab. */
export const selectWorklistTab = (state: RootState) => state.worklist.ui.tab;

/** @returns The search text. */
export const selectWorklistQuery = (state: RootState) =>
  state.worklist.ui.query;

/** @returns The sort. */
export const selectWorklistSort = (state: RootState) => state.worklist.ui.sort;

/** @returns The list request state. */
export const selectGetCasesRequest = (state: RootState) =>
  state.worklist.requests.getCases;

/** @returns When the list was fetched, or `null`. */
export const selectFetchedAt = (state: RootState) =>
  state.worklist.data.fetchedAt;

/** Order of statuses when sorting by status: what needs work first. */
const STATUS_ORDER: Readonly<Record<CaseStatus, number>> = {
  unread: 0,
  draft: 1,
  on_hold: 2,
  signed: 3,
};

/**
 * Compares two cases on a sort.
 *
 * @param sort - The sort.
 * @returns A comparator; ties keep the newest update first.
 */
export const compareCases =
  (sort: WorklistSort) => (one: WorklistCase, other: WorklistCase) => {
    const sign = sort.direction === "asc" ? 1 : -1;
    const value = (item: WorklistCase) =>
      sort.key === "status" ? STATUS_ORDER[item.status] : item[sort.key];
    const left = value(one);
    const right = value(other);
    const order =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right));
    return order !== 0
      ? order * sign
      : other.updatedAt.localeCompare(one.updatedAt);
  };

/**
 * Whether a case matches every word of a search.
 *
 * @param item - The case.
 * @param query - The search text.
 * @returns True when the name or the accession holds every word.
 */
export const matchesQuery = (item: WorklistCase, query: string): boolean => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = `${item.patientName} ${item.accession}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
};

/**
 * Statuses a tab shows.
 *
 * @param tab - Tab id.
 * @returns Its statuses.
 */
const tabStatuses = (tab: WorklistTab): readonly CaseStatus[] =>
  WORKLIST_CONFIG.tabs.find((entry) => entry.id === tab)?.statuses ?? [];

/** The cases the list shows now, in order; the open case first while it is pinned. */
export const selectVisibleCases = createSelector(
  [
    selectCases,
    selectWorklistTab,
    selectWorklistQuery,
    selectWorklistSort,
    selectOpenCaseId,
    (state: RootState) => selectPreferences(state).workflow.pinActiveCase,
  ],
  (cases, tab, query, sort, openCaseId, pin): WorklistCase[] => {
    const statuses = tabStatuses(tab);
    const shown = cases
      .filter((item) => statuses.includes(item.status))
      .filter((item) => matchesQuery(item, query))
      .sort(compareCases(sort));
    const open = pin ? shown.findIndex((item) => item.id === openCaseId) : -1;
    return open > 0
      ? [shown[open], ...shown.slice(0, open), ...shown.slice(open + 1)]
      : shown;
  },
);

/** How many cases each status holds. */
export const selectStatusCounts = createSelector(
  [selectCases],
  (cases): Record<CaseStatus, number> =>
    Object.fromEntries(
      CASE_STATUSES.map((status) => [
        status,
        cases.filter((item) => item.status === status).length,
      ]),
    ) as Record<CaseStatus, number>,
);

/** How many cases each tab holds. */
export const selectTabCounts = createSelector(
  [selectStatusCounts],
  (counts): Record<WorklistTab, number> =>
    Object.fromEntries(
      WORKLIST_CONFIG.tabs.map((tab) => [
        tab.id,
        tab.statuses.reduce((sum, status) => sum + counts[status], 0),
      ]),
    ) as Record<WorklistTab, number>,
);

/** The row under the keyboard cursor, if it is visible. */
export const selectWorklistCursorId = createSelector(
  [(state: RootState) => state.worklist.ui.cursorId, selectVisibleCases],
  (cursorId, visible) =>
    cursorId && visible.some((item) => item.id === cursorId) ? cursorId : null,
);

/** The first unread case in the worklist's order, or `null`. */
export const selectFirstUnreadId = createSelector(
  [selectCases, selectWorklistSort],
  (cases, sort) =>
    [...cases].sort(compareCases(sort)).find((item) => item.status === "unread")
      ?.id ?? null,
);

/**
 * Builds a selector of one case.
 *
 * @param id - Case id.
 * @returns The selector; `undefined` for an unknown id.
 */
export const selectCaseById = (id: string | null) => (state: RootState) =>
  id ? selectCases(state).find((item) => item.id === id) : undefined;
