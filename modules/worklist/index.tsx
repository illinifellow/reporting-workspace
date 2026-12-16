/**
 * The worklist pane: the reader's cases, as cards in a narrow pane and as a full table in a wide
 * one (switching at `tableMinWidth` of the pane's own width).
 *
 * The toolbar (its own row under the pane header) holds the search and the status tabs with
 * their counts (Today, Drafts, On hold, Signed). A case opens with a press, or with ↑ ↓ and
 * Enter while the pane has the focus; the row under the keyboard cursor is outlined only while the
 * reader moves it with the keyboard (pointer use anywhere hides the outline), the open case lit. Table headers sort (a second press flips the direction). Cases arrive in batches:
 * the next batch is asked for as the end of the list comes within `preloadPx` of view (or the
 * keyboard cursor moves past the last loaded row), and while a batch loads, skeletons stand in
 * for exactly the rows it will bring. A failed first load says so and offers to try again.
 */
import classnames from "classnames";
import { SexMark } from "@/components/sexmark";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/button";
import { EmptyState } from "@/components/emptyState";
import Scroller from "@/components/scroller";
import SearchBox from "@/components/searchbox";
import FilterChips from "@/components/filterchips";
import { Skeleton, SkeletonGrid } from "@/components/skeleton";
import { DataGrid, type DataGridColumn } from "@/components/datagrid";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { formatUiString, useStrings } from "@/modules/i18n";
import { PatientSheet } from "@/modules/patient";
import { CaseCard } from "@/modules/worklist/components/card";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import { WORKLIST_CONFIG, type SortKey } from "@/modules/worklist/config";
import {
  formatPriors,
  formatStudyDate,
  formatEdited,
  formatExactTime,
} from "@/modules/worklist/format";
import { worklistActions } from "@/modules/worklist/reducer";
import {
  selectCurrentList,
  selectFetchedAt,
  selectGetCasesRequest,
  selectGetMoreCasesRequest,
  selectHasMoreCases,
  selectPlaceholderCount,
  selectTabCounts,
  selectVisibleCases,
  selectWorklistCursorId,
  selectWorklistCursorShown,
  selectWorklistQuery,
  selectWorklistSort,
  selectWorklistTab,
} from "@/modules/worklist/selectors";
import { formatAge } from "@/modules/patient/format";
import { resolvePatientStrings } from "@/modules/patient/strings";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import type { WorklistCase } from "@/modules/worklist/types";
import { useNow } from "@/modules/worklist/useNow";
import styles from "@/modules/worklist/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Accent of each tab's dot. */
const TAB_ACCENTS = {
  today: "neutral",
  drafts: "progress",
  hold: "info",
  signed: "success",
} as const;

/** Height of a placeholder: the case card's own height token (`--caseCardHeight`). */
const PLACEHOLDER_HEIGHT = "var(--caseCardHeight)";

/**
 * Follows an element's width.
 *
 * @returns A ref for the element and its width in px (0 before the first measurement).
 */
const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
};

