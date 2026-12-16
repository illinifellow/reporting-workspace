/**
 * The worklist pane: the reader's cases, as cards in a narrow pane and as a full table in a wide
 * one (switching at `tableMinWidth` of the pane's own width).
 *
 * The toolbar (its own row under the pane header) holds the search and the status tabs with
 * their counts (Today, Drafts, On hold, Signed). A case opens with a press, or with ↑ ↓ and
 * Enter while the pane has the focus; the row under the keyboard cursor is outlined, the open
 * case lit. Table headers sort (a second press flips the direction). While the list loads for
 * the first time, skeletons hold the rows' places; a failed load says so and offers to try again.
 */
import classnames from "classnames";
import { useEffect, useRef, useState } from "react";
import { LuSearch } from "react-icons/lu";
import Button from "@/components/button";
import { EmptyState } from "@/components/emptyState";
import FloatingScrollbar from "@/components/scrollbar";
import SegmentTabs from "@/components/segmentTabs";
import { SkeletonGrid } from "@/components/skeleton";
import Table, { type TableColumnDefinition } from "@/components/table";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { formatUiString, useStrings } from "@/modules/i18n";
import { CaseCard } from "@/modules/worklist/components/card";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import { WORKLIST_CONFIG, type SortKey } from "@/modules/worklist/config";
import {
  formatPriors,
  formatStudyDate,
  formatUpdated,
} from "@/modules/worklist/format";
import { worklistActions } from "@/modules/worklist/reducer";
import {
  selectFetchedAt,
  selectGetCasesRequest,
  selectTabCounts,
  selectVisibleCases,
  selectWorklistCursorId,
  selectWorklistQuery,
  selectWorklistSort,
  selectWorklistTab,
} from "@/modules/worklist/selectors";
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
  const cases = useAppSelector(selectVisibleCases);
  const tab = useAppSelector(selectWorklistTab);
  const query = useAppSelector(selectWorklistQuery);
  const sort = useAppSelector(selectWorklistSort);
  const counts = useAppSelector(selectTabCounts);
  const cursorId = useAppSelector(selectWorklistCursorId);
  const openId = useAppSelector(selectOpenCaseId);
  const request = useAppSelector(selectGetCasesRequest);
  const fetchedAt = useAppSelector(selectFetchedAt);
  const now = useNow(cases.some((item) => item.status === "on_hold"));
  const [bodyRef, width] = useWidth();
  const wide = width >= WORKLIST_CONFIG.tableMinWidth;
  useEffect(() => {
    if (!cursorId) return;
    bodyRef.current
      ?.querySelector(`[data-case="${cursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursorId, bodyRef]);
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
  const columns: TableColumnDefinition<WorklistCase, SortKey>[] = [
    {
      key: "patientName",
      renderHeader: sortHeader("patientName"),
      minWidthPx: 160,
      renderCell: (item) => (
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
      key: "ageYears",
      renderHeader: sortHeader("ageYears"),
      widthPx: 72,
      renderCell: (item) => (
        <span className={"mono"}>{`${item.ageYears} · ${item.sex}`}</span>
      ),
    },
    {
      key: "region",
      renderHeader: sortHeader("region"),
      widthPx: 88,
      renderCell: (item) => (
        <span className={"truncate"}>{strings.regions[item.region]}</span>
      ),
    },
    {
      key: "studyDate",
      renderHeader: sortHeader("studyDate"),
      widthPx: 104,
      renderCell: (item) => (
        <span className={"mono"}>{formatStudyDate(item.studyDate, true)}</span>
      ),
    },
    {
      key: "priorsCount",
      renderHeader: sortHeader("priorsCount"),
      widthPx: 72,
      renderCell: (item) => (
        <span
          className={"mono"}
          title={formatPriors(item.priorsCount, strings)}
        >
          {item.priorsCount || "–"}
        </span>
      ),
    },
    {
      key: "status",
      renderHeader: sortHeader("status"),
      widthPx: 124,
      renderCell: (item) => (
        <StatusChip status={item.status} holdUntil={item.holdUntil} now={now} />
      ),
    },
    {
      key: "updatedAt",
      renderHeader: sortHeader("updatedAt"),
      widthPx: 88,
      renderCell: (item) => (
        <span className={`${styles.muted} mono`}>
          {formatUpdated(item.updatedAt, now, strings)}
        </span>
      ),
    },
  ];
  const loading = fetchedAt === null && request !== "failure";
  const failed = request === "failure" && fetchedAt === null;
  const empty = !loading && !failed && cases.length === 0;
  return (
    <div className={styles.worklist} data-surface={"worklist"}>
      <div className={styles.toolbar} data-pane-toolbar>
        <label className={styles.search}>
          <LuSearch className={styles.searchIcon} aria-hidden={"true"} />
          <input
            className={styles.searchInput}
            value={query}
            placeholder={strings.search}
            aria-label={strings.search}
            onChange={(event) =>
              dispatch(worklistActions.SET_QUERY(event.target.value))
            }
          />
        </label>
        <SegmentTabs
          segments={WORKLIST_CONFIG.tabs.map((entry) => ({
            key: entry.id,
            label: strings.tabs[entry.id],
            accent: TAB_ACCENTS[entry.id],
            count: fetchedAt === null ? null : counts[entry.id],
          }))}
          activeKeys={[tab]}
          onSelect={(key) =>
            dispatch(worklistActions.SET_TAB(key as typeof tab))
          }
        />
      </div>
      <div
        ref={bodyRef}
        className={classnames(styles.body, "paneScrollArea", {
          [styles._wide]: wide,
        })}
      >
        {loading ? (
          <SkeletonGrid
            count={8}
            shape={wide ? "row" : "plate"}
            height={"5.4rem"}
          />
        ) : failed ? (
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
          <Table<WorklistCase, SortKey>
            rows={cases}
            columns={columns}
            getRowKey={(item) => item.id}
            getRowIsCurrent={(item) => item.id === openId}
            getRowClassName={(item) =>
              classnames(styles.row, { [styles._cursor]: item.id === cursorId })
            }
            noData={null}
          />
        ) : (
          <ul className={styles.cards}>
            {cases.map((item) => (
              <li key={item.id}>
                <CaseCard
                  item={item}
                  current={item.id === cursorId}
                  open={item.id === openId}
                  now={now}
                  onOpen={open}
                />
              </li>
            ))}
          </ul>
        )}
        <FloatingScrollbar scrollRef={bodyRef} axes={"vertical"} />
      </div>
    </div>
  );
};

export default Worklist;