/** @returns The worklist pane. */
export const Worklist = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorklistStrings);
  const patientStrings = useStrings(resolvePatientStrings);
  const cases = useAppSelector(selectVisibleCases);
  const tab = useAppSelector(selectWorklistTab);
  const query = useAppSelector(selectWorklistQuery);
  const sort = useAppSelector(selectWorklistSort);
  const counts = useAppSelector(selectTabCounts);
  const cursorId = useAppSelector(selectWorklistCursorId);
  const cursorShown = useAppSelector(selectWorklistCursorShown);
  const outlinedId = cursorShown ? cursorId : null;
  const openId = useAppSelector(selectOpenCaseId);
  const request = useAppSelector(selectGetCasesRequest);
  const fetchedAt = useAppSelector(selectFetchedAt);
  const list = useAppSelector(selectCurrentList);
  const placeholders = useAppSelector(selectPlaceholderCount);
  const hasMore = useAppSelector(selectHasMoreCases);
  const moreRequest = useAppSelector(selectGetMoreCasesRequest);
  const reachEnd = useCallback(
    () => dispatch(worklistActions.GET_MORE_CASES()),
    [dispatch],
  );
  const now = useNow(cases.some((item) => item.status === "on_hold"));
  const [bodyRef, width] = useWidth();
  const wide = width >= WORKLIST_CONFIG.tableMinWidth;
  useEffect(() => {
    if (!cursorId) return;
    bodyRef.current
      ?.querySelector(`[data-case="${cursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursorId, bodyRef]);
  // Pointer use anywhere ends keyboard navigation of the list, as `:focus-visible` would.
  useEffect(() => {
    if (!cursorShown) return;
    const hide = () => dispatch(worklistActions.HIDE_CURSOR());
    document.addEventListener("pointerdown", hide, { once: true });
    return () => document.removeEventListener("pointerdown", hide);
  }, [cursorShown, dispatch]);
  const open = (id: string) => dispatch(worklistActions.OPEN_CASE(id));
  const sortHeader = (key: SortKey) => () => (
    <button
      type={"button"}
      className={styles.sortHeader}
      aria-sort={
        sort.key === key
          ? sort.direction === "asc"
            ? "ascending"
            : "descending"
          : undefined
      }
      title={formatUiString(strings.sortBy, { column: strings.columns[key] })}
      onClick={() => dispatch(worklistActions.SORT_BY(key))}
    >
      <span className={"truncate"}>{strings.columns[key]}</span>
      {sort.key === key ? (
        <span className={styles.sortMark} aria-hidden={"true"}>
          {sort.direction === "asc" ? "↑" : "↓"}
        </span>
      ) : null}
    </button>
  );
  const columns: DataGridColumn<WorklistCase, SortKey>[] = [
    {
      id: "patientName",
      heading: sortHeader("patientName"),
      minWidth: 160,
      cell: (item) => (
        <button
          type={"button"}
          className={`${styles.rowButton} truncate`}
          data-case={item.id}
          aria-label={formatUiString(strings.open, { name: item.patientName })}
          onClick={() => open(item.id)}
        >
          {item.patientName}
        </button>
      ),
    },
    {
      id: "ageYears",
      heading: sortHeader("ageYears"),
      width: 72,
      cell: (item) => (
        <span className={"mono"}>
          {formatAge(item.ageYears, patientStrings)} ·{" "}
          <SexMark sex={item.sex} />
        </span>
      ),
    },
    {
      id: "region",
      heading: sortHeader("region"),
      width: 88,
      cell: (item) => (
        <span className={"truncate"}>{strings.regions[item.region]}</span>
      ),
    },
    {
      id: "studyDate",
      heading: sortHeader("studyDate"),
      width: 104,
      cell: (item) => (
        <span className={"mono"} title={formatStudyDate(item.studyDate, true)}>
          {formatStudyDate(item.studyDate)}
        </span>
      ),
    },
    {
      id: "priorsCount",
      heading: sortHeader("priorsCount"),
      width: 72,
      cell: (item) => (
        <span
          className={"mono"}
          title={formatPriors(item.priorsCount, strings)}
        >
          {item.priorsCount || "–"}
        </span>
      ),
    },
    {
      id: "status",
      heading: sortHeader("status"),
      width: 124,
      cell: (item) => (
        <StatusChip status={item.status} holdUntil={item.holdUntil} now={now} />
      ),
    },
    {
      id: "updatedAt",
      heading: sortHeader("updatedAt"),
      width: 88,
      cell: (item) => (
        <span className={styles.muted} title={formatExactTime(item.updatedAt)}>
          {WORKLIST_CONFIG.editedShownFor.includes(item.status)
            ? formatEdited(item.updatedAt, now, strings)
            : "–"}
        </span>
      ),
    },
  ];
  const failed = !list && request === "failure";
  const empty = !failed && !placeholders && cases.length === 0;
  const mayLoadMore =
    hasMore &&
    request !== "pending" &&
    moreRequest !== "pending" &&
    moreRequest !== "failure";
  return (
    <div className={styles.worklist} data-surface={"worklist"}>
      <div className={styles.toolbar} data-pane-toolbar>
        <SearchBox
          className={styles.search}
          value={query}
          placeholder={strings.search}
          clearLabel={strings.searchClear}
          onChange={(text) => dispatch(worklistActions.SET_QUERY(text))}
        />
        <FilterChips
          chips={WORKLIST_CONFIG.tabs.map((entry) => ({
            key: entry.id,
            text: strings.tabs[entry.id],
            tone: TAB_ACCENTS[entry.id],
            count: fetchedAt === null ? null : counts[entry.id],
          }))}
          selectedKeys={[tab]}
          onPick={(key) => dispatch(worklistActions.SET_TAB(key as typeof tab))}
        />
      </div>
      <Scroller
        boxRef={bodyRef}
        casts
        className={classnames(styles.body, { [styles._wide]: wide })}
        onReachEnd={mayLoadMore ? reachEnd : undefined}
        reachEndMargin={WORKLIST_CONFIG.preloadPx}
      >
        {failed ? (
          <EmptyState title={strings.failed.title} body={strings.failed.body}>
            <Button
              variant={"secondary"}
              size={"small"}
              onClick={() => dispatch(worklistActions.GET_CASES())}
            >
              {strings.failed.retry}
            </Button>
          </EmptyState>
        ) : empty ? (
          <EmptyState
            title={query ? strings.noMatches.title : strings.empty.title}
            body={query ? strings.noMatches.body : strings.empty.body}
          />
        ) : wide ? (
          <DataGrid<WorklistCase, SortKey>
            rows={cases}
            columns={columns}
            rowId={(item) => item.id}
            isCurrent={(item) => item.id === openId}
            drawer={(item) =>
              item.id === openId ? (
                <PatientSheet caseId={item.id} className={styles.rowSheet} />
              ) : null
            }
            rowClassName={(item) =>
              classnames(styles.row, {
                [styles._cursor]: item.id === outlinedId,
              })
            }
            empty={null}
          />
        ) : null}
        {wide && !failed && placeholders ? (
          <SkeletonGrid
            count={placeholders}
            shape={"row"}
            height={PLACEHOLDER_HEIGHT}
          />
        ) : null}
        {!wide && !failed && !empty ? (
          <ul className={styles.cards}>
            {cases.map((item) => (
              <li key={item.id}>
                <CaseCard
                  item={item}
                  current={item.id === outlinedId}
                  open={item.id === openId}
                  now={now}
                  onOpen={open}
                />
                {item.id === openId && (
                  <PatientSheet caseId={item.id} className={styles.cardSheet} />
                )}
              </li>
            ))}
            {Array.from({ length: placeholders }, (_unused, index) => (
              <li key={`placeholder${index}`} data-placeholder>
                <Skeleton shape={"plate"} height={PLACEHOLDER_HEIGHT} />
              </li>
            ))}
          </ul>
        ) : null}
      </Scroller>
    </div>
  );
};

export default Worklist;
